import { createGateway } from "./app";

const port = Number(process.env.PORT ?? "8000");
const host = process.env.HOST ?? "0.0.0.0";
const app = createGateway({
  coreUrl: process.env.CORE_URL ?? "http://127.0.0.1:8002",
  notificationUrl: process.env.NOTIFICATION_URL ?? "http://127.0.0.1:8003",
  tokenSecret: process.env.TOKEN_SECRET ?? "dev-secret",
  rateLimit: Number(process.env.RATE_LIMIT ?? "100"),
  loginRateLimit: Number(process.env.LOGIN_RATE_LIMIT ?? "10"),
  timeoutMs: Number(process.env.GATEWAY_TIMEOUT_MS ?? "5000"),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  serviceKey: process.env.SERVICE_KEY ?? "",
});

app.listen(port, host, () => {
  console.log(JSON.stringify({ level: "info", service: "gateway", msg: `listening on ${host}:${port}` }));
});
