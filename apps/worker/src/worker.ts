import { hostname } from "node:os";
import {
  type AccountWithSecrets,
  captureResponsiveSnapshots,
  runApiScenario,
  runBrowserScenario,
  runDiscoveryScenario,
} from "@testmania/browser";
import {
  type AccountId,
  type ArtifactId,
  type ArtifactKind,
  type Environment,
  type Run,
  type RunEventPayload,
  type Scenario,
  ScopedRedactor,
  type SessionStatus,
  type VisualBaseline,
  type VisualComparison,
} from "@testmania/core";

export interface WorkerOptions {
  apiUrl: string;
  workerId?: string;
  workerToken?: string;
  pollIntervalMs?: number;
  leaseMs?: number;
  heartbeatIntervalMs?: number;
}

interface ClaimBundle {
  run: Run;
  scenario: Scenario;
  environment: Environment;
  account: AccountWithSecrets | null;
  baselines: VisualBaseline[];
}

export class TestmaniaWorker {
  readonly workerId: string;
  private readonly apiUrl: string;
  private readonly workerToken: string;
  private readonly pollIntervalMs: number;
  private readonly leaseMs: number;
  private readonly heartbeatIntervalMs: number;
  private stopping = false;
  private activeAbort: AbortController | null = null;

  constructor(options: WorkerOptions) {
    this.apiUrl = options.apiUrl.replace(/\/+$/, "");
    this.workerId = options.workerId ?? `worker-${hostname()}-${process.pid}`;
    this.workerToken = options.workerToken ?? "";
    this.pollIntervalMs = options.pollIntervalMs ?? 1200;
    this.leaseMs = options.leaseMs ?? 30_000;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 5_000;
  }

