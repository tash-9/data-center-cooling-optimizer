from __future__ import annotations

from typing import Sequence

import joblib

from ml.models.features import clamp_forecast, feature_row
from ml.models.temperature_predictor import TemperaturePredictor
from ml.training import FOREST_PATH, ensure_artifacts


class RandomForestPredictor(TemperaturePredictor):
    name = "forest"

    def __init__(self, model: object | None = None) -> None:
        if model is None:
            ensure_artifacts()
            self._model = joblib.load(FOREST_PATH)
        else:
            self._model = model

    def predict_next_15_min(self, temperatures: Sequence[float]) -> float:
        values = list(temperatures)
        if not values:
            return 0.0
        if len(values) == 1:
            return round(float(values[0]), 2)
        delta = float(self._model.predict([feature_row(values)])[0])
        return clamp_forecast(values[-1] + delta, values)
