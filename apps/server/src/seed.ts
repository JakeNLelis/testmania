import type { Project, Scenario } from "@testmania/core";
import type { TestmaniaRepository } from "./storage/types.js";

export interface SeedResult {
  created: boolean;
  project: Project;
  scenarios: Scenario[];
}

export function seedExampleWorkspace(
  repo: TestmaniaRepository,
  exampleBaseUrl = process.env.TESTMANIA_EXAMPLE_APP_URL ?? "http://127.0.0.1:43199",
): SeedResult {
  const existing = repo
    .listProjects()
    .find((project) => project.name === "Pulseboard Example App");
  if (existing) {
    return {
      created: false,
      project: existing,
      scenarios: repo.listScenarios(existing.id),
    };
  }

  const project = repo.createProject({
    name: "Pulseboard Example App",
    description:
      "Bundled local example application for end-to-end browser, API, authentication, discovery, and visual regression verification without external services.",
    repoUrl: "https://github.com/JakeNLelis/testmania",
  });

  repo.createEnvironment(project.id, {
    name: "Local Example App",
    baseUrl: exampleBaseUrl,
    allowedOrigins: [new URL(exampleBaseUrl).origin],
    defaultHeaders: {},
    allowLocalTargets: true,
  });

  const adminAccount = repo.createTestAccount(project.id, {
    name: "Avery Admin (Synthetic)",
    role: "admin",
    loginMode: "form",
    loginUrl: "/login",
    username: "admin@demo.test",
    password: "AdminPass!2026",
    usernameSelector: "#email",
    passwordSelector: "#password",
    submitSelector: '[data-testid="login-submit"]',
    authCheckUrl: "/api/auth/me",
    authCheckSelector: '[data-testid="user-session"]',
    reuseSession: true,
  });

  const viewerAccount = repo.createTestAccount(project.id, {
    name: "Val Viewer (Read-only)",
    role: "viewer",
    loginMode: "form",
    loginUrl: "/login",
    username: "viewer@demo.test",
    password: "ViewerPass!2026",
    usernameSelector: "#email",
    passwordSelector: "#password",
    submitSelector: '[data-testid="login-submit"]',
    authCheckUrl: "/api/auth/me",
    authCheckSelector: '[data-testid="user-session"]',
    reuseSession: true,
  });

  const journeySuite = repo.createSuite(project.id, {
    name: "Core User Journeys",
    description: "Authenticated browser journeys, login flow verification, and failure evidence checks.",
  });

  const apiSuite = repo.createSuite(project.id, {
    name: "Backend REST API Checks",
    description: "Playwright APIRequestContext checks against Pulseboard REST endpoints.",
  });

  const discoverySuite = repo.createSuite(project.id, {
    name: "Automated App Discovery",
    description: "DOM-first screen crawler and WCAG 2.5.8 / layout overflow inspection.",
  });

  const scenarios: Scenario[] = [];

  scenarios.push(
    repo.createScenario(project.id, journeySuite.id, {
      name: "Authenticated Dashboard & Task Creation (Passing)",
      description:
        "Signs in as admin, verifies KPIs, creates a task, opens task detail, checks visual baseline, and verifies settings access.",
      kind: "browser",
      accountId: adminAccount.id,
      freshSession: false,
      timeoutMs: 60_000,
      maxRetries: 1,
      captureTrace: true,
      viewport: { width: 1280, height: 800 },
      browserSteps: [
        { kind: "goto", pathOrUrl: "/", label: "Open Dashboard" },
        { kind: "assertVisible", selector: '[data-testid="dashboard-heading"]', description: "Dashboard heading visible" },
        { kind: "assertNoHorizontalOverflow", description: "No horizontal overflow on Dashboard" },
        { kind: "assertTouchTargets", minPx: 24, description: "WCAG 2.5.8 touch targets >= 24px" },
        { kind: "visualCompare", baselineKey: "pulseboard-dashboard", threshold: 0.02, label: "Compare Dashboard baseline" },
        { kind: "click", selector: '[data-testid="go-tasks"]', label: "Navigate to Tasks" },
        { kind: "waitFor", urlIncludes: "/tasks", selector: '[data-testid="tasks-heading"]', label: "Wait for Tasks page" },
        { kind: "assertText", selector: '[data-testid="release-ready-banner"]', expected: "Release pipeline ready", match: "contains" },
        { kind: "fill", selector: "#task-title", value: "Review screen map transitions", label: "Enter task title" },
        { kind: "select", selector: "#task-priority", value: "high", label: "Select high priority" },
        { kind: "click", selector: '[data-testid="create-task-submit"]', label: "Submit new task" },
        { kind: "assertText", selector: "#task-feedback", expected: "Review screen map transitions", match: "contains" },
        { kind: "click", selector: 'a[href="/tasks/task-101"]', label: "Open task detail" },
        { kind: "assertVisible", selector: '[data-testid="task-detail-title"]', description: "Task detail renders" },
        { kind: "click", selector: 'a[href="/settings"]', label: "Open Workspace Settings" },
        { kind: "assertVisible", selector: '[data-testid="save-settings"]', description: "Admin can access settings form" },
        { kind: "assertNoConsoleErrors", description: "No browser console or uncaught page errors" },
      ],
    }),
  );

  scenarios.push(
    repo.createScenario(project.id, journeySuite.id, {
      name: "Login Flow & Invalid Credentials Check (Fresh Session)",
      description:
        "Always starts without saved cookies to test invalid password rejection followed by valid sign-in.",
      kind: "browser",
      accountId: null,
      freshSession: true,
      timeoutMs: 60_000,
      maxRetries: 0,
      captureTrace: false,
      viewport: { width: 1280, height: 800 },
      browserSteps: [
        { kind: "goto", pathOrUrl: "/login", label: "Open Login page" },
        { kind: "fill", selector: "#email", value: "admin@demo.test", label: "Fill email" },
        { kind: "fill", selector: "#password", value: "WrongPassword!", sensitive: true, label: "Fill invalid password" },
        { kind: "click", selector: '[data-testid="login-submit"]', label: "Submit invalid credentials" },
        { kind: "assertText", selector: "#login-error", expected: "Invalid email or password", match: "contains" },
        { kind: "fill", selector: "#password", value: "AdminPass!2026", sensitive: true, label: "Fill valid password" },
        { kind: "click", selector: '[data-testid="login-submit"]', label: "Submit valid credentials" },
        { kind: "waitFor", urlIncludes: "/", selector: '[data-testid="dashboard-heading"]', label: "Land on Dashboard" },
        { kind: "assertVisible", selector: '[data-testid="user-session"]', description: "Session header visible" },
      ],
    }),
  );

  scenarios.push(
    repo.createScenario(project.id, journeySuite.id, {
      name: "Tasks Release Banner Check (Intentional Failure Evidence)",
      description:
        "Navigates to /tasks?regression=broken-assert so a real assertion fails with inspectable screenshot and network evidence.",
      kind: "browser",
      accountId: viewerAccount.id,
      freshSession: false,
      timeoutMs: 60_000,
      maxRetries: 0,
      captureTrace: false,
      viewport: { width: 1280, height: 800 },
      browserSteps: [
        { kind: "goto", pathOrUrl: "/tasks?regression=broken-assert", label: "Open degraded Tasks page" },
        { kind: "assertVisible", selector: '[data-testid="tasks-heading"]', description: "Tasks heading exists" },
        {
          kind: "assertText",
          selector: '[data-testid="tasks-heading"]',
          expected: "Tasks Backlog",
          match: "exact",
          description: "Expect normal Tasks Backlog heading (fails under regression flag)",
        },
      ],
    }),
  );

  scenarios.push(
    repo.createScenario(project.id, apiSuite.id, {
      name: "Pulseboard Auth & Tasks REST API Contract",
      description: "Verifies health, unauthorized rejection, login, task listing, and latency via Playwright APIRequestContext.",
      kind: "api",
      accountId: adminAccount.id,
      freshSession: false,
      timeoutMs: 30_000,
      maxRetries: 0,
      captureTrace: false,
      apiSteps: [
        {
          name: "Health endpoint returns ok",
          method: "GET",
          pathOrUrl: "/api/health",
          assertions: [
            { kind: "status", expected: 200 },
            { kind: "jsonPathEquals", path: "status", expected: "ok" },
            { kind: "maxLatencyMs", maxMs: 2000 },
          ],
        },
        {
          name: "Unauthenticated /api/tasks returns 401",
          method: "GET",
          pathOrUrl: "/api/tasks",
          useAccountSession: false,
          assertions: [{ kind: "status", expected: 401 }],
        },
        {
          name: "Authenticated /api/tasks returns task list",
          method: "GET",
          pathOrUrl: "/api/tasks",
          useAccountSession: true,
          assertions: [
            { kind: "status", expected: 200 },
            { kind: "jsonPathTruthy", path: "tasks" },
          ],
        },
      ],
    }),
  );

  scenarios.push(
    repo.createScenario(project.id, discoverySuite.id, {
      name: "Pulseboard Full-App Screen Discovery",
      description: "Crawls reachable same-origin screens as admin, maps observed links, and audits touch targets & accessibility.",
      kind: "discovery",
      accountId: adminAccount.id,
      freshSession: false,
      timeoutMs: 90_000,
      maxRetries: 0,
      captureTrace: false,
      viewport: { width: 1280, height: 800 },
      discoveryConfig: {
        startPath: "/",
        maxPages: 6,
        maxDepth: 2,
        includeTouchTargetAudit: true,
        includeOverflowAudit: true,
        includeA11yAudit: true,
        allowFormSubmission: false,
      },
    }),
  );

  return { created: true, project, scenarios };
}
