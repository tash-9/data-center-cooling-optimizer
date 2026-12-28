# Architecture notes

## Stack

The backend, edge node, dashboard, gateway, and notification service are TypeScript.
The API gateway is Express. MQTT uses the `mqtt` library. The dashboard is React.
Temperature models are Python classes that use scikit-learn. In Docker, the core API calls a FastAPI prediction service. Local tests can still start the long-lived Python worker.

## Runtime notes

- The gateway listens on `HOST`, default `0.0.0.0`, and is the only published API port in Docker Compose.
- The core API still checks the token. The gateway check is the first line of defence.
- The edge keeps one MQTT client and reconnects that same client. A reading stays in the buffer until the backend acknowledges that it was saved.
- The edge rejects an impossible reading before it is buffered, then runs the local alarm, then publishes. The local alarm only writes a log. It controls no cooling equipment. Its limits (`EDGE_CRIT_C`, `EDGE_CLEAR_C`) are separate from the dashboard thresholds.
- The backend subscriber resubscribes on every `connect`, including after a broker restart. A bad MQTT payload is logged and dropped. A storage lock is retried and is not acknowledged as invalid.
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
| Availability | Edge saves every valid reading in the local buffer before publish. Prediction failure falls back to the last reading |
| Reliability | Unique reading IDs; cloud ignores duplicates; buffer kept until the backend acknowledges a save; notification de-duplicates by `alertId` and severity; MQTT readings are ingested one at a time |
| Maintainability | Prediction model chosen in one config line: `PREDICTION_MODEL` |
| Performance | Forecast uses the scikit-learn model loaded at start-up; HTTP prediction times out after 500 ms |
| Security | Gateway and core both require a token except login and health; hashed passwords; admin-only thresholds; MQTT passwords and topic ACLs; Prediction and Notification require `SERVICE_KEY`; secrets in `.env` |
| Scalability | Stateless token auth; storage sits behind repositories; Compose runs three prediction copies |

## Patterns

- **DIP:** `EdgeService(buffer: ReadingBuffer, publisher)`
- **OCP:** `LinearRegressionPredictor` and `RandomForestPredictor` in `ml/models`
- **SRP:** `AlertRuleChecker`, `AlertMessageWriter`, `AlertRepository`, `AlertNotifier`, `AlertService`
- **Singleton:** `MqttConnectionManager.getInstance()`
- **Factory Method:** `LinearRegressionPredictionService` / `RandomForestPredictionService`
- **Builder:** `ReportBuilder.setPeriod().addChart().addSummary().build()`
- **Circuit Breaker:** `CircuitBreaker` around the prediction call
- **Bulkhead:** `Bulkhead` caps concurrent prediction calls
- **Retry:** `retry` repeats a timed-out or failed prediction call before fallback
- **EDA:** `MqttAlertPublisher` publishes `datacenter/events/alert/raised`

## Architecture phases

| Phase | Pattern focus |
|---|---|
| Layered core | Modular monolith, downward layers, CAP split by data type |
| Creational patterns | Singleton MQTT client, Factory Method models, Builder reports |
| In-process models | scikit-learn in Python, called from the TypeScript core |
| In-process Observer | `AlertService` notifies dashboard listeners in the same process |
| Service split | Prediction service, gateway, notification events, Circuit Breaker |
| Scale-out and hardening | Three prediction copies, Bulkhead, Retry, broker ACL, per-user rate limit |

## ADR-001 — Layered modular monolith

**Status:** Superseded by ADR-014. Original decision accepted with the layered core.

**Context.** The first cloud backend needed clear layers and one deployable process. The edge node and the cloud already exchanged readings over MQTT. A small team could not yet operate a full set of services.

**Decision.** We will keep one Express app with six modules: monitoring, prediction, anomaly detection, recommendation, alerting, and reporting. Dependencies point presentation → application → data access. We will defer microservices.

**Alternatives considered.**
- Start with microservices for every module → rejected: the ingest chain shares thresholds and stored readings, and the team did not yet need independent deploys.
- Keep routes, SQL, and business rules in one file → rejected: that hides module boundaries and makes later extraction harder.

**Consequences.**
- Positive: routes stay thin, and `backend/test/layering.test.ts` enforces the layer rule.
- Negative: one process still holds prediction CPU work, which later needs its own scale path.

## ADR-002 — CAP per data type

**Status:** Accepted with the layered core. Applied to remote forecasts by ADR-015.

**Context.** During a broker or network outage the system cannot keep every data type both fully available and strongly consistent.

