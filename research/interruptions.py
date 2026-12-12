import json
import os
import threading
import time
from pathlib import Path
from unittest.mock import patch

from django.core.wsgi import get_wsgi_application
from django.core.servers.basehttp import ThreadedWSGIServer, WSGIRequestHandler
from playwright.sync_api import sync_playwright


def run():
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "webapp.settings")
    app = get_wsgi_application()
    from webapp import views
    from methods import lattice

    server = ThreadedWSGIServer(("127.0.0.1", 0), WSGIRequestHandler)
    server.set_app(app)
    url = f"http://127.0.0.1:{server.server_port}/"
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    results = []

    def track(function):
        def measured(*args, **kwargs):
            began.set()
            try:
                yield from function(*args, **kwargs)
                finished.set()
            finally:
                stopped.set()

        return measured

    try:
        with (
            patch.object(views, "calculation_events", track(views.calculation_events)),
            patch.object(lattice, "experiment", track(lattice.experiment)),
            sync_playwright() as pw,
        ):
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM"))
            for method in ("monte_carlo", "polya", "lattice"):
                for action in ("stop", "reload", "close"):
                    began, finished, stopped = threading.Event(), threading.Event(), threading.Event()
                    page = browser.new_page()
                    page.goto(url)
                    if method == "lattice":
                        page.get_by_role("button", name="Эксперимент Пойа · бесконечная решётка").click()
                        page.get_by_label("Испытания", exact=True).fill("100000")
                        page.get_by_role("button", name="Запустить эксперимент").click()
                        button = "Остановить"
                    else:
                        page.get_by_role("button", name="Открыть пример").click()
                        page.get_by_label("Метод", exact=True).select_option(method)
                        page.get_by_label("История", exact=True).select_option("none")
                        page.get_by_label("Число испытаний", exact=True).fill("100000000")
                        page.get_by_role("button", name="Рассчитать", exact=True).click()
                        button = "Остановить расчёт"
                    assert began.wait(4)
                    page.wait_for_timeout(350)
                    assert not stopped.is_set()
                    t = time.perf_counter()
                    if action == "stop":
                        page.get_by_role("button", name=button, exact=True).click()
                    elif action == "reload":
                        page.reload()
                    else:
                        page.close()
                    assert stopped.wait(4) and not finished.is_set(), (method, action)
                    results.append(
                        {"method": method, "action": action, "observed_s": time.perf_counter() - t}
                    )
                    if not page.is_closed():
                        page.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        worker.join()
    (Path(__file__).parent / "defense" / "interruptions.json").write_text(json.dumps(results, indent=2))


if __name__ == "__main__":
    run()
