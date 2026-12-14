export type RunStatus =
  | "queued"
  | "claimed"
  | "running"
  | "passed"
  | "failed"
  | "canceled"
  | "timed_out"
  | "crashed";

export interface Viewport {
  width: number;
  height: number;
}

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  repoUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Environment {
  id: string;
  projectId: string;
  name: string;
  baseUrl: string;
  allowedOrigins: string[];
  defaultHeaders: Record<string, string>;
  allowLocalTargets: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TestAccount {
  id: string;
  projectId: string;
  name: string;
  role: string;
  loginMode: "form" | "sso_manual";
  loginUrl: string;
  username: string;
  usernameSelector: string;
  passwordSelector: string;
  submitSelector: string;
  authCheckUrl: string | null;
  authCheckSelector: string | null;
  reuseSession: boolean;
  hasPassword: boolean;
  hasSession: boolean;
  sessionStatus: "none" | "valid" | "expired";
  sessionUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Suite {
  id: string;
  projectId: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface BrowserStep {
  kind: string;
  pathOrUrl?: string;
  selector?: string;
  value?: string;
  key?: string;
  expected?: string;
  match?: "contains" | "exact";
  baselineKey?: string;
  threshold?: number;
  minPx?: number;
  label?: string;
  description?: string;
  urlIncludes?: string;
  sensitive?: boolean;
}

export interface ApiStep {
  name: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  pathOrUrl: string;
  useAccountSession?: boolean;
  assertions: Array<{ kind: string; expected?: unknown; path?: string; header?: string; maxMs?: number }>;
}

export interface Scenario {
  id: string;
  suiteId: string;
  projectId: string;
  name: string;
  description: string;
  kind: "browser" | "api" | "discovery";
  accountId: string | null;
  freshSession: boolean;
  timeoutMs: number;
  maxRetries: number;
  captureTrace: boolean;
  viewport: Viewport;
  naturalLanguagePrompt: string | null;
  browserSteps: BrowserStep[];
  apiSteps: ApiStep[];
  discoveryConfig: {
    startPath: string;
    maxPages: number;
    maxDepth: number;
    includeTouchTargetAudit: boolean;
    includeOverflowAudit: boolean;
    includeA11yAudit: boolean;
    allowFormSubmission: boolean;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface RunStats {
  stepsTotal: number;
  stepsPassed: number;
  stepsFailed: number;
  assertionsTotal: number;
  assertionsPassed: number;
  assertionsFailed: number;
  screensObserved: number;
  transitionsObserved: number;
  visualDiffsFailed: number;
  apiCallsObserved: number;
}

export interface Run {
  id: string;
  projectId: string;
  suiteId: string;
  scenarioId: string;
  environmentId: string;
  accountId: string | null;
  status: RunStatus;
  attempt: number;
  maxRetries: number;
  timeoutMs: number;
  claimedBy: string | null;
  cancelRequested: boolean;
  summary: string | null;
  errorMessage: string | null;
  stats: RunStats;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ObservedScreen {
  id: string;
  runId: string;
  screenKey: string;
  url: string;
  title: string;
  label: string;
  fingerprint: string;
  artifactId: string;
  viewport: Viewport;
  stepIndex: number;
  observedAt: string;
}

export interface ObservedTransition {
  id: string;
  runId: string;
  fromScreenId: string;
  toScreenId: string;
  actionLabel: string;
  stepIndex: number;
  status: "passed" | "failed";
  durationMs: number;
  networkCount: number;
  observedAt: string;
}

export interface RunEvent {
  runId: string;
  seq: number;
  timestamp: string;
  payload: Record<string, unknown> & { kind: string };
}

export interface EvidenceArtifact {
  id: string;
  projectId: string;
  runId: string | null;
  reviewId: string | null;
  kind: string;
  filename: string;
  contentType: string;
  byteLength: number;
  sha256: string;
  createdAt: string;
}

export interface VisualBaseline {
  id: string;
  projectId: string;
  baselineKey: string;
  name: string;
  viewport: Viewport;
  artifactId: string;
  approvedBy: string;
  approvalNote: string | null;
  approvedAt: string;
}

export interface VisualComparison {
  id: string;
  runId: string;
  projectId: string;
  baselineId: string | null;
  baselineKey: string;
  viewport: Viewport;
  actualArtifactId: string;
  baselineArtifactId: string | null;
  diffArtifactId: string | null;
  diffPixels: number;
  totalPixels: number;
  diffRatio: number;
  threshold: number;
  status: "matched" | "diff_detected" | "no_baseline" | "approved";
  createdAt: string;
}

export interface ResponsiveSnapshot {
  id: string;
  preset: "desktop" | "tablet" | "mobile";
  viewport: Viewport;
  artifactId: string;
  capturedAt: string;
  diffArtifactId?: string | null;
  diffRatio?: number | null;
}

export interface Annotation {
  id: string;
  reviewId: string;
  snapshotId: string | null;
  xPercent: number;
  yPercent: number;
  author: string;
  body: string;
  severity: "info" | "warning" | "issue";
  resolved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DesignReview {
  id: string;
  projectId: string;
  title: string;
  targetUrl: string;
  referenceArtifactId: string | null;
  referenceSource: "upload" | "figma" | "none";
  figmaFileKey: string | null;
  figmaNodeId: string | null;
  approvalStatus: "pending" | "changes_requested" | "approved";
  approvalNote: string | null;
  approvedAt: string | null;
  snapshots: ResponsiveSnapshot[];
  annotations?: Annotation[];
  createdAt: string;
  updatedAt: string;
}

export interface ProviderProfile {
  id: string;
  name: string;
  kind: "openai_api" | "anthropic_api" | "openai_compatible" | "chatgpt_oauth";
  baseUrl: string | null;
  model: string;
  enabled: boolean;
  consentSendDom: boolean;
  consentSendScreenshots: boolean;
  hasSecret: boolean;
  secretPreview: string | null;
  oauthAccountEmail: string | null;
  oauthClientId: string | null;
  oauthHostId: string | null;
  oauthPlanUsageEnabled: boolean;
  oauthConnectedAt: string | null;
  createdAt: string;
  updatedAt: string;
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

export interface ProjectDetail {
  project: Project;
  environments: Environment[];
  accounts: TestAccount[];
  suites: Suite[];
  scenarios: Scenario[];
  baselines: VisualBaseline[];
  reviews: DesignReview[];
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

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { error: text || `HTTP ${res.status}` };
  }
  if (!res.ok) {
    const errObj = (parsed ?? {}) as { error?: string; code?: string; manageUsageUrl?: string };
    const err = new Error(errObj.error ?? `Request failed (HTTP ${res.status})`) as Error & {
      code?: string;
      manageUsageUrl?: string;
    };
    err.code = errObj.code;
    err.manageUsageUrl = errObj.manageUsageUrl;
    throw err;
  }
  return parsed as T;
}

export const api = {
  health: () => apiFetch<{ status: string; mode: string; storage: string }>("/api/health"),
  overview: () => apiFetch<WorkspaceOverview>("/api/overview"),
  seedExample: (exampleBaseUrl?: string) =>
    apiFetch<{ created: boolean; project: Project; scenarios: Scenario[] }>("/api/seed-example", {
      method: "POST",
      body: JSON.stringify(exampleBaseUrl ? { exampleBaseUrl } : {}),
    }),

  listProjects: () => apiFetch<{ projects: Project[] }>("/api/projects"),
  getProject: (projectId: string) => apiFetch<ProjectDetail>(`/api/projects/${projectId}`),
  createProject: (input: { name: string; description?: string; repoUrl?: string | null }) =>
    apiFetch<{ project: Project }>("/api/projects", { method: "POST", body: JSON.stringify(input) }),
  deleteProject: (projectId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/projects/${projectId}`, { method: "DELETE" }),

  createEnvironment: (
    projectId: string,
    input: { name: string; baseUrl: string; allowLocalTargets?: boolean },
  ) =>
    apiFetch<{ environment: Environment }>(`/api/projects/${projectId}/environments`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  deleteEnvironment: (envId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/environments/${envId}`, { method: "DELETE" }),

  createAccount: (
    projectId: string,
    input: {
      name: string;
      role: string;
      loginMode: "form" | "sso_manual";
      loginUrl?: string;
      username?: string;
      password?: string;
      usernameSelector?: string;
      passwordSelector?: string;
      submitSelector?: string;
      authCheckUrl?: string | null;
      authCheckSelector?: string | null;
      reuseSession?: boolean;
    },
  ) =>
    apiFetch<{ account: TestAccount }>(`/api/projects/${projectId}/accounts`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateAccountSession: (accountId: string, storageState: string | null) =>
    apiFetch<{ account: TestAccount }>(`/api/accounts/${accountId}/session`, {
      method: "PUT",
      body: JSON.stringify({ storageState, status: storageState ? "valid" : "none" }),
    }),
  deleteAccount: (accountId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/accounts/${accountId}`, { method: "DELETE" }),

  createSuite: (projectId: string, input: { name: string; description?: string }) =>
    apiFetch<{ suite: Suite }>(`/api/projects/${projectId}/suites`, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  createScenario: (suiteId: string, input: Record<string, unknown>) =>
    apiFetch<{ scenario: Scenario }>(`/api/suites/${suiteId}/scenarios`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  deleteScenario: (scenarioId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/scenarios/${scenarioId}`, { method: "DELETE" }),

  listRuns: (projectId?: string) =>
    apiFetch<{ runs: Run[] }>(projectId ? `/api/runs?projectId=${encodeURIComponent(projectId)}` : "/api/runs"),
  createRun: (input: { scenarioId: string; environmentId: string; accountId?: string | null }) =>
    apiFetch<{ run: Run }>("/api/runs", { method: "POST", body: JSON.stringify(input) }),
  getRun: (runId: string) => apiFetch<RunDetail>(`/api/runs/${runId}`),
  cancelRun: (runId: string) => apiFetch<{ run: Run }>(`/api/runs/${runId}/cancel`, { method: "POST" }),
  retryRun: (runId: string) => apiFetch<{ run: Run }>(`/api/runs/${runId}/retry`, { method: "POST" }),
  aiTriageRun: (runId: string, providerId: string) =>
    apiFetch<{ analysis: string; model: string; advisoryNotice: string; sentScreenshot: boolean }>(
      `/api/runs/${runId}/ai-triage`,
      { method: "POST", body: JSON.stringify({ providerId }) },
    ),

  listVisualBaselines: (projectId: string) =>
    apiFetch<{ baselines: VisualBaseline[]; comparisons: VisualComparison[] }>(
      `/api/projects/${projectId}/baselines`,
    ),
  approveVisualComparison: (comparisonId: string, approvalNote?: string) =>
    apiFetch<{ baseline: VisualBaseline; comparison: VisualComparison }>(
      `/api/visual-comparisons/${comparisonId}/approve`,
      { method: "POST", body: JSON.stringify({ approvedBy: "local-reviewer", approvalNote: approvalNote || null }) },
    ),

  listReviews: (projectId: string) =>
    apiFetch<{ reviews: DesignReview[] }>(`/api/projects/${projectId}/reviews`),
  getReview: (reviewId: string) =>
    apiFetch<{ review: DesignReview & { annotations: Annotation[] } }>(`/api/reviews/${reviewId}`),
  createReview: (projectId: string, input: { title: string; targetUrl: string }) =>
    apiFetch<{ review: DesignReview }>(`/api/projects/${projectId}/reviews`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  captureReviewSnapshots: (reviewId: string, accountId?: string) =>
    apiFetch<{ review: DesignReview }>(`/api/reviews/${reviewId}/capture`, {
      method: "POST",
      body: JSON.stringify(accountId ? { accountId } : {}),
    }),
  uploadArtifact: (input: {
    projectId: string;
    reviewId?: string;
    kind: string;
    filename: string;
    contentType: string;
    base64Data: string;
  }) => apiFetch<{ artifact: EvidenceArtifact }>("/api/artifacts", { method: "POST", body: JSON.stringify(input) }),
  updateReviewReference: (
    reviewId: string,
    input: { referenceSource: "upload" | "figma" | "none"; referenceArtifactId: string | null },
  ) =>
    apiFetch<{ review: DesignReview }>(`/api/reviews/${reviewId}/reference`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  importFigmaReference: (reviewId: string, input: { figmaToken: string; fileKey: string; nodeId: string }) =>
    apiFetch<{ review: DesignReview }>(`/api/reviews/${reviewId}/figma-import`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateReviewApproval: (reviewId: string, status: "pending" | "changes_requested" | "approved", note?: string) =>
    apiFetch<{ review: DesignReview }>(`/api/reviews/${reviewId}/approval`, {
      method: "PUT",
      body: JSON.stringify({ status, note: note || null }),
    }),
  createAnnotation: (
    reviewId: string,
    input: { snapshotId?: string | null; xPercent: number; yPercent: number; body: string; severity: "info" | "warning" | "issue" },
  ) =>
    apiFetch<{ annotation: Annotation }>(`/api/reviews/${reviewId}/annotations`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateAnnotation: (annotationId: string, patch: { resolved?: boolean; body?: string }) =>
    apiFetch<{ annotation: Annotation }>(`/api/annotations/${annotationId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteAnnotation: (annotationId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/annotations/${annotationId}`, { method: "DELETE" }),

  listProviders: () => apiFetch<{ providers: ProviderProfile[] }>("/api/providers"),
  createProvider: (input: Record<string, unknown>) =>
    apiFetch<{ provider: ProviderProfile }>("/api/providers", { method: "POST", body: JSON.stringify(input) }),
  updateProvider: (providerId: string, patch: Record<string, unknown>) =>
    apiFetch<{ provider: ProviderProfile }>(`/api/providers/${providerId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteProvider: (providerId: string) =>
    apiFetch<{ deleted: boolean }>(`/api/providers/${providerId}`, { method: "DELETE" }),
  startChatGptOAuth: (providerId?: string) =>
    apiFetch<{ attemptId: string; authorizeUrl: string; redirectUri: string; manageUsageUrl: string }>(
      "/api/providers/chatgpt/start-oauth",
      { method: "POST", body: JSON.stringify(providerId ? { providerId } : {}) },
    ),
  getChatGptOAuthStatus: (attemptId: string) =>
    apiFetch<{ attemptId: string; status: "pending" | "connected" | "error"; providerId: string | null; error: string | null }>(
      `/api/providers/chatgpt/oauth-status/${attemptId}`,
    ),
  listProviderModels: (providerId: string) =>
    apiFetch<{ models: Array<{ id: string; label: string }> }>(`/api/providers/${providerId}/models`, {
      method: "POST",
    }),
  disconnectProvider: (providerId: string) =>
    apiFetch<{ provider: ProviderProfile }>(`/api/providers/${providerId}/disconnect`, { method: "POST" }),
  planScenarioWithAi: (input: { providerId: string; prompt: string; baseUrl: string }) =>
    apiFetch<{ summary: string; steps: BrowserStep[]; model: string }>("/api/ai/plan-scenario", {
      method: "POST",
      body: JSON.stringify(input),
    }),
};

export function artifactContentUrl(artifactId: string): string {
  return `/api/artifacts/${artifactId}/content`;
}
