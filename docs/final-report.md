# Final report — Data Center Cooling and Energy Optimization

This report records the last integration checks for the simulated edge–cloud cooling stack. The system still samples one reading every 10 seconds, keeps the current MQTT topics, and leaves backend alerts and duplicate protection unchanged.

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

The simulated device produces temperature, humidity, and workload. The edge node rejects impossible readings, runs the local alarm, stores the reading, and publishes `datacenter/room1/readings`. The cloud backend ingests that topic, forecasts, alerts, and serves the dashboard through the gateway.

## Docker Compose success criteria

Start from `data-center-monitoring` after copying `.env.example` to `.env`:

```powershell
docker compose up --build -d
docker compose ps
```

Compose succeeded when all of the following are true:

| Check | Pass condition |
|---|---|
| Command | `docker compose up --build -d` exits 0 |
| Services | `backend`, `dashboard`, `edge`, `gateway`, `mosquitto`, `notification` are `Up` |
| Prediction copies | Three `prediction` containers are `Up` and `healthy` |
| Broker | `mosquitto` is `Up` and `healthy` |
| Published ports | Gateway `8000`, dashboard `5174`, Mosquitto `1883` |
| Internal only | Backend `8000`, prediction `8001`, and notification `8003` are not published on the host |
| Gateway | `GET http://127.0.0.1:8000/health` returns 200 |
| Dashboard | `GET http://127.0.0.1:5174/` returns 200 |
| Edge start log | `edge node edge-1 started; interval=10s crit=32 clear=30` unless the `.env` limits were changed |
| Telemetry | Edge logs `published edge-1-...`, and that same `reading_id` is stored by the backend |
| MQTT auth | Anonymous `mosquitto_pub` is refused |

`GET /readings` sorts by `recorded_at`. If Docker's clock later moves backward, an older reading with a later timestamp can still appear first. Confirm telemetry by matching the `reading_id` from the edge log, not only by the first row of `GET /readings`.

### Independent Compose result, 26 December 2026

`docker compose up --build -d` exited 0. Observed status:

| Service | Status | Ports |
|---|---|---|
| mosquitto | Up, healthy | `0.0.0.0:1883->1883` |
| prediction × 3 | Up, healthy | internal `8001` |
| backend | Up | internal `8000` |
| notification | Up | internal `8003` |
| gateway | Up | `0.0.0.0:8000->8000` |
| dashboard | Up | `0.0.0.0:5174->80` |
| edge | Up | none |

Gateway `/health` returned 200. Dashboard `/` returned 200. Edge started with `interval=10s crit=32 clear=30`. Edge then logged `published edge-1-1798301911-1` and later readings. Those IDs were stored, including `edge-1-1798301911-1` through `edge-1-1798302031-13`.

## Local edge alarm

The local alarm only writes a log. It controls no cooling equipment. Its limits are separate from the dashboard thresholds.

Default behaviour:

| State | Condition | Log |
|---|---|---|
| Normal | Temperature below 32 °C | No alarm log |
| Alarm starts | Temperature reaches or exceeds 32 °C | Log once |
| Alarm remains active | Temperature is 30 °C or higher | Do not log repeatedly |
| Alarm clears | Temperature falls strictly below 30 °C | Log once |

`EDGE_CRIT_C` and `EDGE_CLEAR_C` set those two limits. Compose passes both values to the edge. An impossible reading is rejected before buffering and does not start or clear the alarm.

### Configurable limits — confirmed

Default Compose values were present in the running edge container: `EDGE_CRIT_C=32`, `EDGE_CLEAR_C=30`. The start log was `crit=32 clear=30`.

The edge container was then recreated with `EDGE_CRIT_C=28` and `EDGE_CLEAR_C=26`. The container environment became `28` and `26`, and the start log became `crit=28 clear=26`. After the override was removed, the edge returned to `32` / `30` and `crit=32 clear=30`.

## MQTT security — confirmed

Mosquitto refused an anonymous publish and a publish with the wrong edge password. Both attempts logged `not authorised`.

ACL checks used a subscriber, because `mosquitto_pub` can exit 0 even when the broker later drops a denied publish:

| Action | Result |
|---|---|
| Edge publishes `datacenter/events/alert/raised` | Notification subscriber received nothing |
| Backend publishes `datacenter/events/alert/raised` | Notification subscriber received `backend-alert-ok` |
| Notification publishes `datacenter/room1/readings` | Backend subscriber did not receive `notification-should-not-publish-reading` |
| Edge publishes `datacenter/room1/readings` | Backend subscriber received `edge-reading-ok` |
| Backend publishes `healthcheck/ping` | Allowed; this is the Compose healthcheck |

## Offline recovery — confirmed

Mosquitto was stopped while the edge kept sampling every 10 seconds. During the outage the edge logged `buffered ... state=offline` and `pending` rose to 5. After Mosquitto restarted and became healthy, the edge logged:

```text
published edge-1-1798302181-9 temp=23.98 replayed=5 state=online
```

