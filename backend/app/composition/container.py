from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import VERSION
from app.application.alert.checker import AlertRuleChecker
from app.application.alert.formatter import AlertMessageWriter
from app.application.alert.service import AlertService
from app.application.anomaly_detection.service import AnomalyDetectionService
from app.application.ingest import ProcessReadingUseCase
from app.application.monitoring.service import MonitoringService
from app.application.prediction.service import PredictionModule
from app.application.recommendation.service import RecommendationService
from app.application.reporting.service import ReportingService
from app.core.config import AppConfig, load_config
from app.core.security import hash_password
from app.data_access.interfaces import (
    AlertRepository,
    AnomalyRepository,
    PredictionRepository,
    ReadingRepository,
    RecommendationRepository,
    ThresholdRepository,
    UserRepository,
)
from app.data_access.memory import (
    InMemoryAlertNotifier,
    InMemoryAlertRepository,
    InMemoryAnomalyRepository,
    InMemoryPredictionRepository,
    InMemoryReadingRepository,
    InMemoryRecommendationRepository,
    InMemoryThresholdRepository,
    InMemoryUserRepository,
)
from app.domain.models import Thresholds, User
from app.presentation.mqtt_subscriber import MqttSubscriber
from app.presentation.routes import alerts as alerts_routes
from app.presentation.routes import auth as auth_routes
from app.presentation.routes import health as health_routes
from app.presentation.routes import monitoring as monitoring_routes
from app.presentation.routes import reports as reports_routes

PROJECT_ROOT = Path(__file__).resolve().parents[3]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ml.factory.prediction_creator import creator_from_config  # noqa: E402


@dataclass
class Container:
    config: AppConfig
    app: FastAPI
    users: UserRepository
    thresholds: ThresholdRepository
    monitoring: MonitoringService
    prediction: PredictionModule
    recommendation: RecommendationService
    alerts: AlertService
    reporting: ReportingService
    ingest: ProcessReadingUseCase
    mqtt: MqttSubscriber | None


def _seed_users(users: UserRepository) -> None:
    if users.find("admin") is None:
        users.save(User("admin", hash_password("admin123"), "admin"))
    if users.find("operator") is None:
        users.save(User("operator", hash_password("operator123"), "operator"))


def build_container(env: dict[str, str] | None = None) -> Container:
    config = load_config(env)

    if config.storage == "memory":
        readings: ReadingRepository = InMemoryReadingRepository()
        predictions: PredictionRepository = InMemoryPredictionRepository()
        anomalies: AnomalyRepository = InMemoryAnomalyRepository()
        recommendations: RecommendationRepository = InMemoryRecommendationRepository()
        alerts_repo: AlertRepository = InMemoryAlertRepository()
        thresholds: ThresholdRepository = InMemoryThresholdRepository(
            Thresholds(config.temp_warn_c, config.temp_crit_c)
        )
        users: UserRepository = InMemoryUserRepository()
    else:
        from app.data_access.sqlite_repos import (
            SqliteAlertRepository,
            SqliteAnomalyRepository,
            SqlitePredictionRepository,
            SqliteReadingRepository,
            SqliteRecommendationRepository,
            SqliteThresholdRepository,
            SqliteUserRepository,
        )
        from app.database.connection import SqliteDatabase

        db = SqliteDatabase(config.sqlite_path)
        readings = SqliteReadingRepository(db)
        predictions = SqlitePredictionRepository(db)
        anomalies = SqliteAnomalyRepository(db)
        recommendations = SqliteRecommendationRepository(db)
        alerts_repo = SqliteAlertRepository(db)
        thresholds = SqliteThresholdRepository(db, Thresholds(config.temp_warn_c, config.temp_crit_c))
        users = SqliteUserRepository(db)

    _seed_users(users)

    monitoring = MonitoringService(readings)
    model_service = creator_from_config(config.prediction_model)
    prediction = PredictionModule(model_service, predictions)
    anomaly = AnomalyDetectionService(anomalies, thresholds)
    recommendation = RecommendationService(recommendations, thresholds)
    notifier = InMemoryAlertNotifier()
    alert_service = AlertService(
        AlertRuleChecker(),
        AlertMessageWriter(),
        alerts_repo,
        notifier,
    )
    reporting = ReportingService(monitoring, prediction, recommendation, alert_service)
    ingest = ProcessReadingUseCase(monitoring, prediction, anomaly, recommendation, alert_service)

    app = FastAPI(title="Data Center Cooling API", version=VERSION)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(health_routes.router)
    app.include_router(auth_routes.router)
    app.include_router(monitoring_routes.router)
    app.include_router(alerts_routes.router)
    app.include_router(reports_routes.router)

    mqtt = None
    if config.mqtt_enabled:
        mqtt = MqttSubscriber(ingest, config.mqtt_host, config.mqtt_port, config.mqtt_topic)

        @app.on_event("startup")
        def _start_mqtt() -> None:
            mqtt.start()

        @app.on_event("shutdown")
        def _stop_mqtt() -> None:
            mqtt.stop()

    container = Container(
        config=config,
        app=app,
        users=users,
        thresholds=thresholds,
        monitoring=monitoring,
        prediction=prediction,
        recommendation=recommendation,
        alerts=alert_service,
        reporting=reporting,
        ingest=ingest,
        mqtt=mqtt,
    )
    app.state.container = container
    return container
