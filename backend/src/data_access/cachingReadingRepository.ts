import { SensorReading } from "../domain/models";
import { ReadingRepository } from "./interfaces";

interface CacheEntry {
  rows: SensorReading[];
  expiresAt: number;
}

export class CachingReadingRepository implements ReadingRepository {
  misses = 0;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly inner: ReadingRepository,
    private readonly ttlMs = 3000,
  ) {}

  save(reading: SensorReading): boolean {
    const inserted = this.inner.save(reading);
    if (inserted) this.cache.clear();
    return inserted;
  }

  get(nodeId: string, readingId: string): SensorReading | null {
    return this.inner.get(nodeId, readingId);
  }

  latest(limit = 50): SensorReading[] {
    return this.read(`all:${limit}`, () => this.inner.latest(limit));
  }

  latestForNode(nodeId: string, limit = 50): SensorReading[] {
    return this.read(`node:${nodeId}:${limit}`, () => this.inner.latestForNode(nodeId, limit));
  }

  latestSince(since: Date, nodeId?: string, limit = 500): SensorReading[] {
    return this.inner.latestSince(since, nodeId, limit);
  }

  newest(nodeId?: string): SensorReading | null {
    return this.inner.newest(nodeId);
  }

  statsSince(since: Date, nodeId?: string): { count: number; min: number; max: number; avg: number } | null {
    return this.inner.statsSince(since, nodeId);
  }

  listNodeIds(): string[] {
    return this.inner.listNodeIds();
  }

  count(): number {
    return this.inner.count();
  }

  private read(key: string, load: () => SensorReading[]): SensorReading[] {
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return [...cached.rows];
    }
    this.misses += 1;
    const rows = load();
    this.cache.set(key, { rows: [...rows], expiresAt: Date.now() + this.ttlMs });
    return [...rows];
  }
}