The backend then stored the buffered IDs `edge-1-1798302131-4`, `edge-1-1798302141-5`, `edge-1-1798302151-6`, `edge-1-1798302161-7`, and `edge-1-1798302171-8`, followed by the live readings `...-9`, `...-10`, and `...-11`.

## Why QoS 1

Readings and alert events use MQTT QoS 1. The edge marks a buffered reading sent only after the broker acknowledges publish. QoS 1 can deliver a reading more than once, and the backend already ignores a repeated `reading_id`. QoS 0 could drop a reading during a brief disconnect. QoS 2 would add extra handshake cost without helping this pipeline, because duplicate protection already exists.

## Why not blockchain

This system has one operator team, one broker, and one cloud store. Threshold changes and cooling decisions stay inside that trusted deployment. A blockchain would add consensus delay, extra services, and key management without giving the room a faster or more reliable cooling path. Duplicate protection, broker passwords, topic ACLs, and the existing audit observer already cover the integrity needs of this simulation. Smart contracts are out of scope.

## Load test

The gateway rate limit was raised to 20,000 requests per minute for this run, then restored to 100. The test posted 3,000 authenticated `/readings` requests at concurrency 8.

| Measure | Result |
|---|---|
| Requests | 3000 |
| Concurrency | 8 |
| Elapsed | 107.065 s |
| Requests per second | 28.02 |
| p50 | 189 ms |
| p95 | 798 ms |
| p99 | 2258 ms |
| Errors | 0 |
| Fallback forecasts | 217 |

All 3,000 requests succeeded. Under this burst, some forecasts used the last-reading fallback after the prediction timeout.

## Forecast comparison

Repeat-last-reading, Linear, and Random Forest were scored on the same held-out series: seed 42, 15-minute horizon, 1,704 samples. The cooling report includes these numbers.

| Method | MAE (°C) | RMSE (°C) |
|---|---|---|
| Repeat last reading | 1.279 | 1.969 |
| Linear | 1.407 | 1.863 |
| Random Forest | 1.327 | 1.858 |

On this held-out series, repeating the last reading has the lowest MAE. Random Forest has the lowest RMSE. Linear sits between them on RMSE and is the live model selected by `PREDICTION_MODEL=linear`.

## Reproduce the remaining checks

These commands are for a reviewer who wants to repeat the checks. Run them from `data-center-monitoring` after Compose is up.

### Compose health

```powershell
docker compose ps
Invoke-WebRequest http://127.0.0.1:8000/health
Invoke-WebRequest http://127.0.0.1:5174/
docker compose logs edge --tail 5
```

### Configurable alarm limits

```powershell
docker compose exec edge printenv EDGE_CRIT_C EDGE_CLEAR_C
$env:EDGE_CRIT_C = "28"
$env:EDGE_CLEAR_C = "26"
docker compose up -d --force-recreate --no-deps edge
docker compose logs edge --tail 5
```

The edge log should show `crit=28 clear=26`. Then restore the defaults:

```powershell
Remove-Item Env:EDGE_CRIT_C
Remove-Item Env:EDGE_CLEAR_C
docker compose up -d --force-recreate --no-deps edge
docker compose logs edge --tail 5
```

The edge log should show `crit=32 clear=30` again.

### MQTT security

```powershell
docker compose exec mosquitto mosquitto_pub -h 127.0.0.1 -p 1883 -t datacenter/room1/readings -m "{}"
docker compose exec mosquitto mosquitto_sub -h 127.0.0.1 -p 1883 -u notification -P notification-secret -t datacenter/events/alert/raised -C 1 -W 4
```

The anonymous publish should fail with `not authorised`. For the ACL deny check, leave the subscriber waiting and, in a second terminal, publish as `edge`. The subscriber should time out. Repeat with a `backend` publish; the subscriber should print the message.

### Offline recovery

```powershell
docker compose logs edge --tail 3
docker compose stop mosquitto
```

Wait about 40 seconds. The edge log should show `buffered` and `state=offline`. Then:

```powershell
docker compose start mosquitto
docker compose logs edge --tail 10
```

After the broker is healthy, one edge line should show `replayed=` with a count greater than 0, and the buffered `reading_id` values should appear in backend storage.

## Checks completed

1. `docker compose up --build -d` succeeded. Edge readings reached backend storage. Anonymous MQTT publishing was refused.
2. Impossible readings are rejected at the edge before buffering, and the reason is logged.
3. The local alarm starts at 32 °C, clears only below 30 °C, logs only transitions, and runs before publish.
4. `EDGE_CRIT_C` and `EDGE_CLEAR_C` were confirmed in the running edge container, including a temporary override to 28 / 26.
5. Edge unit tests cover invalid readings, alarm start, alarm clear, and the rule that an invalid reading cannot start or clear the alarm.
6. Buffered readings arrived after Mosquitto restarted (`replayed=5`).
7. The larger load test recorded RPS, p50, p95, p99, and errors.
8. The report compares repeat-last-reading, Linear, and Random Forest on the same test data.
9. This document records the Device → Edge → Cloud path, the QoS 1 choice, the decision not to use blockchain, Compose success criteria, and the independent security and recovery checks.
