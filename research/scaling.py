import json

from methods.solvers import calculation_events

from .alternatives import compare
from .bench import graph
from .defense_run import OUT, measure


def run():
    data = {
        "matrix": [compare(side, h) for side, h in [(5, 10), (10, 100), (10, 1000), (20, 100)]],
        "grids": [],
        "history": [],
    }
    for size in (10, 25, 50, 100):
        g = graph(size)
        for fast in (False, True):

            def calculate(g=g, fast=fast):
                return list(
                    calculation_events(g, "finite_horizon", {"T": 10, "fast": fast}, history_mode="none")
                )[-1]["completed"]["result"]

            result, stats = measure(calculate, 3)
            data["grids"].append(dict(side=size, edges=len(g.edges), fast=fast, P=result["P"], **stats))
    g = graph(10)
    for mode, packed in (("none", False), ("summary", False), ("full", False), ("full", True)):

        def encode(mode=mode, packed=packed):
            return sum(
                len(json.dumps(m).encode())
                for m in calculation_events(
                    g, "finite_horizon", {"T": 100}, history_mode=mode, packed=packed
                )
            )

        length, stats = measure(encode, 3)
        data["history"].append(dict(mode=mode, packed=packed, bytes=length, **stats))
    (OUT / "scaling.json").write_text(json.dumps(data, indent=2))


if __name__ == "__main__":
    run()
