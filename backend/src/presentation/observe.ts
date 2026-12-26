import { NextFunction, Request, Response } from "express";
import { metrics } from "../core/observe";
import { newTraceId, runWithTrace } from "../core/trace";

export function observeRequest(service: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.header("x-trace-id");
    const traceId = incoming && incoming.trim() ? incoming.trim() : newTraceId();
    const started = Date.now();
    metrics.requests_total += 1;
    res.setHeader("x-trace-id", traceId);
    res.on("finish", () => {
      if (res.statusCode >= 400) metrics.errors_total += 1;
      console.log(
        JSON.stringify({
          level: "info",
          service,
          traceId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - started,
        }),
      );
    });
    runWithTrace(traceId, () => next());
  };
}
