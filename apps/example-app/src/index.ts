import { createExampleApp } from "./app.js";

const app = createExampleApp({ logger: true });
const port = Number(process.env.EXAMPLE_APP_PORT ?? process.env.PORT ?? 43199);
const host = process.env.HOST ?? "127.0.0.1";

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close();
  });
}
