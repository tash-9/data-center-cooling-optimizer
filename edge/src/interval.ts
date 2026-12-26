export function parseIntervalSeconds(value: string | undefined): number {
  const seconds = Number(value ?? "10");
  if (!Number.isFinite(seconds) || seconds < 1) {
    throw new Error("INTERVAL_SECONDS must be a number of at least 1");
  }
  return seconds;
}
