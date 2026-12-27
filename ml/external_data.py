from __future__ import annotations

import csv
from datetime import datetime
from pathlib import Path

from ml.evaluate import compare_forecasts


def resample_danish_series(path: Path, column: str = "Temperature mod 1 ch 1", step_seconds: int = 10) -> list[float]:
    buckets: dict[int, list[float]] = {}
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        if column not in (reader.fieldnames or []):
            raise ValueError(f"{column} is not in {path.name}")
        for row in reader:
            stamp = datetime.strptime(row["Time [Date/Time]"], "%Y-%m-%d %H:%M:%S")
            raw = row[column].strip()
            if not raw:
                continue
            key = int(stamp.timestamp()) // step_seconds
            buckets.setdefault(key, []).append(float(raw))
    series = [sum(values) / len(values) for _, values in sorted(buckets.items())]
    if len(series) < 400:
        raise ValueError("Danish series is too short after 10-second resampling")
    return series


def evaluate_danish(path: Path) -> dict[str, object]:
    series = resample_danish_series(path)
    result = compare_forecasts(series)
    result["source"] = "danish_server_room"
    result["sample_seconds"] = 10
    result["note"] = "Evaluation on resampled Danish server-room temperatures."
    return result


if __name__ == "__main__":
    import json
    import sys

    print(json.dumps(evaluate_danish(Path(sys.argv[1])), indent=2))
