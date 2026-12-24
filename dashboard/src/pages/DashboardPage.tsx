import StatCard from "../components/StatCard";
import { api } from "../services/api";
import { useDashboard } from "../hooks/useDashboard";
import { Session } from "../types";

interface DashboardPageProps {
  session: Session;
  onLogout: () => void;
}

export default function DashboardPage({ session, onLogout }: DashboardPageProps) {
  const { readings, alerts, report, error, refresh } = useDashboard(true);
  const latest = readings?.readings?.[readings.readings.length - 1];

  async function sendSample(spike: boolean) {
    const now = new Date();
    await api.ingest({
      reading_id: `dash-${now.getTime()}`,
      node_id: "dashboard-sim",
      temperature_c: spike ? 33.4 : 24.2,
      humidity_pct: 46,
      workload_pct: spike ? 88 : 52,
      recorded_at: now.toISOString(),
    });
    await refresh();
  }

  return (
    <main className="page">
      <header>
        <div>
          <h1>Room 1 cooling</h1>
          <p>
            Signed in as {session.username} ({session.role})
          </p>
        </div>
        <button onClick={onLogout}>Sign out</button>
      </header>

      {error ? <p className="error">{error}</p> : null}

      <section className="grid">
        <StatCard label="Temperature" value={latest ? `${latest.temperature_c} C` : "—"} />
        <StatCard label="Humidity" value={latest ? `${latest.humidity_pct} %` : "—"} />
        <StatCard label="Workload" value={latest ? `${latest.workload_pct} %` : "—"} />
        <StatCard
          label="15 min forecast"
          value={
            readings?.latest_prediction
              ? `${readings.latest_prediction.predicted_temp_c} C`
              : "—"
          }
          hint={readings?.latest_prediction?.model_name}
        />
      </section>

      <section className="panel">
        <h2>Cooling recommendation</h2>
        <p>
          {readings?.latest_recommendation
            ? `${readings.latest_recommendation.action}: ${readings.latest_recommendation.reason}`
            : "No recommendation yet."}
        </p>
        <div className="actions">
          <button onClick={() => void sendSample(false)}>Send normal reading</button>
          <button onClick={() => void sendSample(true)}>Send temperature spike</button>
        </div>
      </section>

      <section className="panel">
        <h2>Alerts</h2>
        {alerts.length === 0 ? <p>No alerts.</p> : null}
        <ul>
          {alerts.map((alert) => (
            <li key={alert.alert_id}>
              <strong>{alert.severity}</strong> {alert.message}
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <h2>Report</h2>
        <p>{report?.summary || "No report yet."}</p>
      </section>
    </main>
  );
}
