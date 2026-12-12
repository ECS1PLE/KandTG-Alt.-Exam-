import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from time import perf_counter


def run():
    data = []
    with tempfile.TemporaryDirectory() as folder:
        for phase in ("compile", "cache"):
            start = perf_counter()
            command = [
                sys.executable,
                "main.py",
                "polya",
                "--dimension",
                "2",
                "--trials",
                "1000",
                "--horizon",
                "1000",
                "--seed",
                "42",
                "--engine",
                "numba",
                "--json",
            ]
            row = json.loads(
                subprocess.check_output(command, env={**os.environ, "NUMBA_CACHE_DIR": folder})
            )[0]
            data.append(
                dict(
                    phase=phase,
                    seconds=perf_counter() - start,
                    series=row["series_seconds"],
                    steps=row["steps"],
                    returns=row["returns"],
                )
            )
    assert data[0]["steps"] == data[1]["steps"]
    (Path(__file__).parent / "defense" / "cache.json").write_text(json.dumps(data, indent=2))


if __name__ == "__main__":
    run()
