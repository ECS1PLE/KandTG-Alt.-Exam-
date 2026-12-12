from math import fsum

from core.errors import GraphError
from .probability import OUTCOMES

HORIZON_OUTCOMES = (*OUTCOMES, 'timeout')


def terminal_states(graph, analysis):
    terminal = {}
    for v in graph.vertices:
        if v.role != 'ordinary' or analysis.classes[v.id] == 'black':
            terminal[v.id] = analysis.certain[v.id]
    return terminal


def initial_values(graph, terminal):
    return {key: tuple(float(terminal.get(key, 'timeout') == outcome) for outcome in HORIZON_OUTCOMES)
            for key in graph.by_id}


def steps(graph, transitions, terminal, horizon):
    values = initial_values(graph, terminal)
    yield 0, values
    for step in range(1, horizon + 1):
        values = {key: values[key] if key in terminal else
                  tuple(fsum(w * values[t][j] for t, w in outgoing) for j in range(4))
                  for key, outgoing in transitions.items()}
        yield step, values


def green_probability(transitions, terminal, start_id, horizon):
    values = {key: float(terminal.get(key) == 'P') for key in transitions}
    for _ in range(horizon):
        updated = {key: values[key] if key in terminal else fsum(w * values[t] for t, w in outgoing)
                   for key, outgoing in transitions.items()}
        if updated == values:
            break
        values = updated
    return values[start_id]


def matrix_horizon(graph, transitions, terminal, horizon, *, binary_only=False):
    values = initial_values(graph, terminal)
    if horizon == 0:
        return values
    try:
        import numpy as np
        from scipy.sparse import csr_matrix
    except ImportError as error:
        raise GraphError('DEPENDENCY_MISSING', 'Для быстрого горизонта установите зависимости проекта.') from error

    index = {key: i for i, key in enumerate(values)}
    columns, weights, offsets = [], [], [0]
    for key in index:
        outgoing = ((key, 1.0),) if key in terminal else transitions[key]
        for target, weight in outgoing:
            columns.append(index[target])
            weights.append(weight)
        offsets.append(len(columns))
    n = len(index)
    power = csr_matrix((weights, columns, offsets), shape=(n, n))
    result = np.array(list(values.values()))
    if not binary_only and ((n > 1000 and horizon <= 10000) or (n >= 64 and horizon <= 100)):
        for _ in range(horizon):
            result = power @ result
        horizon = 0
    while horizon:
        if horizon & 1:
            result = power @ result
        horizon >>= 1
        if horizon:
            if n > 2000:
                degrees = np.diff(power.indptr).astype(np.int64)
                products = degrees[power.indices].sum()
                if products > 50000000:
                    raise GraphError('MATRIX_TOO_LARGE', 'Степень матрицы слишком плотная. Уменьшите T или отключите быстрый режим.')
            power = power @ power
    return {key: tuple(map(float, result[i])) for key, i in index.items()}


def horizon_snapshot(values):
    return {'by_vertex': {k: {'P': p, 'Q': q, 'U': d + timeout} for k, (p, q, d, timeout) in values.items()},
            'outcomes_by_vertex': {k: dict(zip(HORIZON_OUTCOMES, row)) for k, row in values.items()},
            'max_horizon_gap': max(row[3] for row in values.values())}
