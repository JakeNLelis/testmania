import { TestmaniaWorker } from "./worker.js";

const apiUrl = process.env.TESTMANIA_API_URL ?? "http://127.0.0.1:43123";
const workerToken = process.env.TESTMANIA_WORKER_TOKEN ?? "";

const worker = new TestmaniaWorker({
  apiUrl,
  workerToken,
  pollIntervalMs: Number(process.env.TESTMANIA_WORKER_POLL_MS ?? 1200),
});

console.log(`Testmania worker (${worker.workerId}) polling ${apiUrl}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    console.log(`Testmania worker shutting down on ${signal}`);
    worker.stop();
  });
}

await worker.startLoop();
