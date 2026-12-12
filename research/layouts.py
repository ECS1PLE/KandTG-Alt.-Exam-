from itertools import combinations
from math import dist
from statistics import mean
from time import perf_counter

from core.errors import GraphError
from core.generators import grid
from core.layout import layout

from .bench import save


def position(g, mode):
    if mode == "layers":
        n = round(len(g.vertices) ** (1 / 3))
        return {v.id: (x + n * z, -y) for v in g.vertices for x, y, z in [v.coordinates]}
    return layout(g, mode)


def cross(a, b, c):
    v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    return 0 if abs(v) < 1e-7 else v


def measure(g, mode):
    t = perf_counter()
    pos = position(g, mode)
    elapsed = perf_counter() - t
    stable = pos == position(g, mode)
    x, y = zip(*pos.values())
    scale = min(570 / (max(x) - min(x)), 220 / (max(y) - min(y)))
    p = {k: (a * scale, b * scale) for k, (a, b) in pos.items()}
    edges = [(p[e.source_id], p[e.target_id]) for e in g.edges if e.source_id < e.target_id]
    lengths = [dist(a, b) for a, b in edges]
    crossings = overlaps = through = 0
    for (a, b), (c, d) in combinations(edges, 2):
        u, v, w, r = cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)
        if u * v < 0 and w * r < 0:
            crossings += 1
        if not (u or v or w or r):
            i = int(abs(a[0] - b[0]) < abs(a[1] - b[1]))
            l, h = sorted((a[i], b[i]))
            m, n = sorted((c[i], d[i]))
            overlaps += min(h, n) - max(l, m) > 1e-7
    for a, b in edges:
        through += sum(
            c != a and c != b and not cross(a, b, c) and abs(dist(a, c) + dist(c, b) - dist(a, b)) < 1e-7
            for c in p.values()
        )
    return {
        "crossings": crossings,
        "overlaps": overlaps,
        "through": through,
        "close_pairs": sum(dist(a, b) < 28 for a, b in combinations(p.values(), 2)),
        "mean_length": mean(lengths),
        "maximum": max(lengths),
        "seconds": elapsed,
        "stable": stable,
    }


if __name__ == "__main__":
    rows = []
    for n in range(2, 6):
        g = grid([n] * 3)
        for mode in ("layers", "iso", "spring", "kamada", "planar"):
            try:
                rows.append(dict(n=n, mode=mode, **measure(g, mode)))
            except GraphError as e:
                if e.code != "NON_PLANAR":
                    raise
                rows.append({"n": n, "mode": "nonplanar"})
    save("layouts", rows)
