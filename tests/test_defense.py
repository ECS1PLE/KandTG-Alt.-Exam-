import json
import unittest
from fractions import Fraction
from importlib.util import find_spec
from itertools import product
from random import Random
from threading import Event

from core.errors import GraphError
from core.model import Edge, Graph, Vertex
from methods.lattice import experiment
from methods.probability import build_system, normalize_weights, sample_target, sampler
from methods.renewal import exact_returns
from methods.solvers import calculation_events, solve
from research.bench import graph
from storage.json_io import decode_document, export_document
from webapp.streaming import monitored


class Returns(unittest.TestCase):
    def test_directions(self):
        from methods.lattice import bits

        for d in (2, 3):
            rng = Random(42)
            counts = [0] * (2 * d)

            class Record:
                def getrandbits(self, b):
                    k = rng.getrandbits(b)
                    if k < len(counts):
                        counts[k] += 1
                    return k

            record = Record()
            for _ in range(60000):
                self.assertIsNone(bits(d, 1, record))
            self.assertEqual(sum(counts), 60000)
            expected = 60000 / (2 * d)
            for x in counts:
                self.assertLess(abs(x - expected), 6 * (expected * (1 - 1 / (2 * d))) ** 0.5)

    def test_cli_demos(self):
        import subprocess
        import sys
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "run.json"
            subprocess.run(
                [
                    sys.executable,
                    "main.py",
                    "--load",
                    "examples/example1_line5.json",
                    "--method",
                    "monte_carlo",
                    "--samples",
                    "15",
                    "--demos",
                    "5",
                    "--output",
                    str(file),
                    "--svg",
                    str(file.with_suffix(".svg")),
                ],
                check=True,
                capture_output=True,
            )
            _, extra = decode_document(json.loads(file.read_text(encoding="utf-8")))
            self.assertEqual(len(extra["run"]["history"][0]["demos"]), 5)

    def test_exact(self):
        for d in (2, 3):
            values = exact_returns(d, 200)
            self.assertEqual(values[:2], [0, Fraction(1, 2 * d)])
            self.assertTrue(all(0 <= a <= b <= 1 for a, b in zip(values, values[1:])))
            for h in range(7):
                count = 0
                for path in product(range(2 * d), repeat=h):
                    point = [0] * d
                    for k in path:
                        point[k // 2] += 1 - 2 * (k % 2)
                        if not any(point):
                            count += 1
                            break
                self.assertEqual(Fraction(count, (2 * d) ** h), values[h // 2])
        self.assertEqual(exact_returns(2, 4)[2], Fraction(21, 64))

    def verify_engine(self, engine):
        for d in (2, 3):

            def sample(seed, d=d):
                return list(experiment([d], list(range(8)), 25000, seed, engine))[-1]["rows"]

            rows = sample(51)
            counts = [r["returns"] for r in rows]
            self.assertEqual(counts, sorted(counts))
            self.assertEqual(counts[::2], counts[1::2])
            self.assertEqual(counts, [r["returns"] for r in sample(51)])
            self.assertNotEqual(counts, [r["returns"] for r in sample(52)])
            for r in rows:
                p = r["exact_probability"]
                self.assertLessEqual(r["sampling_error"], 6 * (p * (1 - p) / 25000) ** 0.5)
                self.assertAlmostEqual(r["horizon_bias"] + p, r["theoretical_limit"])

    def test_python(self):
        for engine in ("bits", "reference"):
            self.verify_engine(engine)

    @unittest.skipUnless(find_spec("numba"), "Не установлен дополнительный движок")
    def test_numba(self):
        self.verify_engine("numba")


class History(unittest.TestCase):
    def setUp(self):
        self.g = graph(4)

    def test_cdf(self):
        for degree in (1, 11, 12, 100):
            row = tuple((str(i), 2 * (i + 1) / (degree * (degree + 1))) for i in range(degree))
            pick = sampler({"v": row})
            for t in (0, row[0][1], 0.5, 0.9999999999999999):
                self.assertEqual(pick("v", t), sample_target(row, t))

    def test_self_loop_validation(self):
        for extra, w in [((), 1), ((Edge("a", "b"),), 1), ((Edge("a", "b"),), 1e300)]:
            with self.assertRaises(GraphError) as error:
                Graph(vertices=(Vertex("a"), Vertex("b")), edges=(Edge("a", "a", w), *extra))
            self.assertEqual(error.exception.code, "SELF_LOOP")

    def test_packed(self):
        for method, params in [("finite_horizon", {"T": 11}), ("relaxation", {"max_iterations": 12})]:
            normal = solve(self.g, method, params)
            packed = list(calculation_events(self.g, method, params, packed=True))
            self.assertEqual(normal["result"], packed[-1]["completed"]["result"])
            self.assertEqual(len(normal["history"]), len(packed) - 1)
            for i in reversed(range(len(packed) - 1)):
                row = normal["history"][i]
                frame = packed[i]["event"]["frame"]
                if method == "finite_horizon":
                    expected = [
                        row["outcomes_by_vertex"][v][k]
                        for v in self.g.by_id
                        for k in ("P", "Q", "D", "timeout")
                    ]
                else:
                    expected = [
                        row[k][v] for v in self.g.by_id for k in ("probabilities", "red", "other")
                    ]
                self.assertEqual(frame, expected)

    def test_substeps(self):
        system = build_system(self.g)
        frames = solve(self.g, "relaxation", {"max_iterations": 5})["history"]
        order = frames[0]["order"]
        self.assertEqual(tuple(order), system.unknowns)
        for previous, current in zip(frames, frames[1:]):
            for k in ["probabilities", "red", "other"]:
                state = previous[k].copy()
                for i, v in enumerate(order):
                    state[v] = sum(w * state[t] for t, w in system.transitions[v])
                    for j, u in enumerate(order):
                        self.assertAlmostEqual(state[u], (current if j <= i else previous)[k][u])

    def test_demos_and_roundtrip(self):
        params = dict(demos=10, samples=60, seed=65, batch_size=3, max_steps=100)
        run = solve(self.g, "monte_carlo", params)
        demos = [d for event in run["history"] for d in event.get("demos", [])]
        self.assertEqual(len(demos), 10)
        rng = Random(65)
        tr = normalize_weights(self.g)
        for demo in demos:
            self.assertEqual(len(demo["draws"]), demo["steps"])
            for v, w, r in zip(demo["route"], demo["route"][1:], demo["draws"]):
                self.assertEqual(r, rng.random())
                self.assertEqual(sample_target(tr[v], r), w)
        for mode in ("summary", "none"):
            other = solve(self.g, "monte_carlo", params, history_mode=mode)
            self.assertEqual(other["result"], run["result"])
            self.assertFalse(any("demos" in s or "route" in s for s in other["history"]))
        doc = {"schema_version": 1, "graph": self.g.to_dict(), "run": run}
        file = json.loads(json.dumps(export_document(doc)))
        restored, extra = decode_document(file)
        self.assertEqual(restored, self.g)
        self.assertEqual(extra["run"], run)

    def test_demo_limit(self):
        g = Graph(
            vertices=(Vertex("a"), Vertex("b"), Vertex("c", role="green")),
            edges=(Edge("a", "b"), Edge("b", "a"), Edge("b", "c", 1e-14)),
            start_id="a",
        )
        demo = solve(g, "monte_carlo", dict(samples=1, max_steps=650))["history"][0]["demos"][0]
        self.assertEqual((len(demo["route"]), demo["steps"], demo["outcome"]), (501, 650, "timeout"))

    def test_matrix_selection(self):
        for side, h, mode in [(3, 0, "initial"), (3, 121, "binary"), (10, 10, "repeat")]:
            g = graph(side)
            r = solve(g, "finite_horizon", dict(T=h, fast=True))
            self.assertEqual(r["history"], [])
            self.assertEqual(r["result"]["matrix"]["algorithm"], mode)
            baseline = solve(g, "finite_horizon", dict(T=h), history_mode="none")["result"]
            for v, row in r["result"]["outcomes_by_vertex"].items():
                self.assertAlmostEqual(sum(row.values()), 1)
                for k, x in row.items():
                    self.assertTrue(-1e-12 <= x <= 1 + 1e-12)
                    self.assertAlmostEqual(x, baseline["outcomes_by_vertex"][v][k])

    def test_disconnect(self):
        for method, p in [
            ("monte_carlo", dict(samples=10**8)),
            ("polya", dict(samples=10**8)),
            ("finite_horizon", dict(T=10**7)),
            ("relaxation", dict(max_iterations=10**7, tolerance=1e-18)),
        ]:
            stopped = Event()

            def worker(check, method=method, p=p, stopped=stopped):
                try:
                    yield from calculation_events(self.g, method, p, check=check)
                finally:
                    stopped.set()

            stream = monitored(worker)
            next(stream)
            stream.close()
            self.assertTrue(stopped.wait(1))

    def test_cancel_none(self):
        with self.assertRaises(GraphError) as error:
            solve(self.g, "polya", {"samples": 10000}, cancel=lambda: True, history_mode="none")
        self.assertEqual(error.exception.code, "CANCELLED")
