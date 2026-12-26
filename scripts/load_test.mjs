const gateway = process.env.GATEWAY_URL ?? "http://127.0.0.1:8000";
const username = process.env.ADMIN_USER ?? "admin";
const password = process.env.ADMIN_PASSWORD ?? "admin123";
const total = Number(process.env.LOAD_REQUESTS ?? "40");
const concurrency = Number(process.env.LOAD_CONCURRENCY ?? "4");

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

async function login() {
  const response = await fetch(`${gateway}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  if (!response.ok) throw new Error(`login failed: ${response.status}`);
  return (await response.json()).token;
}

async function postReading(token, index) {
  const started = Date.now();
  const response = await fetch(`${gateway}/readings`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "x-trace-id": `load-${index}`,
    },
    body: JSON.stringify({
      reading_id: `load-${Date.now()}-${index}`,
      node_id: "load-test",
      temperature_c: 24 + (index % 5) * 0.1,
      humidity_pct: 45,
      workload_pct: 40,
      recorded_at: new Date().toISOString(),
    }),
  });
  const durationMs = Date.now() - started;
  let model = null;
  let predictionMs = null;
  try {
    const body = await response.json();
    model = body.prediction?.model_name ?? null;
    predictionMs = body.prediction?.duration_ms ?? null;
  } catch {
    // Keep the HTTP status even if the body is not JSON.
  }
  return { ok: response.ok, status: response.status, durationMs, model, predictionMs };
}

const token = await login();
const started = Date.now();
const results = [];
let next = 0;

async function worker() {
  while (next < total) {
    const index = next;
    next += 1;
    results.push(await postReading(token, index));
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsedSec = (Date.now() - started) / 1000;
const durations = results.map((item) => item.durationMs).sort((a, b) => a - b);
const predictionTimes = results.map((item) => item.predictionMs).filter((item) => typeof item === "number");
const errors = results.filter((item) => !item.ok).length;
const fallbacks = results.filter((item) => item.model === "fallback").length;

console.log(
  JSON.stringify(
    {
      requests: results.length,
      concurrency,
      elapsedSec: Number(elapsedSec.toFixed(3)),
      rps: Number((results.length / elapsedSec).toFixed(2)),
      p50: percentile(durations, 50),
      p95: percentile(durations, 95),
      p99: percentile(durations, 99),
      errors,
      fallbacks,
      predictionMsAvg: predictionTimes.length
        ? Number((predictionTimes.reduce((sum, item) => sum + item, 0) / predictionTimes.length).toFixed(2))
        : null,
    },
    null,
    2,
  ),
);
