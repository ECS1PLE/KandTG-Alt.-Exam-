"""Замер времени эксперимента Пойа без передачи данных по сети."""
import argparse
import csv
import sys
from time import perf_counter

from methods.lattice import experiment, prepare


def peak_mib():
    if sys.platform == "win32":
        import psutil
        return round(psutil.Process().memory_info().peak_wset / 1024**2, 1)
    import resource

    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(peak / (1024**2 if sys.platform == "darwin" else 1024), 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=["reference", "bits", "numba"], required=True)
    parser.add_argument("--trials", type=int, nargs="+", default=[1000, 10000, 100000, 1000000])
    parser.add_argument("--horizons", type=int, nargs="+", default=[10, 100])
    args = parser.parse_args()
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["engine", "phase", "dimension", "trials", "horizon", "seed", "seconds",
                     "peak_process_MiB", "returns", "steps", "progress_messages"])

    def run(d, n, h, phase):
        params = prepare(dict(dimension=d, horizon=h, trials=n, seed=42, engine=args.engine))
        start = perf_counter()
        for count, event in enumerate(experiment(*params), 1):
            pass
        elapsed = perf_counter() - start
        row = event["rows"][0]
        writer.writerow([args.engine, phase, d, n, h, 42, round(elapsed, 6), peak_mib(),
                         row["returns"], row["steps"], count])
        sys.stdout.flush()

    if args.engine == "numba":
        run(2, 1000, 100, "first")
    for h in args.horizons:
        for n in args.trials:
            for d in (2, 3):
                run(d, n, h, "series")


if __name__ == "__main__":
    main()