  private headers(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(this.workerToken ? { "x-testmania-worker-token": this.workerToken } : {}),
    };
  }

  private async postJson<T>(path: string, body: unknown): Promise<{ status: number; data: T | null }> {
    const res = await fetch(`${this.apiUrl}${path}`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (res.status === 204) return { status: 204, data: null };
    const data = (await res.json().catch(() => null)) as T | null;
    return { status: res.status, data };
  }

  private async putJson<T>(path: string, body: unknown): Promise<{ status: number; data: T | null }> {
    const res = await fetch(`${this.apiUrl}${path}`, {
      method: "PUT",
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as T | null;
    return { status: res.status, data };
  }

  private async processOneCapture(): Promise<boolean> {
    const claimed = await this.postJson<{
      reviewId: string;
      targetUrl: string;
      allowedHosts?: string[];
      storageStateJson: string | null;
      referencePngBase64: string | null;
    }>("/api/worker/capture-claim", {});
    if (claimed.status === 204 || !claimed.data) {
      return false;
    }

    const job = claimed.data;
    try {
      const captured = await captureResponsiveSnapshots({
        targetUrl: job.targetUrl,
        allowLocalTargets: true,
        allowedHosts: job.allowedHosts,
        storageStateJson: job.storageStateJson,
        referencePngBuffer: job.referencePngBase64
          ? Buffer.from(job.referencePngBase64, "base64")
          : null,
      });
      await this.postJson(`/api/worker/reviews/${job.reviewId}/capture-complete`, {
        ok: true,
        snapshots: captured.map((item) => ({
          preset: item.preset,
          viewport: item.viewport,
          pngBase64: item.pngBuffer.toString("base64"),
          diffPngBase64: item.diffPngBuffer ? item.diffPngBuffer.toString("base64") : null,
          diffRatio: item.diffRatio ?? null,
        })),
      });
    } catch (error) {
      await this.postJson(`/api/worker/reviews/${job.reviewId}/capture-complete`, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return true;
  }

  async processOne(): Promise<boolean> {
    const claimed = await this.postJson<ClaimBundle>("/api/worker/claim", {
      workerId: this.workerId,
      leaseMs: this.leaseMs,
    });
    if (claimed.status === 204 || !claimed.data) {
      return this.processOneCapture();
    }

    const bundle = claimed.data;
    const { run, scenario, environment, account, baselines } = bundle;
    const redactor = new ScopedRedactor();
    if (account?.secrets.password) redactor.addSecret(account.secrets.password);

    let seq = 10; // Reserve initial sequence numbers for queued/status events created by API
    const emit = async (payload: RunEventPayload): Promise<void> => {
      seq += 1;
      await this.postJson(`/api/worker/runs/${run.id}/events`, {
        seq,
        timestamp: new Date().toISOString(),
        payload,
      });
    };

    const startRes = await this.postJson<{ run: Run }>(`/api/worker/runs/${run.id}/start`, {
      workerId: this.workerId,
    });
    if (startRes.status !== 200 || !startRes.data) {
      return true;
    }
    if (startRes.data.run.status === "canceled") {
      return true;
    }

    await emit({
      kind: "run_status",
      status: "running",
      message: `Worker ${this.workerId} started ${scenario.kind} scenario "${scenario.name}"`,
    });

    const controller = new AbortController();
    this.activeAbort = controller;
    let timedOut = false;

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, run.timeoutMs);

    const heartbeatTimer = setInterval(() => {
      void this.postJson<{ cancelRequested: boolean }>(`/api/worker/runs/${run.id}/heartbeat`, {
        workerId: this.workerId,
        leaseMs: this.leaseMs,
      })
        .then((hb) => {
          if (hb.data?.cancelRequested) {
            controller.abort();
          }
        })
        .catch(() => {});
    }, this.heartbeatIntervalMs);

    const saveArtifact = async (input: {
      kind: ArtifactKind;
      filename: string;
      contentType: string;
      data: Buffer;
    }): Promise<ArtifactId> => {
      const res = await this.postJson<{ artifact: { id: ArtifactId } }>("/api/artifacts", {
        projectId: run.projectId,
        runId: run.id,
        kind: input.kind,
        filename: input.filename,
        contentType: input.contentType,
        base64Data: input.data.toString("base64"),
      });
      if (res.status !== 201 || !res.data) {
        throw new Error(`Failed to upload artifact "${input.filename}" (HTTP ${res.status})`);
      }
      return res.data.artifact.id;
    };

    const loadArtifactBytes = async (artifactId: ArtifactId): Promise<Buffer | null> => {
      const res = await fetch(`${this.apiUrl}/api/artifacts/${artifactId}/content`);
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    };

    const recordVisualComparison = async (
      input: Omit<VisualComparison, "id" | "createdAt">,
    ): Promise<VisualComparison> => {
      const res = await this.postJson<{ comparison: VisualComparison }>("/api/visual-comparisons", input);
      if (res.status !== 201 || !res.data) {
        throw new Error(`Failed to record visual comparison (HTTP ${res.status})`);
      }
      return res.data.comparison;
    };

    const updateAccountSession = async (
      accountId: AccountId,
      sessionStateJson: string | null,
      status: SessionStatus,
    ): Promise<void> => {
      await this.putJson(`/api/worker/accounts/${accountId}/session`, {
        sessionStateJson,
        status,
      });
    };

    let outcome: "passed" | "failed" | "canceled" | "timed_out" = "failed";
    let summary = "Run finished";
    let errorMessage: string | null = null;

    try {
      if (scenario.kind === "browser") {
        const res = await runBrowserScenario({
          runId: run.id,
          projectId: run.projectId,
          scenario,
          environment,
          account,
          baselines,
          redactor,
          callbacks: {
            emit,
            saveArtifact,
            loadArtifactBytes,
            recordVisualComparison,
            updateAccountSession,
            signal: controller.signal,
          },
        });
        outcome = res.outcome;
        summary = res.summary;
        errorMessage = res.errorMessage;
      } else if (scenario.kind === "api") {
        // If API steps need an authenticated session and we don't have one yet, obtain it via browser login
        let storageState = account && !scenario.freshSession ? account.secrets.sessionStateJson : null;
        let authFailed: string | null = null;
        if (!storageState && account && !scenario.freshSession) {
          const authBootstrap = await runBrowserScenario({
            runId: run.id,
            projectId: run.projectId,
            scenario: { ...scenario, browserSteps: [] },
            environment,
            account,
            baselines: [],
            redactor,
            callbacks: {
              emit,
              saveArtifact,
              loadArtifactBytes,
              recordVisualComparison,
              updateAccountSession,
              signal: controller.signal,
            },
          });
          if (authBootstrap.outcome !== "passed") {
            authFailed = authBootstrap.errorMessage ?? "Authentication failed before API steps";
          } else {
            storageState = authBootstrap.storageStateJson;
          }
        }
        if (authFailed) {
          outcome = "failed";
          summary = authFailed;
          errorMessage = authFailed;
        } else {
          const res = await runApiScenario({
            scenario,
            environment,
            storageStateJson: storageState,
            redactor,
            callbacks: { emit, signal: controller.signal },
          });
          outcome = res.outcome;
          summary = res.summary;
          errorMessage = res.errorMessage;
        }
      } else {
        const res = await runDiscoveryScenario({
          runId: run.id,
          projectId: run.projectId,
          scenario,
          environment,
          account,
          redactor,
          callbacks: {
            emit,
            saveArtifact,
            loadArtifactBytes,
            recordVisualComparison,
            updateAccountSession,
            signal: controller.signal,
          },
        });
        outcome = res.outcome;
        summary = res.summary;
        errorMessage = res.errorMessage;
      }

      if (timedOut) {
        outcome = "timed_out";
        errorMessage = `Run exceeded timeout of ${run.timeoutMs}ms`;
        summary = errorMessage;
      }
    } catch (error) {
      outcome = timedOut ? "timed_out" : controller.signal.aborted ? "canceled" : "failed";
      errorMessage = redactor.redactText(error instanceof Error ? error.message : String(error));
      summary = errorMessage;
    } finally {
      clearTimeout(timeoutTimer);
      clearInterval(heartbeatTimer);
      this.activeAbort = null;
    }

    await emit({
      kind: "run_status",
      status: outcome,
      message: summary,
    });

    await this.postJson(`/api/worker/runs/${run.id}/complete`, {
      workerId: this.workerId,
      outcome,
      summary,
      errorMessage,
    });
    return true;
  }

  async startLoop(): Promise<void> {
    this.stopping = false;
    while (!this.stopping) {
      try {
        const worked = await this.processOne();
        if (!worked) {
          await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
        }
      } catch (error) {
        if (!this.stopping) {
          console.error("[testmania-worker] poll error:", error instanceof Error ? error.message : error);
          await new Promise((resolve) => setTimeout(resolve, Math.max(this.pollIntervalMs, 2000)));
        }
      }
    }
  }

  stop(): void {
    this.stopping = true;
    this.activeAbort?.abort();
  }
}
