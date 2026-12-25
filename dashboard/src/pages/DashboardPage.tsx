import { FormEvent, useEffect, useState } from "react";
import MetricCard from "../components/MetricCard";
import TemperatureChart from "../components/TemperatureChart";
import { api } from "../services/api";
import { useDashboard } from "../hooks/useDashboard";
import {
  alertTone,
  buildRoomStatus,
  formatAlertTime,
  formatSecondsAgo,
  forecastHint,
  humanizeAlertMessage,
  humidityHint,
  nodeLabel,
  temperatureCardHint,
  visibleAlerts,
  workloadHint,
} from "../lib/dashboardUi";
import { buildReadableReport, downloadTextFile, readableReportSummary } from "../lib/reportDownload";
import { AlertItem, Session, Thresholds } from "../types";

interface DashboardPageProps {
  session: Session;
  onLogout: () => void;
}

const panelButtonClass =
  "h-11 rounded-xl border border-dc-border bg-white px-4 font-sans text-dc-ink hover:bg-dc-canvas";
const primaryButtonClass =
  "h-11 rounded-xl border-0 bg-dc-primary px-4 font-sans font-semibold text-white hover:bg-dc-primary-hover";
const cardClass = "rounded-2xl bg-dc-card p-5 shadow-dc-card ring-1 ring-dc-line";

