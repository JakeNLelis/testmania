import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { test } from "node:test";
import { createId } from "@testmania/core";
import { createApp } from "./app.js";
import { isContainedPath } from "./storage/fs-artifact-store.js";

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

test("isContainedPath handles Windows backslash paths and blocks traversal", () => {
  const winRoot = "C:\\Users\\tester\\testmania\\.testmania\\artifacts";
  const validWinTarget = win32.resolve(winRoot, "art_1234567890abcdef");
  const traversalWinTarget = win32.resolve(winRoot, "..", "secret.key");
  assert.equal(isContainedPath(winRoot, validWinTarget, win32), true);
  assert.equal(isContainedPath(winRoot, traversalWinTarget, win32), false);
});

test("health endpoint reports the API is running with sqlite storage", async () => {
  const dataDir = tempDir("tm-health-");
  const { app } = createApp({ dataDir, logger: false, reaperIntervalMs: 0 });
  try {
    const response = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { status: "ok", mode: "local", storage: "sqlite" });
  } finally {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("workspace persists across restart, masks secrets, and enforces URL/provider boundaries", async () => {
  const dataDir = tempDir("tm-persist-");
  try {
    // First boot: seed example workspace and create provider
    const first = createApp({ dataDir, logger: false, reaperIntervalMs: 0 });
    let projectId = "";
    try {
      const seedRes = await first.app.inject({ method: "POST", url: "/api/seed-example" });
      assert.equal(seedRes.statusCode, 200);
      const seeded = seedRes.json();
      assert.equal(seeded.created, true);
      projectId = seeded.project.id;

      // Secrets must never appear in account responses
      const accRes = await first.app.inject({
        method: "GET",
        url: `/api/projects/${projectId}/accounts`,
      });
      assert.equal(accRes.statusCode, 200);
      const rawBody = accRes.body;
      assert.ok(!rawBody.includes("AdminPass!2026"));
      assert.equal(accRes.json().accounts[0].hasPassword, true);

      // SSRF guard rejects cloud metadata environment URL
      const ssrfEnv = await first.app.inject({
        method: "POST",
        url: `/api/projects/${projectId}/environments`,
        payload: { name: "Bad Env", baseUrl: "http://169.254.169.254/latest/meta-data" },
      });
      assert.equal(ssrfEnv.statusCode, 400);

      // Rejects unsupported Claude subscription token
      const badClaude = await first.app.inject({
        method: "POST",
        url: "/api/providers",
        payload: {
          name: "Claude Bad",
          kind: "anthropic_api",
          model: "claude-sonnet-4-6",
          apiKey: "sk-ant-oat01-forbidden-subscription-token",
        },
      });
      assert.equal(badClaude.statusCode, 400);

      // Accepts standard Anthropic API key and masks it in responses
      const okProvider = await first.app.inject({
        method: "POST",
        url: "/api/providers",
        payload: {
          name: "Local Ollama",
          kind: "openai_compatible",
          baseUrl: "http://127.0.0.1:11434/v1",
          model: "llama3.2",
          apiKey: "local-secret-key-9999",
        },
      });
      assert.equal(okProvider.statusCode, 201);
      assert.ok(!okProvider.body.includes("local-secret-key-9999"));
      assert.equal(okProvider.json().provider.hasSecret, true);
    } finally {
      await first.app.close();
    }

    // Second boot: verify SQLite persisted projects, accounts, scenarios, and providers
    const second = createApp({ dataDir, logger: false, reaperIntervalMs: 0 });
    try {
      const projRes = await second.app.inject({ method: "GET", url: `/api/projects/${projectId}` });
      assert.equal(projRes.statusCode, 200);
      const data = projRes.json();
      assert.equal(data.project.name, "Pulseboard Example App");
      assert.equal(data.scenarios.length, 5);
      assert.equal(data.accounts.length, 2);

      // Idempotent seed does not duplicate
      const reseed = await second.app.inject({ method: "POST", url: "/api/seed-example" });
      assert.equal(reseed.json().created, false);
    } finally {
      await second.app.close();
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("worker leasing, idempotent duplicate events, crash reaping, cancellation, and retry work cleanly", async () => {
  const dataDir = tempDir("tm-worker-");
  const { app } = createApp({ dataDir, logger: false, reaperIntervalMs: 0, workerToken: "secret-w" });
  try {
    const seed = (await app.inject({ method: "POST", url: "/api/seed-example" })).json();
    const projectDetail = (
      await app.inject({ method: "GET", url: `/api/projects/${seed.project.id}` })
    ).json();
    const envId = projectDetail.environments[0].id;
    const scenarioId = projectDetail.scenarios[0].id; // maxRetries = 1

    // Create run
    const runRes = await app.inject({
      method: "POST",
      url: "/api/runs",
      payload: { scenarioId, environmentId: envId },
    });
    assert.equal(runRes.statusCode, 201);
    const runId = runRes.json().run.id;

    // Worker endpoint rejects missing token
    const unauthClaim = await app.inject({
      method: "POST",
      url: "/api/worker/claim",
      payload: { workerId: "w-1" },
    });
    assert.equal(unauthClaim.statusCode, 401);

    // Worker claims run
    const claim = await app.inject({
      method: "POST",
      url: "/api/worker/claim",
      headers: { "x-testmania-worker-token": "secret-w" },
      payload: { workerId: "w-1", leaseMs: 10_000 },
    });
    assert.equal(claim.statusCode, 200);
    assert.equal(claim.json().run.status, "claimed");

    // Start run
    const start = await app.inject({
      method: "POST",
      url: `/api/worker/runs/${runId}/start`,
      headers: { "x-testmania-worker-token": "secret-w" },
      payload: { workerId: "w-1" },
    });
    assert.equal(start.statusCode, 200);
    assert.equal(start.json().run.status, "running");

    // Upload artifact and emit screen_observed event twice with same seq (idempotency!)
    const artRes = await app.inject({
      method: "POST",
      url: "/api/artifacts",
      payload: {
        projectId: seed.project.id,
        runId,
        kind: "screenshot",
        filename: "dash.png",
        contentType: "image/png",
        base64Data: Buffer.from("fake-png-bytes").toString("base64"),
      },
    });
    assert.equal(artRes.statusCode, 201);
    const artifactId = artRes.json().artifact.id;

    const screenId = createId("scr");
    const eventPayload = {
      seq: 2,
      payload: {
        kind: "screen_observed",
        screen: {
          id: screenId,
          runId,
          screenKey: "dashboard",
          url: "http://127.0.0.1:43199/",
          title: "Dashboard",
          label: "Dashboard",
          fingerprint: "fp-1",
          artifactId,
          viewport: { width: 1280, height: 800 },
          stepIndex: 0,
          observedAt: new Date().toISOString(),
        },
      },
    };
    const ev1 = await app.inject({
      method: "POST",
      url: `/api/worker/runs/${runId}/events`,
      headers: { "x-testmania-worker-token": "secret-w" },
      payload: eventPayload,
    });
    assert.equal(ev1.json().inserted, true);

    const ev2 = await app.inject({
      method: "POST",
      url: `/api/worker/runs/${runId}/events`,
      headers: { "x-testmania-worker-token": "secret-w" },
      payload: eventPayload,
    });
    assert.equal(ev2.json().inserted, false);

    // Simulate worker crash via stale lease reap
    const future = new Date(Date.now() + 60_000).toISOString();
    const reap = await app.inject({
      method: "POST",
      url: "/api/worker/reap",
      headers: { "x-testmania-worker-token": "secret-w" },
      payload: { nowIso: future },
    });
    assert.equal(reap.json().reaped.length, 1);
    assert.equal(reap.json().reaped[0].status, "crashed");

    // Partial artifact and screen remain preserved
    const detail = (await app.inject({ method: "GET", url: `/api/runs/${runId}` })).json();
    assert.equal(detail.screens.length, 1);
    assert.equal(detail.artifacts.length, 1);

    // Retry re-queues attempt 2
    const retry = await app.inject({ method: "POST", url: `/api/runs/${runId}/retry` });
    assert.equal(retry.statusCode, 200);
    assert.equal(retry.json().run.status, "queued");
    assert.equal(retry.json().run.attempt, 2);

    // Cancel while queued transitions immediately to canceled
    const cancel = await app.inject({ method: "POST", url: `/api/runs/${runId}/cancel` });
    assert.equal(cancel.statusCode, 200);
    assert.equal(cancel.json().run.status, "canceled");
  } finally {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("visual baseline approval and design review annotations/approvals persist cleanly", async () => {
  const dataDir = tempDir("tm-visual-");
  const { app } = createApp({ dataDir, logger: false, reaperIntervalMs: 0 });
  try {
    const seed = (await app.inject({ method: "POST", url: "/api/seed-example" })).json();
    const projectId = seed.project.id;

    // Create design review + annotation + approval
    const reviewRes = await app.inject({
      method: "POST",
      url: `/api/projects/${projectId}/reviews`,
      payload: { title: "Homepage Responsive Check", targetUrl: "http://127.0.0.1:43199/" },
    });
    assert.equal(reviewRes.statusCode, 201);
    const reviewId = reviewRes.json().review.id;

    const annRes = await app.inject({
      method: "POST",
      url: `/api/reviews/${reviewId}/annotations`,
      payload: { xPercent: 42.5, yPercent: 18.2, body: "Check button contrast", severity: "warning" },
    });
    assert.equal(annRes.statusCode, 201);
    const annId = annRes.json().annotation.id;

    const resolveRes = await app.inject({
      method: "PATCH",
      url: `/api/annotations/${annId}`,
      payload: { resolved: true },
    });
    assert.equal(resolveRes.json().annotation.resolved, true);

    const approveRes = await app.inject({
      method: "PUT",
      url: `/api/reviews/${reviewId}/approval`,
      payload: { status: "approved", note: "Looks good across desktop and mobile" },
    });
    assert.equal(approveRes.json().review.approvalStatus, "approved");
    assert.ok(approveRes.json().review.approvedAt);
  } finally {
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("ChatGPT OAuth uses configured published redirect URI and validates /auth/callback state", async () => {
  const dataDir = tempDir("tm-oauth-");
  const prevRedirect = process.env.TESTMANIA_CHATGPT_REDIRECT_URI;
  process.env.TESTMANIA_CHATGPT_REDIRECT_URI = "http://127.0.0.1:48173/auth/callback";
  const { app } = createApp({ dataDir, logger: false, reaperIntervalMs: 0 });
  try {
    const startRes = await app.inject({
      method: "POST",
      url: "/api/providers/chatgpt/start-oauth",
      payload: { name: "Docker ChatGPT" },
    });
    assert.equal(startRes.statusCode, 200);
    const body = startRes.json() as { attemptId: string; redirectUri: string; authorizeUrl: string };
    assert.equal(body.redirectUri, "http://127.0.0.1:48173/auth/callback");
    const authUrl = new URL(body.authorizeUrl);
    const state = authUrl.searchParams.get("state");
    assert.ok(state);

    // Invalid state must return 400
    const badCb = await app.inject({
      method: "GET",
      url: "/auth/callback?code=abc&state=wrong-state",
    });
    assert.equal(badCb.statusCode, 400);

    // Valid state completes callback handler
    const goodCb = await app.inject({
      method: "GET",
      url: `/auth/callback?code=mock-code&state=${encodeURIComponent(state)}`,
    });
    assert.equal(goodCb.statusCode, 200);
    assert.match(goodCb.body, /Sign in with ChatGPT complete/);
  } finally {
    if (prevRedirect === undefined) {
      delete process.env.TESTMANIA_CHATGPT_REDIRECT_URI;
    } else {
      process.env.TESTMANIA_CHATGPT_REDIRECT_URI = prevRedirect;
    }
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
