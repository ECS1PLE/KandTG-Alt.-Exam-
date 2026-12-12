from bisect import bisect_right
from concurrent.futures import ProcessPoolExecutor
from itertools import accumulate
from random import Random

from methods.probability import sample_target

from .defense_run import measure, save, simulate, vector


def alias_table(row):
    d = len(row)
    probs = [p * d for _, p in row]
    low = [i for i, p in enumerate(probs) if p < 1]
    high = [i for i, p in enumerate(probs) if p >= 1]
    alias = list(range(d))
    while low and high:
        i, j = low.pop(), high.pop()
        alias[i] = j
        probs[j] -= 1 - probs[i]
        (low if probs[j] < 1 else high).append(j)

    def pick(r):
        x = r * d
        i = int(x)
        return i if x - i < probs[i] else alias[i]

    return pick


def choices():
    rng = Random(42)
    draws = [rng.random() for _ in range(5000)]
    rows = []
    for d in (1, 2, 4, 8, 12, 16, 32, 64, 128, 512, 1024):
        for weighted in (False, True):
            row = [(i, 2 * (i + 1) / (d * (d + 1)) if weighted else 1 / d) for i in range(d)]
            cdf = list(accumulate(p for _, p in row))
            alias = alias_table(row)
            functions = {
                "linear": lambda r, row=row: sample_target(row, r),
                "binary": lambda r, cdf=cdf, d=d: min(bisect_right(cdf, r), d - 1),
                "alias": alias,
            }
            expected = None
            for name, fn in functions.items():
                values, stats = measure(lambda fn=fn: [fn(x) for x in draws], 3)
                if name == "linear":
                    expected = values
                if name == "binary":
                    assert values == expected
                rows.append(dict(degree=d, weighted=weighted, method=name, draws=len(draws), **stats))
    save("choices.csv", rows)


def pool_run(d, workers):
    with ProcessPoolExecutor(workers) as pool:
        futures = [pool.submit(simulate, d, 500, 1000, "bits", 42 + j) for j in range(4)]
        return sum(f.result() for f in futures)


def specialized(d):
    draw = Random(42).getrandbits
    steps = 0
    for _ in range(1000):
        x = y = z = 0
        if d == 2:
            for t in range(1, 1001):
                k = draw(2)
                if k == 0:
                    x += 1
                elif k == 1:
                    x -= 1
                elif k == 2:
                    y += 1
                else:
                    y -= 1
                if not (x or y):
                    break
        else:
            for t in range(1, 1001):
                k = draw(3)
                while k >= 6:
                    k = draw(3)
                if k == 0:
                    x += 1
                elif k == 1:
                    x -= 1
                elif k == 2:
                    y += 1
                elif k == 3:
                    y -= 1
                elif k == 4:
                    z += 1
                else:
                    z -= 1
                if not (x or y or z):
                    break
        steps += t
    return steps


def run():
    choices()
    rows = []
    for d in (2, 3):
        for name, params in [
            ("numpy", [256, 1024, 4096, 16384, 65536]),
            ("pool", [1, 2, 4]),
            ("specialized", [1]),
            ("bits", [1]),
        ]:
            for size in params:
                n, h, fn = {
                    "numpy": (65536, 50, lambda d=d, size=size: vector(d, 65536, 50, size)),
                    "pool": (2000, 1000, lambda d=d, size=size: pool_run(d, size)),
                    "specialized": (1000, 1000, lambda d=d: specialized(d)),
                    "bits": (1000, 1000, lambda d=d: simulate(d, 1000, 1000, "bits")),
                }[name]
                steps, stats = measure(fn, 3)
                rows.append(
                    dict(d=d, engine=name, n=n, h=h, batch_or_workers=size, steps=steps, **stats)
                )
        assert rows[-1]["steps"] == rows[-2]["steps"]
        save("variants.csv", rows)


if __name__ == "__main__":
    run()
