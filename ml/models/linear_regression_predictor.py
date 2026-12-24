from __future__ import annotations

from typing import Sequence

import joblib

from ml.models.features import clamp_forecast, feature_row
from ml.models.temperature_predictor import TemperaturePredictor
from ml.training import LINEAR_PATH, ensure_artifacts


class LinearRegressionPredictor(TemperaturePredictor):
    name = "linear"

    def __init__(self) -> None:
        ensure_artifacts()
        self._model = joblib.load(LINEAR_PATH)

    def predict_next_15_min(self, temperatures: Sequence[float]) -> float:
        values = list(temperatures)
        if not values:
            return 0.0
        if len(values) == 1:
            return round(float(values[0]), 2)
        forecast = float(self._model.predict([feature_row(values)])[0])
        return clamp_forecast(forecast, values)
