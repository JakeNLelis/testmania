import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { type ProviderProfile, createId } from "@testmania/core";
import {
  AI_VISUAL_ADVISORY_NOTICE,
  CHATGPT_REQUESTED_SCOPES,
  ChatGptPlanError,
  buildChatGptAuthorizeUrl,
  createOAuthChallenge,
  exchangeChatGptCode,
  generateAiText,
  generateFailureAdvisory,
  getOrCreateHostId,
  listChatGptModels,
  planBrowserStepsWithAi,
  refreshChatGptTokens,
  revokeChatGptRefreshToken,
  startLoopbackCallbackServer,
} from "./index.js";

test("Sign in with ChatGPT full OSS OAuth PKCE, JWKS verification, model discovery, SSE Responses API, and 429/403 handling", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-kid-1";
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";

  let lastNonce = "";
  let responseMode: "ok" | "limit_429" | "ineligible_403" = "ok";
  let revokedToken = "";

  const mockServer = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (url.pathname === "/.well-known/jwks.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ keys: [publicJwk] }));
      return;
    }

    if (url.pathname === "/api/accounts/oauth/token" && req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      const grantType = form.get("grant_type");
      const clientId = form.get("client_id") ?? "";
      const issuer = `http://127.0.0.1:${(mockServer.address() as { port: number }).port}`;

      if (grantType === "authorization_code") {
        const idToken = await new SignJWT({
          sub: "user_123",
          email: "tester@example.com",
          nonce: lastNonce,
        })
          .setProtectedHeader({ alg: "RS256", kid: "test-kid-1" })
          .setIssuer(issuer)
          .setAudience(clientId)
          .setExpirationTime("1h")
          .sign(privateKey);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id_token: idToken,
            access_token: "chatgpt_access_tok_1",
            refresh_token: "chatgpt_refresh_tok_1",
            token_type: "Bearer",
            expires_in: 3600,
            scope: CHATGPT_REQUESTED_SCOPES,
          }),
        );
        return;
      }

      if (grantType === "refresh_token") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            access_token: "chatgpt_access_tok_2",
            refresh_token: "chatgpt_refresh_tok_2",
            expires_in: 3600,
            scope: CHATGPT_REQUESTED_SCOPES,
          }),
        );
        return;
      }
    }

    if (url.pathname === "/api/accounts/oauth/revoke" && req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      revokedToken = form.get("token") ?? "";
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
      return;
    }

    if (url.pathname === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          models: [
            { slug: "gpt-6.1-sol", display_name: "GPT-6.1 Sol", visibility: "list" },
            { slug: "internal-hidden", display_name: "Hidden", visibility: "hide" },
          ],
        }),
      );
      return;
    }

    if (url.pathname === "/v1/responses" && req.method === "POST") {
      if (responseMode === "limit_429") {
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: { code: "subscription_sharing_usage_limit_exceeded", message: "Weekly limit reached" },
          }),
        );
        return;
      }
      if (responseMode === "ineligible_403") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: { code: "subscription_sharing_user_not_eligible", message: "Workspace disabled" },
          }),
        );
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ type: "response.output_text.delta", delta: "Token sharing " })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: "response.output_text.delta", delta: "works." })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: "response.completed" })}\n\n`);
      res.end();
      return;
    }

    res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", () => resolve()));
  const port = (mockServer.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;
  const endpoints = {
    issuer: base,
    authorizeUrl: `${base}/api/accounts/authorize`,
    tokenUrl: `${base}/api/accounts/oauth/token`,
    revokeUrl: `${base}/api/accounts/oauth/revoke`,
    jwksUrl: `${base}/.well-known/jwks.json`,
    apiBaseUrl: `${base}/v1`,
  };

  const dir = mkdtempSync(join(tmpdir(), "tm-chatgpt-"));
  try {
    const hostId1 = getOrCreateHostId(join(dir, "chatgpt-host.json"));
    const hostId2 = getOrCreateHostId(join(dir, "chatgpt-host.json"));
    assert.equal(hostId1, hostId2);
    assert.ok(hostId1.startsWith("urn:uuid:"));

    const challenge = createOAuthChallenge();
    lastNonce = challenge.nonce;
    const loopback = await startLoopbackCallbackServer({ expectedState: challenge.state });
    assert.ok(loopback.redirectUri.startsWith("http://127.0.0.1:"));
    assert.ok(loopback.redirectUri.endsWith("/auth/callback"));

    const authUrl = new URL(
      buildChatGptAuthorizeUrl({
        redirectUri: loopback.redirectUri,
        extAgentHostId: hostId1,
        state: challenge.state,
        nonce: challenge.nonce,
        codeChallenge: challenge.challenge,
        endpoints,
      }),
    );
    assert.equal(authUrl.searchParams.get("client_id"), "dynamic_agent_client");
    assert.equal(authUrl.searchParams.get("agent_name_hint"), "Testmania");
    assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");

    // Simulate browser returning from OpenAI with issued client_id
    const cbRes = await fetch(
      `${loopback.redirectUri}?code=auth_code_99&state=${encodeURIComponent(challenge.state)}&client_id=oaiapp_issued_123`,
    );
    assert.equal(cbRes.status, 200);
    const callback = await loopback.waitForCallback;
    assert.equal(callback.clientId, "oaiapp_issued_123");

    // Exchange code & verify JWKS ID token
    const tokenRecord = await exchangeChatGptCode({
      code: callback.code,
      clientId: callback.clientId!,
      codeVerifier: challenge.verifier,
      redirectUri: loopback.redirectUri,
      expectedNonce: challenge.nonce,
      extAgentHostId: hostId1,
      endpoints,
    });
    assert.equal(tokenRecord.email, "tester@example.com");
    assert.equal(tokenRecord.planUsageEnabled, true);

    // List models filters visibility === "list"
    const models = await listChatGptModels(tokenRecord.accessToken, endpoints);
    assert.deepEqual(models, [{ slug: "gpt-6.1-sol", displayName: "GPT-6.1 Sol" }]);

    // Streaming inference completes cleanly
    const profile: ProviderProfile = {
      id: createId("prv"),
      ownerId: "local",
      name: "ChatGPT Plan",
      kind: "chatgpt_oauth",
      baseUrl: null,
      model: "gpt-6.1-sol",
      enabled: true,
      consentSendDom: false,
      consentSendScreenshots: false,
      hasSecret: true,
      secretPreview: null,
      oauthAccountEmail: tokenRecord.email,
      oauthClientId: tokenRecord.clientId,
      oauthHostId: hostId1,
      oauthPlanUsageEnabled: true,
      oauthConnectedAt: tokenRecord.savedAt,
      createdAt: tokenRecord.savedAt,
      updatedAt: tokenRecord.savedAt,
    };

    const result = await generateAiText(
      profile,
      { apiKey: null, oauthTokensJson: JSON.stringify(tokenRecord) },
      { systemPrompt: "Be brief", userPrompt: "Say hi", chatgptEndpoints: endpoints },
    );
    assert.equal(result.text, "Token sharing works.");

    // 429 limit exceeded produces typed ChatGptPlanError with Manage Usage link
    responseMode = "limit_429";
    await assert.rejects(
      () =>
        generateAiText(
          profile,
          { apiKey: null, oauthTokensJson: JSON.stringify(tokenRecord) },
          { systemPrompt: "Be brief", userPrompt: "Say hi", chatgptEndpoints: endpoints },
        ),
      (err: unknown) =>
        err instanceof ChatGptPlanError &&
        err.code === "subscription_sharing_usage_limit_exceeded" &&
        err.status === 429,
    );

    // 403 not eligible produces typed ChatGptPlanError
    responseMode = "ineligible_403";
    await assert.rejects(
      () =>
        generateAiText(
          profile,
          { apiKey: null, oauthTokensJson: JSON.stringify(tokenRecord) },
          { systemPrompt: "Be brief", userPrompt: "Say hi", chatgptEndpoints: endpoints },
        ),
      (err: unknown) =>
        err instanceof ChatGptPlanError &&
        err.code === "subscription_sharing_user_not_eligible" &&
        err.status === 403,
    );

    // Refresh & revoke
    const refreshed = await refreshChatGptTokens(tokenRecord, endpoints);
    assert.equal(refreshed.accessToken, "chatgpt_access_tok_2");
    await revokeChatGptRefreshToken(refreshed.clientId, refreshed.refreshToken!, endpoints);
    assert.equal(revokedToken, "chatgpt_refresh_tok_2");
  } finally {
    mockServer.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("OpenAI-compatible planner validates step schema and advisory respects screenshot consent", async () => {
  let lastRequestBody: Record<string, unknown> | null = null;
  let mode: "plan" | "bad_json" | "advisory" = "plan";

  const mockLlm = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    lastRequestBody = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;

    const content =
      mode === "plan"
        ? JSON.stringify({
            summary: "Verify tasks heading",
            steps: [
              { kind: "goto", pathOrUrl: "/tasks" },
              { kind: "assertVisible", selector: "h1" },
            ],
          })
        : mode === "bad_json"
          ? "not valid json"
          : "Likely heading text changed under regression flag.";

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  await new Promise<void>((resolve) => mockLlm.listen(0, "127.0.0.1", () => resolve()));
  const baseUrl = `http://127.0.0.1:${(mockLlm.address() as { port: number }).port}/v1`;

  const profile: ProviderProfile = {
    id: createId("prv"),
    ownerId: "local",
    name: "Local Ollama",
    kind: "openai_compatible",
    baseUrl,
    model: "llama3.2",
    enabled: true,
    consentSendDom: false,
    consentSendScreenshots: false,
    hasSecret: false,
    secretPreview: null,
    oauthAccountEmail: null,
    oauthClientId: null,
    oauthHostId: null,
    oauthPlanUsageEnabled: false,
    oauthConnectedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    const planned = await planBrowserStepsWithAi({
      profile,
      secrets: { apiKey: null, oauthTokensJson: null },
      prompt: "Open tasks and verify the heading is visible",
      baseUrl: "http://127.0.0.1:43199",
    });
    assert.equal(planned.steps.length, 2);
    assert.equal(planned.steps[0]!.kind, "goto");

    mode = "bad_json";
    await assert.rejects(() =>
      planBrowserStepsWithAi({
        profile,
        secrets: { apiKey: null, oauthTokensJson: null },
        prompt: "Bad output test",
        baseUrl: "http://127.0.0.1:43199",
      }),
    );

    mode = "advisory";
    const advisory = await generateFailureAdvisory({
      profile,
      secrets: { apiKey: null, oauthTokensJson: null },
      runSummary: "Failed heading assertion",
      errorMessage: "Expected Tasks Backlog",
      failedAssertions: [{ description: "Heading", expected: "Tasks Backlog", actual: "Tasks Service Degraded" }],
      screenshotPngBuffer: Buffer.from("fake-png"),
    });
    assert.equal(advisory.sentScreenshot, false);
    assert.equal(advisory.advisoryNotice, AI_VISUAL_ADVISORY_NOTICE);
    assert.ok(lastRequestBody);
  } finally {
    mockLlm.close();
  }
});
