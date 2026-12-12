import numpy as np
from numba import njit


@njit(nogil=True, cache=True)
def batch(d, horizon, size, seed):
    np.random.seed(seed)
    times = np.zeros(size, dtype=np.int64)
    for i in range(size):
        x = y = z = 0
        for t in range(1, horizon + 1):
            k = np.random.randint(0, 2 * d)
            x += (k == 0) - (k == 1)
            y += (k == 2) - (k == 3)
            z += (k == 4) - (k == 5)
            if x == 0 and y == 0 and z == 0:
                times[i] = t
                break
    return times
