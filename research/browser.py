import json
import os
import sys
import tempfile
import time
from pathlib import Path
from subprocess import Popen

from playwright.sync_api import sync_playwright

from methods.solvers import solve
from storage.json_io import decode_document, load_document

from .bench import graph, out

OUT = out / "defense"


def check(page, folder):
    page.set_default_timeout(6000)
    errors = []
    page.on(
        "response",
        lambda r: (
            errors.append(r.url)
            if r.status >= 400 and not (r.status == 400 and r.url.endswith("/api/poya/lattice/"))
            else None
        ),
    )
    page.on("pageerror", lambda e: errors.append(str(e)))

    def click(name):
        page.get_by_role("button", name=name, exact=True).click()

    def see(text):
        page.get_by_text(text, exact=False).first.wait_for()

    def field(name):
        return page.get_by_label(name, exact=True)

    def vertex(i):
        page.locator(f'[data-vertex="{i}"]').first.click(modifiers=["Shift"])

    def capture(name):
        if name in ("walk", "relaxation", "horizon"):
            page.locator("section").filter(has_text="На весь экран / Esc").locator("svg").first.evaluate(
                "e=>e.scrollIntoView({block:'center'})"
            )
        if name == "lattice":
            page.locator("figure").first.evaluate("e=>e.scrollIntoView({block:'center'})")
        page.screenshot(path=str(OUT / (name + ".png")))

    def commit(name):
        with page.expect_response("**/api/graph/validate/") as response:
            click(name)
        assert response.value.ok
        see("Граф загружен")

    page.goto("http://127.0.0.1:8098/")
    click("Эксперимент Пойа · бесконечная решётка")
    field("Испытания").fill("1000000")
    click("Запустить эксперимент")
    see("Лимиты веба")
    field("Испытания").fill("100000")
    click("Запустить эксперимент")
    see("Выполняется")
    click("Остановить")
    see("Остановлено")
    click("Сбросить параметры")
    click("Запустить эксперимент")
    see("Готово")
    capture("lattice")
    assert page.locator("figure svg").count() == 2
    assert page.locator("tbody tr").count() == 14
    with page.expect_download() as job:
        click("CSV")
    assert "probability" in Path(job.value.path()).read_text()
    click("Произвольный граф")
    click("Открыть пример")
    see("Граф загружен")
    graph_view = page.locator("svg[aria-label='Граф и выбранный маршрут']").first
    graph_view.dblclick(position={"x": 35, "y": 32})
    see("Новая вершина")
    field("Идентификатор").fill("demo")
    capture("editor")
    commit("Создать вершину")
    added = page.locator('[data-vertex="demo"]')
    added.click(button="right")
    page.keyboard.press("Escape")
    page.get_by_role("dialog").wait_for(state="hidden")
    added.click(button="right")
    commit("Удалить вершину")
    added.wait_for(state="detached")
    page.keyboard.press("Control+z")
    added.wait_for()
    page.keyboard.press("Control+y")
    added.wait_for(state="detached")
    vertex(1)
    page.keyboard.press("Escape")
    assert page.get_by_text("Отменить выбор").count() == 0
    vertex(1)
    vertex(3)
    field("Вес перехода").fill("2")
    click("Применить переход")
    see("Переходов 9")
    vertex(1)
    vertex(3)
    assert field("Вес перехода").input_value() == "2"
    field("Вес перехода").fill("3")
    click("Применить переход")
    see("Граф загружен")
    page.locator('[data-edge="8"]').first.dispatch_event("contextmenu")
    assert field("Новый вес").input_value() == "3"
    commit("Развернуть")
    page.locator('[data-edge="8"]').first.dispatch_event("contextmenu")
    see("3 → 1")
    commit("Добавить обратный")
    see("Переходов 10")
    for _ in range(2):
        with page.expect_response("**/api/graph/validate/"):
            page.keyboard.press("Control+z")
        see("Граф загружен")
        see("Переходов 9")
    page.locator('[data-edge="8"]').first.dispatch_event("contextmenu")
    see("1 → 3")
    commit("Удалить переход")
    see("Переходов 8")
    page.keyboard.press("Control+z")
    see("Переходов 9")
    with page.expect_download() as job:
        click("Сохранить граф")
    path = folder / "roundtrip.json"
    job.value.save_as(path)
    g, _ = load_document(path)
    assert len(g.edges) == 9 and g.edges[-1].weight == 3
    page.locator("input[type=file]").set_input_files(path)
    see("Граф загружен")
    for method in ("relaxation", "finite_horizon", "monte_carlo", "exact", "poya"):
        field("Метод").select_option(method)
        if method == "monte_carlo":
            field("Демонстраций (0–10)").fill("5")
        click("Рассчитать")
        see("Расчёт завершён")
        if method in ("relaxation", "finite_horizon"):
            page.get_by_role("button", name="К началу", exact=True).first.click()
            see("Начальное состояние")
            field("Подписи").select_option("ΔQ")
            field("Подписи").select_option("P Q")
            click("Вперёд")
            if method == "relaxation":
                field("По вершинам").check()
                field("Обновление вершины").select_option("1")
                see("текущий проход")
                assert "0.000 / 0.100" in page.locator('[data-vertex="2"]').last.text_content()
                assert "0.000 / 0.000" in page.locator('[data-vertex="3"]').last.text_content()
                assert page.locator('[data-vertex][opacity="0.55"]').count()
                click("На весь экран / Esc")
                page.wait_for_function("!!document.fullscreenElement")
                capture("relaxation")
                click("На весь экран / Esc")
                page.wait_for_function("!document.fullscreenElement")
                field("По вершинам").uncheck()
                click("Воспроизвести")
                click("Пауза")
            else:
                see("До · t = 0")
                field("Подписи").scroll_into_view_if_needed()
                capture("horizon")
            see("P(")
            see("Q(")
            click("Назад")
            click("К последнему шагу")
            if method == "relaxation":
                page.get_by_role("img", name="График ошибки релаксации").wait_for()
        if method == "monte_carlo":
            page.get_by_role("button", name="К началу", exact=True).first.click()
            see("Испытание 1")
            field("Демонстрация").select_option("4")
            see("Испытание 5")
            field("Демонстрация").scroll_into_view_if_needed()
            capture("walk")
            with page.expect_download() as job:
                click("Сохранить граф и расчёт")
            _, saved = load_document(job.value.path())
            assert len(saved["run"]["history"][0]["demos"]) == 5
        assert "NaN" not in page.locator("body").inner_text()
        assert "Infinity" not in page.locator("body").inner_text()
    field("Метод").select_option("monte_carlo")
    field("История").select_option("none")
    field("Число испытаний").fill("100000000")
    click("Рассчитать")
    click("Остановить расчёт")
    see("Остановлено пользователем")
    field("Метод").select_option("finite_horizon")
    for mode in ("none", "summary"):
        field("История").select_option(mode)
        click("Рассчитать")
        see("Расчёт завершён")
        assert bool(page.get_by_text("К началу", exact=True).count()) == (mode == "summary")
    field("Быстрый расчёт без истории шагов").check()
    click("Рассчитать")
    see("Быстрый горизонт")
    with page.expect_response("**/api/layout/") as response:
        field("Вид графа").select_option("planar")
    assert response.value.ok
    see("Быстрый горизонт")
    page.locator("select").first.select_option("example6_lattice3d.json")
    click("Открыть пример")
    page.get_by_text("Слой", exact=False).last.wait_for()
    for mode in ("projection", "layers", "iso", "spring", "kamada"):
        if mode in ("iso", "spring", "kamada"):
            with page.expect_response("**/api/layout/") as r:
                field("Вид графа").select_option(mode)
            assert r.value.ok
        else:
            field("Вид графа").select_option(mode)
    from core.generators import grid

    for side in [2, 3, 4, 5, 10]:
        cube = grid([side] * 3)
        path.write_text(json.dumps({"schema_version": 1, "graph": cube.to_dict()}))
        with page.expect_response("**/api/graph/validate/") as response:
            page.locator("input[type=file]").set_input_files(path)
        assert response.value.ok
        see("Вершин " + str(side**3))
        field("Слой").select_option("0")
        field("Соседние слои").check()
        page.wait_for_function(
            "n=>document.querySelectorAll('[data-vertex]').length===n", arg=2 * side**2
        )
        if side == 10:
            graph_view.evaluate("e=>e.scrollIntoView({block:'center'})")
            capture("cube")
        click("Сбросить вид")
    assert not errors, errors
    print("Проверки браузера пройдены")


