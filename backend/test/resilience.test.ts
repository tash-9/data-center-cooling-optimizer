import assert from "node:assert/strict";
import test from "node:test";
import { HttpPredictor } from "../src/integration/ml/httpPredictor";
import { ResilientPredictor } from "../src/integration/ml/resilientPredictor";
import { ForecastOutcome, TemperaturePredictor, forecastFromPredict } from "../src/integration/ml/temperaturePredictor";
import { Bulkhead } from "../src/resilience/bulkhead";
import { CircuitBreaker, CircuitOpenError } from "../src/resilience/circuitBreaker";
import { Clock } from "../src/resilience/clock";
import { retry } from "../src/resilience/retry";

class FakeClock implements Clock {
  constructor(private current = 0) {}
  now(): number {
    return this.current;
  }
  advance(ms: number): void {
    this.current += ms;
  }
}

class FailingPredictor implements TemperaturePredictor {
  readonly name = "linear";
  calls = 0;
  async predictNext15Min(): Promise<number> {
    this.calls += 1;
    throw new Error("prediction down");
  }
  forecast(temperatures: number[]): Promise<ForecastOutcome> {
    return forecastFromPredict(this, temperatures);
  }
}

class OkPredictor implements TemperaturePredictor {
  readonly name = "linear";
  async predictNext15Min(temperatures: number[]): Promise<number> {
    return temperatures[temperatures.length - 1] + 0.5;
  }
  forecast(temperatures: number[]): Promise<ForecastOutcome> {
    return forecastFromPredict(this, temperatures);
  }
}

class SlowPredictor implements TemperaturePredictor {
  readonly name = "linear";
  active = 0;
  maxActive = 0;
  async predictNext15Min(): Promise<number> {
    this.active += 1;
    this.maxActive = Math.max(this.maxActive, this.active);
    await new Promise((resolve) => setTimeout(resolve, 40));
    this.active -= 1;
    return 25;
  }
  forecast(temperatures: number[]): Promise<ForecastOutcome> {
    return forecastFromPredict(this, temperatures);
  }
}

test("circuit breaker opens after three failures and cools down with the injected clock", async () => {
  const clock = new FakeClock();
  const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 10_000 }, clock);
  const fail = async () => {
    throw new Error("down");
  };
  await assert.rejects(() => breaker.execute(fail));
  await assert.rejects(() => breaker.execute(fail));
  await assert.rejects(() => breaker.execute(fail));
  assert.equal(breaker.current, "OPEN");
  await assert.rejects(() => breaker.execute(fail), CircuitOpenError);
  clock.advance(10_000);
  await breaker.execute(async () => "ok");
  assert.equal(breaker.current, "CLOSED");
});

test("open breaker uses the last reading and labels the forecast fallback", async () => {
  const clock = new FakeClock();
  const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 10_000 }, clock);
  const inner = new FailingPredictor();
  const predictor = new ResilientPredictor(inner, breaker, 50, new Bulkhead(8), 1);
  const first = await predictor.forecast([24.2, 33.4]);
  assert.equal(first.value, 33.4);
  assert.equal(first.modelName, "fallback");
  await predictor.forecast([24.2, 33.4]);
  await predictor.forecast([24.2, 33.4]);
  assert.equal(breaker.current, "OPEN");
  const callsAfterOpen = inner.calls;
  const fallback = await predictor.forecast([21]);
  assert.equal(fallback.value, 21);
  assert.equal(inner.calls, callsAfterOpen);
  assert.equal(fallback.modelName, "fallback");
});

test("successful forecast keeps the inner model name", async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 10_000 });
  const predictor = new ResilientPredictor(new OkPredictor(), breaker, 50);
  const outcome = await predictor.forecast([24]);
  assert.equal(outcome.value, 24.5);
  assert.equal(outcome.modelName, "linear");
});

test("overlapping forecasts keep their own model labels", async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 10_000 });
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const inner: TemperaturePredictor = {
    name: "linear",
    async predictNext15Min() {
      await gate;
      return 25;
    },
    async forecast() {
      await gate;
      return { value: 25, modelName: "linear", durationMs: 1 };
    },
  };
  const predictor = new ResilientPredictor(inner, breaker, 200, new Bulkhead(8), 1);
  const pending = predictor.forecast([24]);
  const failed = new ResilientPredictor(new FailingPredictor(), breaker, 50, new Bulkhead(8), 1);
  const fallback = await failed.forecast([30]);
  release?.();
  const ok = await pending;
  assert.equal(ok.modelName, "linear");
  assert.equal(fallback.modelName, "fallback");
});

test("bulkhead rejects extra concurrent prediction calls", async () => {
  const bulkhead = new Bulkhead(1);
  const first = bulkhead.execute(() => new Promise((resolve) => setTimeout(() => resolve("a"), 30)));
  await assert.rejects(() => bulkhead.execute(async () => "b"));
  assert.equal(await first, "a");
});

test("retry succeeds after a transient prediction failure", async () => {
  let calls = 0;
  const value = await retry(
    async () => {
      calls += 1;
      if (calls < 2) throw new Error("temporary");
      return 26.1;
    },
    { attempts: 2, baseDelayMs: 1, sleep: async () => undefined },
  );
  assert.equal(value, 26.1);
  assert.equal(calls, 2);
});

test("slow prediction times out and falls back", async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 10_000 });
  const slow: TemperaturePredictor = {
    name: "linear",
    async predictNext15Min() {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return 30;
    },
    async forecast() {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return { value: 30, modelName: "linear", durationMs: 80 };
    },
  };
  const predictor = new ResilientPredictor(slow, breaker, 20, new Bulkhead(8), 1, 40);
  const started = Date.now();
  const outcome = await predictor.forecast([24]);
  assert.equal(outcome.modelName, "fallback");
  assert.equal(outcome.value, 24);
  assert.ok(Date.now() - started < 200);
});

test("retries stay within the overall prediction budget", async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 5, cooldownMs: 10_000 });
  let calls = 0;
  const slow: TemperaturePredictor = {
    name: "linear",
    async predictNext15Min() {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 40));
      throw new Error("still slow");
    },
    forecast() {
      return forecastFromPredict(this, []);
    },
  };
  const predictor = new ResilientPredictor(slow, breaker, 30, new Bulkhead(8), 3, 70);
  const started = Date.now();
  const outcome = await predictor.forecast([22]);
  assert.equal(outcome.modelName, "fallback");
  assert.ok(Date.now() - started < 180);
  assert.ok(calls <= 3);
});

test("http predictor posts temperatures to the prediction service", async () => {
  const server = await import("node:http").then(({ createServer }) => {
    const httpServer = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { temperatures: number[] };
        res.setHeader("content-type", "application/json");
        res.setHeader("x-seen-key", String(req.headers["x-service-key"] ?? ""));
        res.end(JSON.stringify({ value: body.temperatures.at(-1), model: "linear" }));
      });
    });
    return new Promise<{ baseUrl: string; close: () => void }>((resolve) => {
      httpServer.listen(0, "127.0.0.1", () => {
        const address = httpServer.address();
        const port = typeof address === "object" && address ? address.port : 0;
        resolve({
          baseUrl: `http://127.0.0.1:${port}`,
          close: () => httpServer.close(),
        });
      });
    });
  });
  try {
    const predictor = new HttpPredictor("linear", server.baseUrl, 1000, "test-service-key");
    assert.equal(await predictor.predictNext15Min([24.2, 25.1]), 25.1);
  } finally {
    server.close();
  }
});
