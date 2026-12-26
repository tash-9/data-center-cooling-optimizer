# Architecture notes

## Stack

The backend, edge node, dashboard, gateway, and notification service are TypeScript.
The API gateway is Express. MQTT uses the `mqtt` library. The dashboard is React.
Temperature models are Python classes that use scikit-learn. In Docker, the core API calls a FastAPI prediction service. Local tests can still start the long-lived Python worker.

## Runtime notes

- The gateway listens on `HOST`, default `0.0.0.0`, and is the only published API port in Docker Compose.
- The core API still checks the token. The gateway check is the first line of defence.
- The edge keeps one MQTT client and reconnects that same client. A reading is marked sent only after the broker acknowledges publish.
- The backend subscriber resubscribes on every `connect`, including after a broker restart. A bad MQTT payload is logged and dropped.
- Forecast history uses the latest readings for that `node_id` only, so a second node does not mix into another node's prediction.
- Compose waits for the Mosquitto healthcheck and the prediction healthcheck before starting the backend.
- The sklearn models are trained once and loaded when the prediction service starts. Each forecast reuses those loaded models.
- If the prediction call fails, times out, or the circuit breaker is open, the core stores a fallback forecast equal to the last reading and labels it `fallback`.

## Layout

```
gateway/                 JWT check, rate limit, proxy
backend/                 core modular monolith
services/prediction/     FastAPI over ml/
services/notification/   alert-event consumer, own SQLite
ml/                      scikit-learn models and Factory Method
edge/  dashboard/  infra/mosquitto/  docs/
```

## Layers

```
Presentation   backend/src/presentation     REST routes, MQTT subscriber, alert publisher, auth
Application    backend/src/application      six modules + ProcessReadingUseCase
Data access    backend/src/data_access      repository interfaces and adapters
Database       SQLite now; PostgreSQL is the planned central store
```

Dependencies point downward only. `backend/test/layering.test.ts` fails if an inner layer imports Express or presentation.

`ml/` holds the Python scikit-learn model classes, Factory Method creators, and worker process. The TypeScript client lives in `backend/src/integration/ml`. Application prediction code talks only to `PredictionService` / `TemperaturePredictor`.

## Quality attributes in this version

| Attribute | Mechanism now |
|---|---|
| Availability | Edge saves every reading in the local buffer before publish. Prediction failure falls back to the last reading |
| Reliability | Unique reading IDs; cloud ignores duplicates; buffer marked sent only after the broker acknowledges publish; notification de-duplicates by `alertId` |
| Maintainability | Prediction model chosen in one config line: `PREDICTION_MODEL` |
| Performance | Forecast uses the scikit-learn model loaded at start-up; HTTP prediction has a 1-second timeout |
| Security | Gateway and core both require a token except login and health; hashed passwords; admin-only thresholds |
| Scalability | Stateless token auth; storage sits behind repositories; prediction can scale as its own process |

## Patterns

- **DIP:** `EdgeService(buffer: ReadingBuffer, publisher)`
- **OCP:** `LinearRegressionPredictor` and `RandomForestPredictor` in `ml/models`
- **SRP:** `AlertRuleChecker`, `AlertMessageWriter`, `AlertRepository`, `AlertNotifier`, `AlertService`
- **Singleton:** `MqttConnectionManager.getInstance()`
- **Factory Method:** `LinearRegressionPredictionService` / `RandomForestPredictionService`
- **Builder:** `ReportBuilder.setPeriod().addChart().addSummary().build()`
- **Circuit Breaker:** `CircuitBreaker` around the prediction call
- **EDA:** `MqttAlertPublisher` publishes `datacenter/events/alert/raised`

## ADR-001 — Layered modular monolith, amended in Week 6

One Express core still holds monitoring, anomaly detection, recommendation, alerting, reporting, and auth. Week 6 extracts Prediction and Notification, and puts a gateway in front. The ingest chain stays inside the core because anomaly detection needs the forecast and recommendation needs both.

## ADR-002 — CAP per data type

Readings and alerts prefer availability: the edge keeps buffering during an outage. Thresholds and users prefer consistency: a change is saved only when storage confirms it.

## ADR-003 — Creational choices from the case study

MQTT uses a Singleton connection, injected into `EdgeService`. Prediction models use Factory Method. Reports use Builder.

## ADR-004 — scikit-learn models run in Python

The case study names scikit-learn for temperature prediction. That library runs in Python, so the model classes and training live in `ml/` as Python. The TypeScript worker client stays in `backend/src/integration/ml`, so a later ML-service split can extract `ml/` without moving backend integration code. Prediction still goes through `TemperaturePredictor` and Factory Method, and `PREDICTION_MODEL` still chooses the active model.

## ADR-005 — Extract Prediction first

**Status:** Accepted (Week 6).

**Context.** Prediction is CPU-bound, written in Python, and already hidden behind `TemperaturePredictor`. Monitoring, anomaly detection, recommendation, and alerting form one ingest chain and share thresholds and stored readings.

**Decision.** Extract only the Prediction service in this step. Keep the rest of the pipeline in the core modular monolith. The core calls `POST /predict` through `HttpPredictor`.

**Consequences.** The core image no longer needs Python. A prediction outage no longer has to stop ingest, because the breaker fallback keeps the chain moving.

## ADR-006 — API Gateway as the single published door

**Status:** Accepted (Week 6).

**Context.** The dashboard should not learn the internal service map. Auth and rate limiting should happen once at the edge.

**Decision.** A thin Express gateway verifies the JWT, rate-limits, and proxies `/auth`, `/readings`, and the other core routes. `/notifications` goes to the Notification service. The gateway contains no forecast, alert, or cooling rules. The core still checks the token.

**Consequences.** Compose publishes only the gateway API port. Login and `/health` stay public.

## ADR-007 — Alert events on the existing Mosquitto broker

**Status:** Accepted (Week 6).

**Context.** Week 5 already fans alerts out through an in-process Observer. Notification should react without editing `AlertService`. A second broker would add operations work.

**Decision.** Reuse Mosquitto. Turn on persistence, publish alert events with QoS 1, and give subscribers fixed client IDs and persistent sessions. `MqttAlertPublisher` is another `AlertObserver`. The Notification service stores each `alertId` once.

**Consequences.** Delivery is at-least-once. RabbitMQ remains the upgrade path if the project later needs dead-letter queues or replay after acknowledgement.

## ADR-008 — Circuit breaker with a last-reading fallback

**Status:** Accepted (Week 6).

**Context.** After Prediction became a network call, a slow or dead model could stall ingest.

**Decision.** Wrap the call in a three-state breaker: 1-second timeout, 3 failures to open, 10-second cool-down. When the call fails, use the last reading and set `modelName` to `fallback`. Readings, alerts, and recommendations keep working.

**Consequences.** Availability stays ahead of a perfect forecast, which matches ADR-002.

## ADR-009 — Saga not used

**Status:** Accepted (Week 6).

**Context.** A saga is for a multi-service write that needs an undo. In this system the recommendation is advice only. Readings are never dropped.

**Decision.** Do not add a saga across alert and recommendation. Consistency comes from idempotent ingest, unique reading IDs, and notification de-duplication.

**Consequences.** There is no compensation that deletes a stored reading.
