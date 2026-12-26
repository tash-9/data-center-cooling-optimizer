import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer, Server } from "node:http";
import test from "node:test";
import { AddressInfo } from "node:net";
import { createGateway } from "../src/app";
import { RateLimiter } from "../src/rateLimit";

function token(secret: string): string {
  const payload = { sub: "admin", role: "admin", exp: Math.floor(Date.now() / 1000) + 3600 };
  const raw = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  return `${raw}.${signature}`;
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return `http://127.0.0.1:${port}`;
}

test("rate limiter blocks after the configured number of hits", () => {
  const limiter = new RateLimiter(2, 60_000, () => 1_000);
  assert.equal(limiter.allow("a"), true);
  assert.equal(limiter.allow("a"), true);
  assert.equal(limiter.allow("a"), false);
});

test("gateway leaves login public, rejects missing tokens, and proxies readings", async () => {
  const core = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/auth/login") {
      res.end(JSON.stringify({ token: "abc" }));
      return;
    }
    res.end(JSON.stringify({ path: req.url, auth: req.headers.authorization ?? null }));
  });
  const notification = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ notifications: [], key: req.headers["x-service-key"] ?? null }));
  });
  const coreUrl = await listen(core);
  const notificationUrl = await listen(notification);
  const gateway = createGateway({
    coreUrl,
    notificationUrl,
    tokenSecret: "test-secret",
    rateLimit: 100,
    loginRateLimit: 10,
    timeoutMs: 1000,
    serviceKey: "test-service-key",
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  try {
    const login = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    assert.equal(login.status, 200);
    assert.equal((await fetch(`${baseUrl}/readings`)).status, 401);
    const authed = await fetch(`${baseUrl}/readings`, {
      headers: { authorization: `Bearer ${token("test-secret")}` },
    });
    assert.equal(authed.status, 200);
    const body = (await authed.json()) as { path: string };
    assert.equal(body.path, "/readings");
    const notes = await fetch(`${baseUrl}/notifications`, {
      headers: { authorization: `Bearer ${token("test-secret")}` },
    });
    assert.deepEqual(await notes.json(), { notifications: [], key: "test-service-key" });
    assert.equal((await fetch(`${baseUrl}/metrics`)).status, 401);
    const metrics = await fetch(`${baseUrl}/metrics`, {
      headers: { authorization: `Bearer ${token("test-secret")}` },
    });
    assert.equal(metrics.status, 200);
    assert.equal(metrics.headers.get("x-powered-by"), null);
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});

test("login has its own rate limit and users are limited separately", async () => {
  const core = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/auth/login") {
      res.statusCode = 401;
      res.end(JSON.stringify({ detail: "invalid credentials" }));
      return;
    }
    res.end(JSON.stringify({ path: req.url }));
  });
  const notification = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ notifications: [] }));
  });
  const coreUrl = await listen(core);
  const notificationUrl = await listen(notification);
  const gateway = createGateway({
    coreUrl,
    notificationUrl,
    tokenSecret: "test-secret",
    rateLimit: 2,
    readRateLimit: 2,
    timeoutMs: 1000,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  try {
    const loginBody = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    };
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await fetch(`${baseUrl}/auth/login`, loginBody)).status, 401);
    }
    const limited = await fetch(`${baseUrl}/auth/login`, loginBody);
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get("retry-after"), "1");

    const admin = { authorization: `Bearer ${token("test-secret")}` };
    assert.equal((await fetch(`${baseUrl}/readings`, { headers: admin })).status, 200);
    assert.equal((await fetch(`${baseUrl}/readings`, { headers: admin })).status, 200);
    assert.equal((await fetch(`${baseUrl}/readings`, { headers: admin })).status, 429);
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});

test("gateway times out a slow upstream", async () => {
  const core = createServer((_req, res) => {
    setTimeout(() => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true }));
    }, 200);
  });
  const notification = createServer((_req, res) => {
    res.end("{}");
  });
  const coreUrl = await listen(core);
  const notificationUrl = await listen(notification);
  const gateway = createGateway({
    coreUrl,
    notificationUrl,
    tokenSecret: "test-secret",
    rateLimit: 100,
    timeoutMs: 40,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  try {
    const slow = await fetch(`${baseUrl}/readings`, {
      headers: { authorization: `Bearer ${token("test-secret")}` },
    });
    assert.equal(slow.status, 504);
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});
