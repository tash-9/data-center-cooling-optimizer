import { buildContainer } from "./composition/container";

async function main(): Promise<void> {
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
