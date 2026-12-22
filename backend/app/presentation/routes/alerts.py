from fastapi import APIRouter, Depends, Request

from app.presentation.middleware.auth import require_user

router = APIRouter()


@router.get("/alerts")
def list_alerts(request: Request, user: dict = Depends(require_user), limit: int = 50) -> dict:
    alerts = request.app.state.container.alerts.recent(limit)
    return {
        "alerts": [
            {
                "alert_id": item.alert_id,
                "reading_id": item.reading_id,
                "severity": item.severity,
                "message": item.message,
                "created_at": item.created_at.isoformat(),
            }
            for item in alerts
        ]
    }