export default function DashboardPage({ session, onLogout }: DashboardPageProps) {
  const { readings, alerts, report, thresholds, error, lastUpdatedAt, refresh, setThresholds } =
    useDashboard(true);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [thresholdForm, setThresholdForm] = useState<Thresholds | null>(null);
  const [thresholdMessage, setThresholdMessage] = useState("");
  const [reportMessage, setReportMessage] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [now, setNow] = useState(Date.now());

  const readingList = readings?.readings ?? [];
  const latest = readingList[readingList.length - 1];
  const forecast = readings?.latest_prediction?.predicted_temp_c;
  const warnLimit = thresholds?.temp_warn_c ?? 27;
  const critLimit = thresholds?.temp_crit_c ?? 32;
  const humidityLimit = thresholds?.humidity_warn_pct ?? 70;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (thresholds) setThresholdForm(thresholds);
  }, [thresholds]);

  const roomStatus = buildRoomStatus(
    latest,
    forecast,
    readings?.latest_recommendation,
    thresholds,
  );

  const tempHint = temperatureCardHint(latest?.temperature_c, warnLimit);
  const displayedAlerts = visibleAlerts(alerts, alertsExpanded);

  async function sendSample(spike: boolean) {
    const stamp = new Date();
    await api.ingest({
      reading_id: `dash-${stamp.getTime()}`,
      node_id: "dashboard-sim",
      temperature_c: spike ? 33.4 : 24.2,
      humidity_pct: 46,
      workload_pct: spike ? 88 : 52,
      recorded_at: stamp.toISOString(),
    });
    await refresh();
  }

  async function saveThresholds(event: FormEvent) {
    event.preventDefault();
    if (!thresholdForm || session.role !== "admin") return;
    try {
      const saved = await api.saveThresholds(thresholdForm);
      setThresholds(saved);
      setThresholdForm(saved);
      setThresholdMessage("Limits saved.");
      await refresh();
    } catch (err) {
      setThresholdMessage(err instanceof Error ? err.message : "Could not save limits");
    }
  }

  async function undoThresholds() {
    if (session.role !== "admin") return;
    try {
      const saved = await api.undoThresholds();
      setThresholds(saved);
      setThresholdForm(saved);
      setThresholdMessage("Last threshold change undone.");
      await refresh();
    } catch (err) {
      setThresholdMessage(err instanceof Error ? err.message : "Nothing to undo");
    }
  }

  async function acknowledgeAlert(alertId: string) {
    await api.acknowledge(alertId);
    await refresh();
  }

  async function resolveAlert(alertId: string) {
    await api.resolve(alertId);
    await refresh();
  }

  async function downloadReport() {
    setDownloading(true);
    setReportMessage("");
    try {
      const payload = await api.downloadReport();
      downloadTextFile("room-1-cooling-report.txt", buildReadableReport(payload));
      setReportMessage("Report downloaded.");
    } catch (err) {
      setReportMessage(err instanceof Error ? err.message : "Could not download the report");
    } finally {
      setDownloading(false);
    }
  }

  function statusBannerClass(kind: "ok" | "warning" | "critical") {
    if (kind === "critical") return "bg-dc-crit-bg ring-dc-crit/20";
    if (kind === "warning") return "bg-dc-warn-bg ring-dc-warn-border/70";
    return "bg-dc-ok-bg ring-dc-ok/15";
  }

  return (
    <div className="min-h-screen bg-dc-canvas text-dc-ink">
      <header className="bg-dc-navy text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="m-0 text-lg font-semibold sm:text-xl">Room 1 cooling</h1>
            <span className="text-[13px] text-dc-header-muted sm:text-sm">
              {nodeLabel(latest)} · Simulation
            </span>
          </div>

          <AccountMenu
            open={menuOpen}
            onToggle={() => setMenuOpen((value) => !value)}
            onLogout={() => {
              setMenuOpen(false);
              onLogout();
            }}
            session={session}
            updatedLabel={formatSecondsAgo(lastUpdatedAt, now)}
            panelButtonClass={panelButtonClass}
          />

          <div className="hidden flex-wrap items-center gap-4 sm:flex">
            <span className="flex items-center gap-2 text-sm text-dc-header-muted">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-dc-live" />
              Live · updated {formatSecondsAgo(lastUpdatedAt, now)}
            </span>
            <span className="text-sm text-dc-header-muted">
              {session.username} ({session.role})
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="h-11 rounded-xl border border-dc-header-border bg-transparent px-4 font-sans text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-5 sm:gap-5 sm:px-6 sm:py-7">
        {error ? (
          <p className="m-0 rounded-2xl bg-dc-crit-bg px-4 py-3 text-dc-crit ring-1 ring-dc-crit/20">{error}</p>
        ) : null}

        {roomStatus ? (
          <section
            aria-label="Room status"
            className={`flex flex-col gap-2 rounded-2xl px-4 py-4 shadow-dc-card ring-1 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${statusBannerClass(roomStatus.kind)}`}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <strong
                className={`text-lg ${
                  roomStatus.kind === "critical"
                    ? "text-dc-crit"
                    : roomStatus.kind === "warning"
                      ? "text-dc-warn-title"
                      : "text-dc-ok"
                }`}
              >
                {roomStatus.title}
              </strong>
              <span className="leading-relaxed text-dc-ink">{roomStatus.detail}</span>
            </div>
            <span className="text-sm text-dc-muted">
              Warning {warnLimit} °C · Critical {critLimit} °C
            </span>
          </section>
        ) : null}

        <section
          aria-label="Latest readings"
          className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4"
        >
          <MetricCard
            compact
            label="Temperature"
            value={latest ? `${latest.temperature_c} °C` : "—"}
            hint={latest ? tempHint.text : undefined}
            warn={tempHint.warnTone}
          />
          <MetricCard
            compact
            label="15 min forecast"
            value={forecast !== undefined ? `${forecast} °C` : "—"}
            hint={forecastHint(
              readingList,
              forecast,
              readings?.latest_prediction?.model_name,
              readings?.latest_prediction?.duration_ms,
            )}
          />
          <MetricCard
            compact
            label="Humidity"
            value={latest ? `${latest.humidity_pct} %` : "—"}
            hint={humidityHint(latest?.humidity_pct, humidityLimit)}
          />
          <MetricCard
            compact
            label="Workload"
            value={latest ? `${latest.workload_pct} %` : "—"}
            hint={workloadHint(latest?.workload_pct)}
          >
            {latest ? (
              <div aria-hidden className="mt-1 h-1.5 rounded-full bg-dc-line">
                <div
                  className="h-1.5 rounded-full bg-dc-primary"
                  style={{ width: `${Math.min(100, latest.workload_pct)}%` }}
                />
              </div>
            ) : null}
          </MetricCard>
        </section>

        <div className="flex flex-col gap-4 lg:flex-row">
          <section className={`flex min-w-0 flex-[1.6] flex-col gap-3 ${cardClass}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="m-0 text-base font-semibold">Temperature trend</h2>
              <span className="text-[13px] text-dc-muted">Last 50 readings</span>
            </div>
            <TemperatureChart
              readings={readingList}
              forecastC={forecast}
              warnC={warnLimit}
              critC={critLimit}
            />
          </section>

          <section className={`flex min-w-0 flex-1 flex-col gap-3 ${cardClass}`}>
            <h2 className="m-0 text-base font-semibold">Alerts</h2>
            {displayedAlerts.length === 0 ? <p className="m-0 text-dc-muted">No alerts.</p> : null}
            {displayedAlerts.map((alert) => (
              <AlertRow
                key={alert.alert_id}
                alert={alert}
                panelButtonClass={panelButtonClass}
                onAcknowledge={() => void acknowledgeAlert(alert.alert_id)}
                onResolve={() => void resolveAlert(alert.alert_id)}
              />
            ))}
            {alerts.length > 3 ? (
              <button type="button" className={panelButtonClass} onClick={() => setAlertsExpanded((value) => !value)}>
                {alertsExpanded ? "Show fewer alerts" : "View all alerts"}
              </button>
            ) : null}
          </section>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {session.role === "admin" ? (
            <section className={`flex flex-col gap-3 ${cardClass}`}>
              <h2 className="m-0 text-base font-semibold">Thresholds</h2>
              <p className="m-0 text-sm text-dc-muted">Admin only</p>
              {thresholdForm ? (
                <form className="flex flex-col gap-3" onSubmit={(e) => void saveThresholds(e)}>
                  <label className="flex items-center justify-between gap-3">
                    Warning °C
                    <input
                      type="number"
                      step="0.1"
                      className="box-border h-11 w-24 rounded-xl border border-dc-border bg-white px-2.5 font-sans"
                      value={thresholdForm.temp_warn_c}
                      onChange={(e) =>
                        setThresholdForm({ ...thresholdForm, temp_warn_c: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    Critical °C
                    <input
                      type="number"
                      step="0.1"
                      className="box-border h-11 w-24 rounded-xl border border-dc-border bg-white px-2.5 font-sans"
                      value={thresholdForm.temp_crit_c}
                      onChange={(e) =>
                        setThresholdForm({ ...thresholdForm, temp_crit_c: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    Humidity %
                    <input
                      type="number"
                      step="1"
                      className="box-border h-11 w-24 rounded-xl border border-dc-border bg-white px-2.5 font-sans"
                      value={thresholdForm.humidity_warn_pct}
                      onChange={(e) =>
                        setThresholdForm({
                          ...thresholdForm,
                          humidity_warn_pct: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <button type="submit" className={primaryButtonClass}>
                    Save limits
                  </button>
                  <button type="button" className={panelButtonClass} onClick={() => void undoThresholds()}>
                    Undo last change
                  </button>
                  {thresholdMessage ? <p className="m-0 text-sm text-dc-muted">{thresholdMessage}</p> : null}
                </form>
              ) : (
                <p className="m-0 text-dc-muted">Loading limits…</p>
              )}
            </section>
          ) : (
            <section className={`flex flex-col gap-3 ${cardClass}`}>
              <h2 className="m-0 text-base font-semibold">Thresholds</h2>
              <p className="m-0 text-dc-muted">
                Warning {warnLimit} °C · Critical {critLimit} °C · Humidity {humidityLimit} %
              </p>
            </section>
          )}

          <section className={`flex flex-col gap-3 ${cardClass}`}>
            <h2 className="m-0 text-base font-semibold">Report</h2>
            <p className="m-0 leading-relaxed text-dc-ink">{readableReportSummary(report)}</p>
            <button
              type="button"
              className={primaryButtonClass}
              disabled={downloading}
              onClick={() => void downloadReport()}
            >
              {downloading ? "Preparing report…" : "Download report"}
            </button>
            {reportMessage ? <p className="m-0 text-sm text-dc-muted">{reportMessage}</p> : null}
          </section>

          <section className={`flex flex-col gap-3 ${cardClass}`}>
            <h2 className="m-0 text-base font-semibold">Demo controls</h2>
            <p className="m-0 text-sm leading-relaxed text-dc-muted">
              Send a sample reading to see how the room responds.
            </p>
            <button type="button" className={panelButtonClass} onClick={() => void sendSample(false)}>
              Send normal reading
            </button>
            <button type="button" className={panelButtonClass} onClick={() => void sendSample(true)}>
              Send temperature spike
            </button>
          </section>
        </div>

      </main>
    </div>
  );
}

function AlertRow({
  alert,
  panelButtonClass,
  onAcknowledge,
  onResolve,
}: {
  alert: AlertItem;
  panelButtonClass: string;
  onAcknowledge: () => void;
  onResolve: () => void;
}) {
  const tone = alertTone(alert.severity);
  return (
    <div className="flex flex-col gap-1.5 border-b border-dc-line pb-3 last:border-b-0 last:pb-0">
      <span
        className={`text-sm font-semibold capitalize ${
          tone === "critical" ? "text-dc-crit" : tone === "warning" ? "text-dc-warn-ink" : "text-dc-ink"
        }`}
      >
        {alert.severity} · {formatAlertTime(alert.created_at)}
      </span>
      <span className="leading-relaxed">{humanizeAlertMessage(alert.message)}</span>
      <span className="text-[13px] capitalize text-dc-muted">{alert.status || "raised"}</span>
      <div className="flex flex-wrap gap-2">
        {(alert.status || "raised") === "raised" ? (
          <button type="button" className={panelButtonClass} onClick={onAcknowledge}>
            Acknowledge
          </button>
        ) : null}
        {alert.status === "acknowledged" ? (
          <button type="button" className={panelButtonClass} onClick={onResolve}>
            Resolve
          </button>
        ) : null}
      </div>
    </div>
  );
}

function AccountMenu({
  open,
  onToggle,
  onLogout,
  session,
  updatedLabel,
  panelButtonClass,
}: {
  open: boolean;
  onToggle: () => void;
  onLogout: () => void;
  session: Session;
  updatedLabel: string;
  panelButtonClass: string;
}) {
  return (
    <div className="relative sm:hidden">
      <button
        type="button"
        aria-label="Account menu"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-11 w-11 items-center justify-center rounded-xl border border-dc-header-border bg-transparent text-white"
      >
        <svg aria-hidden width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
        </svg>
      </button>
      {open ? (
        <div className="absolute right-0 top-[calc(100%+8px)] z-20 w-56 rounded-2xl bg-dc-card p-3 text-dc-ink shadow-dc-card ring-1 ring-dc-line">
          <p className="m-0 text-sm text-dc-muted">Live · updated {updatedLabel}</p>
          <p className="mt-2 text-sm">
            {session.username} ({session.role})
          </p>
          <button type="button" className={`${panelButtonClass} mt-3 w-full`} onClick={onLogout}>
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}
