import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildContainer } from "../src/composition/container";
import { authHeaders, startTestServer } from "./helpers";

test("BUG-13 limits outside 10-60 and non-numbers are refused", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const tooHigh = await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: authHeaders(token),
      body: JSON.stringify({ temp_warn_c: 500, temp_crit_c: 1000, humidity_warn_pct: 100 }),
    });
    assert.equal(tooHigh.status, 400);
    const asBool = await fetch(`${baseUrl}/thresholds`, {
      method: "PUT",
      headers: authHeaders(token),
      body: JSON.stringify({ temp_warn_c: true, temp_crit_c: 32, humidity_warn_pct: 70 }),
    });
    assert.equal(asBool.status, 400);
  } finally {
    server.close();
  }
});

test("BUG-57 undo still works after a restart", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "undo-")), "cooling.db");
  const env = {
    STORAGE: "sqlite",
    SQLITE_PATH: file,
    TOKEN_SECRET: "test-secret-key-1",
    ADMIN_PASSWORD: "admin123",
    OPERATOR_PASSWORD: "operator123",
  };
  const first = await buildContainer(env);
  const server = first.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  const login = await fetch(`http://127.0.0.1:${port}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "admin123" }),
  });
  const token = ((await login.json()) as { token: string }).token;
  const saved = await fetch(`http://127.0.0.1:${port}/thresholds`, {
    method: "PUT",
    headers: authHeaders(token),
    body: JSON.stringify({ temp_warn_c: 25, temp_crit_c: 30, humidity_warn_pct: 60 }),
  });
  assert.equal(saved.status, 200);
  first.mlWorker?.stop();
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));

  const second = await buildContainer(env);
  const restarted = second.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => restarted.once("listening", resolve));
  const nextPort = (restarted.address() as { port: number }).port;
  try {
    const loginAgain = await fetch(`http://127.0.0.1:${nextPort}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "admin123" }),
    });
    const nextToken = ((await loginAgain.json()) as { token: string }).token;
    const undone = await fetch(`http://127.0.0.1:${nextPort}/thresholds/undo`, {
      method: "POST",
      headers: authHeaders(nextToken),
    });
    assert.equal(undone.status, 200);
    assert.equal(((await undone.json()) as { temp_warn_c: number }).temp_warn_c, 27);
  } finally {
    second.mlWorker?.stop();
    restarted.close();
  }
});
