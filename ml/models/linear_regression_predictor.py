from __future__ import annotations

from typing import Sequence

from .temperature_predictor import TemperaturePredictor


class LinearRegressionPredictor(TemperaturePredictor):
    name = "linear"

    def predict_next_15_min(self, temperatures: Sequence[float]) -> float:
        values = list(temperatures)
        if not values:
            return 0.0
        if len(values) == 1:
            return round(values[0], 2)

        n = len(values)
        xs = list(range(n))
        mean_x = sum(xs) / n
        mean_y = sum(values) / n
        denom = sum((x - mean_x) ** 2 for x in xs) or 1.0
        slope = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, values)) / denom
        intercept = mean_y - slope * mean_x
        # Readings arrive every 10 seconds, so 15 minutes is 90 steps ahead.
        # A sudden spike must not explode the forecast: keep the 15-minute
        # change within 4C of the latest reading, then clamp to a physical band.
        forecast = intercept + slope * (n - 1 + 90)
        last = values[-1]
        forecast = max(last - 4.0, min(last + 4.0, forecast))
        forecast = max(0.0, min(80.0, forecast))
        return round(forecast, 2)
