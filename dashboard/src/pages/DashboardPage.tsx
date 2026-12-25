import { FormEvent, ReactNode, useEffect, useState } from "react";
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
  humidityHint,
  nodeLabel,
  temperatureCardHint,
  visibleAlerts,
  workloadHint,
} from "../lib/dashboardUi";
import { AlertItem, Reading, Session, Thresholds } from "../types";

interface DashboardPageProps {
  session: Session;
  onLogout: () => void;
}

const panelButtonClass =
  "h-11 rounded-lg border border-dc-border bg-white px-4 font-sans text-dc-ink hover:bg-dc-surface";
const primaryButtonClass =
  "h-11 rounded-lg border-0 bg-dc-primary px-4 font-sans font-semibold text-white hover:bg-dc-primary-hover";

function WarningIcon() {
  return (
    <svg
      aria-hidden
      width={32}
      height={32}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#8a4700"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3 2 20h20L12 3z" />
      <path d="M12 10v4M12 17v.5" />
    </svg>
  );
}

export default function DashboardPage({ session, onLogout }: DashboardPageProps) {
  const { readings, alerts, report, thresholds, error, lastUpdatedAt, refresh, setThresholds } =
    useDashboard(true);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState<"thresholds" | "report" | "demo" | null>(null);
  const [thresholdForm, setThresholdForm] = useState<Thresholds | null>(null);
  const [thresholdMessage, setThresholdMessage] = useState("");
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
    setMobileSection(null);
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

  function downloadReport() {
    const text = report?.summary || "No report yet.";
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "room-1-report.txt";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function statusBannerClass(kind: "ok" | "warning" | "critical") {
    if (kind === "critical") return "border-dc-crit bg-red-50 text-dc-ink";
    if (kind === "warning") return "border-dc-warn-border bg-dc-warn-bg text-dc-ink";
    return "border-dc-line bg-white text-dc-ink";
  }

  const thresholdsPanel =
    session.role === "admin" ? (
      <section className="flex flex-col gap-3 rounded-xl bg-white p-5">
        <h2 className="m-0 text-base font-semibold">Thresholds · admin only</h2>
        {thresholdForm ? (
          <form className="flex flex-col gap-3" onSubmit={(e) => void saveThresholds(e)}>
            <label className="flex items-center justify-between gap-3">
              Warning °C
              <input
                type="number"
                step="0.1"
                className="box-border h-11 w-24 rounded-lg border border-dc-border px-2.5 font-sans"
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
                className="box-border h-11 w-24 rounded-lg border border-dc-border px-2.5 font-sans"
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
                className="box-border h-11 w-24 rounded-lg border border-dc-border px-2.5 font-sans"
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
            {thresholdMessage ? <p className="m-0 text-sm text-dc-muted">{thresholdMessage}</p> : null}
          </form>
        ) : (
          <p className="m-0 text-dc-muted">Loading limits…</p>
        )}
      </section>
    ) : (
      <section className="flex flex-col gap-3 rounded-xl bg-white p-5">
        <h2 className="m-0 text-base font-semibold">Thresholds</h2>
        <p className="m-0 text-dc-muted">
          Warning {warnLimit} °C · Critical {critLimit} °C · Humidity {humidityLimit} %
        </p>
      </section>
    );

  const reportPanel = (
    <section className="flex flex-col gap-3 rounded-xl bg-white p-5">
      <h2 className="m-0 text-base font-semibold">Report</h2>
      <p className="m-0 leading-relaxed">{report?.summary || "No report yet."}</p>
      <button type="button" className={panelButtonClass} onClick={downloadReport}>
        Download report
      </button>
    </section>
  );

  const demoPanel = (
    <section className="flex flex-col gap-3 rounded-xl border border-dashed border-dc-border p-5">
      <h2 className="m-0 text-base font-semibold">Demo controls</h2>
      <p className="m-0 text-dc-muted">Send test readings to the simulator.</p>
      <button type="button" className={panelButtonClass} onClick={() => void sendSample(false)}>
        Send normal reading
      </button>
      <button type="button" className={panelButtonClass} onClick={() => void sendSample(true)}>
        Send temperature spike
      </button>
    </section>
  );

  return (
    <div className="min-h-screen bg-dc-surface text-dc-ink">
      <header className="bg-dc-navy text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="m-0 text-lg font-semibold sm:text-xl">Room 1 cooling</h1>
            <span className="text-[13px] text-dc-header-muted sm:text-sm">
              <span className="sm:hidden">Live · updated {formatSecondsAgo(lastUpdatedAt, now)}</span>
              <span className="hidden sm:inline">{nodeLabel(latest)} · Simulation only</span>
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
            nodeText={nodeLabel(latest)}
            panelButtonClass={panelButtonClass}
          />

          <div className="hidden flex-wrap items-center gap-4 sm:flex">
            <span className="flex items-center gap-2 text-sm">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-dc-live" />
              Live · updated {formatSecondsAgo(lastUpdatedAt, now)}
            </span>
            <span className="text-dc-header-muted">
              {session.username} ({session.role})
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="h-11 rounded-lg border border-dc-header-border bg-transparent px-4 font-sans text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:gap-4 sm:px-6 sm:py-6">
        {error ? (
          <p className="m-0 rounded-lg border border-dc-crit bg-red-50 px-4 py-3 text-dc-crit">{error}</p>
        ) : null}

        {roomStatus ? (
          <section
            aria-label="Room status"
            className={`flex flex-col gap-2 rounded-xl border px-4 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 sm:px-5 ${statusBannerClass(roomStatus.kind)}`}
          >
            {roomStatus.kind !== "ok" ? (
              <div className="hidden sm:block">
                <WarningIcon />
              </div>
            ) : null}
            <div className="flex min-w-[12rem] flex-1 flex-col gap-0.5">
              <strong
                className={`text-lg ${
                  roomStatus.kind === "critical"
                    ? "text-dc-crit"
                    : roomStatus.kind === "warning"
                      ? "text-dc-warn-title"
                      : "text-dc-ink"
                }`}
              >
                {roomStatus.title}
              </strong>
              <span className="leading-snug">{roomStatus.detail}</span>
            </div>
            <span className="text-dc-warn-title sm:text-inherit">
              Warning {warnLimit} °C · Critical {critLimit} °C
            </span>
          </section>
        ) : null}

        <section
          aria-label="Latest readings"
          className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] sm:gap-4"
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
            label="In 15 min"
            value={forecast !== undefined ? `${forecast} °C` : "—"}
            hint={forecastHint(readingList, forecast, readings?.latest_prediction?.model_name)}
            className="sm:hidden"
          />
          <div className="hidden sm:contents">
            <MetricCard
              label="15 min forecast"
              value={forecast !== undefined ? `${forecast} °C` : "—"}
              hint={forecastHint(readingList, forecast, readings?.latest_prediction?.model_name)}
            />
          </div>
          <MetricCard
            compact
            label="Humidity"
            value={latest ? `${latest.humidity_pct} %` : "—"}
            hint={humidityHint(latest?.humidity_pct, humidityLimit)}
          />
          <WorkloadMetric latest={latest} />
        </section>

        <TableauLayout
          readingList={readingList}
          forecast={forecast}
          displayedAlerts={displayedAlerts}
          alerts={alerts}
          alertsExpanded={alertsExpanded}
          onToggleAlerts={() => setAlertsExpanded((value) => !value)}
          panelButtonClass={panelButtonClass}
        />

        <div className="hidden grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4 sm:grid">
          {thresholdsPanel}
          {reportPanel}
          {demoPanel}
        </div>

        <div className="flex flex-col gap-2 sm:hidden">
          <MobileDrawer
            title="Thresholds (admin)"
            open={mobileSection === "thresholds"}
            onOpen={() => setMobileSection("thresholds")}
            onClose={() => setMobileSection(null)}
            panelButtonClass={panelButtonClass}
          >
            {thresholdsPanel}
          </MobileDrawer>
          <MobileDrawer
            title="Report"
            open={mobileSection === "report"}
            onOpen={() => setMobileSection("report")}
            onClose={() => setMobileSection(null)}
            panelButtonClass={panelButtonClass}
          >
            {reportPanel}
          </MobileDrawer>
          <MobileDrawer
            title="Demo controls"
            open={mobileSection === "demo"}
            onOpen={() => setMobileSection("demo")}
            onClose={() => setMobileSection(null)}
            panelButtonClass={panelButtonClass}
            dashed
          >
            {demoPanel}
          </MobileDrawer>
        </div>

        {readings?.latest_recommendation ? (
          <p className="m-0 text-center text-[13px] text-dc-muted sm:text-left">
            Cooling recommendation: {readings.latest_recommendation.action} —{" "}
            {readings.latest_recommendation.reason}
          </p>
        ) : null}
      </main>
    </div>
  );
}

