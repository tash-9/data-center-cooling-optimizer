import { createGateway } from "./app";

function requiredSecret(name: string, minLength: number): string {
  const value = (process.env[name] ?? "").trim();
  if (!value) {
    console.error(`${name} is required`);
    process.exit(1);
  }
  if (value.length < minLength) {
    console.error(`${name} must be at least ${minLength} characters`);
    process.exit(1);
  }
  return value;
}

const port = Number(process.env.PORT ?? "8000");
const host = process.env.HOST ?? "0.0.0.0";
const app = createGateway({
  coreUrl: process.env.CORE_URL ?? "http://127.0.0.1:8002",
  notificationUrl: process.env.NOTIFICATION_URL ?? "http://127.0.0.1:8003",
  tokenSecret: requiredSecret("TOKEN_SECRET", 16),
  rateLimit: Number(process.env.RATE_LIMIT ?? "100"),
  readRateLimit: Number(process.env.READ_RATE_LIMIT ?? "400"),
  loginRateLimit: Number(process.env.LOGIN_RATE_LIMIT ?? "10"),
  timeoutMs: Number(process.env.GATEWAY_TIMEOUT_MS ?? "5000"),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  serviceKey: requiredSecret("SERVICE_KEY", 8),
  trustedProxyHosts: (process.env.TRUSTED_PROXY_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean),
});

app.listen(port, host, () => {
  console.log(JSON.stringify({ level: "info", service: "gateway", msg: `listening on ${host}:${port}` }));
});
