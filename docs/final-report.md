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
| Published ports | Gateway `8000`, dashboard `5174`, Mosquitto TLS `8883` |
| Internal only | Backend `8000`, prediction `8001`, and notification `8003` are not published on the host |
| Gateway | `GET http://127.0.0.1:8000/health` returns 200 |
| Dashboard | `GET http://127.0.0.1:5174/` returns 200 |
| Edge start log | `edge node edge-1 started; interval=10s crit=32 clear=30` unless the `.env` limits were changed |
| Telemetry | Edge logs `sampled edge-1-...`, and that same `reading_id` is stored by the backend |
| MQTT auth | Anonymous `mosquitto_pub` on 8883 with the Compose CA is refused |

`GET /readings` sorts by `recorded_at`. If Docker's clock later moves backward, an older reading with a later timestamp can still appear first. Confirm telemetry by matching the `reading_id` from the edge log, not only by the first row of `GET /readings`.

### Fresh-copy Compose result, 28 December 2026

A fresh copy of the project was started with `copy .env.example .env` and `docker compose up --build -d`. The command exited 0. Observed status:

| Service | Status | Ports |
|---|---|---|
| mosquitto | Up, healthy | `0.0.0.0:8883->8883` |
| prediction × 3 | Up, healthy | internal `8001` |
| backend | Up | internal `8000` |
| notification | Up | internal `8003` |
| gateway | Up | `0.0.0.0:8000->8000` |
| dashboard | Up | `0.0.0.0:5174->80` |
| edge | Up | none |

Gateway `/health` returned 200. Dashboard `/` returned 200. Edge logged `sampled edge-1-1798436592-13` and later readings. Those IDs were stored, including `edge-1-1798436592-13` through `edge-1-1798436622-16`. The dashboard signed in as `admin` and showed live `edge-1` temperature, a linear 15-minute forecast, and the cooling recommendation. Anonymous MQTT publish was refused with `not authorised`.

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

## MQTT security — confirmed

Mosquitto refused an anonymous publish. Compose clients use TLS on port 8883 with the generated CA file.

ACL checks used a subscriber, because `mosquitto_pub` can exit 0 even when the broker later drops a denied publish:

| Action | Result |
|---|---|
| Edge publishes `datacenter/events/alert/raised` | Notification subscriber received nothing |
| Backend publishes `datacenter/events/alert/raised` | Notification subscriber received the alert event |
| Notification publishes `datacenter/room1/readings` | Backend subscriber did not receive the reading |
| Edge publishes `datacenter/room1/readings` | Backend subscriber received the reading |
| Backend publishes `healthcheck/ping` | Allowed; this is the Compose healthcheck |
| Backend publishes `datacenter/events/reading/ack/{nodeId}` | Only that edge client can read its own ACK topic |

## Offline recovery — confirmed

These recovery checks were run on 28 December 2026 after the MQTT save-then-ACK path, the 20,000-message broker queue, SQLite WAL, the 5-second lock wait, and lock retry.

| Test | Published | Stored | Lost | Duplicates | Recovery |
|---|---:|---:|---:|---:|---|
| Queue over 1,000 while backend stopped | 1,100 | 1,100 | 0 | 0 | about 16 s |
| Queue 15,000 while backend stopped | 15,000 | 15,000 | 0 | 0 | about 18 s |
| Forced broker kill, about 47 s outage | 4 | 4 | 0 | 0 | about 13 s after broker start |
| Edge restart before acknowledgement | 5 | 5 | 0 | 0 | about 8 s after backend start |

The 15,000-reading run was published in batches of 100. A single `mosquitto_pub -l` of 15,000 lines exited 0 without sending every line, so that method was not used for the counted run. A retry of `q15f-1` stayed one row and created no alert.

An earlier broker-stop check also recovered buffered edge readings after Mosquitto restarted. During that outage the edge logged `buffered pending=... state=offline`. After the broker returned, the buffered `reading_id` values appeared in backend storage.

## Why QoS 1

Readings and alert events use MQTT QoS 1. The edge keeps a buffered reading until the backend acknowledges that the reading was saved. QoS 1 can deliver a reading more than once, and the backend already ignores a repeated `reading_id`. QoS 0 could drop a reading during a brief disconnect. QoS 2 would add extra handshake cost without helping this pipeline, because duplicate protection already exists.

## Why not blockchain

