import { ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

function projectRoot(): string {
  let current = __dirname;
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(current, "ml", "worker.py"))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(process.cwd(), "..");
}

function workerScript(root: string): string {
  return path.join(root, "ml", "worker.py");
}

function pythonBin(): string {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  const windowsVenv = path.join(projectRoot(), ".venv", "Scripts", "python.exe");
  const unixVenv = path.join(projectRoot(), ".venv", "bin", "python");
  if (fs.existsSync(windowsVenv)) return windowsVenv;
  if (fs.existsSync(unixVenv)) return unixVenv;
  return process.platform === "win32" ? "python" : "python3";
}

export class PythonMlWorker {
  private child: ChildProcessWithoutNullStreams | null = null;
  private lines: readline.Interface | null = null;
  private readonly pending: Array<(line: string) => void> = [];
  private queue: Promise<void> = Promise.resolve();
  private ready: Promise<void> = Promise.resolve();
  private stopped = false;
  private restartAttempt = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  state: "stopped" | "starting" | "ready" | "restarting" | "unavailable" = "stopped";

  async start(): Promise<void> {
    this.stopped = false;
    if (this.child) return;
    this.state = "starting";
    const root = projectRoot();
    const child = spawn(pythonBin(), ["-u", workerScript(root)], {
      cwd: root,
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, PYTHONPATH: root },
    });
    this.child = child;
    this.lines = readline.createInterface({ input: child.stdout });
    this.lines.on("line", (line) => {
      const waiter = this.pending.shift();
      if (waiter) waiter(line);
    });
    child.stderr.on("data", (chunk) => {
      const text = String(chunk).trim();
      if (text) console.error(`ml worker: ${text}`);
    });
    const started = new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        cleanup();
        reject(error);
      };
      const onExit = (code: number | null) => {
        cleanup();
        reject(new Error(`sklearn worker exited with code ${code ?? "unknown"}`));
      };
      const cleanup = () => {
        child.off("error", onError);
        child.off("exit", onExit);
      };
      child.once("error", onError);
      child.once("exit", onExit);
      this.ready = this.nextLine().then((line) => {
        const body = JSON.parse(line) as { ready?: boolean; error?: string };
        if (!body.ready) {
          throw new Error(body.error ?? "sklearn worker failed to start");
        }
      });
      this.ready.then(() => {
        cleanup();
        resolve();
      }, reject);
    });
    child.on("exit", (code) => {
      this.child = null;
      this.state = this.stopped ? "stopped" : "restarting";
      while (this.pending.length) {
        const waiter = this.pending.shift();
        waiter?.("");
      }
      if (code && code !== 0) console.error(`ml worker exited with code ${code}`);
      if (!this.stopped) this.scheduleRestart();
    });
    try {
      await started;
      this.state = "ready";
      this.restartAttempt = 0;
    } catch (error) {
      this.stop();
      this.state = "unavailable";
      throw error;
    }
  }

  predict(model: string, temperatures: number[]): Promise<number> {
    const run = this.queue.then(async () => {
      await this.ready;
      if (!this.child) throw new Error("sklearn worker is not running");
      this.child.stdin.write(`${JSON.stringify({ model, temperatures })}\n`);
      const line = await this.nextLine();
      const body = JSON.parse(line) as { value?: number; error?: string };
      if (typeof body.value !== "number") {
        throw new Error(body.error ?? "sklearn worker returned no forecast");
      }
      return body.value;
    });
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  stop(): void {
    this.stopped = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.lines?.close();
    this.lines = null;
    if (!this.child) {
      this.state = "stopped";
      return;
    }
    this.child.stdin.end();
    this.child.kill();
    this.child = null;
    this.state = "stopped";
  }

  private scheduleRestart(): void {
    if (this.stopped || this.restartTimer) return;
    const delay = Math.min(5000, 1000 * 2 ** this.restartAttempt);
    this.restartAttempt += 1;
    this.state = "restarting";
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      void this.start().catch((error) => {
        console.error(`ml worker restart failed: ${error instanceof Error ? error.message : "unknown error"}`);
        this.scheduleRestart();
      });
    }, delay);
  }

  private nextLine(): Promise<string> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("sklearn worker timed out")), 15000);
      this.pending.push((line) => {
        clearTimeout(timer);
        resolve(line);
      });
    });
  }
}
