import csv
import json
import re
from pathlib import Path

import matplotlib.pyplot as plt

OUT = Path(__file__).parent / "defense"
palette = {2: "#075EA6", 3: "#BF4809"}
plt.rcParams.update(
    {
        "font.size": 13,
        "axes.spines.right": False,
        "axes.spines.top": False,
        "axes.edgecolor": "#A6B8C0",
        "text.color": "#122F42",
        "svg.hashsalt": "qitg",
    }
)


def chart(title, subtitle, ylabel, xlabel="Горизонт H, шаги", log=True):
    fig, ax = plt.subplots(figsize=(11, 6.3))
    fig.subplots_adjust(left=0.12, bottom=0.15, top=0.81, right=0.96)
    fig.text(0.055, 0.91, title, fontsize=20, weight="bold")
    fig.text(0.055, 0.855, subtitle, fontsize=12, color="#435E6B")
    if log:
        ax.set_xscale("log")
    ax.set_xlabel(xlabel, labelpad=8)
    ax.set_ylabel(ylabel, labelpad=9)
    ax.grid(axis="y", color="#DDE6EB")
    ax.set_axisbelow(True)
    return ax


def save(ax, name):
    ax.legend(loc="best", fontsize=11, ncols=2, framealpha=0.95)
    fig = ax.figure
    fig.savefig(OUT / (name + ".png"), dpi=220)
    file = OUT / (name + ".svg")
    fig.savefig(file, metadata={"Date": None})
    svg = re.sub(r"<!--.*?-->", "", file.read_text(encoding="utf8"), flags=re.S)
    file.write_text("\n".join(line.rstrip() for line in svg.splitlines()) + "\n", encoding="utf8")
    plt.close(fig)


def column(rows, k):
    return [r[k] for r in rows]


def run():
    data = json.loads((OUT / "series.json").read_text())
    with (OUT / "engines.csv").open() as f:
        times = list(csv.DictReader(f))
    sub = "Numba   /   N = 1 000   /   seed = 42   /   общая выборка для всех H внутри размерности"
    for mode, title in [
        ("2", "Первое возвращение на квадратной решётке"),
        ("3", "Первое возвращение на кубической решётке"),
        ("compare", "Вероятность первого возвращения в 2D и 3D"),
        ("deviation", "Отклонение оценки от предела"),
        ("wilson", "Точечные 95%-е интервалы Уилсона"),
    ]:
        ax = chart(title, sub, "|Оценка − предел|" if mode == "deviation" else "Вероятность, доля")
        for d, c in palette.items():
            if mode.isdigit() and int(mode) != d:
                continue
            rows = [r for r in data if r["dimension"] == d and r["trials"] == 1000]
            x = column(rows, "horizon")
            ax.plot(
                x,
                column(rows, "absolute_deviation" if mode == "deviation" else "probability"),
                "o-",
                lw=2.5,
                color=c,
                label=f"{d}D · оценка" if mode != "deviation" else f"{d}D",
            )
            if mode.isdigit():
                exact = [r for r in rows if r["exact_probability"] is not None]
                ax.plot(
                    column(exact, "horizon"),
                    column(exact, "exact_probability"),
                    "s:",
                    color="#14815D",
                    label="Точно при H ≤ 200",
                )
                limit = rows[0]["theoretical_limit"]
                ax.axhline(limit, color="#334357", ls="--", label=f"Предел ≈ {limit:.6g}")
            if mode == "wilson":
                ax.fill_between(
                    x,
                    column(rows, "confidence_interval_lower"),
                    column(rows, "confidence_interval_upper"),
                    color=c,
                    alpha=0.21,
                    label=f"{d}D · интервал",
                )
        ax.set_ylim(bottom=0)
        save(ax, "polya_" + mode)
    ax = chart(
        "Ошибка относительно точного результата",
        "Numba   /   H = 100   /   seed = 42   /   одна реализация на каждое N",
        "Абсолютная ошибка, доля",
        "Число испытаний N",
    )
    ax.set_yscale("log")
    for d, c in palette.items():
        rows = [r for r in data if r["dimension"] == d and r["horizon"] == 100]
        ax.plot(
            column(rows, "trials"), column(rows, "sampling_error"), "o-", color=c, label=f"{d}D", lw=2.5
        )
    save(ax, "error")
    ax = chart(
        "Сравнение времени моделирования",
        "N = 1 000   /   H = 1 000   /   три повтора   /   Numba после компиляции",
        "Медиана, мс",
        "Вычислительный движок",
        False,
    )
    engines = ["reference", "bits", "numpy", "pool", "numba"]
    for d, c in palette.items():
        durations = {
            r["engine"]: float(r["median_s"]) * 1000
            for r in times
            if int(r["d"]) == d and r["h"] == "1000"
        }
        bars = ax.bar(
            [i + (d - 2.5) * 0.37 for i in range(5)],
            [durations[e] for e in engines],
            width=0.36,
            color=c,
            label=f"{d}D",
        )
        ax.bar_label(bars, fmt="%.1f", padding=3, fontsize=11)
    ax.set_xticks(range(5), ["reference", "bits", "NumPy", "2 процесса", "Numba"])
    ax.margins(y=0.14)
    save(ax, "engines")
    for key, name, title, unit in [
        ("median_s", "time", "Время моделирования при росте горизонта", "Время, с"),
        ("rss_bytes", "memory", "Память процесса при росте горизонта", "Максимум RSS, МиБ"),
    ]:
        ax = chart(
            title,
            "Numba   /   N = 1 000   /   seed = 42   /   3 повтора до 10⁴ шагов, далее один запуск",
            unit,
        )
        for d, c in palette.items():
            rows = [r for r in times if r["engine"] == "numba" and int(r["d"]) == d]
            ax.plot(
                [int(r["h"]) for r in rows],
                [float(r[key]) / (2**20 if name == "memory" else 1) for r in rows],
                "o-" if d == 2 else "x--",
                markersize=9,
                lw=2,
                color=c,
                label=f"{d}D",
            )
        if name == "time":
            ax.set_yscale("log")
        else:
            ax.set_ylim(0, 200)
        save(ax, name)


if __name__ == "__main__":
    run()
