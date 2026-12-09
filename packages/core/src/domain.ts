import { z } from "zod";
import {
  AccountIdSchema,
  AnnotationIdSchema,
  ArtifactIdSchema,
  BaselineIdSchema,
  EnvironmentIdSchema,
  ProjectIdSchema,
  ProviderIdSchema,
  ReviewIdSchema,
  RunIdSchema,
  ScenarioIdSchema,
  ScreenIdSchema,
  SuiteIdSchema,
  TransitionIdSchema,
} from "./ids.js";
import { RunStatusSchema } from "./state-machine.js";

export const ViewportSchema = z.object({
  width: z.number().int().min(320).max(3840).default(1280),
  height: z.number().int().min(480).max(2160).default(800),
});
export type Viewport = z.infer<typeof ViewportSchema>;

export const ProjectSchema = z.object({
  id: ProjectIdSchema,
  ownerId: z.string().min(1).default("local"),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).default(""),
  repoUrl: z.string().url().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const CreateProjectInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).optional().default(""),
  repoUrl: z.string().url().nullable().optional().default(null),
});
export type CreateProjectInput = z.input<typeof CreateProjectInputSchema>;

export const EnvironmentSchema = z.object({
  id: EnvironmentIdSchema,
  projectId: ProjectIdSchema,
  name: z.string().trim().min(1).max(80),
  baseUrl: z.string().url(),
  allowedOrigins: z.array(z.string().min(1)).default([]),
  defaultHeaders: z.record(z.string(), z.string()).default({}),
  allowLocalTargets: z.boolean().default(true),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Environment = z.infer<typeof EnvironmentSchema>;

export const CreateEnvironmentInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  baseUrl: z.string().url(),
  allowedOrigins: z.array(z.string().min(1)).optional().default([]),
  defaultHeaders: z.record(z.string(), z.string()).optional().default({}),
  allowLocalTargets: z.boolean().optional().default(true),
});
export type CreateEnvironmentInput = z.input<typeof CreateEnvironmentInputSchema>;

export const AccountLoginModeSchema = z.enum(["form", "sso_manual"]);
export type AccountLoginMode = z.infer<typeof AccountLoginModeSchema>;

export const SessionStatusSchema = z.enum(["none", "valid", "expired"]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const TestAccountSchema = z.object({
  id: AccountIdSchema,
  projectId: ProjectIdSchema,
  name: z.string().trim().min(1).max(100),
  role: z.string().trim().min(1).max(60).default("standard"),
  loginMode: AccountLoginModeSchema.default("form"),
  loginUrl: z.string().trim().default("/login"),
  username: z.string().trim().default(""),
  usernameSelector: z.string().trim().default('input[name="email"], input[type="email"]'),
  passwordSelector: z.string().trim().default('input[name="password"], input[type="password"]'),
  submitSelector: z.string().trim().default('button[type="submit"]'),
  authCheckUrl: z.string().trim().nullable().default(null),
  authCheckSelector: z.string().trim().nullable().default(null),
  reuseSession: z.boolean().default(true),
  hasPassword: z.boolean().default(false),
  hasSession: z.boolean().default(false),
  sessionStatus: SessionStatusSchema.default("none"),
  sessionUpdatedAt: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TestAccount = z.infer<typeof TestAccountSchema>;

export const CreateTestAccountInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  role: z.string().trim().min(1).max(60).optional().default("standard"),
  loginMode: AccountLoginModeSchema.optional().default("form"),
  loginUrl: z.string().trim().optional().default("/login"),
  username: z.string().trim().optional().default(""),
  password: z.string().optional(),
  usernameSelector: z.string().trim().optional().default('input[name="email"], input[type="email"]'),
  passwordSelector: z.string().trim().optional().default('input[name="password"], input[type="password"]'),
  submitSelector: z.string().trim().optional().default('button[type="submit"]'),
  authCheckUrl: z.string().trim().nullable().optional().default(null),
  authCheckSelector: z.string().trim().nullable().optional().default(null),
  reuseSession: z.boolean().optional().default(true),
});
export type CreateTestAccountInput = z.input<typeof CreateTestAccountInputSchema>;

export const SuiteSchema = z.object({
  id: SuiteIdSchema,
  projectId: ProjectIdSchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).default(""),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Suite = z.infer<typeof SuiteSchema>;

export const CreateSuiteInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).optional().default(""),
});
export type CreateSuiteInput = z.input<typeof CreateSuiteInputSchema>;

