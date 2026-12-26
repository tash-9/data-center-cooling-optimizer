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
  const core = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ path: req.url }));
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
    loginRateLimit: 1,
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
    assert.equal((await fetch(`${baseUrl}/auth/login`, loginBody)).status, 200);
    assert.equal((await fetch(`${baseUrl}/auth/login/`, loginBody)).status, 429);
    assert.equal((await fetch(`${baseUrl}/AUTH/LOGIN`, loginBody)).status, 429);
  } finally {
    gateway.close();
    core.close();
    notification.close();
  }
});

test("BUG-09 login limits follow the forwarded client address", async () => {
  const core = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ok: true }));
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
    loginRateLimit: 1,
    timeoutMs: 1000,
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => gateway.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  try {
    const first = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.1" },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    });
    const secondSame = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.1" },
      body: JSON.stringify({ username: "other", password: "wrong" }),
    });
    const otherClient = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.7" },
      body: JSON.stringify({ username: "operator", password: "ok" }),
    });
    assert.equal(first.status, 200);
    assert.equal(secondSame.status, 429);
    assert.equal(otherClient.status, 200);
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
