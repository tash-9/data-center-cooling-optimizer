import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import MetricCard from "../components/MetricCard";
import TemperatureChart from "../components/TemperatureChart";
import { api } from "../services/api";
import { useDashboard } from "../hooks/useDashboard";
import {
  alertTone,
  buildRoomStatus,
  formatAlertWhen,
  freshnessKind,
  freshnessLabel,
  forecastHint,
  humanizeAction,
  humanizeAlertMessage,
  humidityHint,
  parseThresholdDraft,
  temperatureCardHint,
  visibleAlerts,
  workloadHint,
} from "../lib/dashboardUi";
import { buildReadableReport, downloadTextFile, readableReportSummary } from "../lib/reportDownload";
import { AlertItem, ChartRange, NodeSummary, Session, Thresholds } from "../types";

interface DashboardPageProps {
  session: Session;
  onLogout: () => void;
}

const panelButtonClass =
  "h-11 rounded-xl border border-dc-border bg-dc-canvas px-4 font-sans text-dc-ink hover:bg-dc-line";
const primaryButtonClass =
  "h-11 rounded-xl border-0 bg-dc-primary px-4 font-sans font-semibold text-white hover:bg-dc-primary-hover disabled:opacity-50";
const cardClass = "rounded-2xl bg-dc-card p-5 shadow-dc-card ring-1 ring-dc-line";