export const BrowserStepSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("goto"),
    pathOrUrl: z.string().min(1),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal("click"),
    selector: z.string().min(1),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal("fill"),
    selector: z.string().min(1),
    value: z.string(),
    sensitive: z.boolean().optional().default(false),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal("select"),
    selector: z.string().min(1),
    value: z.string(),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal("press"),
    key: z.string().min(1),
    selector: z.string().optional(),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal("waitFor"),
    selector: z.string().optional(),
    urlIncludes: z.string().optional(),
    timeoutMs: z.number().int().min(100).max(60_000).optional(),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal("assertVisible"),
    selector: z.string().min(1),
    description: z.string().optional(),
  }),
  z.object({
    kind: z.literal("assertText"),
    selector: z.string().min(1),
    expected: z.string().min(1),
    match: z.enum(["contains", "exact"]).optional().default("contains"),
    description: z.string().optional(),
  }),
  z.object({
    kind: z.literal("assertUrl"),
    expected: z.string().min(1),
    match: z.enum(["contains", "exact"]).optional().default("contains"),
    description: z.string().optional(),
  }),
  z.object({
    kind: z.literal("assertNoConsoleErrors"),
    description: z.string().optional(),
  }),
  z.object({
    kind: z.literal("assertTouchTargets"),
    minPx: z.number().int().min(16).max(48).optional().default(24),
    description: z.string().optional(),
  }),
  z.object({
    kind: z.literal("assertNoHorizontalOverflow"),
    description: z.string().optional(),
  }),
  z.object({
    kind: z.literal("visualCompare"),
    baselineKey: z.string().trim().min(1).max(120),
    threshold: z.number().min(0).max(1).optional().default(0.01),
    fullPage: z.boolean().optional().default(false),
    label: z.string().optional(),
  }),
  z.object({
    kind: z.literal("captureScreen"),
    label: z.string().trim().min(1).max(120),
  }),
]);
export type BrowserStep = z.infer<typeof BrowserStepSchema>;

export const ApiAssertionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("status"),
    expected: z.number().int().min(100).max(599),
  }),
  z.object({
    kind: z.literal("jsonPathEquals"),
    path: z.string().min(1),
    expected: z.unknown(),
  }),
  z.object({
    kind: z.literal("jsonPathTruthy"),
    path: z.string().min(1),
  }),
  z.object({
    kind: z.literal("headerContains"),
    header: z.string().min(1),
    expected: z.string().min(1),
  }),
  z.object({
    kind: z.literal("maxLatencyMs"),
    maxMs: z.number().int().min(1).max(60_000),
  }),
]);
export type ApiAssertion = z.infer<typeof ApiAssertionSchema>;

export const ApiStepSchema = z.object({
  name: z.string().trim().min(1).max(120),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
  pathOrUrl: z.string().min(1),
  headers: z.record(z.string(), z.string()).optional().default({}),
  body: z.unknown().optional(),
  useAccountSession: z.boolean().optional().default(false),
  assertions: z.array(ApiAssertionSchema).min(1),
});
export type ApiStep = z.infer<typeof ApiStepSchema>;

export const DiscoveryConfigSchema = z.object({
  startPath: z.string().trim().min(1).default("/"),
  maxPages: z.number().int().min(1).max(25).default(8),
  maxDepth: z.number().int().min(1).max(5).default(2),
  includeTouchTargetAudit: z.boolean().default(true),
  includeOverflowAudit: z.boolean().default(true),
  includeA11yAudit: z.boolean().default(true),
  allowFormSubmission: z.boolean().default(false),
});
export type DiscoveryConfig = z.infer<typeof DiscoveryConfigSchema>;

export const ScenarioKindSchema = z.enum(["browser", "api", "discovery"]);
export type ScenarioKind = z.infer<typeof ScenarioKindSchema>;