This system has one operator team, one broker, and one cloud store. Threshold changes and cooling decisions stay inside that trusted deployment. A blockchain would add consensus delay, extra services, and key management without giving the room a faster or more reliable cooling path. Duplicate protection, broker passwords, topic ACLs, and the existing audit observer already cover the integrity needs of this simulation. Smart contracts are out of scope.

## Prediction time

Prediction was timed on its own against `http://prediction:8001/predict` from the backend container. Wall time is the HTTP round trip. Model time is the `duration_ms` value returned by the service.

| Run | Calls | Errors | Wall p50 | Wall p95 | Wall p99 | Model p50 | Model p95 | Model p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Light, sequential | 40 | 0 | 6 ms | 10 ms | 153 ms | 0.49 ms | 1.12 ms | 2.18 ms |
| Under load, concurrency 8 | 240 | 0 | 14 ms | 62 ms | 117 ms | 0.47 ms | 2.14 ms | 2.83 ms |

The light sequential run reached two of the three copies. The loaded run reached all three: `85a2b26b3412` 103 calls, `bfb6b293c24c` 118 calls, and `4ecfe0e0e389` 19 calls.

## Load test

The gateway rate limit was raised to 20,000 requests per minute for this run, then restored to 100. The test posted 3,000 authenticated `/readings` requests at concurrency 8 on 28 December 2026, after the SQLite WAL and 5-second lock wait were in place.

| Measure | Result |
|---|---|
| Requests | 3000 |
| Concurrency | 8 |
| Elapsed | 15.372 s |
| Requests per second | 195.16 |
| p50 | 34 ms |
| p95 | 72 ms |
| p99 | 123 ms |
| Errors | 0 |
| Fallback forecasts | 0 |

All 3,000 requests succeeded and all 3,000 readings were stored. 2,911 forecasts used the live linear model. 89 readings were stored without a new forecast because a concurrent request had already stored a later `recorded_at` for the same node. After the run, the three prediction copies had `predictions_total` 1,136, 1,329, and 783, so every copy received requests.

Fallbacks were 0, so the 500 ms prediction timeout was left unchanged. A longer timeout was not tried.

## Forecast comparison

Repeat-last-reading, Linear, and Random Forest were scored on the same held-out series: seed 42, time split, 15-minute horizon, 444 samples. The cooling report includes these numbers.

| Method | MAE (°C) | RMSE (°C) |
|---|---|---|
| Repeat last reading | 1.3812 | 2.2557 |
| Linear | 1.3253 | 2.1659 |
| Random Forest | 1.3550 | 2.1865 |

On this held-out series, Linear has the lowest MAE and the lowest RMSE. It is the live model selected by `PREDICTION_MODEL=linear`. Energy figures in the cooling report are simulated estimates, not meter readings.

## Limits

- Storage is SQLite.
- Compose MQTT uses TLS on port 8883. A local process that leaves `MQTT_TLS` unset still uses plain MQTT on 1883.
- Sensor readings are simulated.
- There is no measured energy saving. The report estimates cooling energy from the simulated readings.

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
docker compose exec mosquitto mosquitto_pub -h 127.0.0.1 -p 8883 --cafile /mosquitto/certs/ca.crt -t datacenter/room1/readings -m "{}"
docker compose exec mosquitto mosquitto_sub -h 127.0.0.1 -p 8883 --cafile /mosquitto/certs/ca.crt -u notification -P notification-secret -t datacenter/events/alert/raised -C 1 -W 4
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

1. A fresh copy started with `docker compose up --build -d`. Edge readings reached backend storage. Anonymous MQTT publishing was refused. The dashboard signed in and showed live readings.
2. Impossible readings are rejected at the edge before buffering, and the reason is logged.
3. The local alarm starts at 32 °C, clears only below 30 °C, logs only transitions, and runs before publish.
4. `EDGE_CRIT_C` and `EDGE_CLEAR_C` come from `.env` and Compose.
5. Edge unit tests cover invalid readings, alarm start, alarm clear, and the rule that an invalid reading cannot start or clear the alarm.
6. Queued MQTT readings recovered after backend downtime, a broker kill, and an edge restart before acknowledgement.
7. Prediction time was measured alone, under light load, and under load. All three Prediction copies received requests.
8. The 3,000-request load test recorded RPS, p50, p95, p99, errors, and fallbacks. The gateway rate limit was restored to 100.
9. The report compares repeat-last-reading, Linear, and Random Forest on the same test data.
10. This document records the Device → Edge → Cloud path, the QoS 1 choice, the decision not to use blockchain, Compose success criteria, recovery counts, and the stated limits.
