import { TemperaturePredictor } from "./temperaturePredictor";

export class HttpPredictor implements TemperaturePredictor {
  constructor(
    readonly name: string,
    private readonly baseUrl: string,
    private readonly timeoutMs = 1000,
  ) {}

  async predictNext15Min(temperatures: number[]): Promise<number> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl.replace(/\/$/, "")}/predict`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: this.name, temperatures }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => ({}))) as { value?: number; detail?: string };
      if (!response.ok || typeof body.value !== "number") {
        throw new Error(body.detail ?? "prediction service returned no forecast");
      }
      return body.value;
    } finally {
      clearTimeout(timer);
    }
  }
}