**Decision.** We will prefer availability for readings and alerts: the edge keeps buffering during an outage. We will prefer consistency for thresholds and users: a change is saved only when storage confirms it.

**Alternatives considered.**
- Prefer consistency for readings → rejected: a broker outage would drop live room data.
- Prefer availability for threshold writes → rejected: two operators could see different limits.

**Consequences.**
- Positive: a reconnect can replay buffered readings, and a saved threshold is the stored threshold.
- Negative: the dashboard can briefly show replayed or delayed readings after an outage.

## ADR-003 — Creational choices from the case study

**Status:** Accepted with the creational patterns. Extended by ADR-016.

**Context.** The case study asked for creational patterns where the system creates a long-lived collaborator or chooses a product family.

**Decision.** We will use a Singleton MQTT connection, injected into `EdgeService`. We will use Factory Method for prediction models. We will use Builder for reports.

**Alternatives considered.**
- Open a new MQTT client for every publish → rejected: reconnects leak sockets and replay becomes harder.
- Choose the model with `if`/`else` in the route → rejected: callers would name concrete models.
- Assemble reports with optional fields and no checks → rejected: an incomplete report could be published.

**Consequences.**
- Positive: the edge reuses one client, `PREDICTION_MODEL` chooses the model, and `ReportBuilder` refuses a report with no period or no summary.
- Negative: the Singleton must be injected, or tests cannot replace the MQTT client.

## ADR-004 — scikit-learn models run in Python

**Status:** Superseded by ADR-017. Original decision accepted with the in-process models.

**Context.** The case study names scikit-learn for temperature prediction. That library runs in Python. The API, edge, and dashboard are TypeScript.

**Decision.** We will keep the model classes and training in `ml/` as Python. We will keep the TypeScript worker client in `backend/src/integration/ml`. Prediction still goes through `TemperaturePredictor` and Factory Method, and `PREDICTION_MODEL` still chooses the active model.

**Alternatives considered.**
- Rewrite the models in TypeScript → rejected: the case study names scikit-learn.
- Start a new Python process for every forecast → rejected: model load time would miss the performance target.

**Consequences.**
- Positive: the Express app can stay TypeScript, and a later ML-service split can extract `ml/` without moving backend integration code.
- Negative: the core image needs a Python worker, and a worker crash stops local forecasts.

## ADR-005 — Extract Prediction first

**Status:** Accepted with the service split.

**Context.** Prediction is CPU-bound, written in Python, and already hidden behind `TemperaturePredictor`. Monitoring, anomaly detection, recommendation, and alerting form one ingest chain and share thresholds and stored readings.

**Decision.** Extract only the Prediction service in this step. Keep the rest of the pipeline in the core modular monolith. The core calls `POST /predict` through `HttpPredictor`.

**Consequences.** The core image no longer needs Python. A prediction outage no longer has to stop ingest, because the breaker fallback keeps the chain moving.

## ADR-006 — API Gateway as the single published door

**Status:** Accepted with the service split.

**Context.** The dashboard should not learn the internal service map. Auth and rate limiting should happen once at the edge.

**Decision.** A thin Express gateway verifies the JWT, rate-limits, and proxies `/auth`, `/readings`, and the other core routes. `/notifications` goes to the Notification service. The gateway contains no forecast, alert, or cooling rules. The core still checks the token.

**Consequences.** Compose publishes only the gateway API port. Login and `/health` stay public.

## ADR-007 — Alert events on the existing Mosquitto broker

**Status:** Accepted with the service split.

**Context.** The in-process Observer already fans alerts out from `AlertService`. Notification should react without editing `AlertService`. A second broker would add operations work.

**Decision.** Reuse Mosquitto. Turn on persistence, publish alert events with QoS 1, and give subscribers fixed client IDs and persistent sessions. `MqttAlertPublisher` is another `AlertObserver`. The Notification service stores each `alertId` and severity pair once, so a later critical event for the same alert is kept.

**Consequences.** Delivery is at-least-once. RabbitMQ remains the upgrade path if the project later needs dead-letter queues or replay after acknowledgement.

## ADR-008 — Circuit breaker with a last-reading fallback

**Status:** Accepted with the service split.

**Context.** After Prediction became a network call, a slow or dead model could stall ingest.

**Decision.** Wrap the call in a three-state breaker: 1-second timeout, 3 failures to open, 10-second cool-down. When the call fails, use the last reading and set `modelName` to `fallback`. Readings, alerts, and recommendations keep working.

**Consequences.** Availability stays ahead of a perfect forecast, which matches ADR-002.

