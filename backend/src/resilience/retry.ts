export interface RetryOptions {
  attempts: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export async function retry<T>(action: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let lastError: unknown;
  for (let attempt = 1; attempt <= opts.attempts; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      lastError = error;
      if (attempt < opts.attempts) {
        await sleep((opts.baseDelayMs ?? 20) * 2 ** (attempt - 1));
      }
    }
  }
  throw lastError;
}
