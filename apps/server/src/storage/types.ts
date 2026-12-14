import type {
  AccountId,
  Annotation,
  AnnotationId,
  ApprovalStatus,
  ArtifactId,
  ArtifactKind,
  BaselineId,
  CreateEnvironmentInput,
  CreateProjectInput,
  CreateProviderProfileInput,
  CreateRunInput,
  CreateScenarioInput,
  CreateSuiteInput,
  CreateTestAccountInput,
  DesignReview,
  Environment,
  EnvironmentId,
  EvidenceArtifact,
  ObservedScreen,
  ObservedTransition,
  Project,
  ProjectId,
  ProviderId,
  ProviderProfile,
  ResponsiveSnapshot,
  ReviewId,
  Run,
  RunEvent,
  RunEventPayload,
  RunId,
  RunStats,
  Scenario,
  ScenarioId,
  SessionStatus,
  Suite,
  SuiteId,
  TestAccount,
  Viewport,
  VisualBaseline,
  VisualComparison,
} from "@testmania/core";

export interface DecryptedAccountSecrets {
  password: string | null;
  sessionStateJson: string | null;
}

export interface DecryptedProviderSecrets {
  apiKey: string | null;
  oauthTokensJson: string | null;
}

export interface ClaimedRunBundle {
  run: Run;
  scenario: Scenario;
  environment: Environment;
  account: (TestAccount & { secrets: DecryptedAccountSecrets }) | null;
  baselines: VisualBaseline[];
}

export interface RunDetail {
  run: Run;
  scenario: Scenario | null;
  environment: Environment | null;
  screens: ObservedScreen[];
  transitions: ObservedTransition[];
  events: RunEvent[];
  comparisons: VisualComparison[];
  artifacts: EvidenceArtifact[];
}

export interface WorkspaceOverview {
  projectsCount: number;
  scenariosCount: number;
  runsTotal: number;
  runsPassed: number;
  runsFailed: number;
  runsActive: number;
  baselinesCount: number;
  reviewsCount: number;
  recentRuns: Array<{
    run: Run;
    projectName: string;
    scenarioName: string;
    environmentName: string;
  }>;
}

export interface ArtifactStore {
  put(artifactId: ArtifactId, data: Buffer): Promise<{ byteLength: number; sha256: string }>;
  get(artifactId: ArtifactId): Promise<Buffer | null>;
  delete(artifactId: ArtifactId): Promise<void>;
}

export interface TestmaniaRepository {
  close(): void;

  // Overview
  getOverview(ownerId?: string): WorkspaceOverview;

  // Projects
  listProjects(ownerId?: string): Project[];
  getProject(id: ProjectId, ownerId?: string): Project | null;
  createProject(input: CreateProjectInput, ownerId?: string): Project;
  updateProject(id: ProjectId, patch: Partial<CreateProjectInput>, ownerId?: string): Project | null;
  deleteProject(id: ProjectId, ownerId?: string): boolean;

  // Environments
  listEnvironments(projectId: ProjectId): Environment[];
  getEnvironment(id: EnvironmentId): Environment | null;
  createEnvironment(projectId: ProjectId, input: CreateEnvironmentInput): Environment;
  deleteEnvironment(id: EnvironmentId): boolean;

  // Test Accounts
  listTestAccounts(projectId: ProjectId): TestAccount[];
  getTestAccount(id: AccountId): TestAccount | null;
  getTestAccountSecrets(id: AccountId): DecryptedAccountSecrets | null;
  createTestAccount(projectId: ProjectId, input: CreateTestAccountInput): TestAccount;
  updateTestAccountSession(
    id: AccountId,
    sessionStateJson: string | null,
    status: SessionStatus,
  ): TestAccount | null;
  deleteTestAccount(id: AccountId): boolean;

  // Suites & Scenarios
  listSuites(projectId: ProjectId): Suite[];
  getSuite(id: SuiteId): Suite | null;
  createSuite(projectId: ProjectId, input: CreateSuiteInput): Suite;
  deleteSuite(id: SuiteId): boolean;

  listScenarios(projectId: ProjectId, suiteId?: SuiteId): Scenario[];
  getScenario(id: ScenarioId): Scenario | null;
  createScenario(projectId: ProjectId, suiteId: SuiteId, input: CreateScenarioInput): Scenario;
  updateScenario(id: ScenarioId, patch: Partial<CreateScenarioInput>): Scenario | null;
  deleteScenario(id: ScenarioId): boolean;

