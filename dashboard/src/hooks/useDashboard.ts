import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../services/api";
import { AlertItem, ChartRange, ReadingsResponse, ReportResponse, Thresholds } from "../types";

const RANGE_HOURS: Record<ChartRange, number> = {
  "15m": 0.25,
  "1h": 1,
  "6h": 6,
};

export function useDashboard(enabled: boolean, nodeId: string, range: ChartRange) {
  const [readings, setReadings] = useState<ReadingsResponse | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [openAlertCount, setOpenAlertCount] = useState(0);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [thresholds, setThresholds] = useState<Thresholds | null>(null);
  const [error, setError] = useState("");
  const [requestFailed, setRequestFailed] = useState(false);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const id = ++seq.current;
    try {
      const [readingData, alertData, thresholdData] = await Promise.all([
        api.readings(nodeId || undefined, RANGE_HOURS[range]),
        api.alerts(nodeId || undefined),
        api.thresholds(),
      ]);
      if (id !== seq.current) return;
      setReadings(readingData);
      setAlerts(alertData.alerts || []);
      setOpenAlertCount(alertData.open_count ?? 0);
      setThresholds(thresholdData);
      setRequestFailed(false);
      setError("");
    } catch (err) {
      if (id !== seq.current) return;
      setRequestFailed(true);
      setError(err instanceof Error ? err.message : "request failed");
    }
  }, [enabled, nodeId, range]);

  const refreshReport = useCallback(async () => {
    if (!enabled) return;
    try {
      const reportData = await api.reports();
      setReport(reportData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "request failed");
    }
  }, [enabled]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    void refreshReport();
    const timer = setInterval(() => {
      void refreshReport();
    }, 60_000);
    return () => clearInterval(timer);
  }, [refreshReport]);

  return {
    readings,
    alerts,
    openAlertCount,
    report,
    thresholds,
    error,
    requestFailed,
    refresh,
    refreshReport,
    setThresholds,
  };
}
