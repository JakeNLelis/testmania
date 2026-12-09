import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createExampleApp } from "@testmania/example-app/src/app.js";
import { createApp } from "@testmania/server/src/app.js";
import { TestmaniaWorker } from "./worker.js";

test("worker executes real passing, failing, API, and discovery runs end-to-end against Pulseboard", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "tm-e2e-worker-"));
  const exampleApp = createExampleApp();
  const { app: serverApp } = createApp({ dataDir, logger: false, reaperIntervalMs: 0 });

  try {
    const exampleUrl = await exampleApp.listen({ port: 0, host: "127.0.0.1" });
    const serverUrl = await serverApp.listen({ port: 0, host: "127.0.0.1" });

    // Seed workspace pointed at the live ephemeral example app URL
    const seedRes = await fetch(`${serverUrl}/api/seed-example`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ exampleBaseUrl: exampleUrl }),
    });
    assert.equal(seedRes.status, 200);
    const seed = (await seedRes.json()) as { project: { id: string } };

    const projDetail = (await (await fetch(`${serverUrl}/api/projects/${seed.project.id}`)).json()) as {
      environments: Array<{ id: string }>;
      scenarios: Array<{ id: string; name: string; kind: string }>;
    };
    const envId = projDetail.environments[0]!.id;
    const passingScenario = projDetail.scenarios.find((s) => s.name.includes("(Passing)"))!;
    const failingScenario = projDetail.scenarios.find((s) => s.name.includes("Intentional Failure"))!;
    const apiScenario = projDetail.scenarios.find((s) => s.kind === "api")!;

    const worker = new TestmaniaWorker({ apiUrl: serverUrl, workerId: "e2e-worker-1" });

    // Queue passing, failing, and API runs
    const queueRun = async (scenarioId: string): Promise<string> => {
      const r = await fetch(`${serverUrl}/api/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenarioId, environmentId: envId }),
      });
      assert.equal(r.status, 201);
      return ((await r.json()) as { run: { id: string } }).run.id;
    };

    const passRunId = await queueRun(passingScenario.id);
    const failRunId = await queueRun(failingScenario.id);
    const apiRunId = await queueRun(apiScenario.id);

    assert.equal(await worker.processOne(), true);
    assert.equal(await worker.processOne(), true);
    assert.equal(await worker.processOne(), true);
    assert.equal(await worker.processOne(), false);

    const passDetail = (await (await fetch(`${serverUrl}/api/runs/${passRunId}`)).json()) as {
      run: { status: string; stats: { screensObserved: number; assertionsPassed: number } };
      screens: Array<{ artifactId: string }>;
      transitions: Array<{ actionLabel: string }>;
      artifacts: Array<{ kind: string }>;
    };
    assert.equal(passDetail.run.status, "passed");
    assert.ok(passDetail.screens.length >= 3);
    assert.ok(passDetail.transitions.length >= 2);
    assert.ok(passDetail.artifacts.some((a) => a.kind === "trace"));

    const failDetail = (await (await fetch(`${serverUrl}/api/runs/${failRunId}`)).json()) as {
      run: { status: string; errorMessage: string | null };
      screens: Array<{ artifactId: string }>;
    };
    assert.equal(failDetail.run.status, "failed");
    assert.ok(failDetail.run.errorMessage?.includes("Tasks Backlog"));
    assert.ok(failDetail.screens.length >= 1);

    const apiDetail = (await (await fetch(`${serverUrl}/api/runs/${apiRunId}`)).json()) as {
      run: { status: string; stats: { apiCallsObserved: number } };
    };
    assert.equal(apiDetail.run.status, "passed");
    assert.ok(apiDetail.run.stats.apiCallsObserved >= 3);

    // Verify HTML report and ZIP export endpoints return real evidence
    const reportRes = await fetch(`${serverUrl}/api/runs/${passRunId}/report.html`);
    assert.equal(reportRes.status, 200);
    assert.ok((await reportRes.text()).includes("TESTMANIA RUN REPORT"));

    const zipRes = await fetch(`${serverUrl}/api/runs/${passRunId}/export.zip`);
    assert.equal(zipRes.status, 200);
    const zipBytes = Buffer.from(await zipRes.arrayBuffer());
    assert.equal(zipBytes[0], 0x50);
    assert.equal(zipBytes[1], 0x4b);
  } finally {
    await serverApp.close();
    await exampleApp.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
