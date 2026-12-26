import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildContainer } from "../src/composition/container";
import { loadConfig } from "../src/core/config";
import { authHeaders, sampleReading, startTestServer } from "./helpers";

test("BUG-06 and BUG-07 missing or empty secrets stop start-up", () => {
  assert.throws(() => loadConfig({}), /TOKEN_SECRET is required/);
  assert.throws(
    () =>
      loadConfig({
        TOKEN_SECRET: "short",
        ADMIN_PASSWORD: "admin123",
        OPERATOR_PASSWORD: "operator123",
      }),
    /TOKEN_SECRET must be at least 16 characters/,
  );
  assert.throws(
    () =>
      loadConfig({
        TOKEN_SECRET: "test-secret-key-1",
        ADMIN_PASSWORD: "",
        OPERATOR_PASSWORD: "operator123",
      }),
    /ADMIN_PASSWORD is required/,
  );
  assert.throws(
    () =>
      loadConfig({
        TOKEN_SECRET: "test-secret-key-1",
        ADMIN_PASSWORD: "admin123",
        OPERATOR_PASSWORD: "",
      }),
    /OPERATOR_PASSWORD is required/,
  );
  assert.throws(
    () =>
      loadConfig({
        TOKEN_SECRET: "test-secret-key-1",
        ADMIN_PASSWORD: "admin123",
        OPERATOR_PASSWORD: "operator123",
        PREDICTION_URL: "http://127.0.0.1:8001",
        SERVICE_KEY: "",
      }),
    /SERVICE_KEY is required/,
  );
});

test("BUG-06 default secret is not accepted when TOKEN_SECRET is set", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const forged = Buffer.from(JSON.stringify({ sub: "admin", role: "admin", exp: Math.floor(Date.now() / 1000) + 3600 })).toString(
      "base64url",
    );
    const denied = await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: { authorization: `Bearer ${forged}.deadbeef`, "content-type": "application/json" },
      body: JSON.stringify({ temp_warn_c: 26, temp_crit_c: 31, humidity_warn_pct: 65 }),
    });
    assert.equal(denied.status, 401);
  } finally {
    server.close();
  }
});

test("BUG-10 a changed admin password replaces the stored hash", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pw-")), "cooling.db");
  const first = await buildContainer({
    STORAGE: "sqlite",
    SQLITE_PATH: file,
    TOKEN_SECRET: "test-secret-key-1",
    ADMIN_PASSWORD: "admin123",
    OPERATOR_PASSWORD: "operator123",
  });
  first.mlWorker?.stop();
  const second = await buildContainer({
    STORAGE: "sqlite",
    SQLITE_PATH: file,
    TOKEN_SECRET: "test-secret-key-1",
    ADMIN_PASSWORD: "new-admin-pass",
    OPERATOR_PASSWORD: "operator123",
  });
  const server = second.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const oldLogin = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const newLogin = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "new-admin-pass" }),
    });
    assert.equal(oldLogin.status, 401);
    assert.equal(newLogin.status, 200);
  } finally {
    second.mlWorker?.stop();
    server.close();
  }
});

test("BUG-11 broken JSON returns a JSON error without a stack trace", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const broken = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad json",
    });
    assert.equal(broken.status, 400);
    assert.match(broken.headers.get("content-type") ?? "", /json/);
    const body = (await broken.json()) as { detail: string };
    assert.equal(body.detail, "invalid JSON");
  } finally {
    server.close();
  }
});

test("BUG-40 unknown usernames take a similar time to a wrong password", async () => {
  const { server, baseUrl } = await startTestServer({ LOGIN_RATE_LIMIT: "50" });
  try {
    const sample = async (username: string) => {
      const started = Date.now();
      const response = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password: "wrong-password" }),
      });
      assert.equal(response.status, 401);
      return Date.now() - started;
    };
    const known: number[] = [];
    const unknown: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      known.push(await sample("admin"));
      unknown.push(await sample("nobody1"));
    }
    const median = (values: number[]) => [...values].sort((left, right) => left - right)[Math.floor(values.length / 2)];
    assert.ok(median(unknown) >= median(known) * 0.4);
  } finally {
    server.close();
  }
});

test("BUG-41 the backend login limit refuses extra tries", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const attempt = (forwarded?: string) =>
      fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(forwarded ? { "x-forwarded-for": forwarded } : {}),
        },
        body: JSON.stringify({ username: "admin", password: "wrong" }),
      });
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await attempt("203.0.113.1")).status, 401);
    }
    const limited = await attempt("198.51.100.7");
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("retry-after"), "1");
  } finally {
    server.close();
  }
});

