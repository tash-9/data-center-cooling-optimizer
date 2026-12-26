import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { SqliteDatabase } from "../src/database/connection";
import { SqliteReadingRepository } from "../src/data_access/sqlite";
import { authHeaders, readingAt, sampleReading, startTestServer } from "./helpers";

test("BUG-05 a future recorded_at is refused and does not hide a later hot reading", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const future = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("future-1", 24.4, 45, new Date("2099-01-01T00:00:00.000Z"))),
    });
    assert.equal(future.status, 400);
    assert.match(((await future.json()) as { detail: string }).detail, /future/);

    const hot = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("real-hot", 38)),
    });
    assert.equal(hot.status, 200);
    const page = (await (await fetch(`${baseUrl}/readings?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      latest_reading: { temperature_c: number };
    };
    assert.equal(page.latest_reading.temperature_c, 38);
  } finally {
    server.close();
  }
});

test("BUG-31 a fractional limit is refused", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const alerts = await fetch(`${baseUrl}/alerts?limit=1.5`, { headers: authHeaders(token) });
    const readings = await fetch(`${baseUrl}/readings?limit=1.5`, { headers: authHeaders(token) });
    assert.equal(alerts.status, 400);
    assert.equal(readings.status, 400);
    assert.match(((await alerts.json()) as { detail: string }).detail, /whole number/);
  } finally {
    server.close();
  }
});

test("BUG-32 the same reading id on two nodes is stored twice", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const first = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("shared", 24, 45, new Date(), "rack-A")),
    });
    const second = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("shared", 39, 45, new Date(), "rack-B")),
    });
    assert.equal(((await first.json()) as { stored: boolean }).stored, true);
    const secondBody = (await second.json()) as { stored: boolean; duplicate: boolean; alert: { severity: string } | null };
    assert.equal(secondBody.stored, true);
    assert.equal(secondBody.duplicate, false);
    assert.equal(secondBody.alert?.severity, "critical");
  } finally {
    server.close();
  }
});

test("BUG-44 an explicit limit is used together with hours", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    for (let index = 0; index < 8; index += 1) {
      await fetch(`${baseUrl}/readings`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify(sampleReading(`lim-${index}`, 24 + index * 0.1)),
      });
    }
    const limited = (await (
      await fetch(`${baseUrl}/readings?node_id=edge-1&limit=5&hours=1`, { headers: authHeaders(token) })
    ).json()) as { count: number };
    assert.equal(limited.count, 5);
  } finally {
    server.close();
  }
});

test("BUG-45 a decision cannot change node or overwrite an earlier choice", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("dec-1", 33.5)),
    });
    const first = await fetch(`${baseUrl}/recommendations/decision`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ reading_id: "dec-1", node_id: "edge-1", decision: "accepted" }),
    });
    assert.equal(first.status, 200);
    const wrongNode = await fetch(`${baseUrl}/recommendations/decision`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ reading_id: "dec-1", node_id: "some-other-node", decision: "declined" }),
    });
    assert.equal(wrongNode.status, 404);
    const again = await fetch(`${baseUrl}/recommendations/decision`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ reading_id: "dec-1", node_id: "edge-1", decision: "declined" }),
    });
    assert.equal(again.status, 409);
  } finally {
    server.close();
  }
});

test("BUG-46 node names are trimmed and invalid names are refused", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const spaced = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("space-1", 24.1), node_id: " rack9 " }),
    });
    assert.equal(spaced.status, 200);
    const found = (await (
      await fetch(`${baseUrl}/readings?node_id=rack9`, { headers: authHeaders(token) })
    ).json()) as { count: number; latest_reading: { node_id: string } };
    assert.equal(found.latest_reading.node_id, "rack9");
    assert.ok(found.count >= 1);
    const innerSpace = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("space-2", 24.1), node_id: " rack 9 " }),
    });
    assert.equal(innerSpace.status, 400);
    const tooLong = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ ...sampleReading("long-1", 24.1), node_id: "a".repeat(65) }),
    });
    assert.equal(tooLong.status, 400);
  } finally {
    server.close();
  }
});

test("BUG-32 sqlite uses a composite reading key", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sqlite-")), "cooling.db");
  const db = new SqliteDatabase(file);
  const repo = new SqliteReadingRepository(db);
  assert.equal(
    repo.save({
      readingId: "shared",
      nodeId: "rack-A",
      temperatureC: 24,
      humidityPct: 45,
      workloadPct: 50,
      recordedAt: new Date(),
    }),
    true,
  );
  assert.equal(
    repo.save({
      readingId: "shared",
      nodeId: "rack-B",
      temperatureC: 39,
      humidityPct: 45,
      workloadPct: 50,
      recordedAt: new Date(),
    }),
    true,
  );
});
