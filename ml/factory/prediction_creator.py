from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Sequence

from ml.models.linear_regression_predictor import LinearRegressionPredictor
from ml.models.random_forest_predictor import RandomForestPredictor
from ml.models.temperature_predictor import TemperaturePredictor


class PredictionService(ABC):
    """FACTORY METHOD creator. forecast() never names a concrete model."""

    def __init__(self) -> None:
        self._predictor = self.create_predictor()

    @abstractmethod
    def create_predictor(self) -> TemperaturePredictor:
        raise NotImplementedError

    @property
    def model_name(self) -> str:
        return self._predictor.name

    def forecast(self, temperatures: Sequence[float]) -> float:
        return self._predictor.predict_next_15_min(temperatures)


class LinearRegressionPredictionService(PredictionService):
    def create_predictor(self) -> TemperaturePredictor:
        return LinearRegressionPredictor()


class RandomForestPredictionService(PredictionService):
    def create_predictor(self) -> TemperaturePredictor:
        return RandomForestPredictor()


def creator_from_config(model_name: str) -> PredictionService:
    """The single configuration decision. Adding a model adds a creator class."""
    if model_name == "forest":
        return RandomForestPredictionService()
    return LinearRegressionPredictionService()
