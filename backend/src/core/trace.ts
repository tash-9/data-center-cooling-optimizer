import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const storage = new AsyncLocalStorage<{ traceId: string }>();

export function runWithTrace<T>(traceId: string, work: () => T): T {
  return storage.run({ traceId }, work);
}

export function currentTraceId(): string {
  return storage.getStore()?.traceId ?? randomUUID();
}

export function newTraceId(): string {
  return randomUUID();
}
