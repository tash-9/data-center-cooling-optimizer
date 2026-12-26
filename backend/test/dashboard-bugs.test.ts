import assert from "node:assert/strict";
import test from "node:test";
import { authHeaders, readingAt, sampleReading, startTestServer } from "./helpers";

test("BUG-23 humidity changes node status and the recommendation", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("humid-1", 22, 95, new Date(), "rack-h")),
    });
    const page = (await (
      await fetch(`${baseUrl}/readings?node_id=rack-h`, { headers: authHeaders(token) })
    ).json()) as {
      nodes: Array<{ node_id: string; status: string }>;
      latest_recommendation: { action: string };
    };
    assert.equal(page.nodes.find((node) => node.node_id === "rack-h")?.status, "warning");
    assert.equal(page.latest_recommendation.action, "reduce_humidity");
  } finally {
    server.close();
  }
});

test("BUG-28 an accepted recommendation stays accepted for the same action", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    const first = await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("rec-1", 33.5)),
    });
    const firstBody = (await first.json()) as { recommendation: { action: string } };
    const page = (await (await fetch(`${baseUrl}/readings?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      latest_recommendation: { reading_id: string };
    };
    await fetch(`${baseUrl}/recommendations/decision`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({
        reading_id: page.latest_recommendation.reading_id,
        node_id: "edge-1",
        decision: "accepted",
      }),
    });
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(sampleReading("rec-2", 33.6)),
    });
    const after = (await (await fetch(`${baseUrl}/readings?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      latest_recommendation: { action: string; decision: string | null };
    };
    assert.equal(firstBody.recommendation.action, "increase_cooling");
    assert.equal(after.latest_recommendation.action, "increase_cooling");
    assert.equal(after.latest_recommendation.decision, "accepted");
  } finally {
    server.close();
  }
});

test("BUG-29 latest reading is returned even when it is outside the chart range", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("old-1", 23.4, 45, new Date(Date.now() - 2 * 3600_000), "rack-old")),
    });
    const page = (await (
      await fetch(`${baseUrl}/readings?node_id=rack-old&hours=1`, { headers: authHeaders(token) })
    ).json()) as { readings: unknown[]; latest_reading: { temperature_c: number } | null };
    assert.equal(page.readings.length, 0);
    assert.equal(page.latest_reading?.temperature_c, 23.4);
  } finally {
    server.close();
  }
});