test("BUG-41 a direct backend request cannot fake the client IP", async () => {
  const { server, baseUrl } = await startTestServer({ SERVICE_KEY: "test-service-key" });
  try {
    const attempt = (forwarded: string, key?: string) =>
      fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": forwarded,
          ...(key ? { "x-service-key": key } : {}),
        },
        body: JSON.stringify({ username: "admin", password: "wrong" }),
      });
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await attempt("203.0.113.9")).status, 401);
    }
    assert.equal((await attempt("198.51.100.9")).status, 429);
    assert.equal((await attempt("198.51.100.9", "wrong-service-key")).status, 429);
  } finally {
    server.close();
  }
});

test("BUG-41 failures from one client do not block another client with the same username", async () => {
  const { server, baseUrl } = await startTestServer({ SERVICE_KEY: "test-service-key" });
  try {
    const attempt = (forwarded: string) =>
      fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": forwarded,
          "x-service-key": "test-service-key",
        },
        body: JSON.stringify({ username: "admin", password: "wrong" }),
      });
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await attempt("203.0.113.1")).status, 401);
    }
    assert.equal((await attempt("203.0.113.1")).status, 429);
    assert.equal((await attempt("198.51.100.7")).status, 401);
  } finally {
    server.close();
  }
});

test("BUG-41 simultaneous login failures cannot exceed the limit", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const responses = await Promise.all(
      Array.from({ length: 12 }, () =>
        fetch(`${baseUrl}/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ username: "admin", password: "wrong" }),
        }),
      ),
    );
    assert.equal(responses.filter((response) => response.status === 401).length, 5);
    assert.equal(responses.filter((response) => response.status === 429).length, 7);
  } finally {
    server.close();
  }
});

test("BUG-41 thirty failures from one address block that address for a minute", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    for (let index = 0; index < 30; index += 1) {
      const response = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: `user${index}`, password: "wrong" }),
      });
      assert.equal(response.status, 401);
    }
    const limited = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
  } finally {
    server.close();
  }
});

test("BUG-41 a successful login resets the delay and the next failure doubles it", async () => {
  const { server, baseUrl } = await startTestServer();
  try {
    const attempt = (password: string) =>
      fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "admin", password }),
      });
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await attempt("wrong")).status, 401);
    }
    const firstLimit = await attempt("wrong");
    assert.equal(firstLimit.status, 429);
    assert.equal(firstLimit.headers.get("retry-after"), "1");
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal((await attempt("admin123")).status, 200);
    assert.equal((await attempt("wrong")).status, 401);
    for (let index = 0; index < 4; index += 1) {
      assert.equal((await attempt("wrong")).status, 401);
    }
    const doubled = await attempt("wrong");
    assert.equal(doubled.status, 429);
    assert.equal(doubled.headers.get("retry-after"), "1");
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal((await attempt("wrong")).status, 401);
    const secondLimit = await attempt("wrong");
    assert.equal(secondLimit.status, 429);
    assert.equal(secondLimit.headers.get("retry-after"), "2");
  } finally {
    server.close();
  }
});

test("BUG-42 metrics need a token and the framework header is hidden", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const open = await fetch(`${baseUrl}/metrics`);
    assert.equal(open.status, 401);
    const allowed = await fetch(`${baseUrl}/metrics`, { headers: authHeaders(token) });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("x-powered-by"), null);
  } finally {
    server.close();
  }
});

test("BUG-12 an operator cannot post a reading and acknowledge stores the username", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const operatorLogin = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "operator", password: "operator123" }),
    });
    const operator = (await operatorLogin.json()) as { token: string };
    const denied = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(operator.token),
      body: JSON.stringify(sampleReading("fake-1", 79)),
    });
    assert.equal(denied.status, 403);

    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("hot-ack", 33.5)),
    });
    const listed = (await (await fetch(`${baseUrl}/alerts`, { headers: authHeaders(token) })).json()) as {
      alerts: Array<{ alert_id: string }>;
    };
    const acknowledged = await fetch(`${baseUrl}/alerts/${listed.alerts[0].alert_id}/acknowledge`, {
      method: "POST",
      headers: authHeaders(token),
    });
    assert.equal(((await acknowledged.json()) as { acknowledged_by: string }).acknowledged_by, "admin");
  } finally {
    server.close();
  }
});
