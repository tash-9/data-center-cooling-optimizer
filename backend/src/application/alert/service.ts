import crypto from "node:crypto";
import { AlertRepository } from "../../data_access/interfaces";
import { Alert, Anomaly, SensorReading, alertKindFamily } from "../../domain/models";
import { AlertRuleChecker } from "./checker";
import { AlertMessageWriter } from "./formatter";
import { AlertPublisher } from "./observers";
import { stateFor } from "./states";

const RESOLVE_AFTER_NORMAL = 3;
const TRACKED_KINDS = ["temperature", "humidity"] as const;

export class AlertService {
  private readonly normalStreak = new Map<string, number>();

  constructor(
    private readonly checker: AlertRuleChecker,
    private readonly formatter: AlertMessageWriter,
    private readonly repository: AlertRepository,
    private readonly publisher: AlertPublisher,
  ) {}

  handle(reading: SensorReading, anomaly: Anomaly | Anomaly[] | null): Alert | null {
    const incoming = Array.isArray(anomaly) ? anomaly : anomaly ? [anomaly] : [];
    const byKind = new Map<string, Anomaly>();
    for (const item of incoming) {
      if (!this.checker.needsAlert(item)) continue;
      const family = alertKindFamily(item.kind);
      const existing = byKind.get(family);
      if (!existing || (existing.severity !== "critical" && item.severity === "critical")) {
        byKind.set(family, item);
      }
    }

    const kinds = new Set<string>([...TRACKED_KINDS, ...byKind.keys()]);
    const raised: Alert[] = [];
    for (const kind of kinds) {
      const current = byKind.get(kind) ?? null;
      const key = `${reading.nodeId}::${kind}`;
      if (!current) {
        const streak = (this.normalStreak.get(key) ?? 0) + 1;
        this.normalStreak.set(key, streak);
        if (streak >= RESOLVE_AFTER_NORMAL) {
          const open = this.repository.findOpen(reading.nodeId, kind);
          if (open) this.systemResolve(open);
        }
        continue;
      }

      this.normalStreak.set(key, 0);
      raised.push(this.raiseOrUpdate(reading, current, kind));
    }

    return raised.find((alert) => alert.severity === "critical") ?? raised.at(-1) ?? null;
  }

  recent(limit = 50, nodeId?: string): Alert[] {
    return this.repository.latest(limit, nodeId);
  }

  reconcileLegacy(isNormal: (nodeId: string) => boolean): void {
    for (const alert of this.repository.latest(5000)) {
      const nodeId = alert.nodeId || nodeIdFromMessage(alert.message);
      const kind = alert.kind ? alert.kind : kindFromMessage(alert.message, alert.kind);
      if (nodeId !== alert.nodeId || kind !== alert.kind) {
        this.repository.update({ ...alert, nodeId, kind });
      }
    }

    const open = this.repository.latest(5000).filter((alert) => alert.status !== "resolved" && alert.nodeId);
    const groups = new Map<string, Alert[]>();
    for (const alert of open) {
      const key = `${alert.nodeId}::${alert.kind}`;
      const list = groups.get(key) ?? [];
      list.push(alert);
      groups.set(key, list);
    }

    for (const group of groups.values()) {
      group.sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime());
      const [keep, ...rest] = group;
      const count = group.reduce((sum, alert) => sum + Math.max(1, alert.count), 0);
      this.repository.update({ ...keep, count });
      for (const extra of rest) this.systemResolve(extra);
    }

    const nodes = new Set(this.repository.latest(5000).map((alert) => alert.nodeId).filter(Boolean));
    for (const nodeId of nodes) {
      if (isNormal(nodeId)) this.resolveOpenForNode(nodeId);
    }
  }

  openCount(nodeId?: string): number {
    return this.repository.openCount(nodeId);
  }

  get(alertId: string): Alert | null {
    return this.repository.get(alertId);
  }

  acknowledge(alertId: string, username = ""): Alert {
    return this.transition(alertId, "acknowledge", username);
  }

  resolve(alertId: string, username = ""): Alert {
    return this.transition(alertId, "resolve", username);
  }

  private raiseOrUpdate(reading: SensorReading, anomaly: Anomaly, kind: string): Alert {
    const existing = this.repository.findOpen(reading.nodeId, kind);
    if (existing) {
      const escalated = existing.severity !== "critical" && anomaly.severity === "critical";
      const updated: Alert = {
        ...existing,
        readingId: reading.readingId,
        severity: anomaly.severity,
        message: this.formatter.format(reading, anomaly),
        updatedAt: new Date(),
        count: existing.count + 1,
        status: escalated ? "raised" : existing.status,
      };
      this.repository.update(updated);
      if (escalated) this.publisher.publish(updated);
      return updated;
    }

    const now = new Date();
    const alert: Alert = {
      alertId: crypto.randomUUID(),
      readingId: reading.readingId,
      nodeId: reading.nodeId,
      kind,
      severity: anomaly.severity,
      message: this.formatter.format(reading, anomaly),
      createdAt: now,
      updatedAt: now,
      status: "raised",
      count: 1,
    };
    this.repository.save(alert);
    this.publisher.publish(alert);
    return alert;
  }

  private resolveOpenForNode(nodeId: string): void {
    for (const alert of this.repository.openForNode(nodeId)) {
      this.systemResolve(alert);
    }
  }

  private systemResolve(alert: Alert): void {
    if (alert.status === "resolved") return;
    this.repository.update({ ...alert, status: "resolved", updatedAt: new Date() });
  }

  private transition(alertId: string, action: "acknowledge" | "resolve", username: string): Alert {
    const alert = this.repository.get(alertId);
    if (!alert) throw new Error(alertId);
    const state = stateFor(alert.status);
    const next = action === "acknowledge" ? state.acknowledge() : state.resolve();
    const updated = {
      ...alert,
      status: next.name,
      updatedAt: new Date(),
      acknowledgedBy: action === "acknowledge" ? username : alert.acknowledgedBy,
      resolvedBy: action === "resolve" ? username : alert.resolvedBy,
    };
    this.repository.update(updated);
    return updated;
  }
}

function nodeIdFromMessage(message: string): string {
  const match = message.match(/\(node ([^,]+),/);
  return match?.[1]?.trim() ?? "";
}

function kindFromMessage(message: string, fallback: string): string {
  const withoutNode = message.replace(/\(node [^,]+,/i, "(");
  if (/humidity/i.test(withoutNode)) return "humidity";
  if (/temperature|forecast/i.test(withoutNode)) return "temperature";
  return fallback || "temperature";
}