export default function DashboardPage({ session, onLogout }: DashboardPageProps) {
  const [nodeId, setNodeId] = useState("");
  const [range, setRange] = useState<ChartRange>("1h");
  const {
    readings,
    alerts,
    openAlertCount,
    report,
    thresholds,
    error,
    requestFailed,
    loading,
    refresh,
    refreshReport,
    setThresholds,
  } = useDashboard(true, nodeId, range);
  const [alertsExpanded, setAlertsExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [thresholdDraft, setThresholdDraft] = useState({
    temp_warn_c: "27",
    temp_crit_c: "32",
    humidity_warn_pct: "70",
  });
  const [thresholdMessage, setThresholdMessage] = useState("");
  const [reportMessage, setReportMessage] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [demoMode, setDemoMode] = useState(() => localStorage.getItem("dc_demo") === "1");
  const [showTable, setShowTable] = useState(false);
  const [compactChart, setCompactChart] = useState(
    typeof window !== "undefined" ? window.innerWidth < 640 : false,
  );
  const [now, setNow] = useState(Date.now());
  const [actionError, setActionError] = useState("");
  const [busyAction, setBusyAction] = useState("");

  const nodeReady = !nodeId || !readings?.selected_node_id || readings.selected_node_id === nodeId;
  const readingList = nodeReady ? (readings?.readings ?? []) : [];
  const latest = nodeReady ? (readings?.latest_reading ?? readingList[readingList.length - 1]) : undefined;
  const forecast = nodeReady ? readings?.latest_prediction?.predicted_temp_c : undefined;
  const warnLimit = thresholds?.temp_warn_c ?? 27;
  const critLimit = thresholds?.temp_crit_c ?? 32;
  const humidityLimit = thresholds?.humidity_warn_pct ?? 70;
  const selectedNode = nodeId || readings?.selected_node_id || latest?.node_id || "";
  const freshnessStamp = latest?.received_at ?? latest?.recorded_at;
  const freshness = freshnessKind(freshnessStamp, requestFailed, now);
  const freshnessText = freshnessLabel(freshness, freshnessStamp, now);
  const parsedThresholds = parseThresholdDraft(thresholdDraft);
  const criticalOpen = alerts.some(
    (alert) => alert.severity.toLowerCase().includes("crit") && (alert.status || "raised") !== "resolved",
  );

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)");
    const update = () => setCompactChart(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!nodeId && readings?.selected_node_id) setNodeId(readings.selected_node_id);
  }, [nodeId, readings?.selected_node_id]);

  const thresholdKey = thresholds
    ? `${thresholds.temp_warn_c}:${thresholds.temp_crit_c}:${thresholds.humidity_warn_pct}`
    : "";

  useEffect(() => {
    if (!thresholds) return;
    setThresholdDraft({
      temp_warn_c: String(thresholds.temp_warn_c),
      temp_crit_c: String(thresholds.temp_crit_c),
      humidity_warn_pct: String(thresholds.humidity_warn_pct),
    });
  }, [thresholdKey]);

  useEffect(() => {
    if (!thresholdMessage) return;
    const timer = window.setTimeout(() => setThresholdMessage(""), 5000);
    return () => window.clearTimeout(timer);
  }, [thresholdMessage]);

  const roomStatus = nodeReady
    ? buildRoomStatus(latest, forecast, readings?.latest_recommendation, thresholds, alerts, readings?.room_status?.severity)
    : null;
  const tempHint = temperatureCardHint(latest?.temperature_c, warnLimit);
  const displayedAlerts = visibleAlerts(alerts, alertsExpanded);
  const nodes = readings?.nodes ?? [];

  const thresholdChanges = useMemo(() => {
    if (!thresholds || !parsedThresholds.ok) return [];
    const next = parsedThresholds.value;
    const changes: string[] = [];
    if (next.temp_warn_c !== thresholds.temp_warn_c) {
      changes.push(`Warning ${thresholds.temp_warn_c} → ${next.temp_warn_c}`);
    }
    if (next.temp_crit_c !== thresholds.temp_crit_c) {
      changes.push(`Critical ${thresholds.temp_crit_c} → ${next.temp_crit_c}`);
    }
    if (next.humidity_warn_pct !== thresholds.humidity_warn_pct) {
      changes.push(`Humidity ${thresholds.humidity_warn_pct} → ${next.humidity_warn_pct}`);
    }
    return changes;
  }, [parsedThresholds, thresholds]);

  async function runAction(label: string, work: () => Promise<void>) {
    setBusyAction(label);
    setActionError("");
    try {
      await work();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : `Could not ${label}`);
    } finally {
      setBusyAction("");
    }
  }

  async function sendSample(spike: boolean) {
    const stamp = new Date();
    await runAction(spike ? "send the temperature spike" : "send a normal reading", async () => {
      await api.ingest({
        reading_id: `dash-${stamp.getTime()}`,
        node_id: selectedNode || "dashboard-sim",
        temperature_c: spike ? 33.4 : 24.2,
        humidity_pct: 46,
        workload_pct: spike ? 88 : 52,
        recorded_at: stamp.toISOString(),
      });
      await refresh();
    });
  }

  async function saveThresholds(event: FormEvent) {
    event.preventDefault();
    if (session.role !== "admin" || !parsedThresholds.ok || thresholdChanges.length === 0) return;
    const confirmed = window.confirm(`Save these limit changes?\n${thresholdChanges.join("\n")}`);
    if (!confirmed) return;
    try {
      const saved = await api.saveThresholds(parsedThresholds.value);
      setThresholds(saved);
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
      setThresholdMessage("Last threshold change undone.");
      await refresh();
    } catch (err) {
      setThresholdMessage(err instanceof Error ? err.message : "Nothing to undo");
    }
  }

  async function acknowledgeAlert(alertId: string) {
    await runAction("acknowledge the alert", async () => {
      await api.acknowledge(alertId);
      await refresh();
    });
  }

  async function resolveAlert(alertId: string) {
    await runAction("resolve the alert", async () => {
      await api.resolve(alertId);
      await refresh();
    });
  }

  async function decideRecommendation(decision: "accepted" | "declined") {
    const recommendation = readings?.latest_recommendation;
    if (!recommendation || !selectedNode || session.role !== "admin") return;
    await runAction(`${decision} the recommendation`, async () => {
      await api.decideRecommendation({
        reading_id: recommendation.reading_id,
        node_id: selectedNode,
        decision,
      });
      await refresh();
    });
  }

  async function downloadReport() {
    setDownloading(true);
    setReportMessage("");
    try {
      const payload = await api.downloadReport(selectedNode || undefined);
      downloadTextFile(`${selectedNode || "all-rooms"}-cooling-report.txt`, buildReadableReport(payload));
      setReportMessage("Report downloaded.");
      await refreshReport();
    } catch (err) {
      setReportMessage(err instanceof Error ? err.message : "Could not download the report");
    } finally {
      setDownloading(false);
    }
  }

  function statusBannerClass(kind: "ok" | "warning" | "critical") {
    if (kind === "critical") return "bg-dc-crit-bg ring-dc-crit/30";
    if (kind === "warning") return "bg-dc-warn-bg ring-dc-warn-border/70";
    return "bg-dc-ok-bg ring-dc-ok/20";
  }

  const freshnessDot =
    freshness === "live"
      ? "bg-dc-live"
      : freshness === "stale"
        ? "bg-dc-stale"
        : freshness === "server"
          ? "bg-dc-warn-ink"
          : "bg-dc-offline";

  return (
    <div className="min-h-screen bg-dc-canvas text-dc-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-dc-card focus:px-3 focus:py-2"
      >
        Skip to room status
      </a>
      <header className="bg-dc-navy text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="m-0 text-lg font-semibold sm:text-xl">Cooling monitor</h1>
            <span className="break-all text-[13px] text-dc-header-muted sm:text-sm">
              {selectedNode ? `Node ${selectedNode}` : "Waiting for readings"} · Simulation
            </span>
          </div>

          <div className="flex items-center gap-3 sm:hidden">
            <span className="flex items-center gap-2 text-sm text-dc-header-muted">
              <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${freshnessDot}`} />
              <span className="max-w-[11rem] truncate">{freshnessText}</span>
            </span>
            <span
              className="rounded-full bg-dc-card px-2.5 py-1 text-sm text-dc-ink"
              aria-label={`${openAlertCount} open alert${openAlertCount === 1 ? "" : "s"}`}
            >
              {openAlertCount}
            </span>
            <AccountMenu
              open={menuOpen}
              onToggle={() => setMenuOpen((value) => !value)}
              onClose={() => setMenuOpen(false)}
              onLogout={() => {
                setMenuOpen(false);
                onLogout();
              }}
              session={session}
              freshnessText={freshnessText}
              openAlertCount={openAlertCount}
              panelButtonClass={panelButtonClass}
            />
          </div>

          <div className="hidden flex-wrap items-center gap-4 sm:flex">
            <span className="flex items-center gap-2 text-sm text-dc-header-muted">
              <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${freshnessDot}`} />
              {freshnessText}
            </span>
            <span className="rounded-full bg-dc-card px-2.5 py-1 text-sm text-dc-ink">
              {openAlertCount} open alert{openAlertCount === 1 ? "" : "s"}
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

      <main id="main" className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-5 sm:gap-5 sm:px-6 sm:py-7">
        <div className="sr-only" aria-live={criticalOpen ? "assertive" : "polite"}>
          {roomStatus ? `${roomStatus.title}. ${roomStatus.detail}` : ""}
          {criticalOpen ? " Critical alert is open." : ""}
        </div>

        {error && error !== "Session expired" ? (
          <p className="m-0 rounded-2xl bg-dc-crit-bg px-4 py-3 text-dc-crit ring-1 ring-dc-crit/20">{error}</p>
        ) : null}
        {actionError ? (
          <p className="m-0 rounded-2xl bg-dc-crit-bg px-4 py-3 text-dc-crit ring-1 ring-dc-crit/20">{actionError}</p>
        ) : null}
        {loading || !nodeReady ? (
          <p className="m-0 rounded-2xl bg-dc-card px-4 py-3 text-dc-muted ring-1 ring-dc-line">Loading node data…</p>
        ) : null}

        {nodes.length > 1 ? (
          <section aria-label="Rooms overview" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {nodes.map((node) => (
              <RoomTile
                key={node.node_id}
                node={node}
                selected={node.node_id === selectedNode}
                onSelect={() => setNodeId(node.node_id)}
              />
            ))}
          </section>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-dc-muted">
            Node
            <select
              className="h-11 max-w-full min-w-0 rounded-xl border border-dc-border bg-dc-card px-3 text-dc-ink"
              value={selectedNode}
              onChange={(event) => setNodeId(event.target.value)}
            >
              {(nodes.length ? nodes : [{ node_id: selectedNode || "edge-1" }]).map((node) => (
                <option key={node.node_id} value={node.node_id}>
                  {node.node_id}
                </option>
              ))}
            </select>
          </label>
          <label className="ml-auto flex items-center gap-2 text-sm text-dc-muted">
            <input
              type="checkbox"
              checked={demoMode}
              onChange={(event) => {
                setDemoMode(event.target.checked);
                localStorage.setItem("dc_demo", event.target.checked ? "1" : "0");
              }}
            />
            Demo mode
          </label>
        </div>

        {roomStatus ? (
          <section
            aria-label="Room status"
            className={`sticky top-0 z-10 flex flex-col gap-2 rounded-2xl px-4 py-4 shadow-dc-card ring-1 sm:static sm:flex-row sm:items-center sm:justify-between sm:px-5 ${statusBannerClass(roomStatus.kind)}`}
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

        <section aria-label="Latest readings" className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
          <MetricCard
            compact
            label="Temperature"
            value={latest ? `${latest.temperature_c} °C` : "—"}
            hint={latest ? `${tempHint.text} · ${formatAlertWhen(latest.recorded_at, now)}` : undefined}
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

        <section className={`flex flex-col gap-3 ${cardClass}`}>
          <h2 className="m-0 text-base font-semibold">Cooling recommendation</h2>
          {nodeReady && readings?.latest_recommendation ? (
            <>
              <p className="m-0 text-lg font-semibold">
                {humanizeAction(readings.latest_recommendation.action)}
              </p>
              <p className="m-0 leading-relaxed text-dc-muted">{readings.latest_recommendation.reason}</p>
              {readings.latest_recommendation.decision ? (
                <p className="m-0 text-sm capitalize text-dc-muted">
                  Administrator {readings.latest_recommendation.decision} this action.
                </p>
              ) : session.role === "admin" ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={primaryButtonClass}
                    disabled={Boolean(busyAction)}
                    onClick={() => void decideRecommendation("accepted")}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className={panelButtonClass}
                    disabled={Boolean(busyAction)}
                    onClick={() => void decideRecommendation("declined")}
                  >
                    Decline
                  </button>
                </div>
              ) : (
                <p className="m-0 text-sm text-dc-muted">Waiting for an administrator decision.</p>
              )}
            </>
          ) : (
            <p className="m-0 text-dc-muted">No recommendation yet.</p>
          )}
        </section>

        <div className="flex flex-col gap-4 md:grid md:grid-cols-2 lg:flex lg:flex-row">
          <section className={`flex min-w-0 flex-[1.6] flex-col gap-3 ${cardClass}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-base font-semibold">Temperature trend</h2>
              <div className="flex flex-wrap gap-2">
                {(["15m", "1h", "6h"] as ChartRange[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={range === value}
                    className={`h-11 rounded-xl px-3 text-sm ${
                      range === value ? "bg-dc-primary text-white" : "border border-dc-border bg-dc-canvas"
                    }`}
                    onClick={() => setRange(value)}
                  >
                    {value === "15m" ? "15 min" : value === "1h" ? "1 h" : "6 h"}
                  </button>
                ))}
                <button type="button" className={panelButtonClass} onClick={() => setShowTable((value) => !value)}>
                  {showTable ? "View as chart" : "View as table"}
                </button>
              </div>
            </div>
            {showTable ? (
              <div className="overflow-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <caption className="sr-only">Temperature readings for the selected range</caption>
                  <thead>
                    <tr className="border-b border-dc-line text-dc-muted">
                      <th className="py-2 pr-3 font-medium">Time</th>
                      <th className="py-2 pr-3 font-medium">Temperature</th>
                      <th className="py-2 font-medium">Humidity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {readingList.map((reading) => (
                      <tr key={reading.reading_id} className="border-b border-dc-line">
                        <td className="py-2 pr-3">{new Date(reading.recorded_at).toLocaleString()}</td>
                        <td className="py-2 pr-3">{reading.temperature_c} °C</td>
                        <td className="py-2">{reading.humidity_pct} %</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <TemperatureChart
                readings={readingList}
                forecastC={forecast}
                warnC={warnLimit}
                critC={critLimit}
                compact={compactChart}
              />
            )}
          </section>

          <section className={`flex min-w-0 flex-1 flex-col gap-3 ${cardClass}`}>
            <h2 className="m-0 text-base font-semibold">Alerts</h2>
            {displayedAlerts.length === 0 ? <p className="m-0 text-dc-muted">No alerts.</p> : null}
            {displayedAlerts.map((alert) => (
              <AlertRow
                key={alert.alert_id}
                alert={alert}
                now={now}
                panelButtonClass={panelButtonClass}
                busy={Boolean(busyAction)}
                onAcknowledge={() => void acknowledgeAlert(alert.alert_id)}
                onResolve={() => void resolveAlert(alert.alert_id)}
              />
            ))}
            {alerts.length > 4 ? (
              <button type="button" className={panelButtonClass} onClick={() => setAlertsExpanded((value) => !value)}>
                {alertsExpanded ? "Show fewer alerts" : "View all alerts"}
              </button>
            ) : null}
          </section>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {session.role === "admin" ? (
            <section className={`flex flex-col gap-3 ${cardClass}`}>
              <h2 className="m-0 text-base font-semibold">Thresholds</h2>
              <p className="m-0 text-sm text-dc-muted">Admin only</p>
              <form className="flex flex-col gap-3" onSubmit={(e) => void saveThresholds(e)}>
                <label className="flex items-center justify-between gap-3">
                  Warning °C
                  <input
                    type="number"
                    step="0.1"
                    className="box-border h-11 w-24 rounded-xl border border-dc-border bg-dc-canvas px-2.5 font-sans text-dc-ink"
                    value={thresholdDraft.temp_warn_c}
                    onChange={(e) => {
                      setThresholdMessage("");
                      setThresholdDraft({ ...thresholdDraft, temp_warn_c: e.target.value });
                    }}
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  Critical °C
                  <input
                    type="number"
                    step="0.1"
                    className="box-border h-11 w-24 rounded-xl border border-dc-border bg-dc-canvas px-2.5 font-sans text-dc-ink"
                    value={thresholdDraft.temp_crit_c}
                    onChange={(e) => {
                      setThresholdMessage("");
                      setThresholdDraft({ ...thresholdDraft, temp_crit_c: e.target.value });
                    }}
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  Humidity %
                  <input
                    type="number"
                    step="1"
                    className="box-border h-11 w-24 rounded-xl border border-dc-border bg-dc-canvas px-2.5 font-sans text-dc-ink"
                    value={thresholdDraft.humidity_warn_pct}
                    onChange={(e) => {
                      setThresholdMessage("");
                      setThresholdDraft({ ...thresholdDraft, humidity_warn_pct: e.target.value });
                    }}
                  />
                </label>
                {!parsedThresholds.ok ? <p className="m-0 text-sm text-dc-crit">{parsedThresholds.error}</p> : null}
                {thresholdChanges.length ? (
                  <p className="m-0 text-sm text-dc-muted">{thresholdChanges.join(" · ")}</p>
                ) : null}
                <button
                  type="submit"
                  className={primaryButtonClass}
                  disabled={!parsedThresholds.ok || thresholdChanges.length === 0}
                >
                  Save limits
                </button>
                <button type="button" className={panelButtonClass} onClick={() => void undoThresholds()}>
                  Undo last change
                </button>
                {thresholdMessage ? <p className="m-0 text-sm text-dc-muted">{thresholdMessage}</p> : null}
              </form>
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

          {demoMode && session.role === "admin" ? (
            <section className={`flex flex-col gap-3 ${cardClass}`}>
              <h2 className="m-0 text-base font-semibold">Demo controls</h2>
              <p className="m-0 text-sm leading-relaxed text-dc-muted">
                Send a sample reading to the selected node.
              </p>
              <button
                type="button"
                className={panelButtonClass}
                disabled={Boolean(busyAction)}
                onClick={() => void sendSample(false)}
              >
                Send normal reading
              </button>
              <button
                type="button"
                className={panelButtonClass}
                disabled={Boolean(busyAction)}
                onClick={() => void sendSample(true)}
              >
                Send temperature spike
              </button>
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}

function RoomTile({
  node,
  selected,
  onSelect,
}: {
  node: NodeSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  const tone =
    node.status === "critical"
      ? "bg-dc-crit-bg ring-dc-crit/40"
      : node.status === "warning"
        ? "bg-dc-warn-bg ring-dc-warn-border"
        : node.status === "stale"
          ? "bg-dc-card ring-dc-line"
          : "bg-dc-ok-bg ring-dc-ok/20";
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`min-w-0 rounded-2xl p-4 text-left ring-1 ${tone} ${selected ? "ring-2 ring-dc-primary" : ""}`}
    >
      <span className="block break-all text-sm text-dc-muted">{node.node_id}</span>
      <strong className="mt-1 block text-xl">
        {node.temperature_c !== null ? `${node.temperature_c} °C` : "—"}
      </strong>
      <span className="text-sm capitalize text-dc-muted">
        {node.status === "stale" ? "No recent data" : node.status}
      </span>
    </button>
  );
}

function AlertRow({
  alert,
  now,
  panelButtonClass,
  busy,
  onAcknowledge,
  onResolve,
}: {
  alert: AlertItem;
  now: number;
  panelButtonClass: string;
  busy: boolean;
  onAcknowledge: () => void;
  onResolve: () => void;
}) {
  const tone = alertTone(alert.severity);
  const count = alert.count && alert.count > 1 ? ` ×${alert.count}` : "";
  return (
    <div className="flex flex-col gap-1.5 border-b border-dc-line pb-3 last:border-b-0 last:pb-0">
      <span
        className={`text-sm font-semibold capitalize ${
          tone === "critical" ? "text-dc-crit" : tone === "warning" ? "text-dc-warn-ink" : "text-dc-ink"
        }`}
      >
        {alert.severity}
        {count} · {formatAlertWhen(alert.updated_at || alert.created_at, now)}
      </span>
      <span className="leading-relaxed">{humanizeAlertMessage(alert.message)}</span>
      <span className="text-[13px] capitalize text-dc-muted">{alert.status || "raised"}</span>
      <div className="flex flex-wrap gap-2">
        {(alert.status || "raised") === "raised" ? (
          <button type="button" className={panelButtonClass} disabled={busy} onClick={onAcknowledge}>
            Acknowledge
          </button>
        ) : null}
        {alert.status === "acknowledged" ? (
          <button type="button" className={panelButtonClass} disabled={busy} onClick={onResolve}>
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
  onClose,
  onLogout,
  session,
  freshnessText,
  openAlertCount,
  panelButtonClass,
}: {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onLogout: () => void;
  session: Session;
  freshnessText: string;
  openAlertCount: number;
  panelButtonClass: string;
}) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [open, onClose]);

  return (
    <div ref={root} className="relative sm:hidden">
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
          <p className="m-0 text-sm text-dc-muted">{freshnessText}</p>
          <p className="mt-1 text-sm text-dc-muted">{openAlertCount} open alerts</p>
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
