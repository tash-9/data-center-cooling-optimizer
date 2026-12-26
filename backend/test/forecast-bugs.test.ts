import assert from "node:assert/strict";
import test from "node:test";
import { authHeaders, readingAt, startTestServer } from "./helpers";

test("BUG-14 a steady room forecasts near its own temperature", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    let forecast = 0;
    for (let index = 0; index < 10; index += 1) {
      const response = await fetch(`${baseUrl}/readings`, {
        method: "POST",
        headers: authHeaders(token),
        body: JSON.stringify(readingAt(`steady-${index}`, 25.4, 45, new Date(Date.now() - (10 - index) * 1000))),
      });
      const body = (await response.json()) as { prediction: { predicted_temp_c: number } | null };
      if (body.prediction) forecast = body.prediction.predicted_temp_c;
    }
    assert.ok(Math.abs(forecast - 25.4) < 0.4, `forecast ${forecast} should stay near 25.4`);
    const alerts = (await (await fetch(`${baseUrl}/alerts?node_id=edge-1`, { headers: authHeaders(token) })).json()) as {
      alerts: Array<{ status: string }>;
    };
    assert.equal(alerts.alerts.filter((item) => item.status !== "resolved").length, 0);
  } finally {
    server.close();
  }
});
