import { Express, Response } from "express";
import { Container } from "../composition/container";
import { createToken, verifyPassword } from "../core/security";
import { metrics } from "../core/observe";
import { parseFormat, parseHours, parseLimit, parseReading, SensorReading } from "../domain/models";
import { VERSION } from "../version";
import { AuthedRequest, requireAdmin, requireUser } from "./auth";

function statusFor(error: unknown, fallback = 400): number {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("at most") || message.includes("must be json or text")) return 422;
  return fallback;
}

function readingPayload(item: SensorReading) {
  return {
    reading_id: item.readingId,
    node_id: item.nodeId,
    temperature_c: item.temperatureC,
    humidity_pct: item.humidityPct,
    workload_pct: item.workloadPct,
    recorded_at: item.recordedAt.toISOString(),
    received_at: (item.receivedAt ?? item.recordedAt).toISOString(),
  };
}

function alertPayload(item: {
  alertId: string;
  readingId: string;
  nodeId: string;
  kind: string;
  severity: string;
  message: string;
  status: string;
  count: number;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    alert_id: item.alertId,
    reading_id: item.readingId,
    node_id: item.nodeId,
    kind: item.kind,
    severity: item.severity,
    message: item.message,
    status: item.status,
    count: item.count,
    created_at: item.createdAt.toISOString(),
    updated_at: item.updatedAt.toISOString(),
  };
}

