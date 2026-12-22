from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Sequence


class TemperaturePredictor(ABC):
    """OCP: every model implements this one method. Callers never name a concrete model."""

    name: str

    @abstractmethod
    def predict_next_15_min(self, temperatures: Sequence[float]) -> float:
        raise NotImplementedError
