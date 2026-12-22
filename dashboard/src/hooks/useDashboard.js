import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../services/api";

export function useDashboard(enabled) {
  const [readings, setReadings] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [report, setReport] = useState(null);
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
      setError(err.message);
    }
  }, [enabled]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  return { readings, alerts, report, error, refresh };
}
