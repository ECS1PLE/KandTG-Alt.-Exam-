from dataclasses import dataclass
from math import fsum

from core.model import Graph

from .contracts import transition_inputs


def normalize_weights(graph: Graph, *, absorbing_goals=True):
    transitions = {}
    for vertex in graph.vertices:
        outgoing = transition_inputs(graph, vertex.id) if not absorbing_goals or vertex.role == 'ordinary' else ()
        scale = max((weight for _, weight in outgoing), default=1)
        total = fsum(weight / scale for _, weight in outgoing)
        transitions[vertex.id] = tuple((target, (weight / scale) / total) for target, weight in outgoing)
    return transitions


def sample_target(outgoing, threshold):
    cumulative = 0.0
    for target, probability in outgoing:
        cumulative += probability
        if threshold < cumulative:
            return target
    return outgoing[-1][0]


@dataclass
class Reachability:
    classes: dict[str, str]
    certain: dict[str, str]


def reachability(graph):
    reverse = {key: [] for key in graph.by_id}
    for edge in graph.edges:
        if graph.by_id[edge.source_id].role == 'ordinary':
            reverse[edge.target_id].append(edge.source_id)

    def ancestors(seeds):
        visited = set(seeds)
        stack = list(visited)
        while stack:
            for source in reverse[stack.pop()]:
                if source not in visited:
                    visited.add(source)
                    stack.append(source)
        return visited

    green = ancestors(v.id for v in graph.vertices if v.role == 'green')
    red = ancestors(v.id for v in graph.vertices if v.role == 'red')
    black = graph.by_id.keys() - green - red
    can_reach_black = ancestors(black)
    classes, certain = {}, {}
    for v in graph.vertices:
        key = v.id
        if key in black:
            classes[key] = 'black'
            certain[key] = 'D'
        elif key in green and key in red:
            classes[key] = 'fork'
        else:
            classes[key] = 'green_only' if key in green else 'red_only'
            if key not in can_reach_black:
                certain[key] = 'P' if key in green else 'Q'
    return Reachability(classes, certain)


OUTCOMES = ('P', 'Q', 'D')


@dataclass
class ProbabilitySystem:
    unknowns: tuple[str, ...]
    rows: list[dict[int, float]]
    outcomes_rhs: list[tuple]
    fixed: dict[str, tuple]
    transitions: dict[str, tuple]

    @property
    def boundary(self):
        return {key: values[0] for key, values in self.fixed.items()}

    @property
    def rhs(self):
        return [values[0] for values in self.outcomes_rhs]


def build_system(graph: Graph, analysis=None, transitions=None) -> ProbabilitySystem:
    analysis = analysis or reachability(graph)
    transitions = normalize_weights(graph) if transitions is None else transitions
    fixed = {key: tuple(float(outcome == k) for k in OUTCOMES)
             for key, outcome in analysis.certain.items()}
    for key, outgoing in transitions.items():
        if key not in fixed and all(t in analysis.certain for t, _ in outgoing):
            fixed[key] = tuple(fsum(p for t, p in outgoing if analysis.certain[t] == k) for k in OUTCOMES)
    unknowns = tuple(key for key in graph.by_id if key not in fixed)
    index = {key: i for i, key in enumerate(unknowns)}
    rows, rhs = [], []
    for key in unknowns:
        row = {index[key]: 1.0}
        outgoing = transitions[key]
        rhs.append(tuple(fsum(p * fixed[t][j] for t, p in outgoing if t in fixed) for j in range(len(OUTCOMES))))
        for target, probability in outgoing:
            if target in index:
                row[index[target]] = -probability
        rows.append(row)
    return ProbabilitySystem(unknowns, rows, rhs, fixed, transitions)


def sampler(transitions):
    from bisect import bisect_right
    from itertools import accumulate

    tables = {v: (tuple(t for t, _ in edges), tuple(accumulate(p for _, p in edges)))
              for v, edges in transitions.items() if len(edges) >= 12}

    def choose(vertex, threshold):
        if vertex in tables:
            targets, cumulative = tables[vertex]
            return targets[min(bisect_right(cumulative, threshold), len(targets)-1)]
        return sample_target(transitions[vertex], threshold)

    return choose
