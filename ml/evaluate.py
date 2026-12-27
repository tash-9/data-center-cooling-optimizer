from __future__ import annotations

from typing import Sequence

import numpy as np

from ml.models.features import HORIZON_STEPS, LAGS
from ml.models.linear_regression_predictor import LinearRegressionPredictor
from ml.models.random_forest_predictor import RandomForestPredictor
from ml.training import fit_models


def held_out_series(seed: int = 42, steps: int = 1800) -> list[float]:
    rng = np.random.default_rng(seed)
    series: list[float] = []
    temperature = 24.0
    for step in range(steps):
        workload = 50.0 + 12.0 * np.sin(step / 35.0)
        drift = 0.015 * ((workload - 50.0) / 12.0)
        temperature = temperature + drift + float(rng.normal(0.0, 0.04))
        if step % 400 == 250:
            temperature += 6.5
        if step % 400 == 270:
            temperature -= 5.0
        temperature = min(max(temperature, 20.0), 36.0)
        series.append(round(float(temperature), 4))
    return series


def time_split(series: Sequence[float], train_fraction: float = 0.7) -> tuple[list[float], list[float]]:
    values = [float(value) for value in series]
    cut = int(len(values) * train_fraction)
    if cut <= LAGS + HORIZON_STEPS or len(values) - cut <= LAGS + HORIZON_STEPS:
        raise ValueError("series is too short for a time split")
    return values[:cut], values[cut:]


def _scores(errors: Sequence[float]) -> dict[str, float | int]:
    values = np.array(list(errors), dtype=float)
    return {
        "mae": round(float(np.mean(np.abs(values))), 4),
        "rmse": round(float(np.sqrt(np.mean(values**2))), 4),
        "samples": int(values.size),
    }


def compare_forecasts(series: Sequence[float] | None = None) -> dict[str, object]:
    values = list(series) if series is not None else held_out_series()
    train, test = time_split(values)
    linear_model, forest_model = fit_models(train)
    linear = LinearRegressionPredictor(linear_model)
    forest = RandomForestPredictor(forest_model)
    last_errors: list[float] = []
    linear_errors: list[float] = []
    forest_errors: list[float] = []

    for index in range(LAGS, len(test) - HORIZON_STEPS):
        history = test[index - LAGS : index]
        actual = test[index + HORIZON_STEPS - 1]
        last_errors.append(history[-1] - actual)
        linear_errors.append(linear.predict_next_15_min(history) - actual)
        forest_errors.append(forest.predict_next_15_min(history) - actual)

    methods = {
        "repeat_last_reading": {"name": "repeat_last_reading", **_scores(last_errors)},
        "linear": {"name": "linear", **_scores(linear_errors)},
        "forest": {"name": "forest", **_scores(forest_errors)},
    }
    baseline_mae = float(methods["repeat_last_reading"]["mae"])
    return {
        "horizon_minutes": 15,
        "split": "time",
        "train_fraction": 0.7,
        "train_samples": len(train),
        "test_samples": len(test),
        "test_seed": 42,
        "same_test_data": True,
        "methods": methods,
        "linear_beats_repeat_last_mae": float(methods["linear"]["mae"]) < baseline_mae,
        "forest_beats_repeat_last_mae": float(methods["forest"]["mae"]) < baseline_mae,
    }


if __name__ == "__main__":
    import json

    print(json.dumps(compare_forecasts(), indent=2))
