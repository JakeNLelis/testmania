import { resolve } from "node:path";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import {
  AccountIdSchema,
  AnnotationIdSchema,
  ApprovalStatusSchema,
  ArtifactIdSchema,
  ArtifactKindSchema,
  CreateEnvironmentInputSchema,
  CreateProjectInputSchema,
  CreateProviderProfileInputSchema,
  CreateRunInputSchema,
  CreateScenarioInputSchema,
  CreateSuiteInputSchema,
  CreateTestAccountInputSchema,
  EnvironmentIdSchema,
  ProjectIdSchema,
  ProviderIdSchema,
  ResponsiveSnapshotSchema,
  ReviewIdSchema,
  RunEventPayloadSchema,
  RunIdSchema,
  RunStatsSchema,
  ScenarioIdSchema,
  SecretBox,
  SessionStatusSchema,
  SuiteIdSchema,
  ViewportSchema,
  createId,
  validateTargetUrl,
} from "@testmania/core";
import { RunEventBus } from "./events/run-bus.js";
import { registerExtendedRoutes } from "./routes/extended.js";
import { seedExampleWorkspace } from "./seed.js";
import { FilesystemArtifactStore } from "./storage/fs-artifact-store.js";
import { SqliteRepository } from "./storage/sqlite-repository.js";
import type { ArtifactStore, TestmaniaRepository } from "./storage/types.js";

export interface CreateAppOptions {
  dataDir?: string;
  dbPath?: string;
  secretKey?: string;
  workerToken?: string;
  logger?: boolean;
  reaperIntervalMs?: number;
  repository?: TestmaniaRepository;
  artifactStore?: ArtifactStore;
}

const UploadArtifactBodySchema = z.object({
  projectId: ProjectIdSchema,
  runId: RunIdSchema.nullable().optional(),
  reviewId: ReviewIdSchema.nullable().optional(),
  kind: ArtifactKindSchema,
  filename: z.string().trim().min(1).max(200),
  contentType: z.string().trim().min(1).max(120),
  base64Data: z.string().min(1),
});

const WorkerClaimBodySchema = z.object({
  workerId: z.string().trim().min(1).max(120),
  leaseMs: z.number().int().min(5_000).max(300_000).optional().default(30_000),
});

const WorkerHeartbeatBodySchema = z.object({
  workerId: z.string().trim().min(1).max(120),
  leaseMs: z.number().int().min(5_000).max(300_000).optional().default(30_000),
});

const WorkerStartBodySchema = z.object({
  workerId: z.string().trim().min(1).max(120),
});

const WorkerEventBodySchema = z.object({
  seq: z.number().int().min(1),
  timestamp: z.string().optional(),
  payload: RunEventPayloadSchema,
});

const WorkerCompleteBodySchema = z.object({
  workerId: z.string().trim().min(1).max(120),
  outcome: z.enum(["passed", "failed", "canceled", "timed_out"]),
  summary: z.string().max(2000).nullable().optional(),
  errorMessage: z.string().max(4000).nullable().optional(),
  stats: RunStatsSchema.partial().optional(),
});

const VisualComparisonRecordBodySchema = z.object({
  runId: RunIdSchema,
  projectId: ProjectIdSchema,
  baselineId: z.string().nullable().optional(),
  baselineKey: z.string().trim().min(1).max(120),
  viewport: ViewportSchema,
  actualArtifactId: ArtifactIdSchema,
  baselineArtifactId: ArtifactIdSchema.nullable().optional(),
  diffArtifactId: ArtifactIdSchema.nullable().optional(),
  diffPixels: z.number().int().min(0),
  totalPixels: z.number().int().min(1),
  diffRatio: z.number().min(0).max(1),
  threshold: z.number().min(0).max(1),
  status: z.enum(["matched", "diff_detected", "no_baseline", "approved"]),
});

const CreateDesignReviewBodySchema = z.object({
  title: z.string().trim().min(1).max(160),
  targetUrl: z.string().url(),
  referenceSource: z.enum(["upload", "figma", "none"]).optional().default("none"),
  referenceArtifactId: ArtifactIdSchema.nullable().optional().default(null),
  figmaFileKey: z.string().nullable().optional().default(null),
  figmaNodeId: z.string().nullable().optional().default(null),
});

