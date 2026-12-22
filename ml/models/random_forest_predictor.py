from __future__ import annotations

from typing import Sequence

from .linear_regression_predictor import LinearRegressionPredictor
from .temperature_predictor import TemperaturePredictor


class RandomForestPredictor(TemperaturePredictor):
    """Week 1-3 stand-in forest: average of linear fits on sliding windows.

    The public interface stays TemperaturePredictor, so a later sklearn model can
    replace this class without changing PredictionService.
    """

    name = "forest"

    def predict_next_15_min(self, temperatures: Sequence[float]) -> float:
        values = list(temperatures)
        if len(values) < 3:
            return LinearRegressionPredictor().predict_next_15_min(values)

        windows = [values[i:] for i in range(0, min(3, len(values) - 1))]
        forecasts = [LinearRegressionPredictor().predict_next_15_min(window) for window in windows]
        return round(sum(forecasts) / len(forecasts), 2)
