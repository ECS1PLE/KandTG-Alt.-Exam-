import csv
import json
import statistics
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from threading import Event, Thread

import numpy as np
import psutil

from methods.lattice import experiment

OUT = Path(__file__).parent / "defense"
HS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000]


def save(name, rows):
    with (OUT / name).open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def vector(d, n, h, batch):
    rng = np.random.default_rng(42)
    steps = 0
    for start in range(0, n, batch):
        coords = np.zeros((min(batch, n - start), d), dtype=np.int64)
        for _ in range(h):
            size = len(coords)
            if not size:
                break
            steps += size
            k = rng.integers(2 * d, size=size)
            coords[np.arange(size), k // 2] += 1 - 2 * (k % 2)
            coords = coords[np.any(coords, axis=1)]
    return steps


def simulate(d, n, h, engine, seed=42):
    if engine == "numpy":
        return vector(d, n, h, n)
    if engine == "pool":
        with ProcessPoolExecutor(2) as pool:
            return sum(
                f.result()
                for f in [pool.submit(simulate, d, n // 2, h, "bits", 42 + i) for i in range(2)]
            )
    return list(experiment([d], [h], n, seed, engine))[-1]["rows"][0]["steps"]


def measure(fn, repeats):
    stop = Event()
    proc = psutil.Process()
    readings = []

    def sample():
        while not stop.is_set():
            rss = proc.memory_info().rss
            for child in proc.children(recursive=True):
                try:
                    rss += child.memory_info().rss
                except psutil.NoSuchProcess:
                    continue
            readings.append(rss)
            stop.wait(0.01)

    worker = Thread(target=sample)
    worker.start()
    times = []
    try:
        for _ in range(repeats):
            t = time.perf_counter()
            value = fn()
            times.append(time.perf_counter() - t)
    finally:
        stop.set()
        worker.join()
    return value, {
        "min_s": min(times),
        "median_s": statistics.median(times),
        "max_s": max(times),
        "rss_bytes": max(readings + [proc.memory_info().rss]),
        "repeats": repeats,
    }


def run():
    from functools import partial

    OUT.mkdir(exist_ok=True)
    stats = []
    series = []
    for d in (2, 3):
        for engine in ("bits", "reference", "numpy", "pool", "numba"):
            for h in [10, 100, 1000, 10000, 100000, 1000000] if engine == "numba" else [1000]:
                if engine == "numba" and d == 2 and h == 10:
                    _, cold = measure(partial(simulate, d, 1000, 1000, engine), 1)
                    (OUT / "cold.json").write_text(json.dumps(cold))
                n = 1000
                steps, m = measure(partial(simulate, d, n, h, engine), 3 if h <= 10000 else 1)
                stats.append(
                    {
                        "d": d,
                        "n": n,
                        "h": h,
                        "engine": engine,
                        "steps": steps,
                        **m,
                        "steps_s": steps / m["median_s"],
                        "trials_s": n / m["median_s"],
                    }
                )
                save("engines.csv", stats)
        for n, h in [(1000, 1000000), (10000, 100000), (100000, 10000)]:

            def trial(d=d, n=n, h=h):
                return list(experiment([d], [v for v in HS if v <= h], n, 42, "numba"))[-1]["rows"]

            rows, m = measure(trial, 1)
            series.extend({**r, "peak_rss_bytes": m["rss_bytes"]} for r in rows)
            save("series.csv", series)
    (OUT / "series.json").write_text(json.dumps(series, indent=2))


if __name__ == "__main__":
    run()
