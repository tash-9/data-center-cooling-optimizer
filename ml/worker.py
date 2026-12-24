from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.factory.prediction_creator import creator_from_config  # noqa: E402


def main() -> None:
    services = {
        "linear": creator_from_config("linear"),
        "forest": creator_from_config("forest"),
    }
    sys.stdout.write(json.dumps({"ready": True}) + "\n")
    sys.stdout.flush()
    for line in sys.stdin:
        raw = line.strip()
        if not raw:
            continue
        try:
            request = json.loads(raw)
            model = str(request.get("model", "linear")).lower()
            temperatures = [float(value) for value in request.get("temperatures", [])]
            service = services.get(model, services["linear"])
            value = service.forecast(temperatures)
            reply = {"value": value, "model": service.model_name}
        except Exception as error:  # noqa: BLE001 - worker must stay alive for the backend
            reply = {"error": str(error)}
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
