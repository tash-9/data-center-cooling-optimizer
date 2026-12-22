from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request

from app.domain.models import SensorReading, Thresholds
from app.presentation.middleware.auth import require_admin, require_user
from app.presentation.schemas import ReadingIn, ThresholdIn

router = APIRouter()


def _reading_from_body(body: ReadingIn) -> SensorReading:
    return SensorReading(
        reading_id=body.reading_id,
        node_id=body.node_id,
        temperature_c=body.temperature_c,
        humidity_pct=body.humidity_pct,
        workload_pct=body.workload_pct,
        recorded_at=body.recorded_at or datetime.now(timezone.utc),
    )


@router.post("/readings")
def ingest_reading(body: ReadingIn, request: Request, user: dict = Depends(require_user)) -> dict:
    result = request.app.state.container.ingest.execute(_reading_from_body(body))
    return {
        "stored": result.stored,
        "duplicate": result.duplicate,
        "prediction": None
        if result.prediction is None
        else {
            "predicted_temp_c": result.prediction.predicted_temp_c,
            "model_name": result.prediction.model_name,
            "horizon_minutes": result.prediction.horizon_minutes,
        },
        "anomaly": None
        if result.anomaly is None
        else {"kind": result.anomaly.kind, "severity": result.anomaly.severity, "message": result.anomaly.message},
        "recommendation": None
        if result.recommendation is None
        else {"action": result.recommendation.action, "reason": result.recommendation.reason},
        "alert": None
        if result.alert is None
        else {"alert_id": result.alert.alert_id, "severity": result.alert.severity, "message": result.alert.message},
    }


@router.get("/readings")
def list_readings(request: Request, user: dict = Depends(require_user), limit: int = 50) -> dict:
    readings = request.app.state.container.monitoring.recent(limit)
    prediction = request.app.state.container.prediction.latest()
    recommendation = request.app.state.container.recommendation.latest()
    return {
        "count": request.app.state.container.monitoring.count(),
        "readings": [
            {
                "reading_id": item.reading_id,
                "node_id": item.node_id,
                "temperature_c": item.temperature_c,
                "humidity_pct": item.humidity_pct,
                "workload_pct": item.workload_pct,
                "recorded_at": item.recorded_at.isoformat(),
            }
            for item in readings
        ],
        "latest_prediction": None
        if prediction is None
        else {
            "predicted_temp_c": prediction.predicted_temp_c,
            "model_name": prediction.model_name,
            "horizon_minutes": prediction.horizon_minutes,
        },
        "latest_recommendation": None
        if recommendation is None
        else {"action": recommendation.action, "reason": recommendation.reason},
    }


@router.get("/thresholds")
def get_thresholds(request: Request, user: dict = Depends(require_user)) -> dict:
    limits = request.app.state.container.thresholds.get()
    return {
        "temp_warn_c": limits.temp_warn_c,
        "temp_crit_c": limits.temp_crit_c,
        "humidity_warn_pct": limits.humidity_warn_pct,
    }


@router.put("/thresholds")
def update_thresholds(
    body: ThresholdIn,
    request: Request,
    user: dict = Depends(require_user),
) -> dict:
    require_admin(user)
    limits = Thresholds(
        temp_warn_c=body.temp_warn_c,
        temp_crit_c=body.temp_crit_c,
        humidity_warn_pct=body.humidity_warn_pct,
    )
    request.app.state.container.thresholds.save(limits)
    return {
        "temp_warn_c": limits.temp_warn_c,
        "temp_crit_c": limits.temp_crit_c,
        "humidity_warn_pct": limits.humidity_warn_pct,
    }
