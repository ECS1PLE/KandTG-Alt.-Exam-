import csv
import json
import platform
import statistics
import time
import tracemalloc
from dataclasses import replace
from importlib.metadata import version
from pathlib import Path

from methods.lattice import experiment

out = Path(__file__).parent


def save(name, rows):
    with (out / (name + ".csv")).open("w", newline="", encoding="utf8") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def series():
    points, timings = [], []
    for d in [2, 3]:
        for n in [1000, 10000]:
            points.extend(
                list(
                    experiment([d], [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000], n, 42, "bits")
                )[-1]["rows"]
            )
        for n, h in [
            (100000, 10),
            (10000, 100),
            (1000, 1000),
            (100, 10000),
            (100, 100000),
            (100, 1000000),
        ]:
            for engine in ["bits", "reference"]:
                args = [d], [h], n, 42, engine
                runs = [list(experiment(*args))[-1]["rows"][0] for _ in range(3 if h <= 10000 else 1)]
                row = runs[0]
                assert all(x["steps"] == row["steps"] and x["returns"] == row["returns"] for x in runs)
                seconds = statistics.median(x["series_seconds"] for x in runs)
                tracemalloc.start()
                for event in experiment(*args):
                    pass
                peak = tracemalloc.get_traced_memory()[1]
                tracemalloc.stop()
                timings.append(
                    {
                        **row,
                        "series_seconds": seconds,
                        "repeats": len(runs),
                        "peak_python_bytes": peak,
                        "steps_per_second": row["steps"] / seconds,
                    }
                )
                save("speed", timings)
    save("series", points)
    (out / "series.json").write_text(json.dumps(points, indent=2))
    import matplotlib.pyplot as plt

    fig, axes = plt.subplots(1, 2, figsize=(11, 4.6), layout="constrained")
    for d, c in [(2, "#04786a"), (3, "#b44324")]:
        group = [r for r in points if r["dimension"] == d and r["trials"] == 10000]

        def col(key, group=group):
            return [r[key] for r in group]

        x = col("horizon")
        axes[0].plot(x, col("probability"), "o-", color=c, label=f"{d}D")
        axes[0].fill_between(
            x, col("confidence_interval_lower"), col("confidence_interval_upper"), color=c, alpha=0.25
        )
        axes[0].axhline(group[0]["theoretical_limit"], color=c, ls="--", label=f"Предел {d}D")
        axes[1].plot(x, col("absolute_deviation"), "o-", color=c, label=f"{d}D")
    axes[0].set_ylabel("Вероятность возвращения и 95% ДИ")
    axes[1].set_ylabel("Абсолютное отклонение от предела")
    axes[1].set_yscale("log")
    for ax in axes:
        ax.set_xscale("log")
        ax.set_xlabel("Горизонт, шаги")
        ax.grid(alpha=0.2)
        ax.legend()
    fig.suptitle("Эксперимент Пойа   /   10 000 блужданий на размерность   /   seed 42")
    fig.savefig(out / "series.svg")
    fig.savefig(out / "series.png", dpi=180)


def graph(size):
    from core.generators import grid

    g = grid([size, size])
    return replace(
        g,
        start_id="v1",
        vertices=(
            replace(g.vertices[0], role="green"),
            *g.vertices[1:-1],
            replace(g.vertices[-1], role="red"),
        ),
    )


def horizon():
    import numpy as np

    from methods.horizon import matrix_horizon, steps, terminal_states
    from methods.probability import normalize_weights, reachability

    rows = []
    for size in (3, 10, 20):
        g = graph(size)
        for h in (1, 10, 100, 500):
            args = g, normalize_weights(g), terminal_states(g, reachability(g)), h

            def sequential(args=args):
                for _, v in steps(*args):
                    pass
                return v

            def binary(args=args):
                return matrix_horizon(*args, binary_only=True)

            np.testing.assert_allclose(
                list(sequential().values()), list(binary().values()), atol=1e-10, rtol=0
            )
            row = {
                "vertices": len(g.vertices),
                "edges": len(g.edges),
                "density": len(g.edges) / len(g.vertices) ** 2,
                "h": h,
            }
            for op in (sequential, binary):
                times = []
                for _ in range(3):
                    t = time.perf_counter()
                    op()
                    times.append(time.perf_counter() - t)
                row[op.__name__] = statistics.median(times)
            rows.append(row)
    save("horizon", rows)


if __name__ == "__main__":
    (out / "environment.txt").write_text(
        platform.platform()
        + " "
        + platform.python_version()
        + "\n"
        + "\n".join(k + " " + version(k) for k in ["numpy", "scipy", "matplotlib", "networkx", "django"])
    )
    series()
    horizon()