function WorkloadMetric({ latest }: { latest: Reading | undefined }) {
  return (
    <>
      <MetricCard
        compact
        label="Workload"
        value={latest ? `${latest.workload_pct} %` : "—"}
        hint={workloadHint(latest?.workload_pct)}
        className="sm:hidden"
      />
      <div className="hidden sm:contents">
        <MetricCard
          label="Workload"
          value={latest ? `${latest.workload_pct} %` : "—"}
          hint={workloadHint(latest?.workload_pct)}
        >
          {latest ? (
            <div aria-hidden className="mt-1.5 h-2 rounded bg-dc-line">
              <div
                className="h-2 rounded bg-dc-primary"
                style={{ width: `${Math.min(100, latest.workload_pct)}%` }}
              />
            </div>
          ) : null}
        </MetricCard>
      </div>
    </>
  );
}

function TableauLayout({
  readingList,
  forecast,
  displayedAlerts,
  alerts,
  alertsExpanded,
  onToggleAlerts,
  panelButtonClass,
}: {
  readingList: Reading[];
  forecast: number | undefined;
  displayedAlerts: ReturnType<typeof visibleAlerts>;
  alerts: AlertItem[];
  alertsExpanded: boolean;
  onToggleAlerts: () => void;
  panelButtonClass: string;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:gap-4">
      <section className="flex min-w-0 flex-[999_1_600px] flex-col gap-3 rounded-xl bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="m-0 text-base font-semibold sm:hidden">Temperature trend</h2>
          <h2 className="m-0 hidden text-base font-semibold sm:block">
            Temperature, last 50 readings
          </h2>
          <span className="hidden text-[13px] text-dc-muted sm:inline">
            Solid: measured · Dashed: forecast
          </span>
        </div>
        <div className="sm:hidden">
          <TemperatureChart readings={readingList} forecastC={forecast} compact />
        </div>
        <div className="hidden sm:block">
          <TemperatureChart readings={readingList} forecastC={forecast} />
        </div>
      </section>

      <section className="flex min-w-[18rem] flex-1 flex-col gap-3 rounded-xl bg-white p-4 sm:p-5">
        <h2 className="m-0 text-base font-semibold">Alerts</h2>
        {displayedAlerts.length === 0 ? <p className="m-0 text-dc-muted">No alerts.</p> : null}
        {displayedAlerts.map((alert) => {
          const tone = alertTone(alert.severity);
          return (
            <div
              key={alert.alert_id}
              className="flex flex-col gap-1 border-b border-dc-line pb-3 last:border-b-0 last:pb-0"
            >
              <span
                className={`font-semibold ${
                  tone === "critical"
                    ? "text-dc-crit"
                    : tone === "warning"
                      ? "text-dc-warn-ink"
                      : "text-dc-ink"
                }`}
              >
                {alert.severity} · {formatAlertTime(alert.created_at)}
              </span>
              <span>{alert.message}</span>
              <span className="text-[13px] text-dc-muted">{alert.reading_id}</span>
            </div>
          );
        })}
        {alerts.length > 3 ? (
          <button type="button" className={panelButtonClass} onClick={onToggleAlerts}>
            {alertsExpanded ? "Show fewer alerts" : "View all alerts"}
          </button>
        ) : null}
      </section>
    </div>
  );
}

