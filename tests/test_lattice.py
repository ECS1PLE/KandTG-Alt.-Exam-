import csv
import json
import subprocess
import sys
import tempfile
import unittest
from fractions import Fraction
from itertools import product
from pathlib import Path
from random import Random

from core.errors import GraphError
from methods.lattice import bits, experiment, prepare, wilson
from methods.solvers import solve
from storage.json_io import decode_document, export_document, load_document


def exact(d, h):
    hits = 0
    for moves in product(range(2 * d), repeat=h):
        point = [0] * d
        for direction in moves:
            point[direction // 2] += (-1) ** direction
            if not any(point):
                hits += 1
                break
    return Fraction(hits, (2 * d) ** h)


def rows(**data):
    return list(experiment(*prepare(data)))[-1]["rows"]


class LatticeTests(unittest.TestCase):
    def test_exact(self):
        for d, h, p in [
            (2, 0, 0),
            (3, 1, 0),
            (2, 2, Fraction(1, 4)),
            (3, 2, Fraction(1, 6)),
            (2, 4, Fraction(21, 64)),
        ]:
            self.assertEqual(exact(d, h), p)
            row = rows(dimension=d, horizon=h, trials=30000)[0]
            self.assertLessEqual(abs(row["probability"] - p), 6 * (float(p * (1 - p)) / 30000) ** 0.5)
            if not p:
                self.assertIsNone(row["mean_first_return_step"])

    def test_bins(self):
        for d in (2, 3):
            rng = Random(42)
            times = [bits(d, 101, rng) for _ in range(500)]
            self.assertTrue(all(not t or t % 2 == 0 for t in times))
            sample = rows(dimension=d, trials=500, horizons=[101, 2, 2, *range(102)])
            self.assertEqual(len(sample), 102)
            for h, row in enumerate(sample):
                self.assertEqual(row["returns"], sum(t is not None and t <= h for t in times))
                self.assertEqual(row["steps"], sum(min(t or h, h) for t in times))
                self.assertTrue(0 <= row["probability"] <= 1)
                if h % 2:
                    self.assertEqual(row["returns"], sample[h - 1]["returns"])

    def test_limits(self):
        for n in (1, 9, 10000):
            self.assertEqual(wilson(0, n)[0], 0)
            self.assertEqual(wilson(n, n)[1], 1)
            for r in (0, 1, n):
                a, b = wilson(r, n)
                self.assertTrue(0 <= a <= r / n <= b <= 1)
        for data in [
            {"horizons": []},
            {"horizons": [-1]},
            {"trials": False},
            {"dimension": 4},
            {"horizon": 1.5},
            {"engine": "missing"},
            {"dimensions": [2, 2]},
            {"trials": 0},
            {"range": {"min": 0, "max": 10, "count": 2}},
        ]:
            with self.assertRaises(GraphError):
                prepare(data)
        with self.assertRaises(GraphError):
            prepare({"horizon": 1000000, "trials": 1000000}, web=True)
        self.assertEqual(prepare({"range": {"min": 1, "max": 100, "count": 3}})[1], [1, 10, 100])
        self.assertEqual(len(prepare({"horizons": list(range(10000))})[1]), 10000)

    def test_cli(self):
        def cli(*args, code=0):
            p = subprocess.run(
                [sys.executable, "main.py", *args], capture_output=True, text=True, check=False
            )
            self.assertEqual(p.returncode, code, p.stderr)
            return p.stdout

        cli("--help")
        cli("polya", "--dimension", "1", code=2)
        cli("polya", "--trials", code=2)
        cli("--fast", code=2)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            args = ["polya-convergence", "--dimensions", "2", "3", "--horizons", "2", "4", "--json"]
            a = json.loads(cli(*args, "--output", path / "a.csv"))
            with (path / "a.csv").open() as f:
                self.assertEqual(
                    [int(x["returns"]) for x in csv.DictReader(f)], [r["returns"] for r in a]
                )
            b = json.loads(cli(*args, "--output", path / "b.json"))
            self.assertEqual(b, json.loads((path / "b.json").read_text()))
            self.assertEqual([r["returns"] for r in a], [r["returns"] for r in b])
            vals = []
            for flags in ([], ["--fast"]):
                cli(
                    "--load",
                    "examples/example1_line5.json",
                    "--method",
                    "finite_horizon",
                    "--T",
                    "21",
                    *flags,
                    "--output",
                    path / "out.json",
                )
                vals.append(load_document(path / "out.json")[1]["run"]["result"]["P"])
            self.assertAlmostEqual(*vals)

    def test_history(self):
        g, _ = load_document("examples/example1_line5.json")
        for method in ("relaxation", "finite_horizon", "monte_carlo", "exact", "polya"):
            run = solve(g, method)
            doc = {"schema_version": 1, "graph": g.to_dict(), "run": run}
            self.assertEqual(decode_document(export_document(doc))[1]["run"], run)
            for mode in ("summary", "none"):
                other = solve(g, method, history_mode=mode)
                expected = run["result"].copy()
                if method == "polya":
                    expected["trajectory"] = []
                self.assertEqual(expected, other["result"])
                if mode == "none":
                    self.assertFalse(other["history"])
                for e in other["history"]:
                    self.assertFalse(
                        {"probabilities", "red", "by_vertex", "outcomes_by_vertex", "route"} & e.keys()
                    )

    def test_sparse_choice(self):
        import numpy as np

        from methods.horizon import matrix_horizon, terminal_states
        from methods.probability import normalize_weights, reachability
        from research.bench import graph

        for size in (10, 32):
            g = graph(size)
            args = g, normalize_weights(g), terminal_states(g, reachability(g)), 10
            a = matrix_horizon(*args)
            b = matrix_horizon(*args, binary_only=True)
            np.testing.assert_allclose(list(a.values()), list(b.values()), rtol=0, atol=1e-12)

    def test_layout(self):
        from core.generators import grid
        from core.layout import layout

        cube = grid((2, 2, 2))
        snapshot = cube.to_dict()
        for mode in ("spring", "iso", "kamada", "planar"):
            self.assertEqual(layout(cube, mode), layout(cube, mode))
        self.assertEqual(snapshot, cube.to_dict())
        with self.assertRaises(GraphError):
            layout(grid((3, 3, 3)), "planar")