def check_interaction(page, folder):
    page.goto("http://127.0.0.1:8098/")
    page.set_default_timeout(12000)

    def click(text):
        page.get_by_role("button", name=text, exact=True).first.click()

    click("Открыть пример")
    vertex = page.locator('[data-vertex="2"]').first
    vertex.wait_for()
    original = vertex.get_attribute("transform")
    link = page.locator('[data-edge="2"] path').first
    before = link.get_attribute("d")
    click("Увеличить")
    page.get_by_text("125%", exact=True).wait_for()
    center = vertex.locator("circle").last
    center.scroll_into_view_if_needed()
    box = center.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 75, y - 45, steps=6)
    page.mouse.up()
    moved = vertex.get_attribute("transform")
    assert original != moved and link.get_attribute("d") != before
    click("Вписать")
    assert vertex.get_attribute("transform") == moved
    click("Рассчитать")
    page.get_by_text("Расчёт завершён.", exact=True).wait_for()
    result = page.locator('[data-vertex="2"]').last
    assert result.get_attribute("transform") == moved and "P 0.5" in result.text_content()
    click("К началу")
    assert "P ?" in result.text_content() and result.get_attribute("transform") == moved
    click("Вперёд")
    page.get_by_label("Вероятность", exact=True).select_option("Q")
    assert "Q 0.5" in result.text_content()
    with page.expect_download() as job:
        click("Сохранить граф и расчёт")
    path = folder / "position.json"
    job.value.save_as(path)
    click("Сбросить вид")
    assert vertex.get_attribute("transform") == original
    page.locator("input[type=file]").set_input_files(path)
    page.get_by_text("Расчёт восстановлен из файла", exact=False).wait_for()
    assert vertex.get_attribute("transform") == moved
    for width in (390, 768, 1280, 1600, 1920):
        page.set_viewport_size({"width": width, "height": 900})
        assert page.evaluate("document.body.scrollWidth <= innerWidth")
    page.set_viewport_size({"width": 1280, "height": 720})
    click("Эксперимент Пойа · бесконечная решётка")
    page.get_by_label("Горизонты").select_option("single")
    click("Выбрать 1 млн · 2D и 3D")
    assert page.get_by_label("Испытания").input_value() == "1000000"
    assert page.locator('[name="list"]').input_value().endswith("150")
    page.locator('[name="engine"]').select_option("bits")
    page.get_by_label("Испытания").fill("100")
    page.locator('[name="list"]').fill(" ".join(map(str, range(1, 501))))
    click("Запустить эксперимент")
    page.get_by_text("Готово", exact=False).first.wait_for()
    click("Следующие 100")
    page.get_by_text("101–200 из 1000").wait_for()
    with page.expect_download() as job:
        click("CSV")
    assert len(Path(job.value.path()).read_text().splitlines()) == 1001
    print("Перетаскивание, кадры, адаптивность и экспорт проверены")