## ADR-009 — Saga not used

**Status:** Accepted with the service split.

**Context.** A saga is for a multi-service write that needs an undo. In this system the recommendation is advice only. Readings are never dropped.

**Decision.** Do not add a saga across alert and recommendation. Consistency comes from idempotent ingest, unique reading IDs, and notification de-duplication.

**Consequences.** There is no compensation that deletes a stored reading.

## Scale-out, resilience, and security

- Prediction runs as three Compose copies behind the service name `prediction`. Docker DNS spreads the core's HTTP calls.
- The prediction call is wrapped as bulkhead → circuit breaker → retry → timeout, then last-reading fallback.
- MQTT readings are ingested one at a time.
- Mosquitto requires a password and topic ACL. Secrets and demo passwords come from `.env`.
- The gateway rate-limits login by IP and other routes by username, and times out a slow upstream.
- Prediction and Notification reject a missing or invalid `SERVICE_KEY`.
- Each service writes JSON logs with a `traceId` and exposes `/metrics`.
- Unknown prediction models return 422. Query values have upper limits.

## Device → Edge → Cloud

```mermaid
flowchart LR
  Device[Room sensors / simulator] --> Edge[Edge node]
  Edge -->|validate, local alarm, SQLite buffer| Broker[Mosquitto MQTT]
  Broker -->|QoS 1 readings| Cloud[Cloud backend]
  Cloud --> Predict[Prediction service]
  Cloud --> Dash[Dashboard / gateway]
  Cloud -->|alert events| Notify[Notification service]
```

## Why QoS 1

The edge publishes readings with QoS 1 and keeps a buffer row until the backend acknowledges that the reading was saved. The backend already ignores a repeated `reading_id`, so at-least-once delivery is enough. QoS 0 could lose a reading. QoS 2 would add handshake cost without changing that duplicate rule.

## Why not blockchain

One operator team runs this broker and cloud store. A blockchain would add consensus delay and extra services without improving the cooling path. Broker passwords, topic ACLs, unique reading IDs, and the existing audit observer already cover the integrity needs of this simulation.

## Known limits

- Storage is SQLite. Concurrent writers wait up to 5 seconds, then the MQTT path retries a lock.
- Sensor readings are simulated. The cooling report estimates energy from those readings. There is no measured energy saving.
- Compose serves MQTT over TLS on port 8883. A local process that leaves `MQTT_TLS` unset still uses plain MQTT.
- The alert normal-reading count lives in memory and resets when the backend restarts.
- The local edge alarm only writes a log and controls no cooling equipment. Its limits are separate from the dashboard thresholds.

## ADR-010 — Scale prediction out to three copies

**Status:** Accepted with scale-out and hardening.

**Context.** Forecasts are CPU work and already sit behind `TemperaturePredictor`. One prediction process is a single point of load.

**Decision.** Run three prediction copies in Compose. Keep the copies stateless. The core still calls `http://prediction:8001`.

**Consequences.** Capacity grows by adding copies. A copy can restart without a shared in-memory model cache. The core still needs the breaker if every copy is slow.

## ADR-011 — Isolate and retry the prediction dependency

**Status:** Accepted with scale-out and hardening.

**Context.** A burst of ingest calls can pile onto Prediction. One slow call should not occupy every worker.

**Decision.** Cap concurrent prediction calls with a bulkhead, retry a failed call twice, keep the measured timeout and circuit breaker, then fall back to the last reading. Return value, model name, and duration together so a later call cannot relabel an earlier success as `fallback`.

**Consequences.** Throughput is bounded. A full bulkhead uses the same fallback as an open breaker.

## ADR-012 — Broker passwords and environment secrets

**Status:** Accepted with scale-out and hardening.

**Context.** Anonymous MQTT and a pre-filled dashboard password are not acceptable once the stack is shared.

**Decision.** Mosquitto uses a password file and topic ACL. Edge, backend, and notification each have their own broker user. `TOKEN_SECRET`, demo passwords, and broker passwords come from `.env`. The login form starts empty.

**Consequences.** Local Compose needs a copied `.env`. Fixed MQTT client IDs stay, because persistent sessions need them.

## ADR-013 — Re-raise an alert when it becomes critical

**Status:** Accepted with scale-out and hardening.

**Context.** An acknowledged warning that later hits 40 °C stayed acknowledged, so the operator and the notification service never saw the escalation.

**Decision.** On warning → critical, set the same alert back to `raised` and publish again. Resolve only after three normal readings in a row.

**Consequences.** Notification stores warning and critical as separate rows for the same alert id.

