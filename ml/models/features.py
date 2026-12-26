from __future__ import annotations

from typing import Sequence

import numpy as np

LAGS = 6
HORIZON_STEPS = 90  # readings every 10 seconds, so 15 minutes is 90 steps


def pad_history(temperatures: Sequence[float], lags: int = LAGS) -> list[float]:
    values = [float(value) for value in temperatures]
    if not values:
        return [24.0] * lags
    if len(values) >= lags:
        return values[-lags:]
    return [values[0]] * (lags - len(values)) + values


def feature_row(temperatures: Sequence[float]) -> np.ndarray:
    window = pad_history(temperatures)
    slope = window[-1] - window[0]
    mean = sum(window) / len(window)
    return np.array(window + [mean, slope, window[-1]], dtype=float)


def steady_history(temperatures: Sequence[float], tolerance: float = 0.3) -> bool:
    values = [float(value) for value in temperatures]
    if len(values) < 2:
        return True
    return max(values) - min(values) <= tolerance


def clamp_forecast(forecast: float, temperatures: Sequence[float]) -> float:
    values = [float(value) for value in temperatures]
    if not values:
        return 0.0
    last = values[-1]
    if steady_history(values):
        return round(max(-20.0, min(80.0, last)), 2)
    bounded = max(last - 4.0, min(last + 4.0, float(forecast)))
    bounded = max(-20.0, min(80.0, bounded))
    return round(bounded, 2)
