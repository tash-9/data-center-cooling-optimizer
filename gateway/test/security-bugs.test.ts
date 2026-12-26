import assert from "node:assert/strict";
import { createServer, Server } from "node:http";
import test from "node:test";
import { AddressInfo } from "node:net";
import crypto from "node:crypto";
import { createGateway } from "../src/app";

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

test("BUG-08 login limit applies to slash and case variants", async () => {
  const core = createServer((_req, res) => {
    res.statusCode = 401;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ detail: "invalid credentials" }));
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
    timeoutMs: 1000,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  const loginBody = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "wrong" }),
  };
  try {
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await fetch(`${baseUrl}/auth/login`, loginBody)).status, 401);
    }
    const slash = await fetch(`${baseUrl}/auth/login/`, loginBody);
    const upper = await fetch(`${baseUrl}/AUTH/LOGIN`, loginBody);
    assert.equal(slash.status, 429);
    assert.equal(upper.status, 429);
    assert.equal(slash.headers.get("retry-after"), "1");
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});

test("BUG-09 a fake forwarded address does not bypass the login limit", async () => {
  const seen: string[] = [];
  const core = createServer((req, res) => {
    seen.push(String(req.headers["x-forwarded-for"] ?? ""));
    res.statusCode = 401;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ detail: "invalid credentials" }));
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
    timeoutMs: 1000,
    serviceKey: "test-service-key",
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  const attempt = (forwarded: string) =>
    fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": forwarded },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    });
  try {
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await attempt("203.0.113.1")).status, 401);
    }
    const blocked = await attempt("198.51.100.7");
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("retry-after"), "1");
    assert.ok(seen.every((value) => value === "127.0.0.1"));
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});

test("BUG-09 failures from one client do not block another client with the same username", async () => {
  const core = createServer((_req, res) => {
    res.statusCode = 401;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ detail: "invalid credentials" }));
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
    timeoutMs: 1000,
    trustedProxyHosts: ["127.0.0.1"],
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  const attempt = (forwarded: string) =>
    fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": forwarded },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    });
  try {
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await attempt("203.0.113.1")).status, 401);
    }
    assert.equal((await attempt("203.0.113.1")).status, 429);
    assert.equal((await attempt("198.51.100.7")).status, 401);
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});

test("BUG-09 simultaneous login failures cannot exceed the limit", async () => {
  const core = createServer((_req, res) => {
    setTimeout(() => {
      res.statusCode = 401;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ detail: "invalid credentials" }));
    }, 30);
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
    timeoutMs: 1000,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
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
    const failed = responses.filter((response) => response.status === 401).length;
    const limited = responses.filter((response) => response.status === 429).length;
    assert.equal(failed, 5);
    assert.equal(limited, 7);
    assert.ok(responses.filter((response) => response.status === 429).every((response) => response.headers.get("retry-after")));
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});

test("BUG-11 gateway broken JSON returns JSON", async () => {
  const core = createServer((_req, res) => {
    res.end("{}");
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
    timeoutMs: 1000,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  try {
    const broken = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad json",
    });
    assert.equal(broken.status, 400);
    assert.equal(((await broken.json()) as { detail: string }).detail, "invalid JSON");
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});

test("BUG-42 gateway metrics need a token and hide x-powered-by", async () => {
  const core = createServer((_req, res) => {
    res.end("{}");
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
    timeoutMs: 1000,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(`${baseUrl}/metrics`)).status, 401);
    const allowed = await fetch(`${baseUrl}/metrics`, {
      headers: { authorization: `Bearer ${token("test-secret")}` },
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("x-powered-by"), null);
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});
