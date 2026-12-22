# Data Center Cooling and Energy Optimization

Group 13, Section B · CSC 4273 · AIUB

Simulated edge–cloud system. An edge node collects temperature, humidity, and workload, stores each reading in a local SQLite buffer, and publishes it by MQTT. The cloud backend predicts room temperature, detects abnormal readings, suggests a cooling action, raises alerts, and shows the result on a web dashboard. It is a simulation and does not control real equipment.

## Layout

```
data-center-monitoring/
  backend/     FastAPI API
  edge/        simulator, local buffer, MQTT publisher
  ml/          temperature predictors and model creation
  dashboard/   React dashboard
  infra/       Mosquitto config
```

The backend is a modular monolith. Dependencies point downward only: presentation → application → data access. Concrete classes are wired once in `backend/app/composition/container.py`.

## Design

| Concern | How it is applied |
|---|---|
| Availability | The edge stores every reading locally before publish, then replays the buffer after reconnect |
| Reliability | Reading IDs are unique. A replayed reading is ignored by the backend. The buffer is marked sent only after publish succeeds |
| Security | Every route except login and health needs a token. Passwords are stored hashed. Only an admin can change thresholds |
| Scalability | Login state is in the token. Storage is behind repository interfaces, so the API stays stateless |
| Dependency inversion | `EdgeService` depends on `ReadingBuffer`, not on SQLite |
| Open/closed | A new temperature model is a new class behind `TemperaturePredictor`. The prediction service is not edited |
| Single responsibility | Alert checking, wording, storage, and notification are separate classes. `AlertService` only coordinates them |
| Singleton | One shared MQTT connection is used for live publish and buffer replay |
| Factory Method | `PredictionService.create_predictor()` creates the active model. `PREDICTION_MODEL` selects it |
| Builder | `ReportBuilder` assembles a report step by step and refuses an incomplete report |

## Run locally

```powershell
cd data-center-monitoring
python -m venv .venv
.venv\Scripts\activate
pip install -r backend\requirements.txt
pip install -r edge\requirements.txt

cd backend
$env:STORAGE = "sqlite"
..\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

In a second terminal:

```powershell
cd dashboard
npm install
npm run dev
```

Open http://localhost:5173

Demo users:

- `admin` / `admin123`
- `operator` / `operator123`

The dashboard can send a normal reading or a temperature spike. The edge node can also publish if Mosquitto is running:

```powershell
cd edge
$env:MQTT_HOST = "localhost"
..\.venv\Scripts\python main.py
```

Set `MQTT_ENABLED=true` on the backend so it consumes that topic.

## Tests

```powershell
cd backend
..\.venv\Scripts\python -m pytest

cd ..\edge
..\.venv\Scripts\python -m pytest
```

## Docker Compose

```powershell
docker compose up --build
```
