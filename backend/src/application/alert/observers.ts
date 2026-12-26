import { Alert } from "../../domain/models";

export interface AlertObserver {
  onAlert(alert: Alert): void;
}

export class AlertPublisher {
  private readonly observers: AlertObserver[] = [];

  subscribe(observer: AlertObserver): void {
    this.observers.push(observer);
  }

  publish(alert: Alert): void {
    for (const observer of this.observers) {
      observer.onAlert(alert);
    }
  }
}

const FEED_CAP = 200;

function cap<T>(rows: T[]): void {
  if (rows.length > FEED_CAP) rows.splice(0, rows.length - FEED_CAP);
}

export class DashboardFeedObserver implements AlertObserver {
  readonly events: Alert[] = [];
  onAlert(alert: Alert): void {
    this.events.push(alert);
    cap(this.events);
  }
}

export class AuditAlertObserver implements AlertObserver {
  readonly entries: string[] = [];
  onAlert(alert: Alert): void {
    this.entries.push(`${alert.alertId}:${alert.severity}:${alert.status}`);
    cap(this.entries);
  }
}

export class NotifyingObserver implements AlertObserver {
  readonly sent: Alert[] = [];
  onAlert(alert: Alert): void {
    this.sent.push(alert);
    cap(this.sent);
  }
}
