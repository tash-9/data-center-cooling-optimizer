from datetime import datetime, timedelta, timezone

import pytest

from app.application.alert.checker import AlertRuleChecker
from app.application.alert.formatter import AlertMessageWriter
from app.application.alert.service import AlertService
from app.application.reporting.builder import ReportBuilder
from app.data_access.memory import InMemoryAlertNotifier, InMemoryAlertRepository
from app.domain.models import Anomaly, SensorReading
from ml.factory.prediction_creator import (
    LinearRegressionPredictionService,
    RandomForestPredictionService,
    creator_from_config,
)
from ml.models.linear_regression_predictor import LinearRegressionPredictor
from ml.models.temperature_predictor import TemperaturePredictor


def test_factory_method_picks_model_from_config():
    linear = creator_from_config("linear")
    forest = creator_from_config("forest")
    assert isinstance(linear, LinearRegressionPredictionService)
    assert isinstance(forest, RandomForestPredictionService)
    history = [24.0, 24.2, 24.4, 24.5]
    assert isinstance(linear.forecast(history), float)
    assert linear.model_name == "linear"
    assert forest.model_name == "forest"


def test_linear_forecast_stays_near_latest_reading_after_a_spike():
    forecast = LinearRegressionPredictor().predict_next_15_min([24.2, 33.4])
    assert 29.4 <= forecast <= 37.4


def test_prediction_service_depends_on_interface_only():
    service = LinearRegressionPredictionService()
    assert isinstance(service._predictor, TemperaturePredictor)
    assert isinstance(service._predictor, LinearRegressionPredictor)


def test_report_builder_requires_period_and_summary():
    start = datetime.now(timezone.utc)
    with pytest.raises(ValueError):
        ReportBuilder().add_summary("ok").build()
    report = (
        ReportBuilder()
        .set_period(start, start + timedelta(hours=1))
        .add_chart("temperature")
        .add_summary("ok")
        .build()
    )
    assert report.charts == ["temperature"]


def test_alert_service_uses_srp_collaborators():
    repo = InMemoryAlertRepository()
    notifier = InMemoryAlertNotifier()
    service = AlertService(AlertRuleChecker(), AlertMessageWriter(), repo, notifier)
    reading = SensorReading("r1", "edge-1", 33.0, 40.0, 50.0, datetime.now(timezone.utc))
    anomaly = Anomaly("r1", "temperature_spike", "critical", "too hot")
    alert = service.handle(reading, anomaly)
    assert alert is not None
    assert repo.latest()[0].alert_id == alert.alert_id
    assert notifier.sent[0].alert_id == alert.alert_id
    assert service.handle(reading, None) is None
