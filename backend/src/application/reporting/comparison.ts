import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface MethodScore {
  name: string;
  mae: number;
  rmse: number;
  samples: number;
}

export interface ForecastComparison {
  horizon_minutes: number;
  test_seed: number;
  same_test_data: boolean;
  methods: {
    repeat_last_reading: MethodScore;
    linear: MethodScore;
    forest: MethodScore;
  };
}

function projectRoot(): string {
  let current = __dirname;
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(current, "ml", "evaluate.py"))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(process.cwd(), "..");
}

function pythonBin(): string {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  const windowsVenv = path.join(projectRoot(), ".venv", "Scripts", "python.exe");
  const unixVenv = path.join(projectRoot(), ".venv", "bin", "python");
  if (fs.existsSync(windowsVenv)) return windowsVenv;
  if (fs.existsSync(unixVenv)) return unixVenv;
  return process.platform === "win32" ? "python" : "python3";
}

function isComparison(value: unknown): value is ForecastComparison {
  if (!value || typeof value !== "object") return false;
  const body = value as ForecastComparison;
  return Boolean(body.methods?.repeat_last_reading && body.methods?.linear && body.methods?.forest);
}

export class ForecastComparer {
  private cached: ForecastComparison | null = null;
  private pending: Promise<ForecastComparison | null> | null = null;

  constructor(
    private readonly predictionUrl = "",
    private readonly serviceKey = "",
  ) {}

  async load(): Promise<ForecastComparison | null> {
    if (this.cached) return this.cached;
    if (this.pending) return this.pending;
    this.pending = this.compute();
    try {
      return await this.pending;
    } finally {
      this.pending = null;
    }
  }

  private async compute(): Promise<ForecastComparison | null> {
    try {
      this.cached = this.predictionUrl ? await this.fromService() : await this.fromPython();
      return this.cached;
    } catch (error) {
      console.error(
        `forecast comparison unavailable: ${error instanceof Error ? error.message : "unknown error"}`,
      );
      return null;
    }
  }

  private async fromService(): Promise<ForecastComparison> {
    const base = this.predictionUrl.split(",")[0]?.trim().replace(/\/$/, "") ?? "";
    const headers: Record<string, string> = {};
    if (this.serviceKey) headers["x-service-key"] = this.serviceKey;
    const response = await fetch(`${base}/compare`, { headers });
    const body = (await response.json()) as unknown;
    if (!response.ok || !isComparison(body)) {
      throw new Error("prediction service returned no comparison");
    }
    return body;
  }

  private fromPython(): Promise<ForecastComparison> {
    const root = projectRoot();
    return new Promise((resolve, reject) => {
      const child = spawn(pythonBin(), ["-u", path.join(root, "ml", "evaluate.py")], {
        cwd: root,
        env: { ...process.env, PYTHONPATH: root },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += String(chunk);
      });
      child.stderr.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.on("error", reject);
      child.on("exit", (code) => {
        if (code !== 0) {
          reject(new Error(stderr.trim() || `evaluate.py exited with ${code}`));
          return;
        }
        try {
          const body = JSON.parse(stdout) as unknown;
          if (!isComparison(body)) throw new Error("evaluate.py returned no comparison");
          resolve(body);
        } catch (error) {
          reject(error);
        }
      });
    });
  }
}
