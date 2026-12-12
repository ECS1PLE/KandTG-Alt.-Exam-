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


def check(page, folder):
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def click(name):
        page.get_by_role("button", name=name, exact=True).click()

    def see(text):
        page.get_by_text(text, exact=False).first.wait_for()

    def field(name):
        return page.get_by_label(name, exact=True)

    def vertex(i):
        page.locator(f'[data-vertex="{i}"]').first.click(modifiers=["Shift"])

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
    assert page.locator("figure svg").count() == 2
    assert page.locator("tbody tr").count() == 14
    with page.expect_download() as job:
        click("CSV")
    assert "probability" in Path(job.value.path()).read_text()
    click("Произвольный граф")
    click("Открыть пример")
    see("Граф загружен")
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
    page.get_by_role("button", name="Сохранить граф").wait_for()
    with page.expect_download() as job:
        click("Сохранить граф")
    path = folder / "roundtrip.json"
    job.value.save_as(path)
    g, _ = load_document(path)
    assert len(g.edges) == 9 and g.edges[-1].weight == 3
    page.locator("input[type=file]").set_input_files(path)
    see("Граф загружен")
    for method in ("relaxation", "finite_horizon", "monte_carlo", "exact", "polya"):
        field("Метод").select_option(method)
        click("Рассчитать")
        see("Расчёт завершён")
        if method in ("relaxation", "finite_horizon"):
            page.get_by_role("button", name="К началу", exact=True).first.click()
            click("Вперёд")
            see("P(")
            see("Q(")
            click("Назад")
            click("К последнему шагу")
            if method == "relaxation":
                page.get_by_role("img", name="График ошибки релаксации").wait_for()
        if method == "monte_carlo":
            page.get_by_role("button", name="К началу", exact=True).first.click()
            see("Испытание 1")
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
    assert not errors, errors
    print("Проверки браузера пройдены")


def large(page, folder):
    result = {}

    def timed(key, fn):
        t = time.perf_counter()
        v = fn()
        result[key] = time.perf_counter() - t
        return v

    g = timed("generation", lambda: graph(100))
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
        page.get_by_text("Большой граф", exact=False).first.wait_for()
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
    (out / "large.json").write_text(json.dumps(result, indent=2))


if __name__ == "__main__":
    server = Popen([sys.executable, "manage.py", "runserver", "127.0.0.1:8098", "--noreload"])
    try:
        with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
            browser = pw.chromium.launch(
                executable_path=os.getenv("CHROMIUM"), args=["--enable-precise-memory-info"]
            )
            page = browser.new_page()
            check(page, Path(tmp))
            large(page, Path(tmp))
            browser.close()
    finally:
        server.terminate()
        server.wait()
