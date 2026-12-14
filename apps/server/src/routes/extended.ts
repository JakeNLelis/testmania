import { resolve } from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CHATGPT_DEFAULT_ENDPOINTS,
  ChatGptPlanError,
  type ChatGptTokenRecord,
  buildChatGptAuthorizeUrl,
  createOAuthChallenge,
  exchangeChatGptCode,
  generateFailureAdvisory,
  getOrCreateHostId,
  listProviderModels,
  planBrowserStepsWithAi,
  revokeChatGptRefreshToken,
  startLoopbackCallbackServer,
} from "@testmania/ai";
import {
  generateRunHtmlReport,
  generateRunZipBundle,
} from "@testmania/browser";
import {
  ProviderIdSchema,
  type ResponsiveSnapshot,
  ReviewIdSchema,
  RunIdSchema,
  ScopedRedactor,
  createId,
} from "@testmania/core";
import type { RunEventBus } from "../events/run-bus.js";
import type { ArtifactStore, TestmaniaRepository } from "../storage/types.js";

interface PendingChatGptOAuth {
  attemptId: string;
  status: "pending" | "connected" | "error";
  providerId?: string;
  error?: string;
  close: () => void;
}

interface PendingCaptureJob {
  reviewId: string;
  targetUrl: string;
  allowedHosts: string[];
  storageStateJson: string | null;
  referencePngBase64: string | null;
  resolve: (review: unknown) => void;
  reject: (err: Error) => void;
}

interface PendingWebCallback {
  attemptId: string;
  state: string;
  resolve: (cb: { code: string; clientId: string | null }) => void;
  reject: (err: Error) => void;
}

