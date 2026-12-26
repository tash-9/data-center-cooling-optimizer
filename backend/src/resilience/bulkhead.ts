export class BulkheadFullError extends Error {
  constructor() {
    super("bulkhead is full");
    this.name = "BulkheadFullError";
  }
}

export class Bulkhead {
  private active = 0;

  constructor(private readonly maxConcurrent: number) {}

  get inFlight(): number {
    return this.active;
  }

  async execute<T>(action: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) throw new BulkheadFullError();
    this.active += 1;
    try {
      return await action();
    } finally {
      this.active -= 1;
    }
  }
}