function AccountMenu({
  open,
  onToggle,
  onLogout,
  session,
  updatedLabel,
  nodeText,
  panelButtonClass,
}: {
  open: boolean;
  onToggle: () => void;
  onLogout: () => void;
  session: Session;
  updatedLabel: string;
  nodeText: string;
  panelButtonClass: string;
}) {
  return (
    <div className="relative sm:hidden">
      <button
        type="button"
        aria-label="Account menu"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-11 w-11 items-center justify-center rounded-lg border border-dc-header-border bg-transparent text-white"
      >
        <svg aria-hidden width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
        </svg>
      </button>
      {open ? (
        <div className="absolute right-0 top-[calc(100%+8px)] z-20 w-56 rounded-xl border border-dc-line bg-white p-3 text-dc-ink shadow-lg">
          <p className="m-0 text-sm text-dc-muted">{nodeText}</p>
          <p className="mt-1 text-sm text-dc-muted">Live · updated {updatedLabel}</p>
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

function MobileDrawer({
  title,
  open,
  onOpen,
  onClose,
  children,
  panelButtonClass,
  dashed = false,
}: {
  title: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  children: ReactNode;
  panelButtonClass: string;
  dashed?: boolean;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        className={`h-[52px] rounded-xl px-4 text-left font-semibold ${
          dashed
            ? "border border-dashed border-dc-border bg-transparent"
            : "border-0 bg-white"
        }`}
      >
        {title} ›
      </button>
      {open ? (
        <div className="fixed inset-0 z-30 bg-black/35" onClick={onClose} role="presentation">
          <div
            className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-auto rounded-t-2xl bg-dc-surface p-4"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-label={title}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="m-0 text-base font-semibold">{title}</h2>
              <button type="button" className={panelButtonClass} onClick={onClose}>
                Close
              </button>
            </div>
            {children}
          </div>
        </div>
      ) : null}
    </>
  );
}