## ADR-014 — Keep the layered core after the service extracts

**Status:** Accepted with the service split. Supersedes ADR-001.

**Context.** ADR-001 deferred microservices. The service split needed Prediction as its own process and Notification as an alert consumer. Anomaly detection still needs the forecast, and recommendation still needs both the reading and the forecast.

**Decision.** We will keep the core as one layered Express app for monitoring, anomaly detection, recommendation, alerting, reporting, and auth. We will extract Prediction and Notification, and place a gateway in front.

**Alternatives considered.**
- Keep the layered-core single process, including Prediction → rejected: the core image would still need Python, and a model stall would sit in the same process as ingest.
- Extract every module during the service split → rejected: the ingest chain would become a distributed write across services that share thresholds.

**Consequences.**
- Positive: the core stays layered, and the first extracts follow the seams that were already behind interfaces.
- Negative: Compose now runs more than one process. ADR-005, ADR-006, and ADR-007 record those extracts.

## ADR-015 — Apply the CAP choice to remote forecasts

**Status:** Accepted with the service split. Extends ADR-002. ADR-002 stays accepted.

**Context.** ADR-002 prefers availability for the live cooling path. After Prediction became a remote call, a slow or dead model could stall ingest even after the reading had arrived.

**Decision.** We will keep the ADR-002 CAP split. If the prediction call fails, times out, or the breaker is open, we will store the last reading and label the forecast `fallback`.

**Alternatives considered.**
- Fail the whole ingest when Prediction is down → rejected: that prefers a perfect forecast over a stored reading, which contradicts ADR-002.
- Silently reuse an old sklearn forecast with the original model name → rejected: the dashboard would hide that the live model did not answer.

**Consequences.**
- Positive: readings, recommendations, and alerts keep moving during a prediction outage.
- Negative: the dashboard may show a last-reading forecast until Prediction recovers. ADR-008 records the breaker.

## ADR-016 — Add HttpPredictor as a Factory Method product

**Status:** Accepted with the service split. Extends ADR-003. ADR-003 stays accepted.

**Context.** ADR-003 chose Factory Method so callers never name a concrete model. The service split moved Prediction behind HTTP, so the creator needed a product that still looks like `TemperaturePredictor`.

**Decision.** We will keep Singleton, Factory Method, and Builder. When `PREDICTION_URL` is set, `createPredictor()` will return `HttpPredictor`. When it is empty, local tests will still create the Python worker client.

**Alternatives considered.**
- Call the prediction URL from `PredictionModule` → rejected: application code would then know about HTTP.
- Drop Factory Method and construct `HttpPredictor` in the route → rejected: that breaks the Factory Method rule.

**Consequences.**
- Positive: switching from the local worker to the prediction service is a config change.
- Negative: Factory Method now has two runtimes to wire: HTTP in Compose, and the worker in local tests.

## ADR-017 — Serve the sklearn models from the Prediction service

**Status:** Accepted with the service split. Supersedes ADR-004.

**Context.** ADR-004 kept sklearn in Python and planned a later extract of `ml/`. The service split made that extract. The core Docker image should no longer need Python.

**Decision.** We will keep `ml/` in Python. We will run `services/prediction` as a FastAPI process around those model classes. The core will call `POST /predict` through `HttpPredictor`. Local tests may still start the Python worker when `PREDICTION_URL` is empty.

**Alternatives considered.**
- Move the models into TypeScript during the extract → rejected: ADR-004 already chose scikit-learn, and a rewrite would change the forecasts.
- Keep the long-lived worker inside the core image → rejected: the extract would not remove Python from the core.

**Consequences.**
- Positive: training and model choice stay in `ml/`, and the core stores the returned value, model name, and duration.
- Negative: Prediction is now a network dependency, so the core needs the timeout, breaker, and fallback from ADR-008 and ADR-015.

## ADR-018 — Require a service key on Prediction and Notification

**Status:** Accepted with observability and validation.

**Context.** Prediction and Notification sit on the internal Compose network. Any process that can reach those ports could otherwise call `/predict` or read `/notifications`.

**Decision.** We will load `SERVICE_KEY` from the environment. Prediction `/predict` and Notification `/notifications` will reject a missing or invalid `X-Service-Key`. `/health` stays open for Compose checks. The key is not written in source code.

**Consequences.** Local Compose needs `SERVICE_KEY` in `.env`. The gateway adds the key when it proxies `/notifications`. The core adds the key when it calls Prediction.

## ADR-019 — JSON logs with a trace id and a simple metrics page

**Status:** Accepted with observability and validation.