  // Runs & Worker Coordination
  listRuns(projectId?: ProjectId, limit?: number): Run[];
  getRun(id: RunId): Run | null;
  getRunDetail(id: RunId): RunDetail | null;
  createRun(input: CreateRunInput, ownerId?: string): Run;
  claimNextRun(workerId: string, leaseMs: number): ClaimedRunBundle | null;
  startRun(runId: RunId, workerId: string): { ok: true; run: Run } | { ok: false; code: string; reason: string };
  heartbeatRun(
    runId: RunId,
    workerId: string,
    leaseMs: number,
  ): { ok: true; run: Run; cancelRequested: boolean } | { ok: false; code: string; reason: string };
  requestCancelRun(runId: RunId): { ok: true; run: Run } | { ok: false; code: string; reason: string };
  completeRun(
    runId: RunId,
    workerId: string,
    outcome: "passed" | "failed" | "canceled" | "timed_out",
    details: { summary?: string | null; errorMessage?: string | null; stats?: Partial<RunStats> },
  ): { ok: true; run: Run } | { ok: false; code: string; reason: string };
  retryRun(runId: RunId): { ok: true; run: Run } | { ok: false; code: string; reason: string };
  reapStaleRuns(nowIso?: string): Run[];
  appendRunEvent(
    runId: RunId,
    seq: number,
    payload: RunEventPayload,
    timestamp?: string,
  ): { inserted: boolean; event: RunEvent };
  listRunEvents(runId: RunId, afterSeq?: number): RunEvent[];

  // Artifacts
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
  }): EvidenceArtifact;
  getArtifact(id: ArtifactId): EvidenceArtifact | null;
  listArtifacts(filter: { projectId?: ProjectId; runId?: RunId; reviewId?: ReviewId }): EvidenceArtifact[];

  // Visual Baselines & Comparisons
  listVisualBaselines(projectId: ProjectId): VisualBaseline[];
  getVisualBaseline(projectId: ProjectId, baselineKey: string, viewport: Viewport): VisualBaseline | null;
  upsertVisualBaseline(input: {
    projectId: ProjectId;
    baselineKey: string;
    name: string;
    viewport: Viewport;
    artifactId: ArtifactId;
    approvedBy: string;
    approvalNote?: string | null;
  }): VisualBaseline;
  recordVisualComparison(input: Omit<VisualComparison, "id" | "createdAt">): VisualComparison;
  listVisualComparisons(projectId: ProjectId, runId?: RunId): VisualComparison[];
  approveVisualComparison(
    comparisonId: string,
    approvedBy: string,
    approvalNote?: string | null,
  ): { baseline: VisualBaseline; comparison: VisualComparison } | null;

  // Design Reviews & Annotations
  listDesignReviews(projectId: ProjectId): DesignReview[];
  getDesignReview(id: ReviewId): (DesignReview & { annotations: Annotation[] }) | null;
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
    ownerId?: string,
  ): DesignReview;
  updateDesignReviewReference(
    id: ReviewId,
    input: {
      referenceSource: "upload" | "figma" | "none";
      referenceArtifactId: ArtifactId | null;
      figmaFileKey?: string | null;
      figmaNodeId?: string | null;
    },
  ): DesignReview | null;
  addDesignReviewSnapshots(id: ReviewId, snapshots: ResponsiveSnapshot[]): DesignReview | null;
  updateDesignReviewApproval(
    id: ReviewId,
    status: ApprovalStatus,
    note?: string | null,
  ): DesignReview | null;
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
  ): Annotation;
  updateAnnotation(
    id: AnnotationId,
    patch: { body?: string; resolved?: boolean; severity?: "info" | "warning" | "issue" },
  ): Annotation | null;
  deleteAnnotation(id: AnnotationId): boolean;

  // AI Provider Profiles
  listProviderProfiles(ownerId?: string): ProviderProfile[];
  getProviderProfile(id: ProviderId, ownerId?: string): ProviderProfile | null;
  getProviderSecrets(id: ProviderId): DecryptedProviderSecrets | null;
  createProviderProfile(input: CreateProviderProfileInput, ownerId?: string): ProviderProfile;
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
    ownerId?: string,
  ): ProviderProfile | null;
  deleteProviderProfile(id: ProviderId, ownerId?: string): boolean;
}
