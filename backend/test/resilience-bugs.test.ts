import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/core/config";
import { CircuitBreaker, CircuitOpenError } from "../src/resilience/circuitBreaker";
import { Clock } from "../src/resilience/clock";
import { authHeaders, sampleReading, startTestServer } from "./helpers";

class FakeClock implements Clock {
  constructor(private current = 0) {}
  now(): number {
    return this.current;
  }
  advance(ms: number): void {
    this.current += ms;
  }
}

test("BUG-16 a missing Python binary still starts the backend", async () => {
  const previous = process.env.PYTHON_BIN;
  process.env.PYTHON_BIN = "C:/no-such/python.exe";
  const { server, baseUrl, token } = await startTestServer();
  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    const posted = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("fallback-1", 24.2)),
    });
    assert.equal(posted.status, 200);
    const body = (await posted.json()) as { prediction: { model_name: string } };
    assert.equal(body.prediction.model_name, "fallback");
  } finally {
    server.close();
    if (previous === undefined) delete process.env.PYTHON_BIN;
    else process.env.PYTHON_BIN = previous;
  }
});

test("BUG-60 half-open allows only one trial call", async () => {
  const clock = new FakeClock();
  const breaker = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 10_000 }, clock);
  await assert.rejects(() =>
    breaker.execute(async () => {
      throw new Error("down");
    }),
  );
  assert.equal(breaker.current, "OPEN");
  clock.advance(10_000);
  let started = 0;
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const trial = breaker.execute(async () => {
    started += 1;
    await gate;
    return "ok";
  });
  await assert.rejects(() => breaker.execute(async () => "late"), CircuitOpenError);
  release?.();
  assert.equal(await trial, "ok");
  assert.equal(started, 1);
});

test("BUG-61 bad numeric settings stop start-up with the variable name", () => {
  const secrets = {
    TOKEN_SECRET: "test-secret-key-1",
    ADMIN_PASSWORD: "admin123",
    OPERATOR_PASSWORD: "operator123",
  };
  assert.throws(() => loadConfig({ ...secrets, PREDICTION_TIMEOUT_MS: "abc" }), /PREDICTION_TIMEOUT_MS must be a number/);
  assert.throws(() => loadConfig({ ...secrets, PREDICTION_BULKHEAD: "0" }), /PREDICTION_BULKHEAD must be at least 1/);
  assert.throws(() => loadConfig({ ...secrets, TEMP_WARN_C: "abc" }), /TEMP_WARN_C must be a number/);
  assert.equal(loadConfig({ ...secrets, PREDICTION_RETRIES: "0" }).predictionRetries, 0);
});