def check_replay(page, folder):
    requests = []
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: requests.append(r.url) if "/api/run/" in r.url else None)
    page.set_default_timeout(6000)
    url = "http://127.0.0.1:8098/"
    path = folder / "saved.json"

    def click(name):
        page.get_by_role("button", name=name, exact=True).first.click()

    def upload():
        page.goto(url)
        page.locator("input[type=file]").set_input_files(path)
        page.get_by_text("Расчёт восстановлен из файла", exact=False).wait_for()

    for method, mode in [
        ("relaxation", "full"),
        ("finite_horizon", "full"),
        ("monte_carlo", "full"),
        ("exact", "full"),
        ("poya", "full"),
        ("relaxation", "summary"),
        ("finite_horizon", "summary"),
        ("monte_carlo", "none"),
    ]:
        page.goto(url)
        click("Открыть пример")
        page.get_by_label("Метод", exact=True).select_option(method)
        page.get_by_label("История", exact=True).select_option(mode)
        click("Рассчитать")
        page.get_by_text("Расчёт завершён", exact=False).wait_for()
        if mode != "none":
            click("К началу")
            click("Вперёд")
        with page.expect_download() as job:
            click("Сохранить граф и расчёт")
        job.value.save_as(path)
        count = len(requests)
        upload()
        assert page.get_by_label("Метод", exact=True).input_value() == method
        assert page.get_by_label("История", exact=True).input_value() == mode
        if mode != "none":
            assert page.get_by_label("История расчёта").input_value() == "1"
            click("Назад")
            if method in ("finite_horizon", "relaxation") and mode == "full":
                page.get_by_text("Начальное состояние", exact=False).first.wait_for()
            if method == "monte_carlo":
                page.get_by_text("Испытание 1", exact=False).first.wait_for()
            click("К последнему шагу")
        else:
            assert not page.get_by_text("К началу", exact=True).count()
        assert len(requests) == count and not errors, errors

    g, _ = load_document("examples/example1_line5.json")
    for mode in ("full", "summary", "none"):
        run = solve(g, "finite_horizon", {"T": 4}, history_mode=mode)
        path.write_text(json.dumps({"schema_version": 1, "graph": g.to_dict(), "run": run}))
        upload()
        assert page.get_by_label("История", exact=True).input_value() == mode
        if mode != "none":
            page.get_by_text("Шаг 4", exact=True).wait_for()
            click("Назад")
            page.get_by_text("Шаг 3", exact=True).wait_for()
        assert len(requests) == count and not errors, errors

    data = json.loads(path.read_text())
    data["run"]["graph_revision"] += 1
    path.write_text(json.dumps(data))
    page.goto(url)
    page.locator("input[type=file]").set_input_files(path)
    page.get_by_text("не подходит для воспроизведения", exact=False).wait_for()
    assert not page.get_by_text("Результаты", exact=True).count()
    assert not errors, errors
    print("Восстановление проверено")


