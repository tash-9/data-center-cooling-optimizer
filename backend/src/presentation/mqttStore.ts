export function isTransientStorageError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /database is locked|database is busy|SQLITE_BUSY|SQLITE_LOCKED/i.test(message);
}

export async function retryTransient<T>(
  work: () => T,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  delayMs = 50,
): Promise<T> {
  for (;;) {
    try {
      return work();
    } catch (error) {
      if (!isTransientStorageError(error)) throw error;
      const reason = error instanceof Error ? error.message : "storage busy";
      console.error(`backend mqtt storage retry: ${reason}`);
      await sleep(delayMs);
    }
  }
}
