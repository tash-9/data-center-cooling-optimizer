from __future__ import annotations

from datetime import datetime

from app.domain.models import Report


class ReportBuilder:
    """BUILDER: assemble a report step by step. build() refuses an invalid report."""

    def __init__(self) -> None:
        self._title = "Data Center Cooling Report"
        self._period_start: datetime | None = None
        self._period_end: datetime | None = None
        self._charts: list[str] = []
        self._summary = ""
        self._fmt = "json"
        self._body: dict = {}

    def set_title(self, title: str) -> "ReportBuilder":
        self._title = title
        return self

    def set_period(self, start: datetime, end: datetime) -> "ReportBuilder":
        self._period_start = start
        self._period_end = end
        return self

    def add_chart(self, kind: str) -> "ReportBuilder":
        self._charts.append(kind)
        return self

    def add_summary(self, summary: str) -> "ReportBuilder":
        self._summary = summary
        return self

    def set_format(self, fmt: str) -> "ReportBuilder":
        if fmt not in {"json", "text"}:
            raise ValueError("format must be json or text")
        self._fmt = fmt
        return self

    def set_body(self, body: dict) -> "ReportBuilder":
        self._body = body
        return self

    def build(self) -> Report:
        if self._period_start is None or self._period_end is None:
            raise ValueError("report period is required")
        if self._period_end < self._period_start:
            raise ValueError("period_end must be after period_start")
        if not self._summary:
            raise ValueError("report summary is required")
        return Report(
            title=self._title,
            period_start=self._period_start,
            period_end=self._period_end,
            charts=list(self._charts),
            summary=self._summary,
            fmt=self._fmt,
            body=dict(self._body),
        )
