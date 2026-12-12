from fractions import Fraction
from math import comb

from core.errors import require


def exact_returns(d, horizon):
    require(d in (2, 3) and 0 <= horizon <= 200, "RANGE", "Точный расчёт доступен до 200 шагов.")
    closed, first = [1], [0]
    result = [Fraction(0)]
    for n in range(1, horizon // 2 + 1):
        ways = (
            comb(2 * n, n) ** 2
            if d == 2
            else sum(
                comb(2 * n, 2 * k) * comb(2 * k, k) * comb(2 * (n - k), n - k) ** 2 for k in range(n + 1)
            )
        )
        closed.append(ways)
        first.append(ways - sum(first[k] * closed[n - k] for k in range(1, n)))
        result.append(result[-1] + Fraction(first[n], (2 * d) ** (2 * n)))
    return result