const CreateAnnotationBodySchema = z.object({
  snapshotId: z.string().nullable().optional().default(null),
  xPercent: z.number().min(0).max(100),
  yPercent: z.number().min(0).max(100),
  author: z.string().trim().min(1).max(80).optional().default("Reviewer"),
  body: z.string().trim().min(1).max(2000),
  severity: z.enum(["info", "warning", "issue"]).optional().default("info"),
});

function rejectUnsupportedClaudeSubscriptionToken(kind: string, apiKey: string | undefined): string | null {
  if (kind !== "anthropic_api" || !apiKey) return null;
  const trimmed = apiKey.trim();
  if (trimmed.startsWith("sk-ant-oat") || trimmed.toLowerCase().includes("sessionkey=")) {
    return "Claude subscription OAuth/session tokens are unsupported. Provide a standard Anthropic Console API key.";
  }
  return null;
}

export function createApp(options: CreateAppOptions = {}) {
  const dataDir = resolve(options.dataDir ?? process.env.TESTMANIA_DATA_DIR ?? ".testmania");
  const dbPath = options.dbPath ?? resolve(dataDir, "data", "testmania.sqlite");
  const secretBox = options.secretKey
    ? SecretBox.fromKeyString(options.secretKey)
    : SecretBox.fromEnvOrKeyfile(resolve(dataDir, "secret.key"));
  const repo: TestmaniaRepository = options.repository ?? new SqliteRepository(dbPath, secretBox);
  const artifactStore: ArtifactStore =
    options.artifactStore ?? new FilesystemArtifactStore(resolve(dataDir, "artifacts"));
  const eventBus = new RunEventBus();
  const workerToken = options.workerToken ?? process.env.TESTMANIA_WORKER_TOKEN ?? "";

  const app = Fastify({
    logger: options.logger ?? true,
    bodyLimit: 25 * 1024 * 1024, // Support PNG screenshots and Playwright trace uploads
  });

  function sendZodError(reply: FastifyReply, error: z.ZodError) {
    return reply.code(400).send({
      error: "Validation failed",
      issues: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }

  function requireWorkerAuth(request: FastifyRequest, reply: FastifyReply): boolean {
    if (!workerToken) return true;
    const header = request.headers["x-testmania-worker-token"];
    if (header !== workerToken) {
      void reply.code(401).send({ error: "Invalid worker token" });
      return false;
    }
    return true;
  }

  // Periodically reap expired worker leases so crashed workers never leave runs stuck forever
  const reaperMs = options.reaperIntervalMs ?? 15_000;
  const reaperTimer =
    reaperMs > 0
      ? setInterval(() => {
          const reaped = repo.reapStaleRuns();
          for (const run of reaped) {
            const seq = repo.listRunEvents(run.id).length + 1;
            const { event } = repo.appendRunEvent(run.id, seq, {
              kind: "run_status",
              status: run.status,
              message: run.errorMessage ?? "Worker lease expired",
            });
            eventBus.publish(event);
          }
        }, reaperMs)
      : null;
  reaperTimer?.unref();

  app.addHook("onClose", async () => {
    if (reaperTimer) clearInterval(reaperTimer);
    repo.close();
  });

  // --- Health & Workspace Overview ---
  app.get("/api/health", async () => ({
    status: "ok",
    mode: "local",
    storage: "sqlite",
  }));

  app.get("/api/overview", async () => repo.getOverview());

  app.post("/api/seed-example", async (request) => {
    const body = (request.body ?? {}) as { exampleBaseUrl?: string };
    const result = seedExampleWorkspace(repo, body.exampleBaseUrl);
    return result;
  });

  // --- Projects ---
  app.get("/api/projects", async () => ({ projects: repo.listProjects() }));

  app.post("/api/projects", async (request, reply) => {
    const parsed = CreateProjectInputSchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const project = repo.createProject(parsed.data);
    return reply.code(201).send({ project });
  });

  app.get("/api/projects/:projectId", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    const project = repo.getProject(id.data);
    if (!project) return reply.code(404).send({ error: "Project not found" });
    return {
      project,
      environments: repo.listEnvironments(project.id),
      accounts: repo.listTestAccounts(project.id),
      suites: repo.listSuites(project.id),
      scenarios: repo.listScenarios(project.id),
      baselines: repo.listVisualBaselines(project.id),
      reviews: repo.listDesignReviews(project.id),
    };
  });

  app.patch("/api/projects/:projectId", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = CreateProjectInputSchema.partial().safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const updated = repo.updateProject(id.data, parsed.data);
    if (!updated) return reply.code(404).send({ error: "Project not found" });
    return { project: updated };
  });

  app.delete("/api/projects/:projectId", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    const deleted = repo.deleteProject(id.data);
    if (!deleted) return reply.code(404).send({ error: "Project not found" });
    return { deleted: true };
  });

  // --- Environments ---
  app.get("/api/projects/:projectId/environments", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    return { environments: repo.listEnvironments(id.data) };
  });

  app.post("/api/projects/:projectId/environments", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.getProject(id.data)) return reply.code(404).send({ error: "Project not found" });
    const parsed = CreateEnvironmentInputSchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const urlCheck = validateTargetUrl(parsed.data.baseUrl, {
      allowLocalTargets: parsed.data.allowLocalTargets,
    });
    if (!urlCheck.ok) {
      return reply.code(400).send({ error: urlCheck.reason });
    }
    const environment = repo.createEnvironment(id.data, parsed.data);
    return reply.code(201).send({ environment });
  });

  app.delete("/api/environments/:environmentId", async (request, reply) => {
    const id = EnvironmentIdSchema.safeParse((request.params as { environmentId: string }).environmentId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.deleteEnvironment(id.data)) return reply.code(404).send({ error: "Environment not found" });
    return { deleted: true };
  });

  // --- Test Accounts & Session State ---
  app.get("/api/projects/:projectId/accounts", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    return { accounts: repo.listTestAccounts(id.data) };
  });

  app.post("/api/projects/:projectId/accounts", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.getProject(id.data)) return reply.code(404).send({ error: "Project not found" });
    const parsed = CreateTestAccountInputSchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const account = repo.createTestAccount(id.data, parsed.data);
    return reply.code(201).send({ account });
  });

  app.put("/api/accounts/:accountId/session", async (request, reply) => {
    const id = AccountIdSchema.safeParse((request.params as { accountId: string }).accountId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = z
      .object({
        storageState: z.union([z.string(), z.record(z.string(), z.unknown())]).nullable(),
        status: SessionStatusSchema.optional().default("valid"),
      })
      .safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const serialized =
      parsed.data.storageState === null
        ? null
        : typeof parsed.data.storageState === "string"
          ? parsed.data.storageState
          : JSON.stringify(parsed.data.storageState);
    if (serialized) {
      try {
        const obj = JSON.parse(serialized) as Record<string, unknown>;
        if (!Array.isArray(obj.cookies) && !Array.isArray(obj.origins)) {
          return reply
            .code(400)
            .send({ error: "storageState JSON must include Playwright cookies or origins arrays" });
        }
      } catch {
        return reply.code(400).send({ error: "Invalid storageState JSON" });
      }
    }
    const account = repo.updateTestAccountSession(
      id.data,
      serialized,
      serialized ? parsed.data.status : "none",
    );
    if (!account) return reply.code(404).send({ error: "Test account not found" });
    return { account };
  });

  app.delete("/api/accounts/:accountId", async (request, reply) => {
    const id = AccountIdSchema.safeParse((request.params as { accountId: string }).accountId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.deleteTestAccount(id.data)) return reply.code(404).send({ error: "Test account not found" });
    return { deleted: true };
  });

  // --- Suites & Scenarios ---
  app.get("/api/projects/:projectId/suites", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    return { suites: repo.listSuites(id.data), scenarios: repo.listScenarios(id.data) };
  });

  app.post("/api/projects/:projectId/suites", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.getProject(id.data)) return reply.code(404).send({ error: "Project not found" });
    const parsed = CreateSuiteInputSchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const suite = repo.createSuite(id.data, parsed.data);
    return reply.code(201).send({ suite });
  });

  app.post("/api/suites/:suiteId/scenarios", async (request, reply) => {
    const suiteId = SuiteIdSchema.safeParse((request.params as { suiteId: string }).suiteId);
    if (!suiteId.success) return sendZodError(reply, suiteId.error);
    const suite = repo.getSuite(suiteId.data);
    if (!suite) return reply.code(404).send({ error: "Suite not found" });
    const parsed = CreateScenarioInputSchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const scenario = repo.createScenario(suite.projectId, suite.id, parsed.data);
    return reply.code(201).send({ scenario });
  });

  app.patch("/api/scenarios/:scenarioId", async (request, reply) => {
    const id = ScenarioIdSchema.safeParse((request.params as { scenarioId: string }).scenarioId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = CreateScenarioInputSchema.partial().safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const scenario = repo.updateScenario(id.data, parsed.data);
    if (!scenario) return reply.code(404).send({ error: "Scenario not found" });
    return { scenario };
  });

  app.delete("/api/scenarios/:scenarioId", async (request, reply) => {
    const id = ScenarioIdSchema.safeParse((request.params as { scenarioId: string }).scenarioId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.deleteScenario(id.data)) return reply.code(404).send({ error: "Scenario not found" });
    return { deleted: true };
  });

  // --- Runs & Live SSE ---
  app.get("/api/runs", async (request, reply) => {
    const query = request.query as { projectId?: string; limit?: string };
    let projectId = undefined;
    if (query.projectId) {
      const parsedId = ProjectIdSchema.safeParse(query.projectId);
      if (!parsedId.success) return sendZodError(reply, parsedId.error);
      projectId = parsedId.data;
    }
    const limit = query.limit ? Math.min(Math.max(Number(query.limit) || 50, 1), 200) : 50;
    return { runs: repo.listRuns(projectId, limit) };
  });

  app.post("/api/runs", async (request, reply) => {
    const parsed = CreateRunInputSchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    try {
      const run = repo.createRun(parsed.data);
      const { event } = repo.appendRunEvent(run.id, 1, {
        kind: "run_status",
        status: "queued",
        message: "Run queued for worker execution",
      });
      eventBus.publish(event);
      return reply.code(201).send({ run });
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : "Could not create run" });
    }
  });

  app.get("/api/runs/:runId", async (request, reply) => {
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return sendZodError(reply, id.error);
    const detail = repo.getRunDetail(id.data);
    if (!detail) return reply.code(404).send({ error: "Run not found" });
    return detail;
  });

  app.post("/api/runs/:runId/cancel", async (request, reply) => {
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return sendZodError(reply, id.error);
    const result = repo.requestCancelRun(id.data);
    if (!result.ok) {
      return reply.code(result.code === "NOT_FOUND" ? 404 : 409).send({ error: result.reason, code: result.code });
    }
    const seq = repo.listRunEvents(id.data).length + 1;
    const { event } = repo.appendRunEvent(id.data, seq, {
      kind: "run_status",
      status: result.run.status,
      message: result.run.status === "canceled" ? "Run canceled" : "Cancellation requested",
    });
    eventBus.publish(event);
    return { run: result.run };
  });

  app.post("/api/runs/:runId/retry", async (request, reply) => {
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return sendZodError(reply, id.error);
    const result = repo.retryRun(id.data);
    if (!result.ok) {
      return reply.code(result.code === "NOT_FOUND" ? 404 : 409).send({ error: result.reason, code: result.code });
    }
    const seq = repo.listRunEvents(id.data).length + 1;
    const { event } = repo.appendRunEvent(id.data, seq, {
      kind: "run_status",
      status: "queued",
      message: `Retry attempt ${result.run.attempt} queued`,
    });
    eventBus.publish(event);
    return { run: result.run };
  });

  app.get("/api/runs/:runId/stream", async (request, reply) => {
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return sendZodError(reply, id.error);
    const run = repo.getRun(id.data);
    if (!run) return reply.code(404).send({ error: "Run not found" });

    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const query = request.query as { afterSeq?: string };
    let lastSentSeq = Number(query.afterSeq ?? 0) || 0;

    const sendEvent = (event: { seq: number }) => {
      if (event.seq <= lastSentSeq) return;
      lastSentSeq = event.seq;
      reply.raw.write(`id: ${event.seq}\nevent: run_event\ndata: ${JSON.stringify(event)}\n\n`);
    };

    for (const historical of repo.listRunEvents(id.data, lastSentSeq)) {
      sendEvent(historical);
    }

    const unsubscribe = eventBus.subscribe(id.data, (event) => {
      sendEvent(event);
    });
    const pingTimer = setInterval(() => {
      reply.raw.write(": ping\n\n");
    }, 15_000);

    request.raw.on("close", () => {
      clearInterval(pingTimer);
      unsubscribe();
    });

    return reply;
  });

  // --- Worker Coordination ---
  app.post("/api/worker/claim", async (request, reply) => {
    if (!requireWorkerAuth(request, reply)) return;
    const parsed = WorkerClaimBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const bundle = repo.claimNextRun(parsed.data.workerId, parsed.data.leaseMs);
    if (!bundle) return reply.code(204).send();
    return bundle;
  });

  app.post("/api/worker/runs/:runId/start", async (request, reply) => {
    if (!requireWorkerAuth(request, reply)) return;
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = WorkerStartBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const result = repo.startRun(id.data, parsed.data.workerId);
    if (!result.ok) return reply.code(409).send({ error: result.reason, code: result.code });
    return { run: result.run };
  });

  app.post("/api/worker/runs/:runId/heartbeat", async (request, reply) => {
    if (!requireWorkerAuth(request, reply)) return;
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = WorkerHeartbeatBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const result = repo.heartbeatRun(id.data, parsed.data.workerId, parsed.data.leaseMs);
    if (!result.ok) return reply.code(409).send({ error: result.reason, code: result.code });
    return { run: result.run, cancelRequested: result.cancelRequested };
  });

  app.post("/api/worker/runs/:runId/events", async (request, reply) => {
    if (!requireWorkerAuth(request, reply)) return;
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = WorkerEventBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const result = repo.appendRunEvent(id.data, parsed.data.seq, parsed.data.payload, parsed.data.timestamp);
    if (result.inserted) {
      eventBus.publish(result.event);
    }
    return { inserted: result.inserted, event: result.event };
  });

  app.post("/api/worker/runs/:runId/complete", async (request, reply) => {
    if (!requireWorkerAuth(request, reply)) return;
    const id = RunIdSchema.safeParse((request.params as { runId: string }).runId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = WorkerCompleteBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const result = repo.completeRun(id.data, parsed.data.workerId, parsed.data.outcome, {
      summary: parsed.data.summary,
      errorMessage: parsed.data.errorMessage,
      stats: parsed.data.stats,
    });
    if (!result.ok) return reply.code(409).send({ error: result.reason, code: result.code });
    return { run: result.run };
  });

  app.post("/api/worker/reap", async (request, reply) => {
    if (!requireWorkerAuth(request, reply)) return;
    const body = (request.body ?? {}) as { nowIso?: string };
    const reaped = repo.reapStaleRuns(body.nowIso);
    return { reaped };
  });

  app.put("/api/worker/accounts/:accountId/session", async (request, reply) => {
    if (!requireWorkerAuth(request, reply)) return;
    const id = AccountIdSchema.safeParse((request.params as { accountId: string }).accountId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = z
      .object({
        sessionStateJson: z.string().nullable(),
        status: SessionStatusSchema,
      })
      .safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const updated = repo.updateTestAccountSession(id.data, parsed.data.sessionStateJson, parsed.data.status);
    if (!updated) return reply.code(404).send({ error: "Account not found" });
    return { account: updated };
  });

  // --- Artifacts ---
  app.post("/api/artifacts", async (request, reply) => {
    const parsed = UploadArtifactBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const buffer = Buffer.from(parsed.data.base64Data, "base64");
    const artifactId = createId<"ArtifactId">("art");
    const stored = await artifactStore.put(artifactId, buffer);
    const artifact = repo.recordArtifact({
      id: artifactId,
      projectId: parsed.data.projectId,
      runId: parsed.data.runId ?? null,
      reviewId: parsed.data.reviewId ?? null,
      kind: parsed.data.kind,
      filename: parsed.data.filename,
      contentType: parsed.data.contentType,
      byteLength: stored.byteLength,
      sha256: stored.sha256,
    });
    return reply.code(201).send({ artifact });
  });

  app.get("/api/artifacts/:artifactId", async (request, reply) => {
    const id = ArtifactIdSchema.safeParse((request.params as { artifactId: string }).artifactId);
    if (!id.success) return sendZodError(reply, id.error);
    const artifact = repo.getArtifact(id.data);
    if (!artifact) return reply.code(404).send({ error: "Artifact not found" });
    return { artifact };
  });

  app.get("/api/artifacts/:artifactId/content", async (request, reply) => {
    const id = ArtifactIdSchema.safeParse((request.params as { artifactId: string }).artifactId);
    if (!id.success) return sendZodError(reply, id.error);
    const artifact = repo.getArtifact(id.data);
    if (!artifact) return reply.code(404).send({ error: "Artifact not found" });
    const data = await artifactStore.get(id.data);
    if (!data) return reply.code(404).send({ error: "Artifact bytes missing" });
    reply.header("Content-Type", artifact.contentType);
    reply.header("Content-Disposition", `inline; filename="${artifact.filename.replaceAll('"', "")}"`);
    reply.header("X-Content-Type-Options", "nosniff");
    return reply.send(data);
  });

  // --- Visual Baselines & Comparisons ---
  app.get("/api/projects/:projectId/baselines", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    return {
      baselines: repo.listVisualBaselines(id.data),
      comparisons: repo.listVisualComparisons(id.data),
    };
  });

  app.post("/api/visual-comparisons", async (request, reply) => {
    if (!requireWorkerAuth(request, reply)) return;
    const parsed = VisualComparisonRecordBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const comparison = repo.recordVisualComparison({
      runId: parsed.data.runId,
      projectId: parsed.data.projectId,
      baselineId: (parsed.data.baselineId ?? null) as never,
      baselineKey: parsed.data.baselineKey,
      viewport: parsed.data.viewport,
      actualArtifactId: parsed.data.actualArtifactId,
      baselineArtifactId: parsed.data.baselineArtifactId ?? null,
      diffArtifactId: parsed.data.diffArtifactId ?? null,
      diffPixels: parsed.data.diffPixels,
      totalPixels: parsed.data.totalPixels,
      diffRatio: parsed.data.diffRatio,
      threshold: parsed.data.threshold,
      status: parsed.data.status,
    });
    return reply.code(201).send({ comparison });
  });

  app.post("/api/visual-comparisons/:comparisonId/approve", async (request, reply) => {
    const { comparisonId } = request.params as { comparisonId: string };
    const parsed = z
      .object({
        approvedBy: z.string().trim().min(1).max(80).optional().default("local-reviewer"),
        approvalNote: z.string().max(500).nullable().optional().default(null),
      })
      .safeParse(request.body ?? {});
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const result = repo.approveVisualComparison(
      comparisonId,
      parsed.data.approvedBy,
      parsed.data.approvalNote,
    );
    if (!result) return reply.code(404).send({ error: "Visual comparison not found" });
    return result;
  });

  // --- Design Reviews, Annotations & Approvals ---
  app.get("/api/projects/:projectId/reviews", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    return { reviews: repo.listDesignReviews(id.data) };
  });

  app.post("/api/projects/:projectId/reviews", async (request, reply) => {
    const id = ProjectIdSchema.safeParse((request.params as { projectId: string }).projectId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.getProject(id.data)) return reply.code(404).send({ error: "Project not found" });
    const parsed = CreateDesignReviewBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const urlCheck = validateTargetUrl(parsed.data.targetUrl, { allowLocalTargets: true });
    if (!urlCheck.ok) return reply.code(400).send({ error: urlCheck.reason });
    const review = repo.createDesignReview(id.data, parsed.data);
    return reply.code(201).send({ review });
  });

  app.get("/api/reviews/:reviewId", async (request, reply) => {
    const id = ReviewIdSchema.safeParse((request.params as { reviewId: string }).reviewId);
    if (!id.success) return sendZodError(reply, id.error);
    const review = repo.getDesignReview(id.data);
    if (!review) return reply.code(404).send({ error: "Design review not found" });
    return { review };
  });

  app.put("/api/reviews/:reviewId/snapshots", async (request, reply) => {
    const id = ReviewIdSchema.safeParse((request.params as { reviewId: string }).reviewId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = z.object({ snapshots: z.array(ResponsiveSnapshotSchema) }).safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const review = repo.addDesignReviewSnapshots(id.data, parsed.data.snapshots);
    if (!review) return reply.code(404).send({ error: "Design review not found" });
    return { review };
  });

  app.put("/api/reviews/:reviewId/reference", async (request, reply) => {
    const id = ReviewIdSchema.safeParse((request.params as { reviewId: string }).reviewId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = z
      .object({
        referenceSource: z.enum(["upload", "figma", "none"]),
        referenceArtifactId: ArtifactIdSchema.nullable(),
        figmaFileKey: z.string().nullable().optional(),
        figmaNodeId: z.string().nullable().optional(),
      })
      .safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const review = repo.updateDesignReviewReference(id.data, parsed.data);
    if (!review) return reply.code(404).send({ error: "Design review not found" });
    return { review };
  });

  app.put("/api/reviews/:reviewId/approval", async (request, reply) => {
    const id = ReviewIdSchema.safeParse((request.params as { reviewId: string }).reviewId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = z
      .object({
        status: ApprovalStatusSchema,
        note: z.string().max(1000).nullable().optional().default(null),
      })
      .safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const review = repo.updateDesignReviewApproval(id.data, parsed.data.status, parsed.data.note);
    if (!review) return reply.code(404).send({ error: "Design review not found" });
    return { review };
  });

  app.post("/api/reviews/:reviewId/annotations", async (request, reply) => {
    const id = ReviewIdSchema.safeParse((request.params as { reviewId: string }).reviewId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.getDesignReview(id.data)) return reply.code(404).send({ error: "Design review not found" });
    const parsed = CreateAnnotationBodySchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const annotation = repo.createAnnotation(id.data, parsed.data);
    return reply.code(201).send({ annotation });
  });

  app.patch("/api/annotations/:annotationId", async (request, reply) => {
    const id = AnnotationIdSchema.safeParse((request.params as { annotationId: string }).annotationId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = z
      .object({
        body: z.string().trim().min(1).max(2000).optional(),
        resolved: z.boolean().optional(),
        severity: z.enum(["info", "warning", "issue"]).optional(),
      })
      .safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const annotation = repo.updateAnnotation(id.data, parsed.data);
    if (!annotation) return reply.code(404).send({ error: "Annotation not found" });
    return { annotation };
  });

  app.delete("/api/annotations/:annotationId", async (request, reply) => {
    const id = AnnotationIdSchema.safeParse((request.params as { annotationId: string }).annotationId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.deleteAnnotation(id.data)) return reply.code(404).send({ error: "Annotation not found" });
    return { deleted: true };
  });

  // --- AI Provider Profiles ---
  app.get("/api/providers", async () => ({ providers: repo.listProviderProfiles() }));

  app.post("/api/providers", async (request, reply) => {
    const parsed = CreateProviderProfileInputSchema.safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const claudeRejection = rejectUnsupportedClaudeSubscriptionToken(parsed.data.kind, parsed.data.apiKey);
    if (claudeRejection) return reply.code(400).send({ error: claudeRejection });
    const provider = repo.createProviderProfile(parsed.data);
    return reply.code(201).send({ provider });
  });

  app.patch("/api/providers/:providerId", async (request, reply) => {
    const id = ProviderIdSchema.safeParse((request.params as { providerId: string }).providerId);
    if (!id.success) return sendZodError(reply, id.error);
    const parsed = CreateProviderProfileInputSchema.partial().safeParse(request.body);
    if (!parsed.success) return sendZodError(reply, parsed.error);
    const existing = repo.getProviderProfile(id.data);
    if (!existing) return reply.code(404).send({ error: "Provider not found" });
    const claudeRejection = rejectUnsupportedClaudeSubscriptionToken(
      parsed.data.kind ?? existing.kind,
      parsed.data.apiKey,
    );
    if (claudeRejection) return reply.code(400).send({ error: claudeRejection });
    const provider = repo.updateProviderProfile(id.data, parsed.data);
    return { provider };
  });

  app.delete("/api/providers/:providerId", async (request, reply) => {
    const id = ProviderIdSchema.safeParse((request.params as { providerId: string }).providerId);
    if (!id.success) return sendZodError(reply, id.error);
    if (!repo.deleteProviderProfile(id.data)) return reply.code(404).send({ error: "Provider not found" });
    return { deleted: true };
  });

  registerExtendedRoutes({ app, repo, artifactStore, eventBus, dataDir });

  return { app, repo, artifactStore, eventBus };
}
