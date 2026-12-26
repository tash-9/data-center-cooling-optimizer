from __future__ import annotations

from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression

from ml.models.features import HORIZON_STEPS, feature_row

ARTIFACT_DIR = Path(__file__).resolve().parent / "artifacts"
LINEAR_PATH = ARTIFACT_DIR / "linear.joblib"
FOREST_PATH = ARTIFACT_DIR / "forest.joblib"


def build_training_set(seed: int = 13) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    series: list[float] = []
    temperature = 24.0
    for step in range(2400):
        workload = 50.0 + 12.0 * np.sin(step / 35.0)
        drift = 0.015 * ((workload - 50.0) / 12.0)
        temperature = temperature + drift + float(rng.normal(0.0, 0.04))
        if step % 400 == 250:
            temperature += 6.5
        if step % 400 == 270:
            temperature -= 5.0
        temperature = min(max(temperature, 16.0), 42.0)
        series.append(temperature)
    for steady in (18.0, 22.0, 24.0, 25.4, 26.0, 28.0, 31.0, 34.0):
        series.extend([steady] * 40)

    features: list[np.ndarray] = []
    targets: list[float] = []
    for index in range(6, len(series) - HORIZON_STEPS):
        history = series[index - 6 : index]
        features.append(feature_row(history))
        targets.append(series[index + HORIZON_STEPS - 1])
    return np.vstack(features), np.array(targets, dtype=float)


def train_and_save() -> None:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    x_train, y_train = build_training_set()
    linear = LinearRegression()
    linear.fit(x_train, y_train)
    forest = RandomForestRegressor(
        n_estimators=40,
        max_depth=8,
        random_state=13,
        n_jobs=1,
    )
    forest.fit(x_train, y_train)
    joblib.dump(linear, LINEAR_PATH)
    joblib.dump(forest, FOREST_PATH)


def ensure_artifacts() -> None:
    if LINEAR_PATH.exists() and FOREST_PATH.exists():
        return
    train_and_save()


if __name__ == "__main__":
    train_and_save()
    print(f"saved {LINEAR_PATH.name} and {FOREST_PATH.name}")