export function createApp(app: Express, container: Container): void {
  app.use((req, _res, next) => {
    (req as AuthedRequest).container = container;
    next();
  });

  app.post("/auth/login", (req, res) => {
    const user = container.users.find(String(req.body.username ?? ""));
    if (!user || !verifyPassword(String(req.body.password ?? ""), user.passwordHash)) {
      res.status(401).json({ detail: "invalid credentials" });
      return;
    }
    res.json({
      token: createToken(user.username, user.role, container.config.tokenSecret),
      role: user.role,
      username: user.username,
    });
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", version: VERSION });
  });

  app.use(requireUser);

  app.post("/readings", async (req: AuthedRequest, res: Response) => {
    try {
      const result = await container.ingest.ingest(parseReading(req.body as Record<string, unknown>));
      res.json({
        stored: result.stored,
        duplicate: result.duplicate,
        prediction: result.prediction
          ? {
              predicted_temp_c: result.prediction.predictedTempC,
              model_name: result.prediction.modelName,
              horizon_minutes: result.prediction.horizonMinutes,
              duration_ms: result.prediction.durationMs,
            }
          : null,
        anomaly: result.anomaly
          ? { kind: result.anomaly.kind, severity: result.anomaly.severity, message: result.anomaly.message }
          : null,
        anomalies: result.anomalies.map((item) => ({
          kind: item.kind,
          severity: item.severity,
          message: item.message,
        })),
        recommendation: result.recommendation
          ? { action: result.recommendation.action, reason: result.recommendation.reason }
          : null,
        alert: result.alert ? alertPayload(result.alert) : null,
      });
      if (result.stored) metrics.readings_total += 1;
      if (result.prediction) {
        metrics.predictions_total += 1;
        metrics.prediction_duration_ms_sum += result.prediction.durationMs;
        if (result.prediction.modelName === "fallback") metrics.fallback_total += 1;
      }
    } catch (error) {
      res.status(400).json({ detail: error instanceof Error ? error.message : "invalid reading" });
    }
  });

  app.get("/readings", (req: AuthedRequest, res: Response) => {
    try {
      const hours = req.query.hours === undefined ? null : parseHours(req.query.hours);
      const limit = parseLimit(req.query.limit, hours ? 500 : 50);
      const nodeIds = container.monitoring.listNodeIds();
      const requestedNode = typeof req.query.node_id === "string" ? req.query.node_id.trim() : "";
      const selectedNode = requestedNode || container.monitoring.latestNodeId() || nodeIds[0] || "";
      const readings = hours
        ? container.monitoring.recentSince(hours, selectedNode || undefined, Math.max(limit, 3000))
        : container.monitoring.recent(limit, selectedNode || undefined);
      const latestByTime = selectedNode
        ? container.monitoring.recent(1, selectedNode)[0]
        : container.monitoring.recent(1)[0];
      const lastContact = selectedNode
        ? container.monitoring.newest(selectedNode)
        : container.monitoring.newest();
      const latest = latestByTime
        ? { ...latestByTime, receivedAt: lastContact?.receivedAt ?? latestByTime.receivedAt }
        : lastContact;
      const prediction = latestByTime ? container.prediction.forReading(latestByTime.readingId) : null;
      const recommendation = latestByTime ? container.recommendation.forReading(latestByTime.readingId) : null;
      const decision = recommendation ? container.recommendation.decisionFor(recommendation.readingId) : null;
      const limits = container.thresholds.get();
      res.json({
        count: readings.length,
        selected_node_id: selectedNode || null,
        latest_reading: latest ? readingPayload(latest) : null,
        nodes: nodeIds.map((nodeId) => {
          const nodeLatest = container.monitoring.recent(1, nodeId)[0];
          const lastHeard = container.monitoring.newest(nodeId);
          const temp = nodeLatest?.temperatureC;
          const status =
            temp === undefined
              ? "ok"
              : temp >= limits.tempCritC
                ? "critical"
                : temp >= limits.tempWarnC
                  ? "warning"
                  : "ok";
          return {
            node_id: nodeId,
            temperature_c: nodeLatest?.temperatureC ?? null,
            humidity_pct: nodeLatest?.humidityPct ?? null,
            recorded_at: nodeLatest?.recordedAt.toISOString() ?? null,
            received_at: lastHeard ? (lastHeard.receivedAt ?? lastHeard.recordedAt).toISOString() : null,
            status,
          };
        }),
        readings: readings.map(readingPayload),
        latest_prediction: prediction
          ? {
              predicted_temp_c: prediction.predictedTempC,
              model_name: prediction.modelName,
              horizon_minutes: prediction.horizonMinutes,
              duration_ms: prediction.durationMs,
            }
          : null,
        latest_recommendation: recommendation
          ? {
              reading_id: recommendation.readingId,
              action: recommendation.action,
              reason: recommendation.reason,
              decision: decision?.decision ?? null,
            }
          : null,
      });
    } catch (error) {
      res.status(statusFor(error)).json({ detail: error instanceof Error ? error.message : "invalid readings request" });
    }
  });

  app.get("/thresholds", (_req: AuthedRequest, res: Response) => {
    const limits = container.thresholds.get();
    res.json({
      temp_warn_c: limits.tempWarnC,
      temp_crit_c: limits.tempCritC,
      humidity_warn_pct: limits.humidityWarnPct,
    });
  });

  app.put("/thresholds", requireAdmin, (req: AuthedRequest, res: Response) => {
    try {
      container.commands.run(
        container.thresholdCommand({
          tempWarnC: Number(req.body.temp_warn_c),
          tempCritC: Number(req.body.temp_crit_c),
          humidityWarnPct: Number(req.body.humidity_warn_pct),
        }),
      );
      const limits = container.thresholds.get();
      res.json({
        temp_warn_c: limits.tempWarnC,
        temp_crit_c: limits.tempCritC,
        humidity_warn_pct: limits.humidityWarnPct,
      });
    } catch (error) {
      res.status(400).json({ detail: error instanceof Error ? error.message : "invalid thresholds" });
    }
  });

  app.post("/thresholds/undo", requireAdmin, (_req: AuthedRequest, res: Response) => {
    try {
      container.commands.undoLast();
      const limits = container.thresholds.get();
      res.json({
        undone: true,
        temp_warn_c: limits.tempWarnC,
        temp_crit_c: limits.tempCritC,
        humidity_warn_pct: limits.humidityWarnPct,
      });
    } catch (error) {
      res.status(409).json({ detail: error instanceof Error ? error.message : "nothing to undo" });
    }
  });

  app.get("/alerts", (req: AuthedRequest, res: Response) => {
    let limit = 50;
    try {
      limit = parseLimit(req.query.limit);
    } catch (error) {
      res.status(statusFor(error)).json({ detail: error instanceof Error ? error.message : "invalid limit" });
      return;
    }
    const nodeId = typeof req.query.node_id === "string" ? req.query.node_id.trim() : "";
    const alerts = container.alerts
      .recent(limit)
      .filter((item) => !nodeId || item.nodeId === nodeId);
    res.json({
      open_count: container.alerts.openCount(),
      alerts: alerts.map(alertPayload),
    });
  });

  app.post("/alerts/:alertId/acknowledge", (req: AuthedRequest, res: Response) => {
    try {
      const alert = container.alerts.acknowledge(req.params.alertId);
      res.json(alertPayload(alert));
    } catch (error) {
      const message = error instanceof Error ? error.message : "alert error";
      res.status(message === req.params.alertId ? 404 : 409).json({ detail: message });
    }
  });

  app.post("/alerts/:alertId/resolve", (req: AuthedRequest, res: Response) => {
    try {
      const alert = container.alerts.resolve(req.params.alertId);
      res.json(alertPayload(alert));
    } catch (error) {
      const message = error instanceof Error ? error.message : "alert error";
      res.status(message === req.params.alertId ? 404 : 409).json({ detail: message });
    }
  });

  app.post("/recommendations/decision", requireAdmin, (req: AuthedRequest, res: Response) => {
    try {
      const readingId = String(req.body.reading_id ?? "");
      const nodeId = String(req.body.node_id ?? "");
      const decision = String(req.body.decision ?? "");
      if (!readingId || !nodeId) throw new Error("reading_id and node_id are required");
      if (decision !== "accepted" && decision !== "declined") {
        throw new Error("decision must be accepted or declined");
      }
      const command = container.recommendationDecisionCommand(
        readingId,
        nodeId,
        decision,
        req.user?.sub ?? "admin",
      );
      container.commands.run(command, `recommendation-${decision}`);
      res.json({
        reading_id: command.result?.readingId,
        node_id: command.result?.nodeId,
        decision: command.result?.decision,
        username: command.result?.username,
        decided_at: command.result?.createdAt.toISOString(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "invalid recommendation decision";
      res.status(message === "recommendation not found" ? 404 : 400).json({ detail: message });
    }
  });

  app.get("/reports", async (req: AuthedRequest, res: Response) => {
    try {
      const report = await container.reporting.buildReport(parseHours(req.query.hours), parseFormat(req.query.fmt));
      const payload: Record<string, unknown> = {
        title: report.title,
        period_start: report.periodStart.toISOString(),
        period_end: report.periodEnd.toISOString(),
        charts: report.charts,
        summary: report.summary,
        format: report.fmt,
        generated_at: report.generatedAt.toISOString(),
        body: report.body,
      };
      if (report.fmt === "text") payload.text = report.body.text ?? `${report.title}\n${report.summary}`;
      res.json(payload);
    } catch (error) {
      res.status(statusFor(error)).json({ detail: error instanceof Error ? error.message : "invalid report request" });
    }
  });
}
