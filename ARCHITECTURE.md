# Architecture notes

## Stack

The backend, edge node, and dashboard are TypeScript.
The API is Express. MQTT uses the `mqtt` library. The dashboard is React.
Temperature models are Python classes that use scikit-learn. The Express app talks to them through a long-lived Python worker.

## Runtime notes

- The API listens on `HOST`, default `0.0.0.0`, so Docker and the host can reach it.
- The edge keeps one MQTT client and reconnects that same client. A reading is marked sent only after the broker acknowledges publish.
- The backend subscriber resubscribes on every `connect`, including after a broker restart. A bad MQTT payload is logged and dropped.
- Forecast history uses the latest readings for that `node_id` only, so a second node does not mix into another node's prediction.
- Compose waits for the Mosquitto healthcheck before starting the backend.
- The sklearn models are trained once and loaded when the Python worker starts. Each forecast reuses those loaded models.

## Layers

```
Presentation   backend/src/presentation     REST routes, MQTT subscriber, auth
Application    backend/src/application      six modules + ProcessReadingUseCase
Data access    backend/src/data_access      repository interfaces and adapters
Database       SQLite now; PostgreSQL is the planned central store
```

Dependencies point downward only. `backend/test/layering.test.ts` fails if an inner layer imports Express or presentation.

`ml/` holds the Python scikit-learn model classes, Factory Method creators, and worker process. The TypeScript client lives in `backend/src/integration/ml`. Application prediction code talks only to `PredictionService` / `TemperaturePredictor`.

## Quality attributes in this version

| Attribute | Mechanism now |
|---|---|
| Availability | Edge saves every reading in the local buffer before publish |
| Reliability | Unique reading IDs; cloud ignores duplicates; buffer marked sent only after the broker acknowledges publish |
| Maintainability | Prediction model chosen in one config line: `PREDICTION_MODEL` |
| Performance | Forecast uses the scikit-learn model loaded at start-up |
| Security | Token on every route except login and health; hashed passwords; admin-only thresholds |
| Scalability | Stateless token auth; storage sits behind repositories |

## Patterns

- **DIP:** `EdgeService(buffer: ReadingBuffer, publisher)`
- **OCP:** `LinearRegressionPredictor` and `RandomForestPredictor` in `ml/models`
- **SRP:** `AlertRuleChecker`, `AlertMessageWriter`, `AlertRepository`, `AlertNotifier`, `AlertService`
- **Singleton:** `MqttConnectionManager.getInstance()`
- **Factory Method:** `LinearRegressionPredictionService` / `RandomForestPredictionService`
- **Builder:** `ReportBuilder.setPeriod().addChart().addSummary().build()`

## ADR-001 — Layered modular monolith

One Express app, six modules, MQTT between edge and cloud. Microservices stay deferred.

## ADR-002 — CAP per data type

Readings and alerts prefer availability: the edge keeps buffering during an outage. Thresholds and users prefer consistency: a change is saved only when storage confirms it.

## ADR-003 — Creational choices from the case study

MQTT uses a Singleton connection, injected into `EdgeService`. Prediction models use Factory Method. Reports use Builder.

## ADR-004 — scikit-learn models run in Python

The case study names scikit-learn for temperature prediction. That library runs in Python, so the model classes and training live in `ml/` as Python. The TypeScript worker client stays in `backend/src/integration/ml`, so a later ML-service split can extract `ml/` without moving backend integration code. Prediction still goes through `TemperaturePredictor` and Factory Method, and `PREDICTION_MODEL` still chooses the active model.