export function registerExtendedRoutes(params: {
  app: FastifyInstance;
  repo: TestmaniaRepository;
  artifactStore: ArtifactStore;
  eventBus: RunEventBus;
  dataDir: string;
}) {
  const { app, repo, artifactStore, eventBus, dataDir } = params;
  const pendingOAuth = new Map<string, PendingChatGptOAuth>();
  const pendingCaptureQueue: PendingCaptureJob[] = [];
  const activeCaptures = new Map<string, PendingCaptureJob>();
  const pendingWebCallbacks = new Map<string, PendingWebCallback>();

  app.addHook("onClose", async () => {
    for (const attempt of pendingOAuth.values()) {
      attempt.close();
    }
    pendingOAuth.clear();
    for (const job of pendingCaptureQueue.splice(0)) {
      job.reject(new Error("Server shutting down"));
    }
    for (const job of activeCaptures.values()) {
      job.reject(new Error("Server shutting down"));
    }
    activeCaptures.clear();
    for (const cb of pendingWebCallbacks.values()) {
      cb.reject(new Error("Server shutting down"));
    }
    pendingWebCallbacks.clear();
  });

  // --- Run HTML & ZIP Exports ---
  app.get("/api/runs/:runId/report.html", async (request, reply) => {
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return reply.code(400).send({ error: "Invalid runId" });
    const detail = repo.getRunDetail(id.data);
    if (!detail) return reply.code(404).send({ error: "Run not found" });

    const html = await generateRunHtmlReport({
      run: detail.run,
      scenario: detail.scenario,
      screens: detail.screens,
      transitions: detail.transitions,
      events: detail.events,
      comparisons: detail.comparisons,
      artifacts: detail.artifacts,
      loadArtifactBytes: (artId) => artifactStore.get(artId as never),
    });
    reply.header("Content-Type", "text/html; charset=utf-8");
    return reply.send(html);
  });

  app.get("/api/runs/:runId/export.zip", async (request, reply) => {
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return reply.code(400).send({ error: "Invalid runId" });
    const detail = repo.getRunDetail(id.data);
    if (!detail) return reply.code(404).send({ error: "Run not found" });

    const zip = await generateRunZipBundle({
      run: detail.run,
      scenario: detail.scenario,
      screens: detail.screens,
      transitions: detail.transitions,
      events: detail.events,
      comparisons: detail.comparisons,
      artifacts: detail.artifacts,
      loadArtifactBytes: (artId) => artifactStore.get(artId as never),
    });
    reply.header("Content-Type", "application/zip");
    reply.header("Content-Disposition", `attachment; filename="testmania-${detail.run.id}.zip"`);
    return reply.send(zip);
  });

  // --- Design Review Multi-Viewport Responsive Capture & Optional Figma Import ---
  app.post("/api/reviews/:reviewId/capture", async (request, reply) => {
    const id = ReviewIdSchema.safeParse((request.params as { reviewId: string }).reviewId);
    if (!id.success) return reply.code(400).send({ error: "Invalid reviewId" });
    const review = repo.getDesignReview(id.data);
    if (!review) return reply.code(404).send({ error: "Design review not found" });

    const body = (request.body ?? {}) as { accountId?: string };
    const secrets = body.accountId ? repo.getTestAccountSecrets(body.accountId as never) : null;
    const referencePng = review.referenceArtifactId
      ? await artifactStore.get(review.referenceArtifactId)
      : null;

    const allowedHosts = Array.from(
      new Set(
        repo
          .listEnvironments(review.projectId)
          .flatMap((env) => env.allowedOrigins)
          .map((origin) => {
            try {
              return new URL(origin).host;
            } catch {
              return "";
            }
          })
          .filter(Boolean),
      ),
    );

    try {
      const updated = await new Promise<unknown>((resolvePromise, rejectPromise) => {
        const timer = setTimeout(() => {
          const idx = pendingCaptureQueue.findIndex((j) => j.reviewId === review.id);
          if (idx >= 0) pendingCaptureQueue.splice(idx, 1);
          activeCaptures.delete(review.id);
          rejectPromise(new Error("Timed out waiting for a worker to capture responsive snapshots"));
        }, 45_000);

        pendingCaptureQueue.push({
          reviewId: review.id,
          targetUrl: review.targetUrl,
          allowedHosts,
          storageStateJson: secrets?.sessionStateJson ?? null,
          referencePngBase64: referencePng ? referencePng.toString("base64") : null,
          resolve: (res) => {
            clearTimeout(timer);
            resolvePromise(res);
          },
          reject: (err) => {
            clearTimeout(timer);
            rejectPromise(err);
          },
        });
      });

      return { review: updated };
    } catch (error) {
      return reply.code(502).send({
        error: error instanceof Error ? error.message : "Responsive capture failed",
      });
    }
  });

  app.post("/api/worker/capture-claim", async (_request, reply) => {
    const job = pendingCaptureQueue.shift();
    if (!job) return reply.code(204).send();
    activeCaptures.set(job.reviewId, job);
    return {
      reviewId: job.reviewId,
      targetUrl: job.targetUrl,
      allowedHosts: job.allowedHosts,
      storageStateJson: job.storageStateJson,
      referencePngBase64: job.referencePngBase64,
    };
  });

  app.post("/api/worker/reviews/:reviewId/capture-complete", async (request, reply) => {
    const id = ReviewIdSchema.safeParse((request.params as { reviewId: string }).reviewId);
    if (!id.success) return reply.code(400).send({ error: "Invalid reviewId" });
    const review = repo.getDesignReview(id.data);
    if (!review) return reply.code(404).send({ error: "Design review not found" });

    const job = activeCaptures.get(review.id);
    activeCaptures.delete(review.id);

    const body = (request.body ?? {}) as {
      ok?: boolean;
      error?: string;
      snapshots?: Array<{
        preset: "desktop" | "tablet" | "mobile";
        viewport: { width: number; height: number };
        pngBase64: string;
        diffPngBase64?: string | null;
        diffRatio?: number | null;
      }>;
    };

    if (!body.ok) {
      job?.reject(new Error(body.error ?? "Worker responsive capture failed"));
      return { ok: true };
    }

    try {
      const snapshots: ResponsiveSnapshot[] = [];
      for (const item of body.snapshots ?? []) {
        const artifactId = createId<"ArtifactId">("art");
        const stored = await artifactStore.put(artifactId, Buffer.from(item.pngBase64, "base64"));
        repo.recordArtifact({
          id: artifactId,
          projectId: review.projectId,
          reviewId: review.id,
          kind: "screenshot",
          filename: `review-${item.preset}-${item.viewport.width}x${item.viewport.height}.png`,
          contentType: "image/png",
          byteLength: stored.byteLength,
          sha256: stored.sha256,
        });

        let diffArtifactId = null;
        if (item.diffPngBase64) {
          const dId = createId<"ArtifactId">("art");
          const storedDiff = await artifactStore.put(dId, Buffer.from(item.diffPngBase64, "base64"));
          repo.recordArtifact({
            id: dId,
            projectId: review.projectId,
            reviewId: review.id,
            kind: "visual_diff",
            filename: `review-diff-${item.preset}.png`,
            contentType: "image/png",
            byteLength: storedDiff.byteLength,
            sha256: storedDiff.sha256,
          });
          diffArtifactId = dId;
        }

        snapshots.push({
          id: createId("snp"),
          preset: item.preset,
          viewport: item.viewport,
          artifactId,
          capturedAt: new Date().toISOString(),
          diffArtifactId,
          diffRatio: item.diffRatio ?? null,
        });
      }

      const updated = repo.addDesignReviewSnapshots(review.id, snapshots);
      job?.resolve(updated);
      return { review: updated };
    } catch (error) {
      const err = error instanceof Error ? error : new Error("Failed to store captured snapshots");
      job?.reject(err);
      return reply.code(400).send({ error: err.message });
    }
  });

  app.post("/api/reviews/:reviewId/figma-import", async (request, reply) => {
    const id = ReviewIdSchema.safeParse((request.params as { reviewId: string }).reviewId);
    if (!id.success) return reply.code(400).send({ error: "Invalid reviewId" });
    const review = repo.getDesignReview(id.data);
    if (!review) return reply.code(404).send({ error: "Design review not found" });

    const parsed = z
      .object({
        figmaToken: z.string().trim().min(10),
        fileKey: z.string().trim().min(4),
        nodeId: z.string().trim().min(1),
      })
      .safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Figma token, fileKey, and nodeId are required" });
    }

    const imgUrlRes = await fetch(
      `https://api.figma.com/v1/images/${encodeURIComponent(parsed.data.fileKey)}?ids=${encodeURIComponent(parsed.data.nodeId)}&format=png&scale=1`,
      { headers: { "X-Figma-Token": parsed.data.figmaToken } },
    );
    if (!imgUrlRes.ok) {
      return reply
        .code(502)
        .send({ error: `Figma API returned HTTP ${imgUrlRes.status}. Verify token and file access.` });
    }
    const imgMeta = (await imgUrlRes.json()) as { images?: Record<string, string | null> };
    const imageUrl = imgMeta.images?.[parsed.data.nodeId] ?? Object.values(imgMeta.images ?? {})[0];
    if (!imageUrl) {
      return reply.code(404).send({ error: "Figma did not return a rendered PNG for the requested nodeId" });
    }
    const pngRes = await fetch(imageUrl);
    if (!pngRes.ok) {
      return reply.code(502).send({ error: "Failed to download rendered image from Figma CDN" });
    }
    const pngBuffer = Buffer.from(await pngRes.arrayBuffer());
    const artifactId = createId<"ArtifactId">("art");
    const stored = await artifactStore.put(artifactId, pngBuffer);
    repo.recordArtifact({
      id: artifactId,
      projectId: review.projectId,
      reviewId: review.id,
      kind: "design_reference",
      filename: `figma-${parsed.data.fileKey}-${parsed.data.nodeId.replace(/[^a-z0-9_-]/gi, "_")}.png`,
      contentType: "image/png",
      byteLength: stored.byteLength,
      sha256: stored.sha256,
    });
    const updated = repo.updateDesignReviewReference(review.id, {
      referenceSource: "figma",
      referenceArtifactId: artifactId,
      figmaFileKey: parsed.data.fileKey,
      figmaNodeId: parsed.data.nodeId,
    });
    return { review: updated };
  });

  // --- AI Scenario Planning & Advisory Triage ---
  app.post("/api/ai/plan-scenario", async (request, reply) => {
    const parsed = z
      .object({
        providerId: ProviderIdSchema,
        prompt: z.string().trim().min(5).max(4000),
        baseUrl: z.string().url(),
        discoveredRoutes: z.array(z.string()).optional(),
      })
      .safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid planning request" });

    const profile = repo.getProviderProfile(parsed.data.providerId);
    const secrets = repo.getProviderSecrets(parsed.data.providerId);
    if (!profile || !secrets) return reply.code(404).send({ error: "AI provider profile not found" });
    if (!profile.enabled) return reply.code(400).send({ error: "Selected AI provider profile is disabled" });

    try {
      const planned = await planBrowserStepsWithAi({
        profile,
        secrets,
        prompt: parsed.data.prompt,
        baseUrl: parsed.data.baseUrl,
        discoveredRoutes: parsed.data.discoveredRoutes,
      });
      return planned;
    } catch (error) {
      if (error instanceof ChatGptPlanError) {
        return reply.code(error.status).send({
          error: error.message,
          code: error.code,
          manageUsageUrl: error.manageUsageUrl,
        });
      }
      return reply.code(502).send({
        error: error instanceof Error ? error.message : "AI scenario planning failed",
      });
    }
  });

  app.post("/api/runs/:runId/ai-triage", async (request, reply) => {
    const runId = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!runId.success) return reply.code(400).send({ error: "Invalid runId" });
    const parsed = z.object({ providerId: ProviderIdSchema }).safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "providerId is required" });

    const detail = repo.getRunDetail(runId.data);
    if (!detail) return reply.code(404).send({ error: "Run not found" });
    const profile = repo.getProviderProfile(parsed.data.providerId);
    const secrets = repo.getProviderSecrets(parsed.data.providerId);
    if (!profile || !secrets) return reply.code(404).send({ error: "AI provider not found" });

    const failedAssertions = detail.events
      .filter((e) => e.payload.kind === "assertion_result" && !e.payload.passed)
      .map((e) =>
        e.payload.kind === "assertion_result"
          ? { description: e.payload.description, expected: e.payload.expected, actual: e.payload.actual }
          : { description: "", expected: "", actual: "" },
      );

    const lastScreen = detail.screens[detail.screens.length - 1];
    const screenshotBytes =
      profile.consentSendScreenshots && lastScreen
        ? await artifactStore.get(lastScreen.artifactId)
        : null;

    try {
      const advisory = await generateFailureAdvisory({
        profile,
        secrets,
        runSummary: detail.run.summary ?? `Run ${detail.run.status}`,
        errorMessage: detail.run.errorMessage,
        failedAssertions,
        screenshotPngBuffer: screenshotBytes,
        redactor: new ScopedRedactor(),
      });

      const seq = detail.events.length + 1;
      const { event } = repo.appendRunEvent(detail.run.id, seq, {
        kind: "ai_advisory",
        providerName: profile.name,
        model: advisory.model,
        advisoryNotice: advisory.advisoryNotice,
        analysis: advisory.analysis,
      });
      eventBus.publish(event);
      return advisory;
    } catch (error) {
      if (error instanceof ChatGptPlanError) {
        return reply.code(error.status).send({
          error: error.message,
          code: error.code,
          manageUsageUrl: error.manageUsageUrl,
        });
      }
      return reply.code(502).send({
        error: error instanceof Error ? error.message : "AI triage failed",
      });
    }
  });

  // --- Sign in with ChatGPT (Official OSS/Local OAuth PKCE Flow) & Provider Model Discovery ---
  app.post("/api/providers/chatgpt/start-oauth", async (request, reply) => {
    const body = (request.body ?? {}) as { providerId?: string; name?: string };
    const hostId = getOrCreateHostId(resolve(dataDir, "chatgpt-host.json"));
    const existingProfile = body.providerId
      ? repo.getProviderProfile(body.providerId as never)
      : null;
    const existingSecrets = existingProfile ? repo.getProviderSecrets(existingProfile.id) : null;
    const existingTokens = existingSecrets?.oauthTokensJson
      ? (JSON.parse(existingSecrets.oauthTokensJson) as ChatGptTokenRecord)
      : null;

    const challenge = createOAuthChallenge();
    const attemptId = createId("siwc");
    const configuredRedirect = process.env.TESTMANIA_CHATGPT_REDIRECT_URI?.trim() || "";

    let redirectUri: string;
    let waitForCallback: Promise<{ code: string; clientId: string | null }>;
    let closeListener: () => void;

    if (configuredRedirect) {
      let parsedRedirect: URL;
      try {
        parsedRedirect = new URL(configuredRedirect);
      } catch {
        return reply.code(500).send({ error: "Invalid TESTMANIA_CHATGPT_REDIRECT_URI" });
      }
      if (parsedRedirect.protocol !== "http:" || parsedRedirect.hostname !== "127.0.0.1" || parsedRedirect.pathname !== "/auth/callback") {
        return reply.code(500).send({
          error: "TESTMANIA_CHATGPT_REDIRECT_URI must use http://127.0.0.1:<port>/auth/callback",
        });
      }
      redirectUri = parsedRedirect.toString();
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      waitForCallback = new Promise<{ code: string; clientId: string | null }>((resolvePromise, rejectPromise) => {
        timeoutHandle = setTimeout(() => {
          pendingWebCallbacks.delete(challenge.state);
          rejectPromise(new Error("Sign in with ChatGPT timed out waiting for callback"));
        }, 300_000);
        pendingWebCallbacks.set(challenge.state, {
          attemptId,
          state: challenge.state,
          resolve: (cb) => {
            if (timeoutHandle) clearTimeout(timeoutHandle);
            resolvePromise(cb);
          },
          reject: (err) => {
            if (timeoutHandle) clearTimeout(timeoutHandle);
            rejectPromise(err);
          },
        });
      });
      closeListener = () => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
        pendingWebCallbacks.delete(challenge.state);
      };
    } else {
      const loopback = await startLoopbackCallbackServer({ expectedState: challenge.state });
      redirectUri = loopback.redirectUri;
      waitForCallback = loopback.waitForCallback;
      closeListener = loopback.close;
    }

    const authorizeUrl = buildChatGptAuthorizeUrl({
      redirectUri,
      extAgentHostId: hostId,
      state: challenge.state,
      nonce: challenge.nonce,
      codeChallenge: challenge.challenge,
      issuedClientId: existingProfile?.oauthClientId ?? null,
      idTokenHint: existingTokens?.idToken ?? null,
      loginHint: existingProfile?.oauthAccountEmail ?? null,
      agentNameHint: "Testmania",
    });

    const entry: PendingChatGptOAuth = {
      attemptId,
      status: "pending",
      close: closeListener,
    };
    pendingOAuth.set(attemptId, entry);

    // Complete OAuth exchange asynchronously once user finishes browser consent
    void waitForCallback
      .then(async (cb) => {
        const clientId = cb.clientId ?? existingProfile?.oauthClientId;
        if (!clientId) {
          throw new ChatGptPlanError("oauth_error", "Registration callback did not return an issued client_id", 400);
        }
        const record = await exchangeChatGptCode({
          code: cb.code,
          clientId,
          codeVerifier: challenge.verifier,
          redirectUri,
          expectedNonce: challenge.nonce,
          extAgentHostId: hostId,
        });

        let savedId: string;
        if (existingProfile) {
          repo.updateProviderProfile(existingProfile.id, {
            oauthAccountEmail: record.email,
            oauthClientId: record.clientId,
            oauthHostId: hostId,
            oauthPlanUsageEnabled: record.planUsageEnabled,
            oauthTokensJson: JSON.stringify(record),
            oauthConnectedAt: record.savedAt,
          });
          savedId = existingProfile.id;
        } else {
          const created = repo.createProviderProfile({
            name: body.name?.trim() || `ChatGPT (${record.email ?? "Connected"})`,
            kind: "chatgpt_oauth",
            model: "gpt-6.1-sol",
            enabled: true,
            consentSendDom: false,
            consentSendScreenshots: false,
          });
          repo.updateProviderProfile(created.id, {
            oauthAccountEmail: record.email,
            oauthClientId: record.clientId,
            oauthHostId: hostId,
            oauthPlanUsageEnabled: record.planUsageEnabled,
            oauthTokensJson: JSON.stringify(record),
            oauthConnectedAt: record.savedAt,
          });
          savedId = created.id;
        }
        entry.status = "connected";
        entry.providerId = savedId;
      })
      .catch((error: unknown) => {
        entry.status = "error";
        entry.error = error instanceof Error ? error.message : String(error);
      });

    return reply.code(200).send({
      attemptId,
      authorizeUrl,
      redirectUri,
      extAgentHostId: hostId,
      manageUsageUrl: CHATGPT_DEFAULT_ENDPOINTS.manageUsageUrl,
    });
  });

  app.get("/auth/callback", async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, string | undefined>;
    const state = query.state ?? "";
    const pending = pendingWebCallbacks.get(state);
    if (!pending) {
      return reply
        .code(400)
        .type("text/html; charset=utf-8")
        .send("<!doctype html><html><body><h1>Invalid or expired OAuth state</h1><p>Return to Testmania and start Sign in with ChatGPT again.</p></body></html>");
    }
    pendingWebCallbacks.delete(state);
    if (query.error) {
      pending.reject(new Error(query.error_description || query.error));
      return reply
        .code(400)
        .type("text/html; charset=utf-8")
        .send("<!doctype html><html><body><h1>ChatGPT authorization failed</h1><p>You may return to Testmania.</p></body></html>");
    }
    if (!query.code) {
      pending.reject(new Error("Missing authorization code in callback"));
      return reply
        .code(400)
        .type("text/html; charset=utf-8")
        .send("<!doctype html><html><body><h1>Missing authorization code</h1></body></html>");
    }
    pending.resolve({ code: query.code, clientId: query.client_id ?? null });
    return reply
      .code(200)
      .type("text/html; charset=utf-8")
      .send("<!doctype html><html><body><h1>Sign in with ChatGPT complete</h1><p>You may close this tab and return to Testmania.</p></body></html>");
  });

  app.post("/api/providers/chatgpt/complete-oauth", async (request, reply) => {
    const body = (request.body ?? {}) as { attemptId?: string; callbackUrl?: string };
    if (!body.attemptId || !body.callbackUrl) {
      return reply.code(400).send({ error: "attemptId and callbackUrl are required" });
    }
    let parsed: URL;
    try {
      parsed = new URL(body.callbackUrl.trim());
    } catch {
      return reply.code(400).send({ error: "Invalid callbackUrl" });
    }
    if (parsed.pathname !== "/auth/callback") {
      return reply.code(400).send({ error: "Callback URL must point to /auth/callback" });
    }
    const state = parsed.searchParams.get("state") ?? "";
    const pending = pendingWebCallbacks.get(state);
    if (!pending || pending.attemptId !== body.attemptId) {
      return reply.code(400).send({ error: "State does not match a pending web OAuth attempt" });
    }
    pendingWebCallbacks.delete(state);
    const err = parsed.searchParams.get("error");
    if (err) {
      pending.reject(new Error(parsed.searchParams.get("error_description") || err));
      return { ok: false };
    }
    const code = parsed.searchParams.get("code");
    if (!code) {
      pending.reject(new Error("Callback URL did not contain code"));
      return reply.code(400).send({ error: "Callback URL did not contain code" });
    }
    pending.resolve({ code, clientId: parsed.searchParams.get("client_id") });
    return { ok: true };
  });

  app.get("/api/providers/chatgpt/oauth-status/:attemptId", async (request, reply) => {
    const { attemptId } = request.params as { attemptId: string };
    const entry = pendingOAuth.get(attemptId);
    if (!entry) return reply.code(404).send({ error: "OAuth attempt not found or expired" });
    return {
      attemptId: entry.attemptId,
      status: entry.status,
      providerId: entry.providerId ?? null,
      error: entry.error ?? null,
    };
  });

  app.post("/api/providers/:providerId/models", async (request, reply) => {
    const id = ProviderIdSchema.safeParse((request.params as { providerId: string }).providerId);
    if (!id.success) return reply.code(400).send({ error: "Invalid providerId" });
    const profile = repo.getProviderProfile(id.data);
    const secrets = repo.getProviderSecrets(id.data);
    if (!profile || !secrets) return reply.code(404).send({ error: "Provider not found" });
    try {
      const models = await listProviderModels(profile, secrets);
      return { models };
    } catch (error) {
      return reply.code(502).send({
        error: error instanceof Error ? error.message : "Failed to fetch models",
      });
    }
  });

  app.post("/api/providers/:providerId/disconnect", async (request, reply) => {
    const id = ProviderIdSchema.safeParse((request.params as { providerId: string }).providerId);
    if (!id.success) return reply.code(400).send({ error: "Invalid providerId" });
    const profile = repo.getProviderProfile(id.data);
    const secrets = repo.getProviderSecrets(id.data);
    if (!profile || !secrets) return reply.code(404).send({ error: "Provider not found" });
    if (profile.kind === "chatgpt_oauth" && secrets.oauthTokensJson) {
      try {
        const record = JSON.parse(secrets.oauthTokensJson) as ChatGptTokenRecord;
        if (record.refreshToken) {
          await revokeChatGptRefreshToken(record.clientId, record.refreshToken);
        }
      } catch {
        // Proceed with local disconnect
      }
      const updated = repo.updateProviderProfile(profile.id, {
        oauthTokensJson: null,
        oauthPlanUsageEnabled: false,
        oauthConnectedAt: null,
      });
      return { provider: updated };
    }
    const updated = repo.updateProviderProfile(profile.id, { apiKey: "" });
    return { provider: updated };
  });
}
