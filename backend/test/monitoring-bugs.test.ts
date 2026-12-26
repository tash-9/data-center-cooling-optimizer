import assert from "node:assert/strict";
import test from "node:test";
import { metrics } from "../src/core/observe";
import { startTestServer } from "./helpers";

test("BUG-33 ingest counts readings that did not come through the HTTP route", async () => {
  const before = metrics.readings_total;
  const { container, server } = await startTestServer();
  try {
    await container.ingest.ingest({
      readingId: "mqtt-1",
      nodeId: "edge-1",
      temperatureC: 24,
      humidityPct: 45,
      workloadPct: 50,
      recordedAt: new Date(),
      receivedAt: new Date(),
    });
    assert.equal(metrics.readings_total, before + 1);
  } finally {
    server.close();
  }
});
