import assert from "node:assert/strict";
import test from "node:test";
import { HttpPredictor } from "../src/integration/ml/httpPredictor";
import { ResilientPredictor } from "../src/integration/ml/resilientPredictor";
import { TemperaturePredictor } from "../src/integration/ml/temperaturePredictor";
import { CircuitBreaker, CircuitOpenError } from "../src/resilience/circuitBreaker";
import { Clock } from "../src/resilience/clock";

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
}

class OkPredictor implements TemperaturePredictor {
  readonly name = "linear";
  async predictNext15Min(temperatures: number[]): Promise<number> {
    return temperatures[temperatures.length - 1] + 0.5;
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
  const predictor = new ResilientPredictor(inner, breaker, 50);
  assert.equal(await predictor.predictNext15Min([24.2, 33.4]), 33.4);
  assert.equal(predictor.name, "fallback");
  assert.equal(await predictor.predictNext15Min([24.2, 33.4]), 33.4);
  assert.equal(await predictor.predictNext15Min([24.2, 33.4]), 33.4);
  assert.equal(breaker.current, "OPEN");
  const callsAfterOpen = inner.calls;
  assert.equal(await predictor.predictNext15Min([21]), 21);
  assert.equal(inner.calls, callsAfterOpen);
  assert.equal(predictor.name, "fallback");
});

test("successful forecast keeps the inner model name", async () => {
  const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 10_000 });
  const predictor = new ResilientPredictor(new OkPredictor(), breaker, 50);
  assert.equal(await predictor.predictNext15Min([24]), 24.5);
  assert.equal(predictor.name, "linear");
});

test("http predictor posts temperatures to the prediction service", async () => {
  const server = await import("node:http").then(({ createServer }) => {
    const httpServer = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { temperatures: number[] };
        res.setHeader("content-type", "application/json");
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
    const predictor = new HttpPredictor("linear", server.baseUrl, 1000);
    assert.equal(await predictor.predictNext15Min([24.2, 25.1]), 25.1);
  } finally {
    server.close();
  }
});
