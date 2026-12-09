import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type AccountId,
  type Annotation,
  type AnnotationId,
  type ApprovalStatus,
  type ArtifactId,
  type ArtifactKind,
  type BaselineId,
  type CreateEnvironmentInput,
  type CreateProjectInput,
  type CreateProviderProfileInput,
  type CreateRunInput,
  type CreateScenarioInput,
  type CreateSuiteInput,
  type CreateTestAccountInput,
  type DesignReview,
  type Environment,
  type EnvironmentId,
  type EvidenceArtifact,
  type ObservedScreen,
  type ObservedTransition,
  type Project,
  type ProjectId,
  type ProviderId,
  type ProviderProfile,
  type ResponsiveSnapshot,
  type ReviewId,
  type Run,
  type RunEvent,
  type RunEventPayload,
  type RunId,
  type RunStats,
  type Scenario,
  type ScenarioId,
  type SecretBox,
  type SessionStatus,
  type Suite,
  type SuiteId,
  type TestAccount,
  type Viewport,
  type VisualBaseline,
  type VisualComparison,
  createId,
  emptyRunStats,
  maskSecretPreview,
  transitionRun,
} from "@testmania/core";
import type {
  ClaimedRunBundle,
  DecryptedAccountSecrets,
  DecryptedProviderSecrets,
  RunDetail,
  TestmaniaRepository,
  WorkspaceOverview,
} from "./types.js";

type Row = Record<string, unknown>;

const MIGRATIONS: ReadonlyArray<{ id: number; name: string; sql: string }> = [
  {
    id: 1,
    name: "initial_schema",
    sql: `
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL DEFAULT 'local',
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        repo_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS environments (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        allowed_origins_json TEXT NOT NULL DEFAULT '[]',
        default_headers_json TEXT NOT NULL DEFAULT '{}',
        allow_local_targets INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS test_accounts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'standard',
        login_mode TEXT NOT NULL DEFAULT 'form',
        login_url TEXT NOT NULL DEFAULT '/login',
        username TEXT NOT NULL DEFAULT '',
        password_enc TEXT,
        username_selector TEXT NOT NULL,
        password_selector TEXT NOT NULL,
        submit_selector TEXT NOT NULL,
        auth_check_url TEXT,
        auth_check_selector TEXT,
        reuse_session INTEGER NOT NULL DEFAULT 1,
        session_enc TEXT,
        session_status TEXT NOT NULL DEFAULT 'none',
        session_updated_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS suites (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scenarios (
        id TEXT PRIMARY KEY,
        suite_id TEXT NOT NULL REFERENCES suites(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL,
        account_id TEXT REFERENCES test_accounts(id) ON DELETE SET NULL,
        fresh_session INTEGER NOT NULL DEFAULT 0,
        timeout_ms INTEGER NOT NULL DEFAULT 90000,
        max_retries INTEGER NOT NULL DEFAULT 0,
        capture_trace INTEGER NOT NULL DEFAULT 0,
        viewport_json TEXT NOT NULL,
        natural_language_prompt TEXT,
        browser_steps_json TEXT NOT NULL DEFAULT '[]',
        api_steps_json TEXT NOT NULL DEFAULT '[]',
        discovery_config_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL DEFAULT 'local',
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        suite_id TEXT NOT NULL REFERENCES suites(id) ON DELETE CASCADE,
        scenario_id TEXT NOT NULL REFERENCES scenarios(id) ON DELETE CASCADE,
        environment_id TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
        account_id TEXT REFERENCES test_accounts(id) ON DELETE SET NULL,
        status TEXT NOT NULL,
        attempt INTEGER NOT NULL DEFAULT 1,
        max_retries INTEGER NOT NULL DEFAULT 0,
        timeout_ms INTEGER NOT NULL DEFAULT 90000,
        claimed_by TEXT,
        lease_expires_at TEXT,
        cancel_requested INTEGER NOT NULL DEFAULT 0,
        summary TEXT,
        error_message TEXT,
        stats_json TEXT NOT NULL,
        started_at TEXT,
        finished_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_runs_status_created ON runs(status, created_at);
      CREATE INDEX IF NOT EXISTS idx_runs_project_created ON runs(project_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS run_events (
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        timestamp TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        PRIMARY KEY (run_id, seq)
      );

      CREATE TABLE IF NOT EXISTS observed_screens (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        screen_key TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        label TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        artifact_id TEXT NOT NULL,
        viewport_json TEXT NOT NULL,
        step_index INTEGER NOT NULL,
        observed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_screens_run ON observed_screens(run_id, step_index);

      CREATE TABLE IF NOT EXISTS observed_transitions (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        from_screen_id TEXT NOT NULL,
        to_screen_id TEXT NOT NULL,
        action_label TEXT NOT NULL,
        step_index INTEGER NOT NULL,
        status TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        network_count INTEGER NOT NULL DEFAULT 0,
        observed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_transitions_run ON observed_transitions(run_id, step_index);

      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL DEFAULT 'local',
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        run_id TEXT REFERENCES runs(id) ON DELETE CASCADE,
        review_id TEXT,
        kind TEXT NOT NULL,
        filename TEXT NOT NULL,
        content_type TEXT NOT NULL,
        byte_length INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_artifacts_run ON artifacts(run_id);

      CREATE TABLE IF NOT EXISTS visual_baselines (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        baseline_key TEXT NOT NULL,
        name TEXT NOT NULL,
        viewport_json TEXT NOT NULL,
        viewport_key TEXT NOT NULL,
        artifact_id TEXT NOT NULL,
        approved_by TEXT NOT NULL,
        approval_note TEXT,
        approved_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(project_id, baseline_key, viewport_key)
      );

      CREATE TABLE IF NOT EXISTS visual_comparisons (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        baseline_id TEXT REFERENCES visual_baselines(id) ON DELETE SET NULL,
        baseline_key TEXT NOT NULL,
        viewport_json TEXT NOT NULL,
        actual_artifact_id TEXT NOT NULL,
        baseline_artifact_id TEXT,
        diff_artifact_id TEXT,
        diff_pixels INTEGER NOT NULL,
        total_pixels INTEGER NOT NULL,
        diff_ratio REAL NOT NULL,
        threshold REAL NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_visual_comp_run ON visual_comparisons(run_id);

      CREATE TABLE IF NOT EXISTS design_reviews (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL DEFAULT 'local',
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        target_url TEXT NOT NULL,
        reference_artifact_id TEXT,
        reference_source TEXT NOT NULL DEFAULT 'none',
        figma_file_key TEXT,
        figma_node_id TEXT,
        approval_status TEXT NOT NULL DEFAULT 'pending',
        approval_note TEXT,
        approved_at TEXT,
        snapshots_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS annotations (
        id TEXT PRIMARY KEY,
        review_id TEXT NOT NULL REFERENCES design_reviews(id) ON DELETE CASCADE,
        snapshot_id TEXT,
        x_percent REAL NOT NULL,
        y_percent REAL NOT NULL,
        author TEXT NOT NULL,
        body TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'info',
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS provider_profiles (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL DEFAULT 'local',
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        base_url TEXT,
        model TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        consent_send_dom INTEGER NOT NULL DEFAULT 0,
        consent_send_screenshots INTEGER NOT NULL DEFAULT 0,
        secret_enc TEXT,
        secret_preview TEXT,
        oauth_account_email TEXT,
        oauth_client_id TEXT,
        oauth_host_id TEXT,
        oauth_plan_usage_enabled INTEGER NOT NULL DEFAULT 0,
        oauth_tokens_enc TEXT,
        oauth_connected_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `,
  },
];

function nowIso(): string {
  return new Date().toISOString();
}

function viewportKey(vp: Viewport): string {
  return `${vp.width}x${vp.height}`;
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  return JSON.parse(raw) as T;
}

