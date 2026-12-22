from __future__ import annotations

from app.data_access.interfaces import PredictionRepository
from app.domain.models import Prediction, SensorReading
from ml.factory.prediction_creator import PredictionService as ModelPredictionService


class PredictionModule:
    """Application wrapper. It talks to PredictionService, never to a concrete model."""

    def __init__(self, model_service: ModelPredictionService, predictions: PredictionRepository) -> None:
        self._model_service = model_service
        self._predictions = predictions

    def forecast(self, reading: SensorReading, history: list[float]) -> Prediction:
        value = self._model_service.forecast(history)
        prediction = Prediction(
            reading_id=reading.reading_id,
            predicted_temp_c=value,
            horizon_minutes=15,
            model_name=self._model_service.model_name,
        )
        self._predictions.save(prediction)
        return prediction

    def latest(self) -> Prediction | None:
        return self._predictions.latest()
