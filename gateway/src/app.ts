import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import { RateLimiter } from "./rateLimit";
import { parseToken } from "./security";

export interface GatewayConfig {
  coreUrl: string;
  notificationUrl: string;
  tokenSecret: string;
  rateLimit: number;
}

function isPublic(req: Request): boolean {
  return (req.method === "POST" && req.path === "/auth/login") || (req.method === "GET" && req.path === "/health");
}

async function proxy(targetBase: string, req: Request, res: Response): Promise<void> {
  const url = `${targetBase.replace(/\/$/, "")}${req.originalUrl}`;
  const headers: Record<string, string> = {};
  const allowed = new Set(["authorization", "accept", "content-type"]);
  for (const [key, value] of Object.entries(req.headers)) {
    if (!value || !allowed.has(key.toLowerCase())) continue;
    headers[key] = Array.isArray(value) ? value.join(",") : value;
  }
  const init: RequestInit = { method: req.method, headers };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = JSON.stringify(req.body ?? {});
    headers["content-type"] = "application/json";
  }
  const upstream = await fetch(url, init);
  const text = await upstream.text();
  res.status(upstream.status);
  const contentType = upstream.headers.get("content-type");
  if (contentType) res.setHeader("content-type", contentType);
  res.send(text);
}

export function createGateway(config: GatewayConfig) {
  const app = express();
  const limiter = new RateLimiter(config.rateLimit, 60_000);
  app.use(cors());
  app.use(express.json());

  app.use((req: Request, res: Response, next: NextFunction) => {
    const key = req.ip ?? "unknown";
    if (!limiter.allow(key)) {
      res.status(429).json({ detail: "rate limit exceeded" });
      return;
    }
    next();
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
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
      parseToken(header.slice(7), config.tokenSecret);
      next();
    } catch (error) {
      res.status(401).json({ detail: error instanceof Error ? error.message : "invalid token" });
    }
  });

  app.use(async (req: Request, res: Response) => {
    try {
      const target = req.path.startsWith("/notifications") ? config.notificationUrl : config.coreUrl;
      await proxy(target, req, res);
    } catch (error) {
      res.status(502).json({ detail: error instanceof Error ? error.message : "upstream unavailable" });
    }
  });

  return app;
}
