from pathlib import Path
import unittest

from core import Edge, Graph, Vertex
from methods.probability import reachability
from methods.solvers import solve
from storage.json_io import load_document


EXAMPLES = Path(__file__).resolve().parents[1] / 'examples'


class ReachabilityTests(unittest.TestCase):
    def setUp(self):
        ordinary = ('a', 'b', 'c', 'd', 'mixed', 'mixed-red', 'before', 'before-red')
        edges = [('a', 'g'), ('b', 'r'), ('c', 'g'), ('c', 'r'), ('r', 'g'),
                 ('mixed', 'g'), ('mixed', 'd'), ('mixed-red', 'r'), ('mixed-red', 'd'),
                 ('before', 'a'), ('before-red', 'b')]
        self.graph = Graph(vertices=tuple(Vertex(k) for k in ordinary) + (Vertex('g', role=1), Vertex('r', role=2)),
                           edges=tuple(Edge(*ends) for ends in edges), start_id='mixed')

    def test_reverse_search_stops_at_targets(self):
        analysis = reachability(self.graph)
        self.assertEqual({k: analysis.classes[k] for k in 'abcd'},
                         dict(a='green_only', b='red_only', c='fork', d='black'))
        self.assertEqual(analysis.classes['mixed'], 'green_only')
        self.assertEqual(analysis.classes['mixed-red'], 'red_only')
        self.assertNotIn('mixed', analysis.certain)
        self.assertNotIn('mixed-red', analysis.certain)
        self.assertEqual(analysis.certain['before'], 'P')
        self.assertEqual(analysis.certain['before-red'], 'Q')

    def test_example_five(self):
        graph, _ = load_document(EXAMPLES / 'example5_unreachable.json')
        classes = reachability(graph).classes
        self.assertTrue(all(classes[k] == 'black' for k in ('s', 'loop-a', 'loop-b', 'dead')))
        self.assertTrue(all(classes[k] == 'fork' for k in ('x', 'y')))

    def test_black_is_certain_even_at_step_zero(self):
        for method, params in [('exact', {}), ('relaxation', {}), ('finite_horizon', {'T': 0}),
                               ('monte_carlo', {'samples': 10, 'max_steps': 0})]:
            with self.subTest(method=method):
                result = solve(self.graph, method, params, 'd')['result']
                self.assertEqual((result['P'], result['Q'], result['D']), (0, 0, 1))
                self.assertEqual(result.get('timeout', 0), 0)

    def test_limit_does_not_skip_guaranteed_paths(self):
        for start in ('before', 'before-red'):
            for method, params in [('finite_horizon', {'T': 1}), ('monte_carlo', {'samples': 20, 'max_steps': 1})]:
                with self.subTest(start=start, method=method):
                    result = solve(self.graph, method, params, start)['result']
                    self.assertEqual((result['P'], result['Q'], result['D'], result['timeout']), (0, 0, 0, 1))

    def test_mixed_success_and_impossible_outcomes(self):
        for start, goal in [('mixed', 'P'), ('mixed-red', 'Q')]:
            for method, params in [('exact', {}), ('relaxation', {}), ('finite_horizon', {'T': 1}),
                                   ('monte_carlo', {'samples': 4000, 'max_steps': None}),
                                   ('monte_carlo', {'samples': 4000, 'max_steps': 1})]:
                with self.subTest(start=start, method=method, params=params):
                    result = solve(self.graph, method, params, start)['result']
                    tolerance = .025 if method == 'monte_carlo' else 1e-12
                    self.assertAlmostEqual(result[goal], .5, delta=tolerance)
                    self.assertAlmostEqual(result['D'], .5, delta=tolerance)
                    self.assertEqual(result.get('timeout', 0), 0)

    def test_matrix_power_matches_every_stepwise_outcome(self):
        for path in EXAMPLES.glob('*.json'):
            graph, _ = load_document(path)
            start = graph.start_id or graph.vertices[0].id
            for t in (0, 1, 2, 7, 32):
                with self.subTest(example=path.name, T=t):
                    expected = solve(graph, 'finite_horizon', {'T': t}, start)['result']['outcomes_by_vertex']
                    run = solve(graph, 'finite_horizon', {'T': t, 'fast': True}, start)
                    self.assertEqual(run['history'], [])
                    for vertex, outcomes in expected.items():
                        actual = run['result']['outcomes_by_vertex'][vertex]
                        self.assertAlmostEqual(sum(actual.values()), 1)
                        for key, value in outcomes.items():
                            self.assertAlmostEqual(actual[key], value)

    def test_large_horizon_without_step_history(self):
        result = solve(self.graph, 'finite_horizon', {'T': 10**12, 'fast': True})['result']
        self.assertEqual((result['P'], result['D'], result['timeout']), (.5, .5, 0))
