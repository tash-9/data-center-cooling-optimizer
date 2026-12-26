import { ReadingRepository } from "../../data_access/interfaces";
import { SensorReading, validateReading } from "../../domain/models";

export class MonitoringService {
  constructor(private readonly readings: ReadingRepository) {}

  ingest(reading: SensorReading): boolean {
    validateReading(reading);
    return this.readings.save(reading);
  }

  recent(limit = 50, nodeId?: string): SensorReading[] {
    return nodeId ? this.readings.latestForNode(nodeId, limit) : this.readings.latest(limit);
  }

  recentSince(hours: number, nodeId?: string, limit = 3000): SensorReading[] {
    const since = new Date(Date.now() - hours * 3600_000);
    return this.readings.latestSince(since, nodeId, limit);
  }

  temperatures(nodeId: string, limit = 30): number[] {
    return this.readings.latestForNode(nodeId, limit).map((item) => item.temperatureC);
  }

  listNodeIds(): string[] {
    return this.readings.listNodeIds();
  }

  newest(nodeId?: string): SensorReading | null {
    return this.readings.newest(nodeId);
  }

  statsSince(hours: number, nodeId?: string): { count: number; min: number; max: number; avg: number } | null {
    const since = new Date(Date.now() - hours * 3600_000);
    return this.readings.statsSince(since, nodeId);
  }

  latestNodeId(): string | null {
    return this.readings.newest()?.nodeId ?? null;
  }

  count(): number {
    return this.readings.count();
  }
}