**Context.** A failed ingest needs one id that follows the request from the gateway to the core and Prediction.

**Decision.** Each service writes one JSON log line per request and reuses `X-Trace-Id` when the caller sends one. Each service exposes `/metrics` with request, error, and prediction counters.

**Consequences.** Operators can follow one reading across services. This stays inside the app. Prometheus, Grafana, and OpenTelemetry are not used.

## ADR-020 — Set the prediction timeout from measured latency

**Status:** Accepted with observability and validation.

**Context.** A 1-second timeout was a starting value. Measured `/predict` calls stayed near 10–100 ms, and ingest p99 stayed under 300 ms.

**Decision.** We will time out one prediction call after 500 ms. Retries must finish inside a 1500 ms budget. A slow or dead Prediction copy falls back to the last reading.

**Consequences.** Normal forecasts still succeed. A hung call fails quickly. The API stays inside the gateway timeout.

## ADR-021 — Retry a locked SQLite write and keep WAL

**Status:** Accepted with MQTT recovery.

**Context.** A diagnostic reader opened the same SQLite file during a large MQTT recovery. The backend treated `database is locked` as an invalid reading, acknowledged it as invalid, and dropped the reading.

**Decision.** SQLite waits up to 5 seconds on a lock and uses WAL. A locked MQTT save is retried and is not acknowledged as invalid. The edge keeps the reading until the backend acknowledges that it was saved.

**Consequences.** A short lock no longer drops a queued reading. Invalid payloads are still logged and acknowledged as invalid so the edge does not retry them forever.

## ATAM page

The review looks at availability, performance, security, and modifiability.

| Quality | Scenario | Response now | Risk |
|---|---|---|---|
| Availability | All three Prediction copies stop | Ingest stores the reading, labels the forecast `fallback`, and the breaker opens after three failures | Fallback is the last reading, not a live model result |
| Availability | One Prediction copy stops | The remaining copies still answer | Docker DNS spreads calls; no extra proxy is required |
| Performance | 3,000 ingest requests at concurrency 8 | 195.16 requests/s, p50 34 ms, p95 72 ms, p99 123 ms, 0 errors, 0 fallbacks | Gateway rate limit is 100 requests per user per minute |
| Security | A caller reaches Prediction or Notification without `SERVICE_KEY` | The service returns 401 | The key is a shared secret in `.env` |
| Security | An MQTT client connects with no password | Mosquitto refuses the connection | Compose uses TLS on 8883; a local unset `MQTT_TLS` stays plain |
| Modifiability | A new temperature model is added | Factory Method and `PREDICTION_MODEL` choose it | An unknown model name returns 422 |

Trade-off: availability of the cooling path stays ahead of a perfect forecast. The last-reading fallback keeps alerts moving when Prediction is down.

Open limits: SQLite, simulated readings, estimated energy only, and the three-normal-reading resolve count resets on backend restart.

## Cumulative ADR index

- **ADR-001** Layered architecture; dependencies downward only.
- **ADR-002** Modular monolith with a staged migration path to services.
- **ADR-003** Prefer DI-scoped single instances over the Singleton pattern.
- **ADR-004** Wrappers (Adapter/Proxy/Decorator) preserve the wrapped interface.
- **ADR-005** Replace conditionals with delegated behaviour — Strategy + State, Observer decoupling.
- **ADR-006** Distributed patterns inside a modular monolith; defer service extraction.
- **ADR-007** Scale out on stateless instances; apply resilience tactics per dependency.
- **ADR-008** Cache-aside with short TTL; opt-in edge security; in-process metrics/traces.
- **ADR-009** Saga not used; consistency from idempotent ingest and unique reading IDs.
- **ADR-010** Scale prediction out to three stateless copies.
- **ADR-011** Isolate and retry the prediction dependency; fall back to the last reading.
- **ADR-012** Broker passwords, topic ACLs, and secrets from the environment.
- **ADR-013** Re-raise an alert when it becomes critical.
- **ADR-014** Keep the layered core after Prediction and Notification are extracted.
- **ADR-015** Apply the CAP choice to remote forecasts; label a failed forecast `fallback`.
- **ADR-016** Add HttpPredictor as a Factory Method product.
- **ADR-017** Serve the sklearn models from the Prediction service.
- **ADR-018** Require a service key on Prediction and Notification.
- **ADR-019** JSON logs with a trace id and a simple metrics page.
- **ADR-020** Set the prediction timeout from measured latency.
- **ADR-021** Retry a locked SQLite write; wait 5 seconds and use WAL.
