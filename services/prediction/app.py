from __future__ import annotations

import os
import sys
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.factory.prediction_creator import creator_from_config  # noqa: E402

app = FastAPI(title="Data Center Prediction Service")
SERVICES = {
    "linear": creator_from_config("linear"),
    "forest": creator_from_config("forest"),
}
DEFAULT_MODEL = os.getenv("PREDICTION_MODEL", "linear").lower()


MAX_TEMPERATURES = 120


class PredictRequest(BaseModel):
    temperatures: list[float] = Field(default_factory=list, max_length=MAX_TEMPERATURES)
    model: str | None = None


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "model": DEFAULT_MODEL,
        "instance": os.getenv("INSTANCE_ID", "prediction-1"),
    }


@app.post("/predict")
def predict(body: PredictRequest) -> dict[str, float | str]:
    model = (body.model or DEFAULT_MODEL).lower()
    service = SERVICES.get(model, SERVICES["linear"])
    try:
        value = service.forecast(body.temperatures)
    except Exception as error:  # noqa: BLE001 - HTTP boundary
        raise HTTPException(status_code=500, detail=str(error)) from error
    return {"value": value, "model": service.model_name}
