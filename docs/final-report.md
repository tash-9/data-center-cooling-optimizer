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

## Why QoS 1

Readings and alert events use MQTT QoS 1. The edge marks a buffered reading sent only after the broker acknowledges publish. QoS 1 can deliver a reading more than once, and the backend already ignores a repeated `reading_id`. QoS 0 could drop a reading during a brief disconnect. QoS 2 would add extra handshake cost without helping this pipeline, because duplicate protection already exists.

## Why not blockchain

This system has one operator team, one broker, and one cloud store. Threshold changes and cooling decisions stay inside that trusted deployment. A blockchain would add consensus delay, extra services, and key management without giving the room a faster or more reliable cooling path. Duplicate protection, broker passwords, topic ACLs, and the existing audit observer already cover the integrity needs of this simulation. Smart contracts are out of scope.

## Offline recovery

Mosquitto was stopped while the edge kept sampling. The edge buffered readings and logged `state=offline`. After Mosquitto restarted, the edge published the live reading and replayed the buffer (`replayed=5`). The backend then stored the buffered reading IDs, including `edge-1-1798299196-10`, `edge-1-1798299206-11`, and `edge-1-1798299216-12`.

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

## Checks completed

1. `docker compose up --build -d` succeeded. Edge readings reached the API. Anonymous MQTT publish was refused.
2. Impossible readings are rejected at the edge before buffering, and the reason is logged.
3. The local alarm starts at 32 °C, clears only below 30 °C, logs only transitions, and runs before publish.
4. `EDGE_CRIT_C` and `EDGE_CLEAR_C` are Compose settings.
5. Edge unit tests cover invalid readings, alarm start, alarm clear, and the rule that an invalid reading cannot start or clear the alarm.
6. Buffered readings arrived after Mosquitto restarted.
7. The larger load test recorded RPS, p50, p95, p99, and errors.
8. The report compares repeat-last-reading, Linear, and Random Forest on the same test data.
9. This document records the Device → Edge → Cloud path, the QoS 1 choice, and the decision not to use blockchain.
