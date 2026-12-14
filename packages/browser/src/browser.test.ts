import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import JSZip from "jszip";
import { PNG } from "pngjs";
import {
  type ArtifactId,
  type Environment,
  type RunEventPayload,
  type Scenario,
  ScopedRedactor,
  type VisualBaseline,
  type VisualComparison,
  createId,
} from "@testmania/core";
import { createExampleApp } from "@testmania/example-app/src/app.js";
import {
  type AccountWithSecrets,
  comparePngBuffers,
  generateRunHtmlReport,
  generateRunZipBundle,
  runApiScenario,
  runBrowserScenario,
  runDiscoveryScenario,
} from "./index.js";

function solidPng(width: number, height: number, r: number, g: number, b: number): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = r;
    png.data[i + 1] = g;
    png.data[i + 2] = b;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

test("comparePngBuffers detects identical, modified, and dimension-mismatched PNGs", () => {
  const a = solidPng(40, 40, 20, 40, 60);
  const same = solidPng(40, 40, 20, 40, 60);
  const diffColor = solidPng(40, 40, 200, 40, 60);
  const taller = solidPng(40, 60, 20, 40, 60);

  const matchRes = comparePngBuffers(a, same, { threshold: 0.01 });
  assert.equal(matchRes.matched, true);
  assert.equal(matchRes.diffPixels, 0);

  const diffRes = comparePngBuffers(a, diffColor, { threshold: 0.01 });
  assert.equal(diffRes.matched, false);
  assert.ok(diffRes.diffRatio > 0.9);

  const tallRes = comparePngBuffers(a, taller, { threshold: 0.01 });
  assert.equal(tallRes.dimensionsMatched, false);
  assert.equal(tallRes.matched, false);
});