def large(page, folder, size):
    result = {}

    def timed(key, fn):
        t = time.perf_counter()
        v = fn()
        result[key] = time.perf_counter() - t
        return v

    g = timed("generation", lambda: graph(size))
    doc = {"schema_version": 1, "graph": g.to_dict()}
    timed("validation", lambda: decode_document(doc))
    payload = timed("serialization", lambda: json.dumps(doc).encode())
    result["input_bytes"] = len(payload)
    timed("math_T10", lambda: solve(g, "finite_horizon", {"T": 10}, history_mode="none"))
    path = folder / "large.json"
    path.write_bytes(payload)
    timed("load", lambda: page.goto("http://127.0.0.1:8098/"))

    def upload():
        with page.expect_response("**/api/graph/validate/") as response:
            page.locator("input[type=file]").set_input_files(path)
        result["response_bytes"] = len(response.value.body())
        page.get_by_text("Вершин " + str(size * size), exact=True).wait_for()
        if size >= 25:
            page.get_by_text("Большой граф", exact=False).first.wait_for()
        else:
            page.get_by_label("История", exact=True).select_option("none")
        page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(0))))")

    timed("upload_to_paint", upload)
    timed(
        "change_method", lambda: page.get_by_label("Метод", exact=True).select_option("finite_horizon")
    )

    def calculate():
        page.get_by_role("button", name="Рассчитать").click()
        page.get_by_text("Расчёт завершён.").wait_for(timeout=30000)

    timed("calculate_to_status", calculate)
    result["heap_bytes"] = page.evaluate("performance.memory.usedJSHeapSize")
    (OUT / ("large.json" if size == 100 else f"grid_{size}.json")).write_text(
        json.dumps(result, indent=2)
    )


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    server = Popen([sys.executable, "manage.py", "runserver", "127.0.0.1:8098", "--noreload"])
    try:
        with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
            browser = pw.chromium.launch(
                executable_path=os.getenv("CHROMIUM"), args=["--enable-precise-memory-info"]
            )
            page = browser.new_page()
            try:
                check_interaction(page, Path(tmp))
                check_replay(page, Path(tmp))
                check(page, Path(tmp))
            except Exception:
                print(page.locator("body").inner_text()[-1600:])
                raise
            for side in (10, 25, 50, 100):
                large(page, Path(tmp), side)
            browser.close()
    finally:
        server.terminate()
        server.wait()
