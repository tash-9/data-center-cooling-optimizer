import { currentTraceId } from "../../core/trace";
import { ForecastOutcome, TemperaturePredictor } from "./temperaturePredictor";

const MAX_TEMPERATURES = 120;

export class HttpPredictor implements TemperaturePredictor {
  private index = 0;

  constructor(
    readonly name: string,
    private readonly baseUrl: string,
    private readonly timeoutMs = 500,
    private readonly serviceKey = "",
  ) {}

  async predictNext15Min(temperatures: number[]): Promise<number> {
    return (await this.forecast(temperatures)).value;
  }

  async forecast(temperatures: number[]): Promise<ForecastOutcome> {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        "x-trace-id": currentTraceId(),
      };
      if (this.serviceKey) headers["x-service-key"] = this.serviceKey;
      const response = await fetch(`${this.nextBaseUrl()}/predict`, {
        method: "POST",
        headers,
        body: JSON.stringify({ model: this.name, temperatures: temperatures.slice(-MAX_TEMPERATURES) }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => ({}))) as { value?: number; model?: string; detail?: string };
      if (!response.ok || typeof body.value !== "number") {
        throw new Error(body.detail ?? "prediction service returned no forecast");
      }
      return {
        value: body.value,
        modelName: body.model || this.name,
        durationMs: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private nextBaseUrl(): string {
    const urls = this.baseUrl
      .split(",")
      .map((item) => item.trim().replace(/\/$/, ""))
      .filter(Boolean);
    const url = urls[this.index % urls.length] ?? this.baseUrl.replace(/\/$/, "");
    this.index += 1;
    return url;
  }
}
