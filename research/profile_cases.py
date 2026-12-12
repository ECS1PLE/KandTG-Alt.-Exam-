import json
import statistics
import time
import tracemalloc

from core.model import Edge, Graph, Vertex
from methods.lattice import experiment
from methods.solvers import solve
from research.bench import graph


def run():
    g = graph(10)
    star = Graph(
        vertices=(Vertex("s"), *(Vertex(str(i), role="green" if i % 2 else "red") for i in range(500))),
        edges=tuple(Edge("s", str(i), i + 1) for i in range(500)),
        start_id="s",
    )
    for name, fn in [
        (
            "mc",
            lambda: solve(star, "monte_carlo", {"samples": 50000, "max_steps": 1}, history_mode="none"),
        ),
        ("horizon", lambda: solve(g, "finite_horizon", {"T": 100}, history_mode="none")),
        ("relax", lambda: solve(g, "relaxation", {"max_iterations": 100}, history_mode="none")),
        ("full", lambda: solve(g, "finite_horizon", {"T": 100})),
        ("bits", lambda: list(experiment([3], [1000], 1000, 42, "bits"))[-1]["rows"][0]["steps"]),
    ]:
        fn()
        ts = []
        for i in range(3):
            t = time.perf_counter()
            fn()
            ts.append(time.perf_counter() - t)
        tracemalloc.start()
        v = fn()
        peak = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
        print(name, min(ts), statistics.median(ts), max(ts), peak, len(json.dumps(v)), flush=True)


if __name__ == "__main__":
    run()
