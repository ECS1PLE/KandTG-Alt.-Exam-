import warnings
from math import fsum
from random import Random

from core.errors import GraphError, require
from core.model import Graph, is_number

from .horizon import (
    green_probability,
    horizon_snapshot,
    matrix_horizon,
    steps,
    terminal_states,
)
from .polya import polya_events
from .probability import (
    OUTCOMES,
    build_system,
    normalize_weights,
    reachability,
    sample_target,
)

DEFAULTS = {
    'exact': {},
    'relaxation': {'tolerance': 1e-6, 'max_iterations': 10000},
    'monte_carlo': {'samples': 10000, 'seed': 42, 'max_steps': 1000, 'batch_size': 1000},
    'finite_horizon': {'T': 10, 'fast': False},
    'polya': {'samples': 1000, 'seed': 42, 'max_steps': 100, 'batch_size': 100},
}


def validate_parameters(method, parameters=None):
    require(type(method) is str and method in DEFAULTS, 'INVALID_METHOD',
            'Метод: ' + ', '.join(DEFAULTS) + '.', 'method')
    require(parameters is None or isinstance(parameters, dict), 'INVALID_PARAMETER',
            'Параметры должны быть объектом.', 'parameters')
    result = DEFAULTS[method].copy()
    for key, value in (parameters or {}).items():
        require(key in result, 'INVALID_PARAMETER', 'Неизвестный параметр метода.', str(key))
        if key == 'fast':
            valid = type(value) is bool
        elif method == 'monte_carlo' and key == 'max_steps' and value is None:
            valid = True
        elif key == 'tolerance':
            valid = is_number(value) and value > 0
        else:
            valid = type(value) is int and (key == 'seed' or value >= (0 if key in ('T', 'max_steps') else 1))
        require(valid, 'INVALID_PARAMETER', 'Проверьте тип и допустимый диапазон параметра.', key)
        result[key] = value
    return result


def exact_outcomes(system):
    values = system.fixed.copy()
    if system.unknowns:

        try:
            import numpy as np
            from scipy.sparse import csc_matrix
            from scipy.sparse.linalg import MatrixRankWarning, spsolve
        except ImportError as error:
            raise GraphError('DEPENDENCY_MISSING', 'Для решения системы установите зависимости: pip install -r requirements.txt') from error
        row_ids, columns, data = [], [], []
        for i, row in enumerate(system.rows):
            for j, value in row.items():
                row_ids.append(i)
                columns.append(j)
                data.append(value)
        matrix = csc_matrix((data, (row_ids, columns)), shape=(len(system.rows), len(system.rows)))
        try:
            with warnings.catch_warnings():
                warnings.simplefilter('error', MatrixRankWarning)
                solution = spsolve(matrix, np.asarray(system.outcomes_rhs))
            require(bool(np.all(np.isfinite(solution))), 'NUMERICAL_ERROR', 'Система численно неустойчива.')
            residual = np.max(abs(matrix @ solution - system.outcomes_rhs))
            require(residual < 1e-8 and bool(np.all((solution >= -1e-8) & (solution <= 1 + 1e-8))),
                    'NUMERICAL_ERROR', 'Не удалось получить устойчивое решение системы.')
        except (MatrixRankWarning, RuntimeError) as error:
            raise GraphError('NUMERICAL_ERROR', 'Не удалось решить систему для указанных весов.') from error
        values.update(zip(system.unknowns, map(tuple, np.clip(solution, 0, 1).tolist())))
    return {key: values[key] for key in system.transitions}


def exact_probabilities(graph, system=None):
    values = exact_outcomes(system or build_system(graph))
    return {key: values[key][0] for key in graph.by_id}


def horizon_steps(graph, transitions, horizon):
    terminal = terminal_states(graph, reachability(graph))
    for step, values in steps(graph, transitions, terminal, horizon):
        yield step, horizon_snapshot(values)['by_vertex']


def distribution(values):
    return dict(zip(OUTCOMES, values))


def infinite_result(values, start_id):
    return {**distribution(values[start_id]), 'probabilities': {k: v[0] for k, v in values.items()},
            'by_vertex': {k: distribution(v) for k, v in values.items()}}


def relaxation_events(graph, system, parameters, start_id, history_mode):
    reference = exact_outcomes(system)
    values = {key: system.fixed.get(key, (0.0, 0.0, 0.0)) for key in graph.by_id}
    iteration, delta = 0, 0.0
    while True:
        errors = [max(abs(v[j] - reference[key][j]) for key, v in values.items()) for j in range(len(OUTCOMES))]
        if history_mode != 'none':
            event = {'iteration': iteration, 'max_abs_error': errors[0], 'max_outcome_error': max(errors),
                         'max_delta': delta, 'tolerance': parameters['tolerance']}
            if history_mode == 'full':
                event['probabilities'] = {k: v[0] for k, v in values.items()}
                event['red'] = {k: v[1] for k, v in values.items()}
                event['other'] = {k: v[2] for k, v in values.items()}
                if not iteration:
                    event['order'] = list(system.unknowns)
            yield {'event': event}
        if max(errors) <= parameters['tolerance'] or iteration >= parameters['max_iterations']:
            break
        delta = 0.0
        for key in system.unknowns:
            value = tuple(fsum(p * values[t][j] for t, p in system.transitions[key]) for j in range(len(OUTCOMES)))
            delta = max(delta, abs(value[0] - values[key][0]))
            values[key] = value
        iteration += 1
    return {**infinite_result(values, start_id), 'reference': {k: v[0] for k, v in reference.items()},
            'converged': max(errors) <= parameters['tolerance'], 'iterations': iteration,
            'max_abs_error': errors[0], 'max_outcome_error': max(errors)}


