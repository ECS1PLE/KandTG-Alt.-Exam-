from bisect import bisect_left
from math import sqrt
from random import Random
from time import perf_counter

from core.errors import GraphError, require

from .renewal import exact_returns

LIMIT = {2: 1.0, 3: 0.340537329550999}


def horizons_between(low, high, count, scale):
    require(
        all(type(x) is int for x in (low, high, count))
        and 0 <= low <= high <= 10**15
        and 2 <= count <= 10000
        and (scale == "linear" or (scale == "log" and low > 0)),
        "INVALID_PARAMETER",
        "Нужны 0 ≤ min ≤ max, 2–10000 точек и min > 0 для log.",
        "range",
    )
    return [
        low,
        *(
            round(
                low + (high - low) * i / (count - 1)
                if scale == "linear"
                else low * (high / low) ** (i / (count - 1))
            )
            for i in range(1, count - 1)
        ),
        high,
    ]


def prepare(data, web=False):
    dims = data.get("dimensions", [data.get("dimension", 2)])
    hs = data.get("horizons", [data.get("horizon", 1000)])
    if "range" in data:
        r = data["range"]
        require(isinstance(r, dict), "INVALID_PARAMETER", "Нужен объект диапазона.")
        hs = horizons_between(r.get("min"), r.get("max"), r.get("count"), r.get("scale", "log"))
    n, seed, engine = data.get("trials", 1000), data.get("seed", 42), data.get("engine", "bits")
    require(
        isinstance(dims, list)
        and 1 <= len(dims) <= 2
        and all(type(d) is int and d in LIMIT for d in dims)
        and len(set(dims)) == len(dims),
        "INVALID_PARAMETER",
        "Выберите 2D, 3D или обе размерности.",
        "dimensions",
    )
    require(
        isinstance(hs, list) and 1 <= len(hs) <= 10000 and all(type(h) is int and h >= 0 for h in hs),
        "INVALID_PARAMETER",
        "Укажите от 1 до 10000 целых неотрицательных горизонтов.",
        "horizons",
    )
    require(
        type(n) is int and n > 0 and type(seed) is int and engine in ("bits", "reference", "numba"),
        "INVALID_PARAMETER",
        "Нужны целое N > 0, целый seed и движок bits, numba или reference.",
    )
    if web:
        require(
            max(hs) <= 1000000
            and n <= 1000000
            and len(hs) <= 500
            and n * max(hs) * len(dims) <= 300000000
            and abs(seed) < 2**53,
            "TOO_LARGE",
            "Лимиты веба: N и H до 10⁶, до 500 точек и 300 млн шагов, seed до 53 бит.",
        )
    return dims, sorted(set(hs)), n, seed, engine


def reference(d, horizon, rng):
    point = [0] * d
    for t in range(1, horizon + 1):
        direction = rng.randrange(2 * d)
        point[direction // 2] += 1 if direction % 2 == 0 else -1
        if not any(point):
            return t


def bits(d, horizon, rng):
    draw = rng.getrandbits
    x = y = z = 0
    for t in range(1, horizon + 1):
        if d == 2:
            k = draw(2)
        else:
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
            return t


def wilson(r, n):
    z = 1.959963984540054
    center = r + z * z / 2
    radius = z * sqrt(r * (1 - r / n) + z * z / 4)
    return (
        0.0 if not r else (center - radius) / (n + z * z),
        1.0 if r == n else (center + radius) / (n + z * z),
    )


def experiment(dims, hs, n, seed, engine):
    walk = bits if engine == "bits" else reference
    rows = []
    yield {"done": 0, "total": n * len(dims)}
    for j, d in enumerate(dims):
        rng = Random(seed)
        counts, sums = [0] * len(hs), [0] * len(hs)
        started = last = perf_counter()
        stride = max(1, min(1024, 200000 // max(1, hs[-1])))
        if engine == "numba":
            require(hs[-1] < 2**62, "INVALID_PARAMETER", "Слишком большой горизонт для Numba.")
            try:
                from .accelerated import batch
            except (ImportError, RuntimeError) as exc:
                raise GraphError(
                    "DEPENDENCY_MISSING", "Для ускорения установите numba или выберите bits."
                ) from exc
            stride = min(8192, max(1, 2000000 // max(1, hs[-1])))
            initial_seed = rng.getrandbits(32)
        for offset in range(0, n, stride):
            size = min(stride, n - offset)
            if engine == "numba":
                times = batch(d, hs[-1], size, (initial_seed + offset // stride) % 2**32)
            else:
                times = (walk(d, hs[-1], rng) for _ in range(size))
            for t in times:
                if t:
                    b = bisect_left(hs, t)
                    counts[b] += 1
                    sums[b] += int(t)
            if perf_counter() - last >= 0.15:
                yield {"done": j * n + offset + size, "total": n * len(dims)}
                last = perf_counter()
        elapsed = perf_counter() - started
        exact = exact_returns(d, max((h for h in hs if h <= 200), default=0))
        r = total = 0
        for h, count, subtotal in zip(hs, counts, sums):
            r += count
            total += subtotal
            p = r / n
            delta = abs(p - LIMIT[d])
            lo, hi = wilson(r, n)
            rows.append(
                {
                    "dimension": d,
                    "horizon": h,
                    "trials": n,
                    "returns": r,
                    "not_returned": n - r,
                    "probability": p,
                    "theoretical_limit": LIMIT[d],
                    "absolute_deviation": delta,
                    "relative_deviation": delta / LIMIT[d],
                    "standard_error": sqrt(p * (1 - p) / n),
                    "confidence_interval_lower": lo,
                    "confidence_interval_upper": hi,
                    "mean_first_return_step": total / r if r else None,
                    "steps": total + (n - r) * h,
                    "series_seconds": elapsed,
                    "seed": seed,
                    "engine": engine,
                    "batch_size": stride if engine == "numba" else 1,
                    "workers": 1,
                    "exact_probability": float(exact[h // 2]) if h <= 200 else None,
                    "sampling_error": abs(p - float(exact[h // 2])) if h <= 200 else None,
                    "horizon_bias": LIMIT[d] - float(exact[h // 2]) if h <= 200 else None,
                }
            )
    yield {"done": n * len(dims), "total": n * len(dims), "rows": rows}