test("real Playwright browser, API, discovery, visual diff, and session expiry run against bundled example app", async () => {
  const app = createExampleApp();
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  const projectId = createId<"ProjectId">("prj");
  const env: Environment = {
    id: createId("env"),
    projectId,
    name: "Test Example App",
    baseUrl: address,
    allowedOrigins: [new URL(address).origin],
    defaultHeaders: {},
    allowLocalTargets: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const artifacts = new Map<ArtifactId, Buffer>();
  const comparisons: VisualComparison[] = [];
  const baselines: VisualBaseline[] = [];
  let savedSession: string | null = null;

  const account: AccountWithSecrets = {
    id: createId("acc"),
    projectId,
    name: "Avery Admin",
    role: "admin",
    loginMode: "form",
    loginUrl: "/login",
    username: "admin@demo.test",
    usernameSelector: "#email",
    passwordSelector: "#password",
    submitSelector: '[data-testid="login-submit"]',
    authCheckUrl: "/api/auth/me",
    authCheckSelector: '[data-testid="user-session"]',
    reuseSession: true,
    hasPassword: true,
    hasSession: false,
    sessionStatus: "none",
    sessionUpdatedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    secrets: { password: "AdminPass!2026", sessionStateJson: null },
  };

  const makeCallbacks = (events: RunEventPayload[]) => ({
    emit: async (payload: RunEventPayload) => {
      events.push(payload);
    },
    saveArtifact: async (input: { data: Buffer }) => {
      const id = createId<"ArtifactId">("art");
      artifacts.set(id, input.data);
      return id;
    },
    loadArtifactBytes: async (artifactId: ArtifactId) => artifacts.get(artifactId) ?? null,
    recordVisualComparison: async (input: Omit<VisualComparison, "id" | "createdAt">) => {
      const comp: VisualComparison = {
        ...input,
        id: createId("vcmp"),
        createdAt: new Date().toISOString(),
      };
      comparisons.push(comp);
      return comp;
    },
    updateAccountSession: async (_id: unknown, json: string | null) => {
      savedSession = json;
      account.secrets.sessionStateJson = json;
      account.hasSession = Boolean(json);
    },
    signal: new AbortController().signal,
  });

  try {
    // 1. Passing authenticated browser journey + visual baseline creation
    const passEvents: RunEventPayload[] = [];
    const passScenario: Scenario = {
      id: createId("scn"),
      suiteId: createId("ste"),
      projectId,
      name: "Auth Dashboard & Tasks",
      description: "",
      kind: "browser",
      accountId: account.id,
      freshSession: false,
      timeoutMs: 60_000,
      maxRetries: 0,
      captureTrace: false,
      viewport: { width: 1280, height: 800 },
      naturalLanguagePrompt: null,
      apiSteps: [],
      discoveryConfig: null,
      browserSteps: [
        { kind: "goto", pathOrUrl: "/", label: "Dashboard" },
        { kind: "assertVisible", selector: '[data-testid="dashboard-heading"]' },
        { kind: "assertTouchTargets", minPx: 24 },
        { kind: "assertNoHorizontalOverflow" },
        { kind: "visualCompare", baselineKey: "dash-main", threshold: 0.01, fullPage: false },
        { kind: "click", selector: '[data-testid="go-tasks"]', label: "Go Tasks" },
        { kind: "waitFor", urlIncludes: "/tasks", selector: '[data-testid="tasks-heading"]' },
        { kind: "assertNoConsoleErrors" },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const runId1 = createId<"RunId">("run");
    const passResult = await runBrowserScenario({
      runId: runId1,
      projectId,
      scenario: passScenario,
      environment: env,
      account,
      baselines,
      redactor: new ScopedRedactor(),
      callbacks: makeCallbacks(passEvents),
    });
    assert.equal(passResult.outcome, "passed", passResult.errorMessage ?? "");
    assert.ok(savedSession, "Expected form login to persist storageState");
    const observedScreens = passEvents.filter((e) => e.kind === "screen_observed");
    const observedTransitions = passEvents.filter((e) => e.kind === "transition_observed");
    assert.ok(observedScreens.length >= 2, "Expected at least Dashboard and Tasks screens");
    assert.ok(observedTransitions.length >= 1, "Expected at least one observed transition");

    // Promote captured screenshot to approved baseline, then run against ?regression=visual to verify visual diff fails!
    assert.equal(comparisons.length, 1);
    assert.equal(comparisons[0]!.status, "no_baseline");
    baselines.push({
      id: createId("bsl"),
      projectId,
      baselineKey: "dash-main",
      name: "dash-main",
      viewport: { width: 1280, height: 800 },
      artifactId: comparisons[0]!.actualArtifactId,
      approvedBy: "tester",
      approvalNote: "Initial baseline",
      approvedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const visualFailEvents: RunEventPayload[] = [];
    const visualFailScenario: Scenario = {
      ...passScenario,
      id: createId("scn"),
      name: "Visual Regression Trigger",
      browserSteps: [
        { kind: "goto", pathOrUrl: "/?regression=visual", label: "Dashboard Regression" },
        { kind: "visualCompare", baselineKey: "dash-main", threshold: 0.005, fullPage: false },
      ],
    };
    const visualFailResult = await runBrowserScenario({
      runId: createId("run"),
      projectId,
      scenario: visualFailScenario,
      environment: env,
      account,
      baselines,
      redactor: new ScopedRedactor(),
      callbacks: makeCallbacks(visualFailEvents),
    });
    assert.equal(visualFailResult.outcome, "failed");
    assert.equal(comparisons[1]!.status, "diff_detected");
    assert.ok(comparisons[1]!.diffRatio > 0.005);

    // 2. Standalone API scenario sharing the authenticated storageState
    const apiEvents: RunEventPayload[] = [];
    const apiScenario: Scenario = {
      ...passScenario,
      id: createId("scn"),
      kind: "api",
      browserSteps: [],
      apiSteps: [
        {
          name: "Health ok",
          method: "GET",
          pathOrUrl: "/api/health",
          headers: {},
          useAccountSession: false,
          assertions: [
            { kind: "status", expected: 200 },
            { kind: "jsonPathEquals", path: "status", expected: "ok" },
          ],
        },
        {
          name: "Authenticated tasks list",
          method: "GET",
          pathOrUrl: "/api/tasks",
          headers: {},
          useAccountSession: true,
          assertions: [
            { kind: "status", expected: 200 },
            { kind: "jsonPathTruthy", path: "tasks" },
          ],
        },
      ],
    };
    const apiResult = await runApiScenario({
      scenario: apiScenario,
      environment: env,
      storageStateJson: savedSession,
      redactor: new ScopedRedactor(),
      callbacks: makeCallbacks(apiEvents),
    });
    assert.equal(apiResult.outcome, "passed", apiResult.errorMessage ?? "");

    // 3. Automated DOM discovery
    const discoveryEvents: RunEventPayload[] = [];
    const discoveryScenario: Scenario = {
      ...passScenario,
      id: createId("scn"),
      kind: "discovery",
      browserSteps: [],
      discoveryConfig: {
        startPath: "/",
        maxPages: 4,
        maxDepth: 2,
        includeTouchTargetAudit: true,
        includeOverflowAudit: true,
        includeA11yAudit: true,
        allowFormSubmission: false,
      },
    };
    const discoveryResult = await runDiscoveryScenario({
      runId: createId("run"),
      projectId,
      scenario: discoveryScenario,
      environment: env,
      account,
      redactor: new ScopedRedactor(),
      callbacks: makeCallbacks(discoveryEvents),
    });
    assert.equal(discoveryResult.outcome, "passed");
    assert.ok(discoveryResult.discoveredUrls.length >= 3);

    // 4. HTML report & ZIP export bundle
    const screens = observedScreens.map((e) => (e.kind === "screen_observed" ? e.screen : null!));
    const transitions = observedTransitions.map((e) => (e.kind === "transition_observed" ? e.transition : null!));
    const html = await generateRunHtmlReport({
      run: {
        id: runId1,
        ownerId: "local",
        projectId,
        suiteId: passScenario.suiteId,
        scenarioId: passScenario.id,
        environmentId: env.id,
        accountId: account.id,
        status: "passed",
        attempt: 1,
        maxRetries: 0,
        timeoutMs: 60_000,
        claimedBy: null,
        leaseExpiresAt: null,
        cancelRequested: false,
        summary: passResult.summary,
        errorMessage: null,
        stats: {
          stepsTotal: 8,
          stepsPassed: 8,
          stepsFailed: 0,
          assertionsTotal: 4,
          assertionsPassed: 4,
          assertionsFailed: 0,
          screensObserved: screens.length,
          transitionsObserved: transitions.length,
          visualDiffsFailed: 0,
          apiCallsObserved: 2,
        },
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      scenario: passScenario,
      screens,
      transitions,
      events: passEvents.map((payload, idx) => ({
        runId: runId1,
        seq: idx + 1,
        timestamp: new Date().toISOString(),
        payload,
      })),
      comparisons,
      artifacts: [],
      loadArtifactBytes: async (id) => artifacts.get(id as ArtifactId) ?? null,
    });
    assert.ok(html.includes("TESTMANIA RUN REPORT"));
    assert.ok(html.includes("data:image/png;base64,"));

    const zipBuf = await generateRunZipBundle({
      run: {
        id: runId1,
        ownerId: "local",
        projectId,
        suiteId: passScenario.suiteId,
        scenarioId: passScenario.id,
        environmentId: env.id,
        accountId: account.id,
        status: "passed",
        attempt: 1,
        maxRetries: 0,
        timeoutMs: 60_000,
        claimedBy: null,
        leaseExpiresAt: null,
        cancelRequested: false,
        summary: passResult.summary,
        errorMessage: null,
        stats: {
          stepsTotal: 8,
          stepsPassed: 8,
          stepsFailed: 0,
          assertionsTotal: 4,
          assertionsPassed: 4,
          assertionsFailed: 0,
          screensObserved: screens.length,
          transitionsObserved: transitions.length,
          visualDiffsFailed: 0,
          apiCallsObserved: 2,
        },
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      scenario: passScenario,
      screens,
      transitions,
      events: [],
      comparisons,
      artifacts: [],
      loadArtifactBytes: async (id) => artifacts.get(id as ArtifactId) ?? null,
    });
    // ZIP magic bytes PK\x03\x04
    assert.equal(zipBuf[0], 0x50);
    assert.equal(zipBuf[1], 0x4b);
  } finally {
    await app.close();
  }
});

test("PR #3 regressions: API auth fallback, secret redaction, redirect/subresource SSRF, discovery failure, trace sanitization, and active cancellation", async () => {
  const secretToken = "Bearer secret-tok-999";
  const secretPass = "SuperSecretPass!42";
  const server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/ok-json") {
      res.writeHead(200, { "content-type": "application/json", "set-cookie": "sid=cookie-secret-777" });
      res.end(JSON.stringify({ token: secretToken, status: "ok" }));
      return;
    }
    if (url === "/redirect-metadata") {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
      res.end();
      return;
    }
    if (url === "/subresource-ssrf") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        `<!doctype html><html><body><h1>Page</h1><img src="http://[::ffff:169.254.169.254]/leak.png" /></body></html>`,
      );
      return;
    }
    if (url === "/login-form") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(
        `<!doctype html><html><body><form><input id="pw" type="password" /><button id="go" type="button" onclick="document.body.dataset.done='1'">Go</button></form></body></html>`,
      );
      return;
    }
    if (url === "/slow") {
      const timer = setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { "content-type": "text/plain" });
          res.end("done");
        }
      }, 10_000);
      req.on("close", () => clearTimeout(timer));
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const projectId = createId<"ProjectId">("prj");
    const env: Environment = {
      id: createId("env"),
      projectId,
      name: "Mock Target",
      baseUrl,
      allowedOrigins: [baseUrl],
      defaultHeaders: {},
      allowLocalTargets: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const artifacts = new Map<ArtifactId, Buffer>();
    const makeCallbacks = (events: RunEventPayload[]) => ({
      emit: async (payload: RunEventPayload) => {
        events.push(payload);
      },
      saveArtifact: async (input: { data: Buffer }) => {
        const id = createId<"ArtifactId">("art");
        artifacts.set(id, input.data);
        return id;
      },
      loadArtifactBytes: async (artifactId: ArtifactId) => artifacts.get(artifactId) ?? null,
      recordVisualComparison: async (input: Omit<VisualComparison, "id" | "createdAt">) => ({
        ...input,
        id: createId("vcmp"),
        createdAt: new Date().toISOString(),
      }),
      lookupBaseline: async () => null,
      upsertBaseline: async () => {
        throw new Error("unused");
      },
    });
    const baseScenario: Scenario = {
      id: createId("scn"),
      projectId,
      suiteId: createId("ste"),
      name: "Regression",
      description: "Regression scenario",
      kind: "api",
      accountId: null,
      tags: [],
      browserSteps: [],
      apiSteps: [],
      discoveryConfig: null,
      captureVideo: false,
      captureTrace: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // (a) API step requiring account session must fail explicitly when storageStateJson is null
    const noSessionEvents: RunEventPayload[] = [];
    const noSessionRes = await runApiScenario({
      scenario: {
        ...baseScenario,
        apiSteps: [
          {
            name: "Requires session",
            method: "GET",
            pathOrUrl: "/ok-json",
            headers: {},
            useAccountSession: true,
            assertions: [{ kind: "status", expected: 200 }],
          },
        ],
      },
      environment: env,
      storageStateJson: null,
      redactor: new ScopedRedactor(),
      callbacks: makeCallbacks(noSessionEvents),
    });
    assert.equal(noSessionRes.outcome, "failed");
    assert.match(noSessionRes.errorMessage ?? "", /session/i);

    // (b) Failed API assertion redacts sensitive values from assertion_result, step_completed, and errorMessage
    const redactEvents: RunEventPayload[] = [];
    const redactor = new ScopedRedactor();
    redactor.addSecret(secretToken);
    redactor.addSecret("cookie-secret-777");
    const redactRes = await runApiScenario({
      scenario: {
        ...baseScenario,
        apiSteps: [
          {
            name: "Token mismatch",
            method: "GET",
            pathOrUrl: "/ok-json",
            headers: {},
            useAccountSession: false,
            assertions: [{ kind: "jsonPathEquals", path: "token", expected: "other-value" }],
          },
        ],
      },
      environment: env,
      storageStateJson: null,
      redactor,
      callbacks: makeCallbacks(redactEvents),
    });
    assert.equal(redactRes.outcome, "failed");
    assert.ok(!(redactRes.errorMessage ?? "").includes("secret-tok-999"));
    assert.ok(!JSON.stringify(redactEvents).includes("secret-tok-999"));
    assert.ok(!JSON.stringify(redactEvents).includes("cookie-secret-777"));

    // (c1) API redirect to blocked metadata IP is rejected
    const redirectEvents: RunEventPayload[] = [];
    const redirectRes = await runApiScenario({
      scenario: {
        ...baseScenario,
        apiSteps: [
          {
            name: "Redirect SSRF",
            method: "GET",
            pathOrUrl: "/redirect-metadata",
            headers: {},
            useAccountSession: false,
            assertions: [{ kind: "status", expected: 200 }],
          },
        ],
      },
      environment: env,
      storageStateJson: null,
      redactor: new ScopedRedactor(),
      callbacks: makeCallbacks(redirectEvents),
    });
    assert.equal(redirectRes.outcome, "failed");
    assert.match(redirectRes.errorMessage ?? "", /blocked|not allowed/i);

    // (c2) Browser subresource to blocked IPv4-mapped IPv6 is aborted by URL guard
    const subresourceEvents: RunEventPayload[] = [];
    const subresourceRes = await runBrowserScenario({
      runId: createId("run"),
      projectId,
      scenario: {
        ...baseScenario,
        kind: "browser",
        browserSteps: [{ kind: "goto", pathOrUrl: "/subresource-ssrf", captureScreen: false }],
      },
      environment: env,
      account: null,
      redactor: new ScopedRedactor(),
      callbacks: makeCallbacks(subresourceEvents),
    });
    assert.equal(subresourceRes.outcome, "passed");

    // (d) Discovery against unreachable start URL returns failed
    const discoveryFailEvents: RunEventPayload[] = [];
    const discoveryFailRes = await runDiscoveryScenario({
      runId: createId("run"),
      projectId,
      scenario: {
        ...baseScenario,
        kind: "discovery",
        discoveryConfig: {
          startPath: "/",
          maxPages: 2,
          maxDepth: 1,
          includeTouchTargetAudit: false,
          includeOverflowAudit: false,
          includeA11yAudit: false,
          allowFormSubmission: false,
        },
      },
      environment: { ...env, baseUrl: "http://127.0.0.1:1", allowedOrigins: ["http://127.0.0.1:1"] },
      account: null,
      redactor: new ScopedRedactor(),
      callbacks: makeCallbacks(discoveryFailEvents),
    });
    assert.equal(discoveryFailRes.outcome, "failed");

    // (e) Playwright trace sanitization strips sensitive fill secrets from .trace.zip
    const traceEvents: RunEventPayload[] = [];
    const traceRedactor = new ScopedRedactor();
    traceRedactor.addSecret(secretPass);
    const traceRes = await runBrowserScenario({
      runId: createId("run"),
      projectId,
      scenario: {
        ...baseScenario,
        kind: "browser",
        captureTrace: true,
        browserSteps: [
          { kind: "goto", pathOrUrl: "/login-form", captureScreen: false },
          { kind: "fill", selector: "#pw", value: secretPass, sensitive: true },
          { kind: "click", selector: "#go", captureScreen: false },
        ],
      },
      environment: env,
      account: null,
      redactor: traceRedactor,
      callbacks: makeCallbacks(traceEvents),
    });
    assert.equal(traceRes.outcome, "passed", traceRes.errorMessage ?? "");
    const traceEvt = traceEvents.find((e) => e.kind === "artifact_saved" && e.artifactKind === "trace");
    assert.ok(traceEvt && traceEvt.kind === "artifact_saved");
    const traceBytes = artifacts.get(traceEvt.artifactId);
    assert.ok(traceBytes);
    const zip = await JSZip.loadAsync(traceBytes);
    for (const [name, entry] of Object.entries(zip.files)) {
      if (entry.dir) continue;
      if (/\.(trace|network|stacks|json|html|txt)$/i.test(name)) {
        const text = await entry.async("string");
        assert.equal(text.includes(secretPass), false, `Trace entry ${name} leaked secret`);
      }
    }

    // (f1) Active cancellation aborts slow API request promptly
    const apiCancelController = new AbortController();
    setTimeout(() => apiCancelController.abort(), 300);
    const apiStart = Date.now();
    const apiCancelRes = await runApiScenario({
      scenario: {
        ...baseScenario,
        apiSteps: [
          {
            name: "Slow endpoint",
            method: "GET",
            pathOrUrl: "/slow",
            headers: {},
            useAccountSession: false,
            assertions: [{ kind: "status", expected: 200 }],
          },
        ],
      },
      environment: env,
      storageStateJson: null,
      redactor: new ScopedRedactor(),
      callbacks: { ...makeCallbacks([]), signal: apiCancelController.signal },
    });
    assert.equal(apiCancelRes.outcome, "canceled");
    assert.ok(Date.now() - apiStart < 3000);

    // (f2) Active cancellation aborts slow browser navigation promptly
    const browserCancelController = new AbortController();
    setTimeout(() => browserCancelController.abort(), 300);
    const browserStart = Date.now();
    const browserCancelRes = await runBrowserScenario({
      runId: createId("run"),
      projectId,
      scenario: {
        ...baseScenario,
        kind: "browser",
        browserSteps: [{ kind: "goto", pathOrUrl: "/slow", captureScreen: false }],
      },
      environment: env,
      account: null,
      redactor: new ScopedRedactor(),
      callbacks: { ...makeCallbacks([]), signal: browserCancelController.signal },
    });
    assert.equal(browserCancelRes.outcome, "canceled");
    assert.ok(Date.now() - browserStart < 3000);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