export const ScenarioSchema = z.object({
  id: ScenarioIdSchema,
  suiteId: SuiteIdSchema,
  projectId: ProjectIdSchema,
  name: z.string().trim().min(1).max(160),
  description: z.string().max(1000).default(""),
  kind: ScenarioKindSchema,
  accountId: AccountIdSchema.nullable().default(null),
  freshSession: z.boolean().default(false),
  timeoutMs: z.number().int().min(5_000).max(600_000).default(90_000),
  maxRetries: z.number().int().min(0).max(3).default(0),
  captureTrace: z.boolean().default(false),
  viewport: ViewportSchema.default({ width: 1280, height: 800 }),
  naturalLanguagePrompt: z.string().max(4000).nullable().default(null),
  browserSteps: z.array(BrowserStepSchema).default([]),
  apiSteps: z.array(ApiStepSchema).default([]),
  discoveryConfig: DiscoveryConfigSchema.nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

export const CreateScenarioInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().max(1000).optional().default(""),
  kind: ScenarioKindSchema,
  accountId: AccountIdSchema.nullable().optional().default(null),
  freshSession: z.boolean().optional().default(false),
  timeoutMs: z.number().int().min(5_000).max(600_000).optional().default(90_000),
  maxRetries: z.number().int().min(0).max(3).optional().default(0),
  captureTrace: z.boolean().optional().default(false),
  viewport: ViewportSchema.optional().default({ width: 1280, height: 800 }),
  naturalLanguagePrompt: z.string().max(4000).nullable().optional().default(null),
  browserSteps: z.array(BrowserStepSchema).optional().default([]),
  apiSteps: z.array(ApiStepSchema).optional().default([]),
  discoveryConfig: DiscoveryConfigSchema.nullable().optional().default(null),
});
export type CreateScenarioInput = z.input<typeof CreateScenarioInputSchema>;

export const RunStatsSchema = z.object({
  stepsTotal: z.number().int().min(0).default(0),
  stepsPassed: z.number().int().min(0).default(0),
  stepsFailed: z.number().int().min(0).default(0),
  assertionsTotal: z.number().int().min(0).default(0),
  assertionsPassed: z.number().int().min(0).default(0),
  assertionsFailed: z.number().int().min(0).default(0),
  screensObserved: z.number().int().min(0).default(0),
  transitionsObserved: z.number().int().min(0).default(0),
  visualDiffsFailed: z.number().int().min(0).default(0),
  apiCallsObserved: z.number().int().min(0).default(0),
});
export type RunStats = z.infer<typeof RunStatsSchema>;

export const RunSchema = z.object({
  id: RunIdSchema,
  ownerId: z.string().min(1).default("local"),
  projectId: ProjectIdSchema,
  suiteId: SuiteIdSchema,
  scenarioId: ScenarioIdSchema,
  environmentId: EnvironmentIdSchema,
  accountId: AccountIdSchema.nullable().default(null),
  status: RunStatusSchema,
  attempt: z.number().int().min(1).default(1),
  maxRetries: z.number().int().min(0).max(3).default(0),
  timeoutMs: z.number().int().min(5_000).max(600_000).default(90_000),
  claimedBy: z.string().nullable().default(null),
  leaseExpiresAt: z.string().nullable().default(null),
  cancelRequested: z.boolean().default(false),
  summary: z.string().nullable().default(null),
  errorMessage: z.string().nullable().default(null),
  stats: RunStatsSchema,
  startedAt: z.string().nullable().default(null),
  finishedAt: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Run = z.infer<typeof RunSchema>;

export const CreateRunInputSchema = z.object({
  scenarioId: ScenarioIdSchema,
  environmentId: EnvironmentIdSchema,
  accountId: AccountIdSchema.nullable().optional(),
});
export type CreateRunInput = z.infer<typeof CreateRunInputSchema>;

export const ObservedScreenSchema = z.object({
  id: ScreenIdSchema,
  runId: RunIdSchema,
  screenKey: z.string().min(1),
  url: z.string(),
  title: z.string(),
  label: z.string(),
  fingerprint: z.string(),
  artifactId: ArtifactIdSchema,
  viewport: ViewportSchema,
  stepIndex: z.number().int().min(0),
  observedAt: z.string(),
});
export type ObservedScreen = z.infer<typeof ObservedScreenSchema>;

export const ObservedTransitionSchema = z.object({
  id: TransitionIdSchema,
  runId: RunIdSchema,
  fromScreenId: ScreenIdSchema,
  toScreenId: ScreenIdSchema,
  actionLabel: z.string(),
  stepIndex: z.number().int().min(0),
  status: z.enum(["passed", "failed"]),
  durationMs: z.number().int().min(0),
  networkCount: z.number().int().min(0).default(0),
  observedAt: z.string(),
});
export type ObservedTransition = z.infer<typeof ObservedTransitionSchema>;

export const RunEventPayloadSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("run_status"),
    status: RunStatusSchema,
    message: z.string().optional(),
  }),
  z.object({
    kind: z.literal("step_started"),
    stepIndex: z.number().int().min(0),
    label: z.string(),
    stepKind: z.string(),
  }),
  z.object({
    kind: z.literal("step_completed"),
    stepIndex: z.number().int().min(0),
    label: z.string(),
    status: z.enum(["passed", "failed"]),
    durationMs: z.number().int().min(0),
    error: z.string().optional(),
    screenId: ScreenIdSchema.optional(),
  }),
  z.object({
    kind: z.literal("assertion_result"),
    stepIndex: z.number().int().min(0),
    description: z.string(),
    passed: z.boolean(),
    expected: z.string(),
    actual: z.string(),
  }),
  z.object({
    kind: z.literal("screen_observed"),
    screen: ObservedScreenSchema,
  }),
  z.object({
    kind: z.literal("transition_observed"),
    transition: ObservedTransitionSchema,
  }),
  z.object({
    kind: z.literal("network_observed"),
    stepIndex: z.number().int().min(0),
    method: z.string(),
    url: z.string(),
    status: z.number().int(),
    durationMs: z.number().int().min(0),
    responsePreview: z.string().optional(),
  }),
  z.object({
    kind: z.literal("console_error"),
    stepIndex: z.number().int().min(0),
    source: z.enum(["console", "pageerror"]),
    message: z.string(),
  }),
  z.object({
    kind: z.literal("visual_compared"),
    comparisonId: z.string(),
    baselineKey: z.string(),
    status: z.enum(["matched", "diff_detected", "no_baseline", "approved"]),
    diffRatio: z.number().min(0).max(1),
    threshold: z.number().min(0).max(1),
    actualArtifactId: ArtifactIdSchema,
    baselineArtifactId: ArtifactIdSchema.nullable(),
    diffArtifactId: ArtifactIdSchema.nullable(),
  }),
  z.object({
    kind: z.literal("discovery_finding"),
    url: z.string(),
    category: z.enum(["screen", "touch_target", "overflow", "a11y", "broken_asset"]),
    severity: z.enum(["info", "warning", "error"]),
    message: z.string(),
    selector: z.string().optional(),
  }),
  z.object({
    kind: z.literal("ai_advisory"),
    providerName: z.string(),
    model: z.string(),
    advisoryNotice: z.string(),
    analysis: z.string(),
  }),
  z.object({
    kind: z.literal("artifact_saved"),
    artifactId: ArtifactIdSchema,
    artifactKind: z.string(),
    filename: z.string(),
  }),
  z.object({
    kind: z.literal("log"),
    level: z.enum(["info", "warn", "error"]),
    message: z.string(),
  }),
]);
export type RunEventPayload = z.infer<typeof RunEventPayloadSchema>;

