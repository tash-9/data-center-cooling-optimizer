import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../services/api";
import { AlertItem, ReadingsResponse, ReportResponse } from "../types";

export function useDashboard(enabled: boolean) {
  const [readings, setReadings] = useState<ReadingsResponse | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [error, setError] = useState("");
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const id = ++seq.current;
    try {
      const [readingData, alertData, reportData] = await Promise.all([
        api.readings(),
        api.alerts(),
        api.reports(),
      ]);
      if (id !== seq.current) return;
      setReadings(readingData);
      setAlerts(alertData.alerts || []);
      setReport(reportData);
      setError("");
    } catch (err) {
      if (id !== seq.current) return;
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

  return { readings, alerts, report, error, refresh };
}
