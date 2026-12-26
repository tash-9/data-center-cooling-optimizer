import { randomUUID } from "node:crypto";
import express, { Request, Response } from "express";
import { NotificationStore } from "./store";

const MAX_LIMIT = 200;

export interface NotificationMetrics {
  requests_total: number;
  errors_total: number;
  rejected_total: number;
  notifications_total: number;
}

export function createNotificationApp(
  store: NotificationStore,
  serviceKey: () => string = () => process.env.SERVICE_KEY ?? "",
) {
  const app = express();
  const metrics: NotificationMetrics = {
    requests_total: 0,
    errors_total: 0,
    rejected_total: 0,
    notifications_total: 0,
  };

  app.use((req, res, next) => {
    const traceId = req.header("x-trace-id") || randomUUID();
    const started = Date.now();
    metrics.requests_total += 1;
    res.setHeader("x-trace-id", traceId);
    res.on("finish", () => {
      if (res.statusCode >= 400) metrics.errors_total += 1;
      console.log(
        JSON.stringify({
          level: "info",
          service: "notification",
          traceId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - started,
        }),
      );
    });
    next();
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/metrics", (_req, res) => {
    res.json(metrics);
  });

  app.get("/notifications", (req: Request, res: Response) => {
    const expected = serviceKey();
    if (!expected || req.header("x-service-key") !== expected) {
      metrics.rejected_total += 1;
      res.status(401).json({ detail: "invalid service key" });
      return;
    }
    try {
      const raw = req.query.limit;
      const limit = raw === undefined ? 50 : Number(raw);
      if (!Number.isFinite(limit) || limit <= 0) {
        res.status(422).json({ detail: "limit must be a positive number" });
        return;
      }
      if (limit > MAX_LIMIT) {
        res.status(422).json({ detail: `limit must be at most ${MAX_LIMIT}` });
        return;
      }
      const notifications = store.latest(limit).map((item) => ({
        event_id: item.eventId,
        alert_id: item.alertId,
        reading_id: item.readingId,
        severity: item.severity,
        message: item.message,
        status: item.status,
        created_at: item.createdAt,
        received_at: item.receivedAt,
      }));
      metrics.notifications_total += 1;
      res.json({ notifications });
    } catch (error) {
      res.status(500).json({ detail: error instanceof Error ? error.message : "notification error" });
    }
  });

  return app;
}
