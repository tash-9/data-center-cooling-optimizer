import crypto from "node:crypto";
import { AlertNotifier, AlertRepository } from "../../data_access/interfaces";
import { Alert, Anomaly, SensorReading } from "../../domain/models";
import { AlertRuleChecker } from "./checker";
import { AlertMessageWriter } from "./formatter";

export class AlertService {
  constructor(
    private readonly checker: AlertRuleChecker,
    private readonly formatter: AlertMessageWriter,
    private readonly repository: AlertRepository,
    private readonly notifier: AlertNotifier,
  ) {}

  handle(reading: SensorReading, anomaly: Anomaly | null): Alert | null {
    if (!this.checker.needsAlert(anomaly) || anomaly === null) return null;
    const alert: Alert = {
      alertId: crypto.randomUUID(),
      readingId: reading.readingId,
      severity: anomaly.severity,
      message: this.formatter.format(reading, anomaly),
      createdAt: new Date(),
    };
    this.repository.save(alert);
    this.notifier.notify(alert);
    return alert;
  }

  recent(limit = 50): Alert[] {
    return this.repository.latest(limit);
  }
}
