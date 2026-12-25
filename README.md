# Data Center Cooling and Energy Optimization

Simulated edge–cloud system. An edge node collects temperature, humidity, and workload, stores each reading in a local SQLite buffer, and publishes it by MQTT. The cloud backend predicts room temperature, detects abnormal readings, suggests a cooling action, raises alerts, and shows the result on a web dashboard. It is a simulation and does not control real equipment.

The backend, edge node, and dashboard are written in TypeScript. Temperature prediction uses Python and scikit-learn, because that library is the ML stack for this system.

## Layout

```
data-center-monitoring/
  backend/     Express API and TypeScript client for the Python ML worker
  edge/        simulator, local buffer, MQTT publisher
  ml/          scikit-learn predictors, Factory Method creators, and the Python worker
  dashboard/   React dashboard
  infra/       Mosquitto config
```

The backend is a modular monolith. Dependencies point downward only: presentation → application → data access. Concrete classes are wired once in `backend/src/composition/container.ts`.

## Design

| Concern | How it is applied |
|---|---|
| Availability | The edge stores every reading locally before publish, then replays the buffer after reconnect |
| Reliability | Reading IDs are unique. A replayed reading is ignored by the backend. The buffer is marked sent only after the broker acknowledges publish |
| Security | Every route except login and health needs a token. Passwords are stored hashed. Only an admin can change thresholds |
| Scalability | Login state is in the token. Storage is behind repository interfaces, so the API stays stateless |
| Dependency inversion | `EdgeService` depends on `ReadingBuffer`, not on SQLite |
| Open/closed | A new temperature model is a new class behind `TemperaturePredictor`. The prediction service is not edited |
| Single responsibility | Alert checking, wording, storage, and notification are separate classes. `AlertService` only coordinates them |
| Singleton | One shared MQTT connection is used for live publish and buffer replay |
| Factory Method | `PredictionService.createPredictor()` creates the active model. `PREDICTION_MODEL` selects it |
| Builder | `ReportBuilder` assembles a report step by step and refuses an incomplete report |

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
$env:STORAGE = "sqlite"
npm start
```

In a second terminal:

```powershell
cd data-center-monitoring\dashboard
npm install
npm run dev
```

Open http://localhost:5173

Demo users:

- `admin` / `admin123`
- `operator` / `operator123`

The dashboard can send a normal reading or a temperature spike. The edge node can also publish if Mosquitto is running:

```powershell
cd data-center-monitoring\edge
npm install
$env:MQTT_HOST = "localhost"
npm start
```

Set `MQTT_ENABLED=true` on the backend so it consumes that topic.

## Tests

```powershell
cd backend
npm test

cd ..\edge
npm test

cd ..
$env:PYTHONPATH = (Get-Location).Path
.\.venv\Scripts\python.exe -m pytest ml\tests
```

## Docker Compose

```powershell
docker compose up --build
```
