import csv
import json
import sys
from pathlib import Path

from methods.lattice import experiment, prepare


def register(parser):
    commands = parser.add_subparsers(dest="command")
    for name in ("polya", "polya-convergence"):
        sub = commands.add_parser(name, help="Эксперимент Пойа на бесконечной решётке")
        group = sub.add_mutually_exclusive_group()
        group.add_argument("--dimension", type=int, default=2)
        group.add_argument("--dimensions", nargs="+", type=int)
        sub.add_argument("--trials", type=int, default=1000)
        sub.add_argument("--seed", type=int, default=42)
        sub.add_argument("--engine", choices=("bits", "reference", "numba"), default="bits")
        sub.add_argument("--json", action="store_true")
        sub.add_argument("--output", type=Path)
        sub.add_argument("--no-progress", action="store_true")
        if name == "polya":
            sub.add_argument("--horizon", type=int, default=1000)
        else:
            sub.add_argument("--horizons", type=int, nargs="+")
            sub.add_argument("--min", type=int)
            sub.add_argument("--max", type=int)
            sub.add_argument("--count", type=int, default=10)
            sub.add_argument("--scale", choices=("linear", "log"), default="log")


def run(args, parser):
    data = {k: v for k, v in vars(args).items() if v is not None}
    if args.command == "polya-convergence":
        if args.min is not None or args.max is not None:
            if args.horizons:
                parser.error("Выберите диапазон или список горизонтов.")
            data["range"] = {k: data.get(k) for k in ("min", "max", "count", "scale")}
        elif not args.horizons:
            data["horizons"] = [10, 20, 50, 100, 200, 500, 1000]
    if args.output and args.output.suffix.lower() not in (".csv", ".json"):
        parser.error("Расширение файла должно быть .csv или .json")
    for event in experiment(*prepare(data)):
        if not args.no_progress and not args.json:
            print(f"{event['done']} / {event['total']}", file=sys.stderr)
    rows = event["rows"]
    if args.output:
        with args.output.open("w", encoding="utf-8", newline="") as stream:
            if args.output.suffix.lower() == ".csv":
                writer = csv.DictWriter(stream, fieldnames=rows[0])
                writer.writeheader()
                writer.writerows(rows)
            else:
                json.dump(rows, stream, indent=2)
    if args.json:
        print(json.dumps(rows))
    else:
        for row in rows:
            print(
                (
                    "{dimension}D  H={horizon}  N={trials}  seed={seed}  {engine}  R={returns}  "
                    "P={probability:.6f}  95% [{confidence_interval_lower:.6f}, "
                    "{confidence_interval_upper:.6f}]  |P−P∞|={absolute_deviation:.6f}  "
                    "шагов={steps}  серия={series_seconds:.4f} с"
                ).format(**row) + (
                    "  P(H) точно={exact_probability:.8f}  |ошибка MC|={sampling_error:.8f}  отсечение={horizon_bias:.8f}".format(**row)
                    if row["exact_probability"] is not None else ""
                )
            )
