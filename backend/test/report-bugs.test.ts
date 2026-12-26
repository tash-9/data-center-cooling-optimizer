import assert from "node:assert/strict";
import test from "node:test";
import { authHeaders, readingAt, startTestServer } from "./helpers";

test("BUG-18 and BUG-19 reports use SQL stats for the selected node", async () => {
  const { server, baseUrl, token } = await startTestServer();
  try {
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("a-1", 22, 45, new Date(), "rack-a")),
    });
    await fetch(`${baseUrl}/readings`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify(readingAt("b-1", 36, 45, new Date(), "rack-b")),
    });
    const report = (await (
      await fetch(`${baseUrl}/reports?node_id=rack-a&fmt=text`, { headers: authHeaders(token) })
    ).json()) as { title: string; text: string; body: { reading_count: number; temperature: { max_c: number } } };
    assert.match(report.title, /rack-a/);
    assert.match(report.text, /Node rack-a/);
    assert.equal(report.body.reading_count, 1);
    assert.equal(report.body.temperature.max_c, 22);
  } finally {
    server.close();
  }
});
