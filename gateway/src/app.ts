import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import { RateLimiter } from "./rateLimit";
import { parseToken } from "./security";

export interface GatewayConfig {
  coreUrl: string;
  notificationUrl: string;
  tokenSecret: string;
  rateLimit: number;
  loginRateLimit?: number;
  timeoutMs?: number;
  corsOrigin?: string;
  serviceKey?: string;
}

interface GatewayMetrics {
  requests_total: number;
  errors_total: number;
  timeouts_total: number;
}

interface AuthedRequest extends Request {
  username?: string;
}

function isPublic(req: Request): boolean {
  return (
    (req.method === "POST" && req.path === "/auth/login") ||
    (req.method === "GET" && (req.path === "/health" || req.path === "/metrics"))
  );
}

async function proxy(
  targetBase: string,
  req: Request,
  res: Response,
  timeoutMs: number,
  extraHeaders: Record<string, string> = {},
): Promise<void> {
  const url = `${targetBase.replace(/\/$/, "")}${req.originalUrl}`;
  const headers: Record<string, string> = { ...extraHeaders };
  const allowed = new Set(["authorization", "accept", "content-type", "x-trace-id"]);
  for (const [key, value] of Object.entries(req.headers)) {
    if (!value || !allowed.has(key.toLowerCase())) continue;
    headers[key] = Array.isArray(value) ? value.join(",") : value;
  }
  const init: RequestInit = { method: req.method, headers };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = JSON.stringify(req.body ?? {});
    headers["content-type"] = "application/json";
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  init.signal = controller.signal;
  try {
    const upstream = await fetch(url, init);
    const text = await upstream.text();
    res.status(upstream.status);
    const contentType = upstream.headers.get("content-type");
    if (contentType) res.setHeader("content-type", contentType);
    res.send(text);
  } finally {
    clearTimeout(timer);
  }
}

export function createGateway(config: GatewayConfig) {
  const app = express();
  const userLimiter = new RateLimiter(config.rateLimit, 60_000);
  const loginLimiter = new RateLimiter(config.loginRateLimit ?? 10, 60_000);
  const timeoutMs = config.timeoutMs ?? 5000;
  const metrics: GatewayMetrics = { requests_total: 0, errors_total: 0, timeouts_total: 0 };
  app.use(cors({ origin: config.corsOrigin ?? "http://localhost:5173" }));
  app.use(express.json());
  app.use((req: Request, res: Response, next: NextFunction) => {
    const incoming = req.header("x-trace-id");
    const traceId = incoming && incoming.trim() ? incoming.trim() : randomUUID();
    req.headers["x-trace-id"] = traceId;
    const started = Date.now();
    metrics.requests_total += 1;
    res.setHeader("x-trace-id", traceId);
    res.on("finish", () => {
      if (res.statusCode >= 400) metrics.errors_total += 1;
      console.log(
        JSON.stringify({
          level: "info",
          service: "gateway",
          traceId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - started,
        }),
      );
    });
    next();
  });
  app.get("/metrics", (_req, res) => {
    res.json(metrics);
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === "POST" && req.path === "/auth/login") {
      const key = `login:${req.ip ?? "unknown"}`;
      if (!loginLimiter.allow(key)) {
        res.status(429).json({ detail: "login rate limit exceeded" });
        return;
      }
    }
    next();
  });

  app.use((req: AuthedRequest, res: Response, next: NextFunction) => {
    if (isPublic(req)) {
      next();
      return;
    }
    const header = req.header("authorization");
    if (!header || !header.toLowerCase().startsWith("bearer ")) {
      res.status(401).json({ detail: "missing token" });
      return;
    }
    try {
      req.username = parseToken(header.slice(7), config.tokenSecret).sub;
      next();
    } catch (error) {
      res.status(401).json({ detail: error instanceof Error ? error.message : "invalid token" });
    }
  });

  app.use((req: AuthedRequest, res: Response, next: NextFunction) => {
    if (req.method === "GET" && (req.path === "/health" || req.path === "/metrics")) {
      next();
      return;
    }
    if (req.method === "POST" && req.path === "/auth/login") {
      next();
      return;
    }
    const key = `user:${req.username ?? req.ip ?? "unknown"}`;
    if (!userLimiter.allow(key)) {
      res.status(429).json({ detail: "rate limit exceeded" });
      return;
    }
    next();
  });

  app.use(async (req: Request, res: Response) => {
    try {
      const notifications = req.path.startsWith("/notifications");
      const target = notifications ? config.notificationUrl : config.coreUrl;
      const extraHeaders: Record<string, string> = {};
      if (notifications && config.serviceKey) extraHeaders["x-service-key"] = config.serviceKey;
      await proxy(target, req, res, timeoutMs, extraHeaders);
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "AbortError";
      if (timedOut) metrics.timeouts_total += 1;
      res.status(timedOut ? 504 : 502).json({
        detail: timedOut ? "upstream timed out" : error instanceof Error ? error.message : "upstream unavailable",
      });
    }
  });

  return app;
}
