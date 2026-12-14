import assert from "node:assert/strict";
import http from "node:http";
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

test("custom non-default login selectors authenticate end-to-end via server and worker", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "tm-e2e-selectors-"));
  const { app: serverApp } = createApp({ dataDir, logger: false, reaperIntervalMs: 0 });
  const customApp = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/signin") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<!doctype html><html><body>
        <form onsubmit="event.preventDefault(); const u=document.querySelector('input[name=user_handle]').value; const p=document.querySelector('input[name=passcode]').value; if(u==='custom_user' && p==='CustomPass!99'){ document.cookie='custom_sid=ok; path=/'; location.href='/home'; }">
          <input name="user_handle" type="text" />
          <input name="passcode" type="password" />
          <button id="custom-login-btn" type="submit">Enter</button>
        </form>
      </body></html>`);
      return;
    }
    if (url === "/home") {
      const authed = (req.headers.cookie ?? "").includes("custom_sid=ok");
      res.writeHead(authed ? 200 : 401, { "content-type": "text/html" });
      res.end(authed ? `<!doctype html><html><body><div data-auth="ok">Welcome</div></body></html>` : "Unauthorized");
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  try {
    await new Promise<void>((resolve) => customApp.listen(0, "127.0.0.1", resolve));
    const addr = customApp.address();
    assert.ok(addr && typeof addr === "object");
    const customUrl = `http://127.0.0.1:${addr.port}`;
    const serverUrl = await serverApp.listen({ port: 0, host: "127.0.0.1" });

    const projRes = await fetch(`${serverUrl}/api/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Custom Selectors App", description: "Selector E2E" }),
    });
    assert.equal(projRes.status, 201);
    const { project } = (await projRes.json()) as { project: { id: string } };

    const envRes = await fetch(`${serverUrl}/api/projects/${project.id}/environments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Custom Target", baseUrl: customUrl, allowLocalTargets: true }),
    });
    assert.equal(envRes.status, 201);
    const { environment } = (await envRes.json()) as { environment: { id: string } };

    const accRes = await fetch(`${serverUrl}/api/projects/${project.id}/accounts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Custom Form User",
        role: "member",
        loginMode: "form",
        loginUrl: "/signin",
        username: "custom_user",
        password: "CustomPass!99",
        usernameSelector: 'input[name="user_handle"]',
        passwordSelector: 'input[name="passcode"]',
        submitSelector: "#custom-login-btn",
        authCheckUrl: null,
        authCheckSelector: '[data-auth="ok"]',
        reuseSession: true,
      }),
    });
    assert.equal(accRes.status, 201);
    const { account } = (await accRes.json()) as { account: { id: string; usernameSelector: string; submitSelector: string } };
    assert.equal(account.usernameSelector, 'input[name="user_handle"]');
    assert.equal(account.submitSelector, "#custom-login-btn");

    const suiteRes = await fetch(`${serverUrl}/api/projects/${project.id}/suites`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Auth Suite" }),
    });
    assert.equal(suiteRes.status, 201);
    const { suite } = (await suiteRes.json()) as { suite: { id: string } };

    const scnRes = await fetch(`${serverUrl}/api/suites/${suite.id}/scenarios`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Verify custom auth",
        kind: "browser",
        accountId: account.id,
        browserSteps: [
          { kind: "goto", pathOrUrl: "/home", captureScreen: false },
          { kind: "assertVisible", selector: '[data-auth="ok"]' },
        ],
      }),
    });
    assert.equal(scnRes.status, 201);
    const { scenario } = (await scnRes.json()) as { scenario: { id: string } };

    const runRes = await fetch(`${serverUrl}/api/runs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: project.id,
        scenarioId: scenario.id,
        environmentId: environment.id,
        accountId: account.id,
      }),
    });
    assert.equal(runRes.status, 201);
    const { run } = (await runRes.json()) as { run: { id: string } };

    const worker = new TestmaniaWorker({ apiUrl: serverUrl, workerId: "e2e-selector-worker" });
    assert.equal(await worker.processOne(), true);

    const detail = (await (await fetch(`${serverUrl}/api/runs/${run.id}`)).json()) as {
      run: { status: string; errorMessage: string | null };
    };
    assert.equal(detail.run.status, "passed", detail.run.errorMessage ?? "");
  } finally {
    await serverApp.close();
    await new Promise<void>((resolve) => customApp.close(() => resolve()));
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("worker claims and completes 3-viewport design review capture without server Chromium", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "tm-e2e-capture-"));
  const exampleApp = createExampleApp();
  const { app: serverApp } = createApp({ dataDir, logger: false, reaperIntervalMs: 0 });
  try {
    const exampleUrl = await exampleApp.listen({ port: 0, host: "127.0.0.1" });
    const serverUrl = await serverApp.listen({ port: 0, host: "127.0.0.1" });

    const seedRes = await fetch(`${serverUrl}/api/seed-example`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ exampleBaseUrl: exampleUrl }),
    });
    assert.equal(seedRes.status, 200);
    const seed = (await seedRes.json()) as { project: { id: string } };

    const reviewRes = await fetch(`${serverUrl}/api/projects/${seed.project.id}/reviews`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Worker Capture Check", targetUrl: `${exampleUrl}/` }),
    });
    assert.equal(reviewRes.status, 201);
    const { review } = (await reviewRes.json()) as { review: { id: string } };

    const worker = new TestmaniaWorker({ apiUrl: serverUrl, workerId: "e2e-capture-worker" });
    const captureReq = fetch(`${serverUrl}/api/reviews/${review.id}/capture`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });

    // Poll worker until it claims and completes the queued capture job
    let processed = false;
    for (let i = 0; i < 20 && !processed; i += 1) {
      processed = await worker.processOne();
      if (!processed) await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(processed, true);

    const capRes = await captureReq;
    assert.equal(capRes.status, 200);
    const capBody = (await capRes.json()) as {
      review: { snapshots: Array<{ preset: string; artifactId: string }> };
    };
    assert.equal(capBody.review.snapshots.length, 3);
    assert.deepEqual(
      capBody.review.snapshots.map((s) => s.preset).sort(),
      ["desktop", "mobile", "tablet"],
    );
  } finally {
    await serverApp.close();
    await exampleApp.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