export const RunEventSchema = z.object({
  runId: RunIdSchema,
  seq: z.number().int().min(1),
  timestamp: z.string(),
  payload: RunEventPayloadSchema,
});
export type RunEvent = z.infer<typeof RunEventSchema>;

export const ArtifactKindSchema = z.enum([
  "screenshot",
  "visual_baseline",
  "visual_diff",
  "design_reference",
  "trace",
  "video",
  "html_report",
  "export_zip",
  "json",
]);
export type ArtifactKind = z.infer<typeof ArtifactKindSchema>;

export const EvidenceArtifactSchema = z.object({
  id: ArtifactIdSchema,
  ownerId: z.string().min(1).default("local"),
  projectId: ProjectIdSchema,
  runId: RunIdSchema.nullable().default(null),
  reviewId: ReviewIdSchema.nullable().default(null),
  kind: ArtifactKindSchema,
  filename: z.string().min(1),
  contentType: z.string().min(1),
  byteLength: z.number().int().min(0),
  sha256: z.string().min(1),
  createdAt: z.string(),
});
export type EvidenceArtifact = z.infer<typeof EvidenceArtifactSchema>;

export const VisualBaselineSchema = z.object({
  id: BaselineIdSchema,
  projectId: ProjectIdSchema,
  baselineKey: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(160),
  viewport: ViewportSchema,
  artifactId: ArtifactIdSchema,
  approvedBy: z.string().trim().min(1).default("local-reviewer"),
  approvalNote: z.string().max(500).nullable().default(null),
  approvedAt: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type VisualBaseline = z.infer<typeof VisualBaselineSchema>;

export const VisualComparisonSchema = z.object({
  id: z.string().min(1),
  runId: RunIdSchema,
  projectId: ProjectIdSchema,
  baselineId: BaselineIdSchema.nullable().default(null),
  baselineKey: z.string().min(1),
  viewport: ViewportSchema,
  actualArtifactId: ArtifactIdSchema,
  baselineArtifactId: ArtifactIdSchema.nullable().default(null),
  diffArtifactId: ArtifactIdSchema.nullable().default(null),
  diffPixels: z.number().int().min(0),
  totalPixels: z.number().int().min(1),
  diffRatio: z.number().min(0).max(1),
  threshold: z.number().min(0).max(1),
  status: z.enum(["matched", "diff_detected", "no_baseline", "approved"]),
  createdAt: z.string(),
});
export type VisualComparison = z.infer<typeof VisualComparisonSchema>;

export const ResponsiveSnapshotSchema = z.object({
  id: z.string().min(1),
  preset: z.enum(["desktop", "tablet", "mobile"]),
  viewport: ViewportSchema,
  artifactId: ArtifactIdSchema,
  capturedAt: z.string(),
  diffArtifactId: ArtifactIdSchema.nullable().optional(),
  diffRatio: z.number().min(0).max(1).nullable().optional(),
});
export type ResponsiveSnapshot = z.infer<typeof ResponsiveSnapshotSchema>;

export const ApprovalStatusSchema = z.enum(["pending", "changes_requested", "approved"]);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const DesignReviewSchema = z.object({
  id: ReviewIdSchema,
  ownerId: z.string().min(1).default("local"),
  projectId: ProjectIdSchema,
  title: z.string().trim().min(1).max(160),
  targetUrl: z.string().url(),
  referenceArtifactId: ArtifactIdSchema.nullable().default(null),
  referenceSource: z.enum(["upload", "figma", "none"]).default("none"),
  figmaFileKey: z.string().nullable().default(null),
  figmaNodeId: z.string().nullable().default(null),
  approvalStatus: ApprovalStatusSchema.default("pending"),
  approvalNote: z.string().max(1000).nullable().default(null),
  approvedAt: z.string().nullable().default(null),
  snapshots: z.array(ResponsiveSnapshotSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DesignReview = z.infer<typeof DesignReviewSchema>;

export const AnnotationSchema = z.object({
  id: AnnotationIdSchema,
  reviewId: ReviewIdSchema,
  snapshotId: z.string().nullable().default(null),
  xPercent: z.number().min(0).max(100),
  yPercent: z.number().min(0).max(100),
  author: z.string().trim().min(1).max(80).default("Reviewer"),
  body: z.string().trim().min(1).max(2000),
  severity: z.enum(["info", "warning", "issue"]).default("info"),
  resolved: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Annotation = z.infer<typeof AnnotationSchema>;

export const ProviderKindSchema = z.enum([
  "openai_api",
  "anthropic_api",
  "openai_compatible",
  "chatgpt_oauth",
]);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

export const ProviderProfileSchema = z.object({
  id: ProviderIdSchema,
  ownerId: z.string().min(1).default("local"),
  name: z.string().trim().min(1).max(100),
  kind: ProviderKindSchema,
  baseUrl: z.string().url().nullable().default(null),
  model: z.string().trim().min(1).max(160),
  enabled: z.boolean().default(true),
  consentSendDom: z.boolean().default(false),
  consentSendScreenshots: z.boolean().default(false),
  hasSecret: z.boolean().default(false),
  secretPreview: z.string().nullable().default(null),
  oauthAccountEmail: z.string().nullable().default(null),
  oauthClientId: z.string().nullable().default(null),
  oauthHostId: z.string().nullable().default(null),
  oauthPlanUsageEnabled: z.boolean().default(false),
  oauthConnectedAt: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProviderProfile = z.infer<typeof ProviderProfileSchema>;

export const CreateProviderProfileInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  kind: ProviderKindSchema,
  baseUrl: z.string().url().nullable().optional().default(null),
  model: z.string().trim().min(1).max(160),
  apiKey: z.string().optional(),
  enabled: z.boolean().optional().default(true),
  consentSendDom: z.boolean().optional().default(false),
  consentSendScreenshots: z.boolean().optional().default(false),
});
export type CreateProviderProfileInput = z.input<typeof CreateProviderProfileInputSchema>;

export function emptyRunStats(): RunStats {
  return {
    stepsTotal: 0,
    stepsPassed: 0,
    stepsFailed: 0,
    assertionsTotal: 0,
    assertionsPassed: 0,
    assertionsFailed: 0,
    screensObserved: 0,
    transitionsObserved: 0,
    visualDiffsFailed: 0,
    apiCallsObserved: 0,
  };
}
