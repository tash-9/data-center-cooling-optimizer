import fs from "node:fs";
import path from "node:path";
import { buildContainer } from "./composition/container";

function loadDotEnv(file = path.join(process.cwd(), ".env")): void {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

async function main(): Promise<void> {
  loadDotEnv();
  const container = await buildContainer();
  const server = container.app.listen(container.config.port, container.config.host, () => {
    console.log(
      JSON.stringify({
        level: "info",
        service: "backend",
        msg: `listening on ${container.config.host}:${container.config.port}`,
      }),
    );
  });
  const shutdown = () => {
    container.mqtt?.stop();
    container.alertEvents?.stop();
    container.mlWorker?.stop();
    server.close();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

void main();
