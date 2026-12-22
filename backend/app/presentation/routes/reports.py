from fastapi import APIRouter, Depends, Request

from app.presentation.middleware.auth import require_user

router = APIRouter()


@router.get("/reports")
def get_report(
    request: Request,
    user: dict = Depends(require_user),
    hours: int = 1,
    fmt: str = "json",
) -> dict:
    report = request.app.state.container.reporting.build_report(hours=hours, fmt=fmt)
    payload = {
        "title": report.title,
        "period_start": report.period_start.isoformat() if report.period_start else None,
        "period_end": report.period_end.isoformat() if report.period_end else None,
        "charts": report.charts,
        "summary": report.summary,
        "format": report.fmt,
        "generated_at": report.generated_at.isoformat(),
        "body": report.body,
    }
    if report.fmt == "text":
        payload["text"] = f"{report.title}\n{report.summary}"
    return payload
