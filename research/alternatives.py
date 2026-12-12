from bisect import bisect_left
from itertools import accumulate
from random import Random
from statistics import median
from time import perf_counter

import numpy as np
from scipy.sparse import csr_matrix

from methods.horizon import initial_values, matrix_horizon, steps, terminal_states
from methods.lattice import bits
from methods.probability import normalize_weights, reachability

from .bench import graph, save


def timed(function, repeats=3):
    times = []
    for _ in range(repeats):
        start = perf_counter()
        result = function()
        times.append(perf_counter() - start)
    return median(times), result


def compare(size, h):
    g = graph(size)
    terminal = terminal_states(g, reachability(g))
    tr = normalize_weights(g)
    ids = {v: i for i, v in enumerate(g.by_id)}
    v = np.array(list(initial_values(g, terminal).values()))
    entries = [(ids[k], ids[t], p) for k in ids for t, p in ([(k, 1.0)] if k in terminal else tr[k])]
    i, j, w = zip(*entries)
    a = csr_matrix((w, (i, j)), shape=(len(ids), len(ids)))

    def repeat():
        u = v
        for _ in range(h):
            u = a @ u
        return u

    def sequential():
        for _, value in steps(g, tr, terminal, h):
            pass
        return np.array(list(value.values()))

    def binary():
        return np.array(list(matrix_horizon(g, tr, terminal, h, binary_only=True).values()))

    def auto():
        return np.array(list(matrix_horizon(g, tr, terminal, h).values()))

    def dense():
        return np.linalg.matrix_power(a.toarray(), h) @ v

    row = {"vertices": len(ids), "h": h}
    expected = repeat()
    for f in (repeat, sequential, binary, auto, dense):
        if (f == dense or f == binary) and size > 20:
            continue
        row[f.__name__], actual = timed(f)
        np.testing.assert_allclose(actual, expected, rtol=0, atol=1e-10)
    return row


def alternatives():
    rng = Random(42)
    hs = list(range(10, 1001, 10))
    times = [bits(2, 1000, rng) for _ in range(10000)]

    def direct():
        return [sum(t is not None and t <= h for t in times) for h in hs]

    def bins():
        counts = [0] * len(hs)
        for t in times:
            if t:
                counts[bisect_left(hs, t)] += 1
        return list(accumulate(counts))

    baseline, expected = timed(direct)
    optimized, actual = timed(bins)
    assert expected == actual
    rows = [{"method": "direct", "seconds": baseline}, {"method": "bins", "seconds": optimized}]
    for even in (False, True):

        def simulate(check_even=even):
            draw = Random(42).getrandbits
            hits = 0
            for _ in range(10000):
                x = y = 0
                for step in range(1, 501):
                    k = draw(2)
                    if k == 0:
                        x += 1
                    elif k == 1:
                        x -= 1
                    elif k == 2:
                        y += 1
                    else:
                        y -= 1
                    if check_even and step % 2:
                        continue
                    if not (x or y):
                        hits += 1
                        break
            return hits

        duration, hits = timed(simulate)
        if not even:
            count = hits
        assert hits == count
        rows.append({"method": "even" if even else "every", "seconds": duration})
    save("alternatives", rows)


if __name__ == "__main__":
    alternatives()
    save("matrix", [compare(n, h) for n in (3, 10, 20, 32) for h in (10, 100)])
