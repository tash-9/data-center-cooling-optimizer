# Data Center Cooling and Energy Optimization

Simulated edge–cloud system. An edge node collects temperature, humidity, and workload, rejects impossible readings, stores each valid reading in a local SQLite buffer, and publishes it by MQTT. The cloud backend predicts room temperature, detects abnormal readings, suggests a cooling action, raises alerts, and shows the result on a web dashboard. It is a simulation and does not control real equipment. The local edge alarm only writes a log. Its limits are separate from the dashboard thresholds.

The backend, edge node, dashboard, gateway, and notification service are written in TypeScript. Temperature prediction uses Python and scikit-learn, because that library is the ML stack for this system. The backend refuses to start unless `TOKEN_SECRET` (16+ characters), `ADMIN_PASSWORD`, and `OPERATOR_PASSWORD` are set. Empty values are rejected. `npm start` also reads `backend/.env` when that file exists. Login is rate-limited on the backend as well as the gateway.

## Layout

```
data-center-monitoring/
  gateway/                 JWT check, rate limit, and proxy
  backend/                 Express core API and TypeScript prediction client
  services/prediction/     FastAPI wrapper around the sklearn models
  services/notification/   MQTT alert consumer with its own SQLite file
  edge/                    simulator, local buffer, MQTT publisher
  ml/                      scikit-learn predictors, Factory Method creators, and the Python worker
  dashboard/               React dashboard
  infra/                   Mosquitto config
  docs/                    final report
```

The core backend is a modular monolith. Dependencies point downward only: presentation → application → data access. Concrete classes are wired once in `backend/src/composition/container.ts`.

## Design

| Concern | How it is applied |
|---|---|
| Availability | The edge stores every valid reading locally before publish, then replays the buffer after reconnect. A failed forecast falls back to the last reading |
| Reliability | Reading IDs are unique. A replayed reading is ignored by the backend. The edge keeps a reading until the backend acknowledges that it was saved. Notification ignores a repeated `alert_id` and severity pair |
| Security | The gateway and the core both require a token except login and health. Passwords are stored hashed. Only an admin can change thresholds |
| Scalability | Login state is in the token. Storage is behind repository interfaces. Prediction runs as its own process |
| Dependency inversion | `EdgeService` depends on `ReadingBuffer`, not on SQLite |
| Open/closed | A new temperature model is a new class behind `TemperaturePredictor`. The prediction service is not edited |
| Single responsibility | Alert checking, wording, storage, and notification are separate classes. `AlertService` only coordinates them |
| Singleton | One shared MQTT connection is used for live publish and buffer replay |
| Factory Method | `PredictionService.createPredictor()` creates the active model. `PREDICTION_MODEL` selects it |
| Builder | `ReportBuilder` assembles a report step by step and refuses an incomplete report |
| Circuit breaker | Three failures open the prediction breaker. After 10 seconds one trial call is allowed. One call times out after 500 ms |
| Bulkhead and retry | Concurrent prediction calls are capped. A failed call is retried before fallback |
| Event-driven alerts | A saved alert is published to `datacenter/events/alert/raised`. Notification reacts without editing `AlertService`. A warning that becomes critical is raised and published again |
| Security | Gateway login is rate-limited separately from signed-in users. Mosquitto needs a password and topic ACL |

## Run locally

Install the Python ML libraries once:

```powershell
cd data-center-monitoring
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ml\requirements.txt
```

Then start the API:

```powershell
cd data-center-monitoring\backend
npm install
copy .env.example .env
$env:STORAGE = "sqlite"
$env:TOKEN_SECRET = "change-me-in-real-use"
$env:ADMIN_PASSWORD = "admin123"
$env:OPERATOR_PASSWORD = "operator123"
$env:MQTT_USERNAME = "backend"
$env:MQTT_PASSWORD = "backend-secret"
npm start
```

In a second terminal:

```powershell
cd data-center-monitoring\dashboard
npm install
npm run dev
```

Open http://localhost:5173

Copy `.env.example` to `.env` before Docker Compose. Demo users come from that file:

- `admin` / value of `ADMIN_PASSWORD`
- `operator` / value of `OPERATOR_PASSWORD`

The login form starts empty.

The dashboard can send a normal reading or a temperature spike. The edge node can also publish if a local Mosquitto broker is running on port 1883 without TLS:

```powershell
cd data-center-monitoring\edge
npm install
$env:MQTT_HOST = "localhost"
$env:MQTT_PORT = "1883"
$env:MQTT_USERNAME = "edge"
$env:MQTT_PASSWORD = "edge-secret"
npm start
```

Set `MQTT_ENABLED=true`, `MQTT_USERNAME=backend`, and `MQTT_PASSWORD=backend-secret` on the backend so it consumes that topic. Set `MQTT_EVENTS_ENABLED=true` so raised alerts are published for the notification service. The notification service uses `MQTT_USERNAME=notification` and `MQTT_PASSWORD=notification-secret`.

Docker Compose is the usual demo path. Compose Mosquitto uses TLS on port 8883, and the Compose edge service already has `MQTT_TLS=true` and the CA file.

To run the extracted prediction service locally:

```powershell
cd data-center-monitoring
$env:PYTHONPATH = (Get-Location).Path
.\.venv\Scripts\python.exe -m uvicorn services.prediction.app:app --host 127.0.0.1 --port 8001
```

Then start the backend with `$env:PREDICTION_URL = "http://127.0.0.1:8001"`.

## Tests

```powershell
cd backend
npm test

cd ..\edge
npm test

cd ..\gateway
npm test

cd ..\services\notification
npm test

cd ..\..
$env:PYTHONPATH = (Get-Location).Path
.\.venv\Scripts\python.exe -m pytest ml\tests services\prediction\tests
```

## Docker Compose

```powershell
copy .env.example .env
docker compose up --build -d
docker compose ps
```

Compose succeeded when `docker compose ps` shows every service `Up`, Mosquitto and all three prediction copies `healthy`, gateway on port 8000, dashboard on port 5174, and Mosquitto TLS on port 8883. The core API, prediction service, and notification service stay on the internal network. Then check `GET http://127.0.0.1:8000/health`, the dashboard on port 5174, and an edge log line `sampled edge-1-...`. Match that `reading_id` in backend storage. Anonymous MQTT publishing must be refused. Prediction and Notification need `SERVICE_KEY` from `.env`. The edge alarm limits come from `EDGE_CRIT_C` and `EDGE_CLEAR_C`. The cooling report compares repeat-last-reading, Linear, and Random Forest on the same held-out test data. Energy figures in that report are simulated estimates, not meter readings. Full Compose, security, limit, and recovery checks are in `docs/final-report.md`.