def monte_carlo_events(graph, analysis, transitions, parameters, start_id, history_mode):
    limit = parameters['max_steps']
    terminal = analysis.certain if limit is None else terminal_states(graph, analysis)
    if start_id in terminal:
        reference = float(terminal[start_id] == 'P')
    elif limit is None:
        reference = exact_probabilities(graph, build_system(graph, analysis, transitions))[start_id]
    else:
        reference = green_probability(transitions, terminal, start_id, limit)
    random = Random(parameters['seed'])
    counts = dict.fromkeys((*OUTCOMES, 'timeout'), 0)
    route = [start_id]
    for trial in range(1, parameters['samples'] + 1):
        current, step = start_id, 0
        while current not in terminal and step != limit:
            current = sample_target(transitions[current], random.random())
            step += 1
            if history_mode == 'full' and trial == 1 and step <= 500:
                route.append(current)
        if trial == 1:
            first_steps = step
        counts[terminal.get(current, 'timeout')] += 1
        if trial % parameters['batch_size'] == 0 or trial == parameters['samples']:
            ratios = {key: count / trial for key, count in counts.items()}
            ratios['U'] = (counts['D'] + counts['timeout']) / trial
            event = {'trials': trial, **ratios, 'abs_error': abs(ratios['P'] - reference)}
            if history_mode != 'none':
                detail = {'counts': counts.copy()}
                if history_mode == 'full' and trial == min(parameters['batch_size'], parameters['samples']):
                    detail.update(route=route, truncated=first_steps > 500)
                yield {'event': {**event, **detail}}
    return {**event, 'outcome_counts': counts,
            'counts': {'P': counts['P'], 'Q': counts['Q'], 'U': counts['D'] + counts['timeout']},
            ('reference_P' if limit is None else 'finite_horizon_P'): reference}


def calculation_events(graph: Graph, method='exact', parameters=None, start_id=None, history_mode='full'):
    require(history_mode in ('none', 'summary', 'full'), 'INVALID_PARAMETER', 'История: none, summary, full.')
    parameters = validate_parameters(method, parameters)
    start_id = graph.start_id if start_id is None else start_id
    require(type(start_id) is str and start_id in graph.by_id, 'INVALID_START',
            'Для расчёта выберите существующую стартовую вершину.', 'start_id')
    if method == 'polya':
        result = yield from polya_events(graph, parameters, start_id, history_mode)
    else:
        result = yield from absorption_events(graph, method, parameters, start_id, history_mode)
    yield {'completed': {'method': method, 'start_id': start_id, 'parameters': parameters,
                         'graph_revision': graph.revision, 'result': result}}


def absorption_events(graph, method, parameters, start_id, history_mode):
    analysis = reachability(graph)
    transitions = normalize_weights(graph)
    if method in ('exact', 'relaxation'):
        system = build_system(graph, analysis, transitions)
        if method == 'exact':
            if history_mode == 'full':
                yield {'event': {'stage': 'system', 'unknowns': len(system.unknowns),
                             'probabilities': system.boundary}}
            result = infinite_result(exact_outcomes(system), start_id)
            if history_mode == 'full':
                yield {'event': {'stage': 'solution', 'by_vertex': result['by_vertex']}}
        else:
            result = yield from relaxation_events(graph, system, parameters, start_id, history_mode)
    elif method == 'monte_carlo':
        result = yield from monte_carlo_events(graph, analysis, transitions, parameters, start_id, history_mode)
    else:
        terminal = terminal_states(graph, analysis)
        if parameters['fast']:
            values = matrix_horizon(graph, transitions, terminal, parameters['T'])
        else:
            for step, values in steps(graph, transitions, terminal, parameters['T']):
                if history_mode == 'full':
                    yield {'event': {'step': step, **horizon_snapshot(values)}}
                elif history_mode == 'summary':
                    yield {'event': {'step': step, 'max_horizon_gap': max(v[3] for v in values.values()),
                                     **dict(zip((*OUTCOMES, 'timeout'), values[start_id]))}}
        p, q, d, timeout = values[start_id]
        result = {'P': p, 'Q': q, 'D': d, 'timeout': timeout, 'U': d + timeout, **horizon_snapshot(values)}
    return result


def solve(graph: Graph, method='exact', parameters=None, start_id=None, emit=None, cancel=None, history_mode='full'):
    history = []
    for message in calculation_events(graph, method, parameters, start_id, history_mode):
        if cancel and cancel():
            raise GraphError('CANCELLED', 'Расчёт отменён.')
        if 'completed' in message:
            return {**message['completed'], 'history': history}
        event = message['event']
        history.append(event)
        if emit:
            emit(event)


class NumericalSolver:

    def __init__(self, method):
        self.method = method

    def solve(self, graph_snapshot, parameters, emit, cancel):
        return solve(graph_snapshot, self.method, parameters, emit=emit, cancel=cancel)