export class SqliteRepository implements TestmaniaRepository {
  private readonly db: DatabaseSync;
  private readonly secretBox: SecretBox;

  constructor(dbPath: string, secretBox: SecretBox) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.secretBox = secretBox;
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);",
    );
    const applied = new Set(
      (this.db.prepare("SELECT id FROM schema_migrations").all() as Row[]).map((r) => Number(r.id)),
    );
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.id)) continue;
      this.db.exec("BEGIN IMMEDIATE");
      try {
        this.db.exec(migration.sql);
        this.db
          .prepare("INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)")
          .run(migration.id, migration.name, nowIso());
        this.db.exec("COMMIT");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    }
  }

  close(): void {
    this.db.close();
  }

  private mapProject(row: Row): Project {
    return {
      id: row.id as ProjectId,
      ownerId: String(row.owner_id),
      name: String(row.name),
      description: String(row.description ?? ""),
      repoUrl: row.repo_url ? String(row.repo_url) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapEnvironment(row: Row): Environment {
    return {
      id: row.id as EnvironmentId,
      projectId: row.project_id as ProjectId,
      name: String(row.name),
      baseUrl: String(row.base_url),
      allowedOrigins: parseJson<string[]>(row.allowed_origins_json, []),
      defaultHeaders: parseJson<Record<string, string>>(row.default_headers_json, {}),
      allowLocalTargets: Boolean(row.allow_local_targets),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapAccount(row: Row): TestAccount {
    return {
      id: row.id as AccountId,
      projectId: row.project_id as ProjectId,
      name: String(row.name),
      role: String(row.role),
      loginMode: row.login_mode === "sso_manual" ? "sso_manual" : "form",
      loginUrl: String(row.login_url),
      username: String(row.username),
      usernameSelector: String(row.username_selector),
      passwordSelector: String(row.password_selector),
      submitSelector: String(row.submit_selector),
      authCheckUrl: row.auth_check_url ? String(row.auth_check_url) : null,
      authCheckSelector: row.auth_check_selector ? String(row.auth_check_selector) : null,
      reuseSession: Boolean(row.reuse_session),
      hasPassword: Boolean(row.password_enc),
      hasSession: Boolean(row.session_enc),
      sessionStatus:
        row.session_status === "valid" || row.session_status === "expired"
          ? row.session_status
          : "none",
      sessionUpdatedAt: row.session_updated_at ? String(row.session_updated_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapSuite(row: Row): Suite {
    return {
      id: row.id as SuiteId,
      projectId: row.project_id as ProjectId,
      name: String(row.name),
      description: String(row.description ?? ""),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapScenario(row: Row): Scenario {
    return {
      id: row.id as ScenarioId,
      suiteId: row.suite_id as SuiteId,
      projectId: row.project_id as ProjectId,
      name: String(row.name),
      description: String(row.description ?? ""),
      kind: row.kind as Scenario["kind"],
      accountId: row.account_id ? (row.account_id as AccountId) : null,
      freshSession: Boolean(row.fresh_session),
      timeoutMs: Number(row.timeout_ms),
      maxRetries: Number(row.max_retries),
      captureTrace: Boolean(row.capture_trace),
      viewport: parseJson<Viewport>(row.viewport_json, { width: 1280, height: 800 }),
      naturalLanguagePrompt: row.natural_language_prompt ? String(row.natural_language_prompt) : null,
      browserSteps: parseJson(row.browser_steps_json, []),
      apiSteps: parseJson(row.api_steps_json, []),
      discoveryConfig: parseJson(row.discovery_config_json, null),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapRun(row: Row): Run {
    return {
      id: row.id as RunId,
      ownerId: String(row.owner_id),
      projectId: row.project_id as ProjectId,
      suiteId: row.suite_id as SuiteId,
      scenarioId: row.scenario_id as ScenarioId,
      environmentId: row.environment_id as EnvironmentId,
      accountId: row.account_id ? (row.account_id as AccountId) : null,
      status: row.status as Run["status"],
      attempt: Number(row.attempt),
      maxRetries: Number(row.max_retries),
      timeoutMs: Number(row.timeout_ms),
      claimedBy: row.claimed_by ? String(row.claimed_by) : null,
      leaseExpiresAt: row.lease_expires_at ? String(row.lease_expires_at) : null,
      cancelRequested: Boolean(row.cancel_requested),
      summary: row.summary ? String(row.summary) : null,
      errorMessage: row.error_message ? String(row.error_message) : null,
      stats: parseJson<RunStats>(row.stats_json, emptyRunStats()),
      startedAt: row.started_at ? String(row.started_at) : null,
      finishedAt: row.finished_at ? String(row.finished_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapScreen(row: Row): ObservedScreen {
    return {
      id: row.id as ObservedScreen["id"],
      runId: row.run_id as RunId,
      screenKey: String(row.screen_key),
      url: String(row.url),
      title: String(row.title),
      label: String(row.label),
      fingerprint: String(row.fingerprint),
      artifactId: row.artifact_id as ArtifactId,
      viewport: parseJson<Viewport>(row.viewport_json, { width: 1280, height: 800 }),
      stepIndex: Number(row.step_index),
      observedAt: String(row.observed_at),
    };
  }

  private mapTransition(row: Row): ObservedTransition {
    return {
      id: row.id as ObservedTransition["id"],
      runId: row.run_id as RunId,
      fromScreenId: row.from_screen_id as ObservedTransition["fromScreenId"],
      toScreenId: row.to_screen_id as ObservedTransition["toScreenId"],
      actionLabel: String(row.action_label),
      stepIndex: Number(row.step_index),
      status: row.status === "failed" ? "failed" : "passed",
      durationMs: Number(row.duration_ms),
      networkCount: Number(row.network_count),
      observedAt: String(row.observed_at),
    };
  }

  private mapArtifact(row: Row): EvidenceArtifact {
    return {
      id: row.id as ArtifactId,
      ownerId: String(row.owner_id),
      projectId: row.project_id as ProjectId,
      runId: row.run_id ? (row.run_id as RunId) : null,
      reviewId: row.review_id ? (row.review_id as ReviewId) : null,
      kind: row.kind as ArtifactKind,
      filename: String(row.filename),
      contentType: String(row.content_type),
      byteLength: Number(row.byte_length),
      sha256: String(row.sha256),
      createdAt: String(row.created_at),
    };
  }

  private mapBaseline(row: Row): VisualBaseline {
    return {
      id: row.id as BaselineId,
      projectId: row.project_id as ProjectId,
      baselineKey: String(row.baseline_key),
      name: String(row.name),
      viewport: parseJson<Viewport>(row.viewport_json, { width: 1280, height: 800 }),
      artifactId: row.artifact_id as ArtifactId,
      approvedBy: String(row.approved_by),
      approvalNote: row.approval_note ? String(row.approval_note) : null,
      approvedAt: String(row.approved_at),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapComparison(row: Row): VisualComparison {
    return {
      id: String(row.id),
      runId: row.run_id as RunId,
      projectId: row.project_id as ProjectId,
      baselineId: row.baseline_id ? (row.baseline_id as BaselineId) : null,
      baselineKey: String(row.baseline_key),
      viewport: parseJson<Viewport>(row.viewport_json, { width: 1280, height: 800 }),
      actualArtifactId: row.actual_artifact_id as ArtifactId,
      baselineArtifactId: row.baseline_artifact_id ? (row.baseline_artifact_id as ArtifactId) : null,
      diffArtifactId: row.diff_artifact_id ? (row.diff_artifact_id as ArtifactId) : null,
      diffPixels: Number(row.diff_pixels),
      totalPixels: Number(row.total_pixels),
      diffRatio: Number(row.diff_ratio),
      threshold: Number(row.threshold),
      status: row.status as VisualComparison["status"],
      createdAt: String(row.created_at),
    };
  }

  private mapReview(row: Row): DesignReview {
    return {
      id: row.id as ReviewId,
      ownerId: String(row.owner_id),
      projectId: row.project_id as ProjectId,
      title: String(row.title),
      targetUrl: String(row.target_url),
      referenceArtifactId: row.reference_artifact_id ? (row.reference_artifact_id as ArtifactId) : null,
      referenceSource: row.reference_source as DesignReview["referenceSource"],
      figmaFileKey: row.figma_file_key ? String(row.figma_file_key) : null,
      figmaNodeId: row.figma_node_id ? String(row.figma_node_id) : null,
      approvalStatus: row.approval_status as ApprovalStatus,
      approvalNote: row.approval_note ? String(row.approval_note) : null,
      approvedAt: row.approved_at ? String(row.approved_at) : null,
      snapshots: parseJson<ResponsiveSnapshot[]>(row.snapshots_json, []),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapAnnotation(row: Row): Annotation {
    return {
      id: row.id as AnnotationId,
      reviewId: row.review_id as ReviewId,
      snapshotId: row.snapshot_id ? String(row.snapshot_id) : null,
      xPercent: Number(row.x_percent),
      yPercent: Number(row.y_percent),
      author: String(row.author),
      body: String(row.body),
      severity: row.severity as Annotation["severity"],
      resolved: Boolean(row.resolved),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapProvider(row: Row): ProviderProfile {
    return {
      id: row.id as ProviderId,
      ownerId: String(row.owner_id),
      name: String(row.name),
      kind: row.kind as ProviderProfile["kind"],
      baseUrl: row.base_url ? String(row.base_url) : null,
      model: String(row.model),
      enabled: Boolean(row.enabled),
      consentSendDom: Boolean(row.consent_send_dom),
      consentSendScreenshots: Boolean(row.consent_send_screenshots),
      hasSecret: Boolean(row.secret_enc) || Boolean(row.oauth_tokens_enc),
      secretPreview: row.secret_preview ? String(row.secret_preview) : null,
      oauthAccountEmail: row.oauth_account_email ? String(row.oauth_account_email) : null,
      oauthClientId: row.oauth_client_id ? String(row.oauth_client_id) : null,
      oauthHostId: row.oauth_host_id ? String(row.oauth_host_id) : null,
      oauthPlanUsageEnabled: Boolean(row.oauth_plan_usage_enabled),
      oauthConnectedAt: row.oauth_connected_at ? String(row.oauth_connected_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  getOverview(ownerId = "local"): WorkspaceOverview {
    const count = (sql: string, ...params: Array<string | number>): number => {
      const row = this.db.prepare(sql).get(...params) as Row | undefined;
      return Number(row?.c ?? 0);
    };

    const recentRows = this.db
      .prepare(
        `SELECT r.*, p.name AS project_name, s.name AS scenario_name, e.name AS environment_name
         FROM runs r
         JOIN projects p ON p.id = r.project_id
         JOIN scenarios s ON s.id = r.scenario_id
         JOIN environments e ON e.id = r.environment_id
         WHERE r.owner_id = ?
         ORDER BY r.created_at DESC
         LIMIT 12`,
      )
      .all(ownerId) as Row[];

    return {
      projectsCount: count("SELECT COUNT(*) AS c FROM projects WHERE owner_id = ?", ownerId),
      scenariosCount: count(
        "SELECT COUNT(*) AS c FROM scenarios s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ?",
        ownerId,
      ),
      runsTotal: count("SELECT COUNT(*) AS c FROM runs WHERE owner_id = ?", ownerId),
      runsPassed: count("SELECT COUNT(*) AS c FROM runs WHERE owner_id = ? AND status = 'passed'", ownerId),
      runsFailed: count(
        "SELECT COUNT(*) AS c FROM runs WHERE owner_id = ? AND status IN ('failed', 'timed_out', 'crashed')",
        ownerId,
      ),
      runsActive: count(
        "SELECT COUNT(*) AS c FROM runs WHERE owner_id = ? AND status IN ('queued', 'claimed', 'running')",
        ownerId,
      ),
      baselinesCount: count(
        "SELECT COUNT(*) AS c FROM visual_baselines b JOIN projects p ON p.id = b.project_id WHERE p.owner_id = ?",
        ownerId,
      ),
      reviewsCount: count("SELECT COUNT(*) AS c FROM design_reviews WHERE owner_id = ?", ownerId),
      recentRuns: recentRows.map((row) => ({
        run: this.mapRun(row),
        projectName: String(row.project_name),
        scenarioName: String(row.scenario_name),
        environmentName: String(row.environment_name),
      })),
    };
  }

  // --- Projects ---
  listProjects(ownerId = "local"): Project[] {
    const rows = this.db
      .prepare("SELECT * FROM projects WHERE owner_id = ? ORDER BY created_at DESC")
      .all(ownerId) as Row[];
    return rows.map((r) => this.mapProject(r));
  }

  getProject(id: ProjectId, ownerId = "local"): Project | null {
    const row = this.db
      .prepare("SELECT * FROM projects WHERE id = ? AND owner_id = ?")
      .get(id, ownerId) as Row | undefined;
    return row ? this.mapProject(row) : null;
  }

  createProject(input: CreateProjectInput, ownerId = "local"): Project {
    const id = createId<"ProjectId">("prj");
    const ts = nowIso();
    this.db
      .prepare(
        "INSERT INTO projects (id, owner_id, name, description, repo_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, ownerId, input.name, input.description ?? "", input.repoUrl ?? null, ts, ts);
    return this.getProject(id, ownerId)!;
  }

  updateProject(id: ProjectId, patch: Partial<CreateProjectInput>, ownerId = "local"): Project | null {
    const existing = this.getProject(id, ownerId);
    if (!existing) return null;
    const ts = nowIso();
    this.db
      .prepare("UPDATE projects SET name = ?, description = ?, repo_url = ?, updated_at = ? WHERE id = ? AND owner_id = ?")
      .run(
        patch.name ?? existing.name,
        patch.description ?? existing.description,
        patch.repoUrl !== undefined ? patch.repoUrl : existing.repoUrl,
        ts,
        id,
        ownerId,
      );
    return this.getProject(id, ownerId);
  }

  deleteProject(id: ProjectId, ownerId = "local"): boolean {
    const res = this.db.prepare("DELETE FROM projects WHERE id = ? AND owner_id = ?").run(id, ownerId);
    return Number(res.changes) > 0;
  }

  // --- Environments ---
  listEnvironments(projectId: ProjectId): Environment[] {
    const rows = this.db
      .prepare("SELECT * FROM environments WHERE project_id = ? ORDER BY created_at ASC")
      .all(projectId) as Row[];
    return rows.map((r) => this.mapEnvironment(r));
  }

  getEnvironment(id: EnvironmentId): Environment | null {
    const row = this.db.prepare("SELECT * FROM environments WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapEnvironment(row) : null;
  }

  createEnvironment(projectId: ProjectId, input: CreateEnvironmentInput): Environment {
    const id = createId<"EnvironmentId">("env");
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO environments (id, project_id, name, base_url, allowed_origins_json, default_headers_json, allow_local_targets, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        input.name,
        input.baseUrl,
        JSON.stringify(input.allowedOrigins ?? []),
        JSON.stringify(input.defaultHeaders ?? {}),
        input.allowLocalTargets === false ? 0 : 1,
        ts,
        ts,
      );
    return this.getEnvironment(id)!;
  }

  deleteEnvironment(id: EnvironmentId): boolean {
    return Number(this.db.prepare("DELETE FROM environments WHERE id = ?").run(id).changes) > 0;
  }

  // --- Test Accounts ---
  listTestAccounts(projectId: ProjectId): TestAccount[] {
    const rows = this.db
      .prepare("SELECT * FROM test_accounts WHERE project_id = ? ORDER BY created_at ASC")
      .all(projectId) as Row[];
    return rows.map((r) => this.mapAccount(r));
  }

  getTestAccount(id: AccountId): TestAccount | null {
    const row = this.db.prepare("SELECT * FROM test_accounts WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapAccount(row) : null;
  }

  getTestAccountSecrets(id: AccountId): DecryptedAccountSecrets | null {
    const row = this.db
      .prepare("SELECT password_enc, session_enc FROM test_accounts WHERE id = ?")
      .get(id) as Row | undefined;
    if (!row) return null;
    return {
      password: row.password_enc ? this.secretBox.decrypt(String(row.password_enc)) : null,
      sessionStateJson: row.session_enc ? this.secretBox.decrypt(String(row.session_enc)) : null,
    };
  }

  createTestAccount(projectId: ProjectId, input: CreateTestAccountInput): TestAccount {
    const id = createId<"AccountId">("acc");
    const ts = nowIso();
    const passwordEnc = input.password ? this.secretBox.encrypt(input.password) : null;
    this.db
      .prepare(
        `INSERT INTO test_accounts (
          id, project_id, name, role, login_mode, login_url, username, password_enc,
          username_selector, password_selector, submit_selector, auth_check_url, auth_check_selector,
          reuse_session, session_enc, session_status, session_updated_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'none', NULL, ?, ?)`,
      )
      .run(
        id,
        projectId,
        input.name,
        input.role ?? "standard",
        input.loginMode ?? "form",
        input.loginUrl ?? "/login",
        input.username ?? "",
        passwordEnc,
        input.usernameSelector ?? 'input[name="email"], input[type="email"]',
        input.passwordSelector ?? 'input[name="password"], input[type="password"]',
        input.submitSelector ?? 'button[type="submit"]',
        input.authCheckUrl ?? null,
        input.authCheckSelector ?? null,
        input.reuseSession === false ? 0 : 1,
        ts,
        ts,
      );
    return this.getTestAccount(id)!;
  }

  updateTestAccountSession(
    id: AccountId,
    sessionStateJson: string | null,
    status: SessionStatus,
  ): TestAccount | null {
    const existing = this.getTestAccount(id);
    if (!existing) return null;
    const ts = nowIso();
    const enc = sessionStateJson ? this.secretBox.encrypt(sessionStateJson) : null;
    this.db
      .prepare(
        "UPDATE test_accounts SET session_enc = ?, session_status = ?, session_updated_at = ?, updated_at = ? WHERE id = ?",
      )
      .run(enc, status, sessionStateJson ? ts : null, ts, id);
    return this.getTestAccount(id);
  }

  deleteTestAccount(id: AccountId): boolean {
    return Number(this.db.prepare("DELETE FROM test_accounts WHERE id = ?").run(id).changes) > 0;
  }

  // --- Suites & Scenarios ---
  listSuites(projectId: ProjectId): Suite[] {
    const rows = this.db
      .prepare("SELECT * FROM suites WHERE project_id = ? ORDER BY created_at ASC")
      .all(projectId) as Row[];
    return rows.map((r) => this.mapSuite(r));
  }

  getSuite(id: SuiteId): Suite | null {
    const row = this.db.prepare("SELECT * FROM suites WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapSuite(row) : null;
  }

  createSuite(projectId: ProjectId, input: CreateSuiteInput): Suite {
    const id = createId<"SuiteId">("ste");
    const ts = nowIso();
    this.db
      .prepare("INSERT INTO suites (id, project_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, projectId, input.name, input.description ?? "", ts, ts);
    return this.getSuite(id)!;
  }

  deleteSuite(id: SuiteId): boolean {
    return Number(this.db.prepare("DELETE FROM suites WHERE id = ?").run(id).changes) > 0;
  }

  listScenarios(projectId: ProjectId, suiteId?: SuiteId): Scenario[] {
    const rows = suiteId
      ? (this.db
          .prepare("SELECT * FROM scenarios WHERE project_id = ? AND suite_id = ? ORDER BY created_at ASC")
          .all(projectId, suiteId) as Row[])
      : (this.db
          .prepare("SELECT * FROM scenarios WHERE project_id = ? ORDER BY created_at ASC")
          .all(projectId) as Row[]);
    return rows.map((r) => this.mapScenario(r));
  }

  getScenario(id: ScenarioId): Scenario | null {
    const row = this.db.prepare("SELECT * FROM scenarios WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapScenario(row) : null;
  }

  createScenario(projectId: ProjectId, suiteId: SuiteId, input: CreateScenarioInput): Scenario {
    const id = createId<"ScenarioId">("scn");
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO scenarios (
          id, suite_id, project_id, name, description, kind, account_id, fresh_session,
          timeout_ms, max_retries, capture_trace, viewport_json, natural_language_prompt,
          browser_steps_json, api_steps_json, discovery_config_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        suiteId,
        projectId,
        input.name,
        input.description ?? "",
        input.kind,
        input.accountId ?? null,
        input.freshSession ? 1 : 0,
        input.timeoutMs ?? 90_000,
        input.maxRetries ?? 0,
        input.captureTrace ? 1 : 0,
        JSON.stringify(input.viewport ?? { width: 1280, height: 800 }),
        input.naturalLanguagePrompt ?? null,
        JSON.stringify(input.browserSteps ?? []),
        JSON.stringify(input.apiSteps ?? []),
        input.discoveryConfig ? JSON.stringify(input.discoveryConfig) : null,
        ts,
        ts,
      );
    return this.getScenario(id)!;
  }

  updateScenario(id: ScenarioId, patch: Partial<CreateScenarioInput>): Scenario | null {
    const existing = this.getScenario(id);
    if (!existing) return null;
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE scenarios SET
          name = ?, description = ?, kind = ?, account_id = ?, fresh_session = ?,
          timeout_ms = ?, max_retries = ?, capture_trace = ?, viewport_json = ?,
          natural_language_prompt = ?, browser_steps_json = ?, api_steps_json = ?,
          discovery_config_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name ?? existing.name,
        patch.description ?? existing.description,
        patch.kind ?? existing.kind,
        patch.accountId !== undefined ? patch.accountId : existing.accountId,
        patch.freshSession !== undefined ? (patch.freshSession ? 1 : 0) : existing.freshSession ? 1 : 0,
        patch.timeoutMs ?? existing.timeoutMs,
        patch.maxRetries ?? existing.maxRetries,
        patch.captureTrace !== undefined ? (patch.captureTrace ? 1 : 0) : existing.captureTrace ? 1 : 0,
        JSON.stringify(patch.viewport ?? existing.viewport),
        patch.naturalLanguagePrompt !== undefined
          ? patch.naturalLanguagePrompt
          : existing.naturalLanguagePrompt,
        JSON.stringify(patch.browserSteps ?? existing.browserSteps),
        JSON.stringify(patch.apiSteps ?? existing.apiSteps),
        patch.discoveryConfig !== undefined
          ? patch.discoveryConfig
            ? JSON.stringify(patch.discoveryConfig)
            : null
          : existing.discoveryConfig
            ? JSON.stringify(existing.discoveryConfig)
            : null,
        ts,
        id,
      );
    return this.getScenario(id);
  }

  deleteScenario(id: ScenarioId): boolean {
    return Number(this.db.prepare("DELETE FROM scenarios WHERE id = ?").run(id).changes) > 0;
  }

  // --- Runs & Coordination ---
  listRuns(projectId?: ProjectId, limit = 50): Run[] {
    const rows = projectId
      ? (this.db
          .prepare("SELECT * FROM runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?")
          .all(projectId, limit) as Row[])
      : (this.db.prepare("SELECT * FROM runs ORDER BY created_at DESC LIMIT ?").all(limit) as Row[]);
    return rows.map((r) => this.mapRun(r));
  }

  getRun(id: RunId): Run | null {
    const row = this.db.prepare("SELECT * FROM runs WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapRun(row) : null;
  }

  getRunDetail(id: RunId): RunDetail | null {
    const run = this.getRun(id);
    if (!run) return null;
    const screens = (
      this.db
        .prepare("SELECT * FROM observed_screens WHERE run_id = ? ORDER BY step_index ASC, observed_at ASC")
        .all(id) as Row[]
    ).map((r) => this.mapScreen(r));
    const transitions = (
      this.db
        .prepare("SELECT * FROM observed_transitions WHERE run_id = ? ORDER BY step_index ASC, observed_at ASC")
        .all(id) as Row[]
    ).map((r) => this.mapTransition(r));
    const events = this.listRunEvents(id);
    const comparisons = this.listVisualComparisons(run.projectId, id);
    const artifacts = this.listArtifacts({ runId: id });
    return {
      run,
      scenario: this.getScenario(run.scenarioId),
      environment: this.getEnvironment(run.environmentId),
      screens,
      transitions,
      events,
      comparisons,
      artifacts,
    };
  }

  createRun(input: CreateRunInput, ownerId = "local"): Run {
    const scenario = this.getScenario(input.scenarioId);
    if (!scenario) throw new Error(`Scenario "${input.scenarioId}" not found`);
    const env = this.getEnvironment(input.environmentId);
    if (!env) throw new Error(`Environment "${input.environmentId}" not found`);
    if (env.projectId !== scenario.projectId) {
      throw new Error("Environment and scenario belong to different projects");
    }
    const id = createId<"RunId">("run");
    const ts = nowIso();
    const accountId = input.accountId !== undefined ? input.accountId : scenario.accountId;
    this.db
      .prepare(
        `INSERT INTO runs (
          id, owner_id, project_id, suite_id, scenario_id, environment_id, account_id,
          status, attempt, max_retries, timeout_ms, claimed_by, lease_expires_at,
          cancel_requested, summary, error_message, stats_json, started_at, finished_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', 1, ?, ?, NULL, NULL, 0, NULL, NULL, ?, NULL, NULL, ?, ?)`,
      )
      .run(
        id,
        ownerId,
        scenario.projectId,
        scenario.suiteId,
        scenario.id,
        env.id,
        accountId,
        scenario.maxRetries,
        scenario.timeoutMs,
        JSON.stringify(emptyRunStats()),
        ts,
        ts,
      );
    return this.getRun(id)!;
  }

  claimNextRun(workerId: string, leaseMs: number): ClaimedRunBundle | null {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db
        .prepare("SELECT * FROM runs WHERE status = 'queued' AND cancel_requested = 0 ORDER BY created_at ASC LIMIT 1")
        .get() as Row | undefined;
      if (!row) {
        this.db.exec("COMMIT");
        return null;
      }
      const run = this.mapRun(row);
      const leaseExpiresAt = new Date(Date.now() + leaseMs).toISOString();
      const transition = transitionRun(run, { kind: "claim", workerId, leaseExpiresAt });
      if (!transition.ok) {
        this.db.exec("COMMIT");
        return null;
      }
      const ts = nowIso();
      this.db
        .prepare("UPDATE runs SET status = ?, claimed_by = ?, lease_expires_at = ?, updated_at = ? WHERE id = ?")
        .run(transition.next.status, transition.next.claimedBy, transition.next.leaseExpiresAt, ts, run.id);
      this.db.exec("COMMIT");

      const updatedRun = this.getRun(run.id)!;
      const scenario = this.getScenario(updatedRun.scenarioId)!;
      const environment = this.getEnvironment(updatedRun.environmentId)!;
      const account = updatedRun.accountId ? this.getTestAccount(updatedRun.accountId) : null;
      const accountSecrets = account ? this.getTestAccountSecrets(account.id) : null;
      const baselines = this.listVisualBaselines(updatedRun.projectId);

      return {
        run: updatedRun,
        scenario,
        environment,
        account: account && accountSecrets ? { ...account, secrets: accountSecrets } : null,
        baselines,
      };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  startRun(runId: RunId, workerId: string) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const run = this.getRun(runId);
      if (!run) {
        this.db.exec("ROLLBACK");
        return { ok: false as const, code: "NOT_FOUND", reason: "Run not found" };
      }
      const result = transitionRun(run, { kind: "start", workerId });
      if (!result.ok) {
        this.db.exec("ROLLBACK");
        return result;
      }
      const ts = nowIso();
      this.db
        .prepare(
          `UPDATE runs SET status = ?, claimed_by = ?, lease_expires_at = ?,
           started_at = COALESCE(started_at, ?),
           finished_at = CASE WHEN ? = 'canceled' THEN ? ELSE finished_at END,
           updated_at = ? WHERE id = ?`,
        )
        .run(
          result.next.status,
          result.next.claimedBy,
          result.next.leaseExpiresAt,
          ts,
          result.next.status,
          ts,
          ts,
          runId,
        );
      this.db.exec("COMMIT");
      return { ok: true as const, run: this.getRun(runId)! };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  heartbeatRun(runId: RunId, workerId: string, leaseMs: number) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const run = this.getRun(runId);
      if (!run) {
        this.db.exec("ROLLBACK");
        return { ok: false as const, code: "NOT_FOUND", reason: "Run not found" };
      }
      const leaseExpiresAt = new Date(Date.now() + leaseMs).toISOString();
      const result = transitionRun(run, { kind: "heartbeat", workerId, leaseExpiresAt });
      if (!result.ok) {
        this.db.exec("ROLLBACK");
        return result;
      }
      const ts = nowIso();
      this.db
        .prepare("UPDATE runs SET lease_expires_at = ?, updated_at = ? WHERE id = ?")
        .run(result.next.leaseExpiresAt, ts, runId);
      this.db.exec("COMMIT");
      const updated = this.getRun(runId)!;
      return { ok: true as const, run: updated, cancelRequested: updated.cancelRequested };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  requestCancelRun(runId: RunId) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const run = this.getRun(runId);
      if (!run) {
        this.db.exec("ROLLBACK");
        return { ok: false as const, code: "NOT_FOUND", reason: "Run not found" };
      }
      const result = transitionRun(run, { kind: "request_cancel" });
      if (!result.ok) {
        this.db.exec("ROLLBACK");
        return result;
      }
      const ts = nowIso();
      this.db
        .prepare(
          `UPDATE runs SET status = ?, claimed_by = ?, lease_expires_at = ?, cancel_requested = ?,
           finished_at = CASE WHEN ? = 'canceled' THEN COALESCE(finished_at, ?) ELSE finished_at END,
           updated_at = ? WHERE id = ?`,
        )
        .run(
          result.next.status,
          result.next.claimedBy,
          result.next.leaseExpiresAt,
          result.next.cancelRequested ? 1 : 0,
          result.next.status,
          ts,
          ts,
          runId,
        );
      this.db.exec("COMMIT");
      return { ok: true as const, run: this.getRun(runId)! };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  completeRun(
    runId: RunId,
    workerId: string,
    outcome: "passed" | "failed" | "canceled" | "timed_out",
    details: { summary?: string | null; errorMessage?: string | null; stats?: Partial<RunStats> },
  ) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const run = this.getRun(runId);
      if (!run) {
        this.db.exec("ROLLBACK");
        return { ok: false as const, code: "NOT_FOUND", reason: "Run not found" };
      }
      const result = transitionRun(run, { kind: "complete", workerId, outcome });
      if (!result.ok) {
        this.db.exec("ROLLBACK");
        return result;
      }
      const mergedStats: RunStats = { ...run.stats, ...(details.stats ?? {}) };
      const ts = nowIso();
      this.db
        .prepare(
          `UPDATE runs SET status = ?, claimed_by = NULL, lease_expires_at = NULL,
           summary = COALESCE(?, summary), error_message = COALESCE(?, error_message),
           stats_json = ?, finished_at = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          result.next.status,
          details.summary ?? null,
          details.errorMessage ?? null,
          JSON.stringify(mergedStats),
          ts,
          ts,
          runId,
        );
      this.db.exec("COMMIT");
      return { ok: true as const, run: this.getRun(runId)! };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  retryRun(runId: RunId) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const run = this.getRun(runId);
      if (!run) {
        this.db.exec("ROLLBACK");
        return { ok: false as const, code: "NOT_FOUND", reason: "Run not found" };
      }
      const result = transitionRun(run, { kind: "retry" });
      if (!result.ok) {
        this.db.exec("ROLLBACK");
        return result;
      }
      const ts = nowIso();
      this.db
        .prepare(
          `UPDATE runs SET status = 'queued', attempt = ?, claimed_by = NULL, lease_expires_at = NULL,
           cancel_requested = 0, error_message = NULL, finished_at = NULL, updated_at = ? WHERE id = ?`,
        )
        .run(result.next.attempt, ts, runId);
      this.db.exec("COMMIT");
      return { ok: true as const, run: this.getRun(runId)! };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  reapStaleRuns(now = nowIso()): Run[] {
    const reaped: Run[] = [];
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const rows = this.db
        .prepare(
          "SELECT * FROM runs WHERE status IN ('claimed', 'running') AND lease_expires_at IS NOT NULL AND lease_expires_at < ?",
        )
        .all(now) as Row[];
      for (const row of rows) {
        const run = this.mapRun(row);
        const result = transitionRun(run, { kind: "lease_expired" });
        if (!result.ok) continue;
        const msg =
          result.next.status === "canceled"
            ? "Run canceled after worker stopped responding."
            : `Worker "${run.claimedBy ?? "unknown"}" lease expired; partial artifacts preserved.`;
        this.db
          .prepare(
            `UPDATE runs SET status = ?, claimed_by = NULL, lease_expires_at = NULL,
             error_message = COALESCE(error_message, ?), finished_at = ?, updated_at = ? WHERE id = ?`,
          )
          .run(result.next.status, msg, now, now, run.id);
        reaped.push(this.getRun(run.id)!);
      }
      this.db.exec("COMMIT");
      return reaped;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  appendRunEvent(
    runId: RunId,
    seq: number,
    payload: RunEventPayload,
    timestamp = nowIso(),
  ): { inserted: boolean; event: RunEvent } {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const res = this.db
        .prepare("INSERT OR IGNORE INTO run_events (run_id, seq, timestamp, payload_json) VALUES (?, ?, ?, ?)")
        .run(runId, seq, timestamp, JSON.stringify(payload));
      const inserted = Number(res.changes) > 0;
      if (inserted) {
        const run = this.getRun(runId);
        if (run) {
          const stats = { ...run.stats };
          if (payload.kind === "step_completed") {
            stats.stepsTotal += 1;
            if (payload.status === "passed") stats.stepsPassed += 1;
            else stats.stepsFailed += 1;
          } else if (payload.kind === "assertion_result") {
            stats.assertionsTotal += 1;
            if (payload.passed) stats.assertionsPassed += 1;
            else stats.assertionsFailed += 1;
          } else if (payload.kind === "screen_observed") {
            const s = payload.screen;
            this.db
              .prepare(
                `INSERT OR IGNORE INTO observed_screens
                 (id, run_id, screen_key, url, title, label, fingerprint, artifact_id, viewport_json, step_index, observed_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(
                s.id,
                runId,
                s.screenKey,
                s.url,
                s.title,
                s.label,
                s.fingerprint,
                s.artifactId,
                JSON.stringify(s.viewport),
                s.stepIndex,
                s.observedAt,
              );
            stats.screensObserved += 1;
          } else if (payload.kind === "transition_observed") {
            const t = payload.transition;
            this.db
              .prepare(
                `INSERT OR IGNORE INTO observed_transitions
                 (id, run_id, from_screen_id, to_screen_id, action_label, step_index, status, duration_ms, network_count, observed_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(
                t.id,
                runId,
                t.fromScreenId,
                t.toScreenId,
                t.actionLabel,
                t.stepIndex,
                t.status,
                t.durationMs,
                t.networkCount,
                t.observedAt,
              );
            stats.transitionsObserved += 1;
          } else if (payload.kind === "network_observed") {
            stats.apiCallsObserved += 1;
          } else if (payload.kind === "visual_compared" && payload.status === "diff_detected") {
            stats.visualDiffsFailed += 1;
          }
          this.db
            .prepare("UPDATE runs SET stats_json = ?, updated_at = ? WHERE id = ?")
            .run(JSON.stringify(stats), timestamp, runId);
        }
      }
      this.db.exec("COMMIT");
      return { inserted, event: { runId, seq, timestamp, payload } };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  listRunEvents(runId: RunId, afterSeq = 0): RunEvent[] {
    const rows = this.db
      .prepare("SELECT * FROM run_events WHERE run_id = ? AND seq > ? ORDER BY seq ASC")
      .all(runId, afterSeq) as Row[];
    return rows.map((row) => ({
      runId: row.run_id as RunId,
      seq: Number(row.seq),
      timestamp: String(row.timestamp),
      payload: parseJson<RunEventPayload>(row.payload_json, { kind: "log", level: "info", message: "" }),
    }));
  }

  // --- Artifacts ---
  recordArtifact(input: {
    id: ArtifactId;
    ownerId?: string;
    projectId: ProjectId;
    runId?: RunId | null;
    reviewId?: ReviewId | null;
    kind: ArtifactKind;
    filename: string;
    contentType: string;
    byteLength: number;
    sha256: string;
  }): EvidenceArtifact {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO artifacts (id, owner_id, project_id, run_id, review_id, kind, filename, content_type, byte_length, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.ownerId ?? "local",
        input.projectId,
        input.runId ?? null,
        input.reviewId ?? null,
        input.kind,
        input.filename,
        input.contentType,
        input.byteLength,
        input.sha256,
        ts,
      );
    return this.getArtifact(input.id)!;
  }

  getArtifact(id: ArtifactId): EvidenceArtifact | null {
    const row = this.db.prepare("SELECT * FROM artifacts WHERE id = ?").get(id) as Row | undefined;
    return row ? this.mapArtifact(row) : null;
  }

  listArtifacts(filter: { projectId?: ProjectId; runId?: RunId; reviewId?: ReviewId }): EvidenceArtifact[] {
    if (filter.runId) {
      const rows = this.db
        .prepare("SELECT * FROM artifacts WHERE run_id = ? ORDER BY created_at ASC")
        .all(filter.runId) as Row[];
      return rows.map((r) => this.mapArtifact(r));
    }
    if (filter.reviewId) {
      const rows = this.db
        .prepare("SELECT * FROM artifacts WHERE review_id = ? ORDER BY created_at ASC")
        .all(filter.reviewId) as Row[];
      return rows.map((r) => this.mapArtifact(r));
    }
    if (filter.projectId) {
      const rows = this.db
        .prepare("SELECT * FROM artifacts WHERE project_id = ? ORDER BY created_at DESC LIMIT 200")
        .all(filter.projectId) as Row[];
      return rows.map((r) => this.mapArtifact(r));
    }
    return [];
  }

  // --- Visual Baselines & Comparisons ---
  listVisualBaselines(projectId: ProjectId): VisualBaseline[] {
    const rows = this.db
      .prepare("SELECT * FROM visual_baselines WHERE project_id = ? ORDER BY updated_at DESC")
      .all(projectId) as Row[];
    return rows.map((r) => this.mapBaseline(r));
  }

  getVisualBaseline(projectId: ProjectId, baselineKey: string, viewport: Viewport): VisualBaseline | null {
    const row = this.db
      .prepare("SELECT * FROM visual_baselines WHERE project_id = ? AND baseline_key = ? AND viewport_key = ?")
      .get(projectId, baselineKey, viewportKey(viewport)) as Row | undefined;
    return row ? this.mapBaseline(row) : null;
  }

  upsertVisualBaseline(input: {
    projectId: ProjectId;
    baselineKey: string;
    name: string;
    viewport: Viewport;
    artifactId: ArtifactId;
    approvedBy: string;
    approvalNote?: string | null;
  }): VisualBaseline {
    const existing = this.getVisualBaseline(input.projectId, input.baselineKey, input.viewport);
    const ts = nowIso();
    if (existing) {
      this.db
        .prepare(
          `UPDATE visual_baselines SET name = ?, artifact_id = ?, approved_by = ?, approval_note = ?,
           approved_at = ?, updated_at = ? WHERE id = ?`,
        )
        .run(
          input.name,
          input.artifactId,
          input.approvedBy,
          input.approvalNote ?? null,
          ts,
          ts,
          existing.id,
        );
      return this.getVisualBaseline(input.projectId, input.baselineKey, input.viewport)!;
    }
    const id = createId<"BaselineId">("bsl");
    this.db
      .prepare(
        `INSERT INTO visual_baselines
         (id, project_id, baseline_key, name, viewport_json, viewport_key, artifact_id, approved_by, approval_note, approved_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.baselineKey,
        input.name,
        JSON.stringify(input.viewport),
        viewportKey(input.viewport),
        input.artifactId,
        input.approvedBy,
        input.approvalNote ?? null,
        ts,
        ts,
        ts,
      );
    return this.getVisualBaseline(input.projectId, input.baselineKey, input.viewport)!;
  }

  recordVisualComparison(input: Omit<VisualComparison, "id" | "createdAt">): VisualComparison {
    const id = createId("vcmp");
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO visual_comparisons
         (id, run_id, project_id, baseline_id, baseline_key, viewport_json, actual_artifact_id, baseline_artifact_id, diff_artifact_id, diff_pixels, total_pixels, diff_ratio, threshold, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.runId,
        input.projectId,
        input.baselineId ?? null,
        input.baselineKey,
        JSON.stringify(input.viewport),
        input.actualArtifactId,
        input.baselineArtifactId ?? null,
        input.diffArtifactId ?? null,
        input.diffPixels,
        input.totalPixels,
        input.diffRatio,
        input.threshold,
        input.status,
        ts,
      );
    const row = this.db.prepare("SELECT * FROM visual_comparisons WHERE id = ?").get(id) as Row;
    return this.mapComparison(row);
  }

  listVisualComparisons(projectId: ProjectId, runId?: RunId): VisualComparison[] {
    const rows = runId
      ? (this.db
          .prepare("SELECT * FROM visual_comparisons WHERE project_id = ? AND run_id = ? ORDER BY created_at DESC")
          .all(projectId, runId) as Row[])
      : (this.db
          .prepare("SELECT * FROM visual_comparisons WHERE project_id = ? ORDER BY created_at DESC LIMIT 100")
          .all(projectId) as Row[]);
    return rows.map((r) => this.mapComparison(r));
  }

  approveVisualComparison(
    comparisonId: string,
    approvedBy: string,
    approvalNote?: string | null,
  ): { baseline: VisualBaseline; comparison: VisualComparison } | null {
    const row = this.db.prepare("SELECT * FROM visual_comparisons WHERE id = ?").get(comparisonId) as
      | Row
      | undefined;
    if (!row) return null;
    const comp = this.mapComparison(row);
    const baseline = this.upsertVisualBaseline({
      projectId: comp.projectId,
      baselineKey: comp.baselineKey,
      name: comp.baselineKey,
      viewport: comp.viewport,
      artifactId: comp.actualArtifactId,
      approvedBy,
      approvalNote,
    });
    this.db
      .prepare("UPDATE visual_comparisons SET status = 'approved', baseline_id = ?, baseline_artifact_id = ? WHERE id = ?")
      .run(baseline.id, baseline.artifactId, comparisonId);
    const updatedRow = this.db.prepare("SELECT * FROM visual_comparisons WHERE id = ?").get(comparisonId) as Row;
    return { baseline, comparison: this.mapComparison(updatedRow) };
  }

  // --- Design Reviews & Annotations ---
  listDesignReviews(projectId: ProjectId): DesignReview[] {
    const rows = this.db
      .prepare("SELECT * FROM design_reviews WHERE project_id = ? ORDER BY updated_at DESC")
      .all(projectId) as Row[];
    return rows.map((r) => this.mapReview(r));
  }

  getDesignReview(id: ReviewId): (DesignReview & { annotations: Annotation[] }) | null {
    const row = this.db.prepare("SELECT * FROM design_reviews WHERE id = ?").get(id) as Row | undefined;
    if (!row) return null;
    const annotations = (
      this.db.prepare("SELECT * FROM annotations WHERE review_id = ? ORDER BY created_at ASC").all(id) as Row[]
    ).map((a) => this.mapAnnotation(a));
    return { ...this.mapReview(row), annotations };
  }

  createDesignReview(
    projectId: ProjectId,
    input: {
      title: string;
      targetUrl: string;
      referenceSource?: "upload" | "figma" | "none";
      referenceArtifactId?: ArtifactId | null;
      figmaFileKey?: string | null;
      figmaNodeId?: string | null;
    },
    ownerId = "local",
  ): DesignReview {
    const id = createId<"ReviewId">("rev");
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO design_reviews
         (id, owner_id, project_id, title, target_url, reference_artifact_id, reference_source, figma_file_key, figma_node_id, approval_status, approval_note, approved_at, snapshots_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, '[]', ?, ?)`,
      )
      .run(
        id,
        ownerId,
        projectId,
        input.title,
        input.targetUrl,
        input.referenceArtifactId ?? null,
        input.referenceSource ?? "none",
        input.figmaFileKey ?? null,
        input.figmaNodeId ?? null,
        ts,
        ts,
      );
    return this.getDesignReview(id)!;
  }

  updateDesignReviewReference(
    id: ReviewId,
    input: {
      referenceSource: "upload" | "figma" | "none";
      referenceArtifactId: ArtifactId | null;
      figmaFileKey?: string | null;
      figmaNodeId?: string | null;
    },
  ): DesignReview | null {
    const existing = this.getDesignReview(id);
    if (!existing) return null;
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE design_reviews SET reference_source = ?, reference_artifact_id = ?, figma_file_key = ?, figma_node_id = ?, updated_at = ? WHERE id = ?`,
      )
      .run(
        input.referenceSource,
        input.referenceArtifactId,
        input.figmaFileKey ?? null,
        input.figmaNodeId ?? null,
        ts,
        id,
      );
    return this.getDesignReview(id);
  }

  addDesignReviewSnapshots(id: ReviewId, snapshots: ResponsiveSnapshot[]): DesignReview | null {
    const existing = this.getDesignReview(id);
    if (!existing) return null;
    const ts = nowIso();
    this.db
      .prepare("UPDATE design_reviews SET snapshots_json = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(snapshots), ts, id);
    return this.getDesignReview(id);
  }

  updateDesignReviewApproval(id: ReviewId, status: ApprovalStatus, note?: string | null): DesignReview | null {
    const existing = this.getDesignReview(id);
    if (!existing) return null;
    const ts = nowIso();
    this.db
      .prepare(
        "UPDATE design_reviews SET approval_status = ?, approval_note = ?, approved_at = ?, updated_at = ? WHERE id = ?",
      )
      .run(status, note ?? null, status === "approved" ? ts : null, ts, id);
    return this.getDesignReview(id);
  }

  createAnnotation(
    reviewId: ReviewId,
    input: {
      snapshotId?: string | null;
      xPercent: number;
      yPercent: number;
      author: string;
      body: string;
      severity: "info" | "warning" | "issue";
    },
  ): Annotation {
    const id = createId<"AnnotationId">("ann");
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO annotations (id, review_id, snapshot_id, x_percent, y_percent, author, body, severity, resolved, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        id,
        reviewId,
        input.snapshotId ?? null,
        input.xPercent,
        input.yPercent,
        input.author,
        input.body,
        input.severity,
        ts,
        ts,
      );
    const row = this.db.prepare("SELECT * FROM annotations WHERE id = ?").get(id) as Row;
    return this.mapAnnotation(row);
  }

  updateAnnotation(
    id: AnnotationId,
    patch: { body?: string; resolved?: boolean; severity?: "info" | "warning" | "issue" },
  ): Annotation | null {
    const row = this.db.prepare("SELECT * FROM annotations WHERE id = ?").get(id) as Row | undefined;
    if (!row) return null;
    const existing = this.mapAnnotation(row);
    const ts = nowIso();
    this.db
      .prepare("UPDATE annotations SET body = ?, resolved = ?, severity = ?, updated_at = ? WHERE id = ?")
      .run(
        patch.body ?? existing.body,
        patch.resolved !== undefined ? (patch.resolved ? 1 : 0) : existing.resolved ? 1 : 0,
        patch.severity ?? existing.severity,
        ts,
        id,
      );
    const updated = this.db.prepare("SELECT * FROM annotations WHERE id = ?").get(id) as Row;
    return this.mapAnnotation(updated);
  }

  deleteAnnotation(id: AnnotationId): boolean {
    return Number(this.db.prepare("DELETE FROM annotations WHERE id = ?").run(id).changes) > 0;
  }

  // --- AI Provider Profiles ---
  listProviderProfiles(ownerId = "local"): ProviderProfile[] {
    const rows = this.db
      .prepare("SELECT * FROM provider_profiles WHERE owner_id = ? ORDER BY created_at DESC")
      .all(ownerId) as Row[];
    return rows.map((r) => this.mapProvider(r));
  }

  getProviderProfile(id: ProviderId, ownerId = "local"): ProviderProfile | null {
    const row = this.db
      .prepare("SELECT * FROM provider_profiles WHERE id = ? AND owner_id = ?")
      .get(id, ownerId) as Row | undefined;
    return row ? this.mapProvider(row) : null;
  }

  getProviderSecrets(id: ProviderId): DecryptedProviderSecrets | null {
    const row = this.db
      .prepare("SELECT secret_enc, oauth_tokens_enc FROM provider_profiles WHERE id = ?")
      .get(id) as Row | undefined;
    if (!row) return null;
    return {
      apiKey: row.secret_enc ? this.secretBox.decrypt(String(row.secret_enc)) : null,
      oauthTokensJson: row.oauth_tokens_enc ? this.secretBox.decrypt(String(row.oauth_tokens_enc)) : null,
    };
  }

  createProviderProfile(input: CreateProviderProfileInput, ownerId = "local"): ProviderProfile {
    const id = createId<"ProviderId">("prv");
    const ts = nowIso();
    const secretEnc = input.apiKey ? this.secretBox.encrypt(input.apiKey) : null;
    const secretPreview = maskSecretPreview(input.apiKey);
    this.db
      .prepare(
        `INSERT INTO provider_profiles (
          id, owner_id, name, kind, base_url, model, enabled, consent_send_dom, consent_send_screenshots,
          secret_enc, secret_preview, oauth_account_email, oauth_client_id, oauth_host_id,
          oauth_plan_usage_enabled, oauth_tokens_enc, oauth_connected_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, NULL, NULL, ?, ?)`,
      )
      .run(
        id,
        ownerId,
        input.name,
        input.kind,
        input.baseUrl ?? null,
        input.model,
        input.enabled === false ? 0 : 1,
        input.consentSendDom ? 1 : 0,
        input.consentSendScreenshots ? 1 : 0,
        secretEnc,
        secretPreview,
        ts,
        ts,
      );
    return this.getProviderProfile(id, ownerId)!;
  }

  updateProviderProfile(
    id: ProviderId,
    patch: Partial<CreateProviderProfileInput> & {
      oauthAccountEmail?: string | null;
      oauthClientId?: string | null;
      oauthHostId?: string | null;
      oauthPlanUsageEnabled?: boolean;
      oauthTokensJson?: string | null;
      oauthConnectedAt?: string | null;
    },
    ownerId = "local",
  ): ProviderProfile | null {
    const row = this.db
      .prepare("SELECT * FROM provider_profiles WHERE id = ? AND owner_id = ?")
      .get(id, ownerId) as Row | undefined;
    if (!row) return null;
    const existing = this.mapProvider(row);
    const ts = nowIso();
    const secretEnc =
      patch.apiKey !== undefined
        ? patch.apiKey
          ? this.secretBox.encrypt(patch.apiKey)
          : null
        : (row.secret_enc as string | null);
    const secretPreview =
      patch.apiKey !== undefined ? maskSecretPreview(patch.apiKey) : existing.secretPreview;
    const oauthTokensEnc =
      patch.oauthTokensJson !== undefined
        ? patch.oauthTokensJson
          ? this.secretBox.encrypt(patch.oauthTokensJson)
          : null
        : (row.oauth_tokens_enc as string | null);

    this.db
      .prepare(
        `UPDATE provider_profiles SET
          name = ?, kind = ?, base_url = ?, model = ?, enabled = ?,
          consent_send_dom = ?, consent_send_screenshots = ?,
          secret_enc = ?, secret_preview = ?,
          oauth_account_email = ?, oauth_client_id = ?, oauth_host_id = ?,
          oauth_plan_usage_enabled = ?, oauth_tokens_enc = ?, oauth_connected_at = ?,
          updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      )
      .run(
        patch.name ?? existing.name,
        patch.kind ?? existing.kind,
        patch.baseUrl !== undefined ? patch.baseUrl : existing.baseUrl,
        patch.model ?? existing.model,
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
        patch.consentSendDom !== undefined
          ? patch.consentSendDom
            ? 1
            : 0
          : existing.consentSendDom
            ? 1
            : 0,
        patch.consentSendScreenshots !== undefined
          ? patch.consentSendScreenshots
            ? 1
            : 0
          : existing.consentSendScreenshots
            ? 1
            : 0,
        secretEnc,
        secretPreview,
        patch.oauthAccountEmail !== undefined ? patch.oauthAccountEmail : existing.oauthAccountEmail,
        patch.oauthClientId !== undefined ? patch.oauthClientId : existing.oauthClientId,
        patch.oauthHostId !== undefined ? patch.oauthHostId : existing.oauthHostId,
        patch.oauthPlanUsageEnabled !== undefined
          ? patch.oauthPlanUsageEnabled
            ? 1
            : 0
          : existing.oauthPlanUsageEnabled
            ? 1
            : 0,
        oauthTokensEnc,
        patch.oauthConnectedAt !== undefined ? patch.oauthConnectedAt : existing.oauthConnectedAt,
        ts,
        id,
        ownerId,
      );
    return this.getProviderProfile(id, ownerId);
  }

  deleteProviderProfile(id: ProviderId, ownerId = "local"): boolean {
    return (
      Number(this.db.prepare("DELETE FROM provider_profiles WHERE id = ? AND owner_id = ?").run(id, ownerId).changes) >
      0
    );
  }
}
