from __future__ import annotations

import json
import os
import socket
import sys
import time
import uuid
from pathlib import Path

from typing import Annotated

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from ml.evaluate import compare_forecasts  # noqa: E402
from ml.factory.prediction_creator import creator_from_config  # noqa: E402

app = FastAPI(title="Data Center Prediction Service")
SERVICES = {
    "linear": creator_from_config("linear"),
    "forest": creator_from_config("forest"),
}
DEFAULT_MODEL = os.getenv("PREDICTION_MODEL", "linear").lower()
MAX_TEMPERATURES = 120
COMPARISON = compare_forecasts()
INSTANCE = os.getenv("INSTANCE_ID") or socket.gethostname()
METRICS = {
    "requests_total": 0,
    "errors_total": 0,
    "predictions_total": 0,
    "rejected_total": 0,
    "prediction_duration_ms_sum": 0,
}


Temperature = Annotated[float, Field(ge=-20, le=80, allow_inf_nan=False)]


class PredictRequest(BaseModel):
    temperatures: list[Temperature] = Field(min_length=1, max_length=MAX_TEMPERATURES)
    model: str | None = None


def service_key() -> str:
    return os.getenv("SERVICE_KEY", "")


def log_event(event: dict[str, object]) -> None:
    print(json.dumps(event), flush=True)


def require_service_key(request: Request) -> None:
    expected = service_key()
    given = request.headers.get("x-service-key", "")
    if not expected or given != expected:
        METRICS["rejected_total"] += 1
        raise HTTPException(status_code=401, detail="invalid service key")


@app.middleware("http")
async def observe(request: Request, call_next):
    trace_id = request.headers.get("x-trace-id") or str(uuid.uuid4())
    started = time.perf_counter()
    METRICS["requests_total"] += 1
    try:
        response = await call_next(request)
    except Exception:
        METRICS["errors_total"] += 1
        log_event(
            {
                "level": "error",
                "service": "prediction",
                "instance": INSTANCE,
                "traceId": trace_id,
                "method": request.method,
                "path": request.url.path,
                "msg": "request failed",
            }
        )
        raise
    duration_ms = int((time.perf_counter() - started) * 1000)
    if response.status_code >= 400:
        METRICS["errors_total"] += 1
    response.headers["x-trace-id"] = trace_id
    log_event(
        {
            "level": "info",
            "service": "prediction",
            "instance": INSTANCE,
            "traceId": trace_id,
            "method": request.method,
            "path": request.url.path,
            "status": response.status_code,
            "durationMs": duration_ms,
        }
    )
    return response


@app.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "model": DEFAULT_MODEL,
        "instance": INSTANCE,
    }


@app.get("/metrics")
def metrics() -> dict[str, int | float | str]:
    return {"instance": INSTANCE, **METRICS}


@app.get("/compare")
def compare(request: Request) -> dict[str, object]:
    require_service_key(request)
    return COMPARISON


@app.post("/predict")
def predict(body: PredictRequest, request: Request) -> dict[str, float | str]:
    require_service_key(request)
    model = (body.model or DEFAULT_MODEL).lower()
    service = SERVICES.get(model)
    if service is None:
        raise HTTPException(status_code=422, detail="unknown model")
    started = time.perf_counter()
    try:
        value = service.forecast(body.temperatures)
    except Exception as error:  # noqa: BLE001 - HTTP boundary
        raise HTTPException(status_code=500, detail=str(error)) from error
    duration_ms = round((time.perf_counter() - started) * 1000, 2)
    METRICS["predictions_total"] += 1
    METRICS["prediction_duration_ms_sum"] += duration_ms
    return {
        "value": value,
        "model": service.model_name,
        "instance": INSTANCE,
        "duration_ms": duration_ms,
    }


def json_safe(value: object) -> object:
    if isinstance(value, float) and (value != value or value in (float("inf"), float("-inf"))):
        return str(value)
    if isinstance(value, dict):
        return {str(key): json_safe(item) for key, item in value.items()}
    if isinstance(value, list):
        return [json_safe(item) for item in value]
    if isinstance(value, tuple):
        return [json_safe(item) for item in value]
    return value


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"detail": json_safe(error.errors())})


@app.exception_handler(HTTPException)
async def http_error(request: Request, error: HTTPException) -> JSONResponse:
    return JSONResponse(status_code=error.status_code, content={"detail": error.detail})
