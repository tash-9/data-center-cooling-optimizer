# Architecture notes (Weeks 1–3)

Living document for the Group 13 cooling system. The mid-term case study is the baseline.

## Layers

```
Presentation   backend/app/presentation     REST routes, MQTT subscriber, schemas, auth
Application    backend/app/application      six modules + ProcessReadingUseCase
Data access    backend/app/data_access      repository interfaces and adapters
Database       SQLite now; PostgreSQL is the planned central store
```

Dependencies point downward only. `backend/tests/test_layering.py` fails if an inner layer imports FastAPI or presentation.

`ml/` holds model classes and Factory Method creators. Application prediction code talks only to `PredictionService` / `TemperaturePredictor`.

## Quality attributes in this version

| Attribute | Mechanism now |
|---|---|
| Availability | Edge saves every reading in the local buffer before publish |
| Reliability | Unique reading IDs; cloud ignores duplicates; buffer marked sent only after publish |
| Maintainability | Prediction model chosen in one config line: `PREDICTION_MODEL` |
| Performance | Forecast uses the in-memory model loaded at start-up |
| Security | Token on every route except login and health; hashed passwords; admin-only thresholds |
| Scalability | Stateless token auth; storage sits behind repositories |

## Patterns

- **DIP:** `EdgeService(buffer: ReadingBuffer, publisher)`
- **OCP:** `LinearRegressionPredictor` and `RandomForestPredictor`
- **SRP:** `AlertRuleChecker`, `AlertMessageWriter`, `AlertRepository`, `AlertNotifier`, `AlertService`
- **Singleton:** `MqttConnectionManager.get_instance()`
- **Factory Method:** `LinearRegressionPredictionService` / `RandomForestPredictionService`
- **Builder:** `ReportBuilder.set_period().add_chart().add_summary().build()`

## ADR-001 — Layered modular monolith

Accepted in the mid-term report. One FastAPI app, six modules, MQTT between edge and cloud. Microservices stay deferred.

## ADR-002 — CAP per data type

Readings and alerts prefer availability: the edge keeps buffering during an outage. Thresholds and users prefer consistency: a change is saved only when storage confirms it.

## ADR-003 — Creational choices from the case study

MQTT uses a Singleton connection, injected into `EdgeService`. Prediction models use Factory Method. Reports use Builder.

