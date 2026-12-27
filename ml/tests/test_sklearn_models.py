from ml.evaluate import compare_forecasts
from ml.factory.prediction_creator import (
    LinearRegressionPredictionService,
    RandomForestPredictionService,
    creator_from_config,
)
from ml.models.linear_regression_predictor import LinearRegressionPredictor
from ml.models.random_forest_predictor import RandomForestPredictor
from ml.models.temperature_predictor import TemperaturePredictor


def test_factory_method_picks_sklearn_model_from_config() -> None:
    linear = creator_from_config("linear")
    forest = creator_from_config("forest")
    assert isinstance(linear, LinearRegressionPredictionService)
    assert isinstance(forest, RandomForestPredictionService)
    history = [24.0, 24.2, 24.4, 24.5]
    assert isinstance(linear.forecast(history), float)
    assert linear.model_name == "linear"
    assert forest.model_name == "forest"


def test_predictors_share_the_temperature_interface() -> None:
    linear = LinearRegressionPredictor()
    forest = RandomForestPredictor()
    assert isinstance(linear, TemperaturePredictor)
    assert isinstance(forest, TemperaturePredictor)
    history = [24.0, 24.1, 24.3, 24.4]
    assert 20.0 <= linear.predict_next_15_min(history) <= 30.0
    assert 20.0 <= forest.predict_next_15_min(history) <= 30.0


def test_linear_forecast_stays_near_latest_reading_after_a_spike() -> None:
    forecast = LinearRegressionPredictor().predict_next_15_min([24.2, 33.4])
    assert 29.4 <= forecast <= 37.4


def test_steady_room_forecast_stays_near_its_own_temperature() -> None:
    forecast = LinearRegressionPredictor().predict_next_15_min([25.4, 25.4, 25.4, 25.4, 25.4, 25.4])
    assert abs(forecast - 25.4) < 0.4


def test_forecast_can_stay_below_zero() -> None:
    forecast = LinearRegressionPredictor().predict_next_15_min([-10.0] * 8)
    assert abs(forecast - (-10.0)) < 0.4


def test_forecast_comparison_uses_one_held_out_series() -> None:
    result = compare_forecasts()
    methods = result["methods"]
    assert result["same_test_data"] is True
    assert result["horizon_minutes"] == 15
    assert result["split"] == "time"
    assert methods["repeat_last_reading"]["samples"] == methods["linear"]["samples"]
    assert methods["linear"]["samples"] == methods["forest"]["samples"]
    assert methods["linear"]["samples"] > 100
    assert methods["repeat_last_reading"]["mae"] >= 0
    assert methods["linear"]["rmse"] >= 0
    assert methods["forest"]["rmse"] >= 0
