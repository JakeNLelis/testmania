import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { type BrowserContext, type Page, chromium } from "playwright";
import {
  type AccountId,
  type ArtifactId,
  type ArtifactKind,
  type BrowserStep,
  type Environment,
  type ObservedScreen,
  type ObservedTransition,
  type ProjectId,
  type RunEventPayload,
  type RunId,
  type Scenario,
  type ScreenId,
  type ScopedRedactor,
  type SessionStatus,
  type TestAccount,
  type UrlPolicy,
  type Viewport,
  type VisualBaseline,
  type VisualComparison,
  createId,
  resolveTargetUrl,
  validateTargetDestination,
} from "@testmania/core";
import { installContextUrlGuard } from "./url-guard.js";
import { comparePngBuffers } from "./visual-diff.js";

export interface AccountWithSecrets extends TestAccount {
  secrets: {
    password: string | null;
    sessionStateJson: string | null;
  };
}

export interface BrowserRunCallbacks {
  emit: (payload: RunEventPayload) => Promise<void>;
  saveArtifact: (input: {
    kind: ArtifactKind;
    filename: string;
    contentType: string;
    data: Buffer;
  }) => Promise<ArtifactId>;
  loadArtifactBytes: (artifactId: ArtifactId) => Promise<Buffer | null>;
  recordVisualComparison: (
    input: Omit<VisualComparison, "id" | "createdAt">,
  ) => Promise<VisualComparison>;
  updateAccountSession: (
    accountId: AccountId,
    sessionStateJson: string | null,
    status: SessionStatus,
  ) => Promise<void>;
  signal?: AbortSignal;
}

export interface BrowserRunResult {
  outcome: "passed" | "failed" | "canceled" | "timed_out";
  summary: string;
  errorMessage: string | null;
  storageStateJson: string | null;
}

async function captureMaskedScreenshot(page: Page, fullPage = false): Promise<Buffer> {
  await page.evaluate(() => {
    const inputs = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="password"], [data-sensitive="true"]'),
    );
    for (const el of inputs) {
      el.dataset.tmPrevFilter = el.style.filter;
      el.style.filter = "blur(8px)";
    }
  });
  try {
    return await page.screenshot({ type: "png", fullPage });
  } finally {
    await page
      .evaluate(() => {
        const inputs = Array.from(
          document.querySelectorAll<HTMLInputElement>('input[type="password"], [data-sensitive="true"]'),
        );
        for (const el of inputs) {
          el.style.filter = el.dataset.tmPrevFilter ?? "";
          delete el.dataset.tmPrevFilter;
        }
      })
      .catch(() => {});
  }
}

async function inspectScreenIdentity(page: Page): Promise<{
  url: string;
  title: string;
  heading: string;
  screenKey: string;
  fingerprint: string;
}> {
  const url = page.url();
  const parsed = new URL(url);
  const title = await page.title().catch(() => "");
  const heading = await page
    .locator("h1")
    .first()
    .innerText({ timeout: 1000 })
    .then((t) => t.trim())
    .catch(() => "");
  const screenKey = `${parsed.pathname}${parsed.search ? `?${parsed.searchParams.toString()}` : ""}`;
  const fingerprint = createHash("sha256")
    .update(`${screenKey}|${title}|${heading}`)
    .digest("hex")
    .slice(0, 16);
  return { url, title, heading, screenKey, fingerprint };
}

export async function authenticateContext(params: {
  context: BrowserContext;
  page: Page;
  environment: Environment;
  account: AccountWithSecrets;
  redactor: ScopedRedactor;
  callbacks: BrowserRunCallbacks;
}): Promise<{ ok: true; sessionJson: string } | { ok: false; reason: string }> {
  const { context, page, environment, account, redactor, callbacks } = params;
  if (account.secrets.password) redactor.addSecret(account.secrets.password);

  // If reusing an existing session, verify it is not expired before proceeding
  if (account.reuseSession && account.secrets.sessionStateJson) {
    if (account.authCheckUrl) {
      const checkResolved = resolveTargetUrl(environment.baseUrl, account.authCheckUrl, {
        allowLocalTargets: environment.allowLocalTargets,
      });
      if (checkResolved.ok) {
        const probe = await context.request.get(checkResolved.normalizedUrl);
        if (probe.ok()) {
          await callbacks.emit({
            kind: "log",
            level: "info",
            message: `Reused valid saved session for account "${account.name}" (${account.role})`,
          });
          return { ok: true, sessionJson: account.secrets.sessionStateJson };
        }
        await callbacks.emit({
          kind: "log",
          level: "warn",
          message: `Saved session for "${account.name}" expired (HTTP ${probe.status()} at ${account.authCheckUrl})`,
        });
        await callbacks.updateAccountSession(account.id, null, "expired");
        await context.clearCookies();
      }
    } else {
      return { ok: true, sessionJson: account.secrets.sessionStateJson };
    }
  }

  if (account.loginMode === "sso_manual") {
    return {
      ok: false,
      reason: `SSO account "${account.name}" has no valid saved session. Capture a fresh session interactively via manual SSO sign-in.`,
    };
  }

  if (!account.username || !account.secrets.password) {
    return {
      ok: false,
      reason: `Account "${account.name}" is missing username or password credentials.`,
    };
  }

  const loginUrl = resolveTargetUrl(environment.baseUrl, account.loginUrl || "/login", {
    allowLocalTargets: environment.allowLocalTargets,
  });
  if (!loginUrl.ok) {
    return { ok: false, reason: `Invalid login URL: ${loginUrl.reason}` };
  }

  await page.goto(loginUrl.normalizedUrl, { waitUntil: "networkidle", timeout: 25_000 });
  await page.locator(account.usernameSelector).first().fill(account.username);
  await page.locator(account.passwordSelector).first().fill(account.secrets.password);
  await Promise.all([
    page.waitForLoadState("networkidle").catch(() => {}),
    page.locator(account.submitSelector).first().click(),
  ]);

  if (account.authCheckSelector) {
    try {
      await page.locator(account.authCheckSelector).first().waitFor({ state: "visible", timeout: 10_000 });
    } catch {
      return {
        ok: false,
        reason: `Authentication check selector "${account.authCheckSelector}" did not appear after login for "${account.name}"`,
      };
    }
  } else if (account.authCheckUrl) {
    const checkResolved = resolveTargetUrl(environment.baseUrl, account.authCheckUrl, {
      allowLocalTargets: environment.allowLocalTargets,
    });
    if (checkResolved.ok) {
      const checkRes = await context.request.get(checkResolved.normalizedUrl);
      if (!checkRes.ok()) {
        return {
          ok: false,
          reason: `Post-login auth check failed with HTTP ${checkRes.status()} for "${account.name}"`,
        };
      }
    }
  }

  const freshState = JSON.stringify(await context.storageState());
  if (account.reuseSession) {
    await callbacks.updateAccountSession(account.id, freshState, "valid");
  }
  await callbacks.emit({
    kind: "log",
    level: "info",
    message: `Authenticated test account "${account.name}" (${account.role}) via form login`,
  });
  return { ok: true, sessionJson: freshState };
}

function stepLabel(step: BrowserStep): string {
  switch (step.kind) {
    case "goto":
      return step.label ?? `Navigate to ${step.pathOrUrl}`;
    case "click":
      return step.label ?? `Click ${step.selector}`;
    case "fill":
      return step.label ?? `Fill ${step.selector}`;
    case "select":
      return step.label ?? `Select "${step.value}" in ${step.selector}`;
    case "press":
      return step.label ?? `Press ${step.key}`;
    case "waitFor":
      return step.label ?? `Wait for ${step.selector ?? step.urlIncludes ?? "page"}`;
    case "assertVisible":
      return step.description ?? `Assert visible: ${step.selector}`;
    case "assertText":
      return step.description ?? `Assert text in ${step.selector}`;
    case "assertUrl":
      return step.description ?? `Assert URL ${step.match} "${step.expected}"`;
    case "assertNoConsoleErrors":
      return step.description ?? "Assert zero console or page errors";
    case "assertTouchTargets":
      return step.description ?? `Assert touch targets >= ${step.minPx}px`;
    case "assertNoHorizontalOverflow":
      return step.description ?? "Assert no horizontal overflow";
    case "visualCompare":
      return step.label ?? `Visual baseline compare: ${step.baselineKey}`;
    case "captureScreen":
      return `Capture screen: ${step.label}`;
    default: {
      const _exhaustive: never = step;
      return _exhaustive;
    }
  }
}

function buildUrlPolicy(environment: Environment): UrlPolicy {
  return {
    allowLocalTargets: environment.allowLocalTargets,
    allowedHosts: environment.allowedOrigins.map((o) => {
      try {
        return new URL(o).host;
      } catch {
        return o;
      }
    }),
  };
}

async function sanitizeTraceZip(traceBytes: Buffer, redactor: ScopedRedactor): Promise<Buffer> {
  const zip = await JSZip.loadAsync(traceBytes);
  const textExt = /\.(trace|network|stacks|json|html|txt)$/i;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || !textExt.test(name)) continue;
    const raw = await entry.async("string");
    zip.file(name, redactor.redactText(raw));
  }
  return await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export async function runBrowserScenario(params: {
  runId: RunId;
  projectId: ProjectId;
  scenario: Scenario;
  environment: Environment;
  account: AccountWithSecrets | null;
  baselines: VisualBaseline[];
  redactor: ScopedRedactor;
  callbacks: BrowserRunCallbacks;
}): Promise<BrowserRunResult> {
  const { runId, projectId, scenario, environment, account, baselines, redactor, callbacks } = params;

  if (account?.secrets.password) redactor.addSecret(account.secrets.password);
  for (const step of scenario.browserSteps) {
    if (step.kind === "fill" && step.sensitive) {
      redactor.addSecret(step.value);
    }
  }

  const policy = buildUrlPolicy(environment);
  const viewport: Viewport = scenario.viewport ?? { width: 1280, height: 800 };
  const browser = await chromium.launch({ headless: true });

  const useStoredSession = Boolean(
    account && !scenario.freshSession && account.reuseSession && account.secrets.sessionStateJson,
  );
  const context = await browser.newContext({
    viewport,
    extraHTTPHeaders: environment.defaultHeaders,
    ...(useStoredSession && account?.secrets.sessionStateJson
      ? { storageState: JSON.parse(account.secrets.sessionStateJson) }
      : {}),
  });

  await installContextUrlGuard(context, policy, (blockedUrl, reason) => {
    void callbacks.emit({
      kind: "log",
      level: "warn",
      message: `Blocked browser request to ${redactor.redactText(blockedUrl)}: ${reason}`,
    });
  });

  // Ensure sensitive inputs remain visually masked even during Playwright trace snapshots
  await context.addInitScript(`(() => {
    var maskSensitive = function () {
      var styleId = "tm-sensitive-mask-style";
      if (!document.getElementById(styleId) && document.head) {
        var style = document.createElement("style");
        style.id = styleId;
        style.textContent = 'input[type="password"], [data-sensitive="true"] { filter: blur(8px) !important; -webkit-text-security: disc !important; }';
        document.head.appendChild(style);
      }
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", maskSensitive, { once: true });
    } else {
      maskSensitive();
    }
  })();`);

  const onAbort = () => {
    void context.close().catch(() => {});
    void browser.close().catch(() => {});
  };
  if (callbacks.signal?.aborted) {
    onAbort();
    return {
      outcome: "canceled",
      summary: "Run canceled before starting",
      errorMessage: null,
      storageStateJson: null,
    };
  }
  callbacks.signal?.addEventListener("abort", onAbort, { once: true });

  const tracePath = scenario.captureTrace ? join(tmpdir(), `tm-trace-${runId}.zip`) : null;
  if (tracePath) {
    await context.tracing.start({ screenshots: true, snapshots: true });
  }

  const page = await context.newPage();
  const consoleErrors: Array<{ source: "console" | "pageerror"; message: string }> = [];
  let currentStepIndex = 0;
  let stepNetworkCount = 0;
  let previousScreen: ObservedScreen | null = null;
  let capturedStorageState: string | null = null;

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = redactor.redactText(msg.text());
      consoleErrors.push({ source: "console", message: text });
      void callbacks.emit({
        kind: "console_error",
        stepIndex: currentStepIndex,
        source: "console",
        message: text,
      });
    }
  });
  page.on("pageerror", (err) => {
    const text = redactor.redactText(err.message);
    consoleErrors.push({ source: "pageerror", message: text });
    void callbacks.emit({
      kind: "console_error",
      stepIndex: currentStepIndex,
      source: "pageerror",
      message: text,
    });
  });

  const baseOrigin = new URL(environment.baseUrl).origin;
  const allowedOrigins = new Set([baseOrigin, ...environment.allowedOrigins]);
  page.on("response", (res) => {
    const reqUrl = res.url();
    if (!reqUrl.startsWith("http://") && !reqUrl.startsWith("https://")) return;
    const reqOrigin = new URL(reqUrl).origin;
    if (!allowedOrigins.has(reqOrigin)) return;
    const resourceType = res.request().resourceType();
    if (resourceType !== "fetch" && resourceType !== "xhr" && resourceType !== "document") return;
    stepNetworkCount += 1;
    void callbacks.emit({
      kind: "network_observed",
      stepIndex: currentStepIndex,
      method: res.request().method(),
      url: redactor.redactText(reqUrl),
      status: res.status(),
      durationMs: 0,
    });
  });

  async function recordObservedScreen(stepIdx: number, customLabel?: string): Promise<ObservedScreen> {
    const png = await captureMaskedScreenshot(page, false);
    const identity = await inspectScreenIdentity(page);
    const artifactId = await callbacks.saveArtifact({
      kind: "screenshot",
      filename: `step-${stepIdx + 1}-${identity.fingerprint}.png`,
      contentType: "image/png",
      data: png,
    });
    const screen: ObservedScreen = {
      id: createId<"ScreenId">("scr"),
      runId,
      screenKey: identity.screenKey,
      url: redactor.redactText(identity.url),
      title: redactor.redactText(identity.title || identity.heading || identity.screenKey),
      label: redactor.redactText(customLabel ?? (identity.heading || identity.title || identity.screenKey)),
      fingerprint: identity.fingerprint,
      artifactId,
      viewport,
      stepIndex: stepIdx,
      observedAt: new Date().toISOString(),
    };
    await callbacks.emit({ kind: "screen_observed", screen });
    return screen;
  }

  async function recordTransition(
    from: ObservedScreen | null,
    to: ObservedScreen,
    actionLabel: string,
    stepIdx: number,
    status: "passed" | "failed",
    durationMs: number,
    networkCount: number,
  ): Promise<void> {
    if (!from) return;
    const transition: ObservedTransition = {
      id: createId("trn"),
      runId,
      fromScreenId: from.id,
      toScreenId: to.id,
      actionLabel: redactor.redactText(actionLabel),
      stepIndex: stepIdx,
      status,
      durationMs,
      networkCount,
      observedAt: new Date().toISOString(),
    };
    await callbacks.emit({ kind: "transition_observed", transition });
  }

  let failedSteps = 0;
  let firstError: string | null = null;
  let outcome: BrowserRunResult["outcome"] = "passed";

  try {
    // Authenticate when an account is attached and scenario does not explicitly request a fresh unauthenticated session
    if (account && !scenario.freshSession) {
      const authResult = await authenticateContext({
        context,
        page,
        environment,
        account,
        redactor,
        callbacks,
      });
      if (!authResult.ok) {
        return {
          outcome: "failed",
          summary: "Authentication failed before scenario steps",
          errorMessage: authResult.reason,
          storageStateJson: null,
        };
      }
      capturedStorageState = authResult.sessionJson;
    }

    for (let i = 0; i < scenario.browserSteps.length; i += 1) {
      if (callbacks.signal?.aborted) {
        outcome = "canceled";
        firstError = "Run canceled while executing browser steps";
        break;
      }

      currentStepIndex = i;
      stepNetworkCount = 0;
      const step = scenario.browserSteps[i]!;
      const label = stepLabel(step);
      const startedAt = Date.now();

      await callbacks.emit({
        kind: "step_started",
        stepIndex: i,
        label: redactor.redactText(label),
        stepKind: step.kind,
      });

      try {
        let shouldCaptureScreen = false;
        let customScreenLabel: string | undefined;

        switch (step.kind) {
          case "goto": {
            const target = resolveTargetUrl(environment.baseUrl, step.pathOrUrl, policy);
            if (!target.ok) throw new Error(target.reason);
            const destCheck = await validateTargetDestination(target.normalizedUrl, policy);
            if (!destCheck.ok) throw new Error(destCheck.reason);
            await page.goto(destCheck.normalizedUrl, { waitUntil: "networkidle", timeout: 25_000 });
            shouldCaptureScreen = true;
            customScreenLabel = step.label;
            break;
          }

          case "click": {
            const beforeUrl = page.url();
            await page.locator(step.selector).first().click({ timeout: 15_000 });
            await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
            shouldCaptureScreen = page.url() !== beforeUrl || stepNetworkCount > 0;
            break;
          }

          case "fill": {
            if (step.sensitive) redactor.addSecret(step.value);
            await page.locator(step.selector).first().fill(step.value, { timeout: 15_000 });
            break;
          }

          case "select": {
            await page.locator(step.selector).first().selectOption(step.value, { timeout: 15_000 });
            break;
          }

          case "press": {
            if (step.selector) {
              await page.locator(step.selector).first().press(step.key, { timeout: 15_000 });
            } else {
              await page.keyboard.press(step.key);
            }
            break;
          }

          case "waitFor": {
            const waitTimeout = step.timeoutMs ?? 15_000;
            if (step.urlIncludes) {
              await page.waitForURL((url) => url.toString().includes(step.urlIncludes!), {
                timeout: waitTimeout,
              });
            }
            if (step.selector) {
              await page.locator(step.selector).first().waitFor({ state: "visible", timeout: waitTimeout });
            }
            shouldCaptureScreen = true;
            break;
          }

          case "assertVisible": {
            const visible = await page
              .locator(step.selector)
              .first()
              .isVisible()
              .catch(() => false);
            await callbacks.emit({
              kind: "assertion_result",
              stepIndex: i,
              description: label,
              passed: visible,
              expected: `Element "${step.selector}" visible`,
              actual: visible ? "visible" : "not visible",
            });
            if (!visible) throw new Error(`Element "${step.selector}" is not visible`);
            break;
          }

          case "assertText": {
            const locator = page.locator(step.selector).first();
            await locator.waitFor({ state: "visible", timeout: 10_000 });
            const actual = (await locator.innerText()).trim();
            const passed =
              step.match === "exact" ? actual === step.expected : actual.includes(step.expected);
            await callbacks.emit({
              kind: "assertion_result",
              stepIndex: i,
              description: label,
              passed,
              expected: `${step.match}: "${step.expected}"`,
              actual: `"${actual}"`,
            });
            if (!passed) {
              throw new Error(
                `Text assertion failed on "${step.selector}": expected ${step.match} "${step.expected}", got "${actual}"`,
              );
            }
            break;
          }

          case "assertUrl": {
            const actual = page.url();
            const passed =
              step.match === "exact" ? actual === step.expected : actual.includes(step.expected);
            await callbacks.emit({
              kind: "assertion_result",
              stepIndex: i,
              description: label,
              passed,
              expected: `${step.match}: "${step.expected}"`,
              actual,
            });
            if (!passed) {
              throw new Error(`URL assertion failed: expected ${step.match} "${step.expected}", got "${actual}"`);
            }
            break;
          }

          case "assertNoConsoleErrors": {
            const passed = consoleErrors.length === 0;
            await callbacks.emit({
              kind: "assertion_result",
              stepIndex: i,
              description: label,
              passed,
              expected: "0 console/page errors",
              actual: `${consoleErrors.length} error(s)${consoleErrors[0] ? `: ${consoleErrors[0].message}` : ""}`,
            });
            if (!passed) {
              throw new Error(`Observed ${consoleErrors.length} console/page error(s): ${consoleErrors[0]?.message}`);
            }
            break;
          }

          case "assertTouchTargets": {
            const minPx = step.minPx ?? 24;
            const offenders = await page.evaluate((threshold) => {
              const els = Array.from(
                document.querySelectorAll<HTMLElement>(
                  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"]',
                ),
              );
              const bad: Array<{ text: string; width: number; height: number }> = [];
              for (const el of els) {
                const style = window.getComputedStyle(el);
                if (style.display === "none" || style.visibility === "hidden") continue;
                const rect = el.getBoundingClientRect();
                if (rect.width === 0 || rect.height === 0) continue;
                if (rect.width < threshold || rect.height < threshold) {
                  bad.push({
                    text: (el.innerText || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 40),
                    width: Math.round(rect.width),
                    height: Math.round(rect.height),
                  });
                }
              }
              return bad;
            }, minPx);
            const passed = offenders.length === 0;
            await callbacks.emit({
              kind: "assertion_result",
              stepIndex: i,
              description: label,
              passed,
              expected: `All interactive targets >= ${minPx}×${minPx}px`,
              actual: passed
                ? "All targets conform"
                : `${offenders.length} undersized target(s), e.g. "${offenders[0]!.text}" (${offenders[0]!.width}×${offenders[0]!.height}px)`,
            });
            if (!passed) {
              throw new Error(`WCAG 2.5.8 touch target check failed (${offenders.length} targets below ${minPx}px)`);
            }
            break;
          }

          case "assertNoHorizontalOverflow": {
            const overflow = await page.evaluate(() => ({
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
            }));
            const passed = overflow.scrollWidth <= overflow.innerWidth + 1;
            await callbacks.emit({
              kind: "assertion_result",
              stepIndex: i,
              description: label,
              passed,
              expected: `scrollWidth <= ${overflow.innerWidth}px`,
              actual: `${overflow.scrollWidth}px`,
            });
            if (!passed) {
              throw new Error(
                `Horizontal overflow detected: scrollWidth ${overflow.scrollWidth}px > viewport ${overflow.innerWidth}px`,
              );
            }
            break;
          }

          case "visualCompare": {
            const actualPng = await captureMaskedScreenshot(page, step.fullPage ?? false);
            const actualArtifactId = await callbacks.saveArtifact({
              kind: "screenshot",
              filename: `visual-actual-${step.baselineKey}.png`,
              contentType: "image/png",
              data: actualPng,
            });
            const matchingBaseline = baselines.find(
              (b) =>
                b.baselineKey === step.baselineKey &&
                b.viewport.width === viewport.width &&
                b.viewport.height === viewport.height,
            );

            if (!matchingBaseline) {
              const comp = await callbacks.recordVisualComparison({
                runId,
                projectId,
                baselineId: null,
                baselineKey: step.baselineKey,
                viewport,
                actualArtifactId,
                baselineArtifactId: null,
                diffArtifactId: null,
                diffPixels: 0,
                totalPixels: viewport.width * viewport.height,
                diffRatio: 0,
                threshold: step.threshold ?? 0.01,
                status: "no_baseline",
              });
              await callbacks.emit({
                kind: "visual_compared",
                comparisonId: comp.id,
                baselineKey: step.baselineKey,
                status: "no_baseline",
                diffRatio: 0,
                threshold: step.threshold ?? 0.01,
                actualArtifactId,
                baselineArtifactId: null,
                diffArtifactId: null,
              });
              await callbacks.emit({
                kind: "log",
                level: "info",
                message: `No approved baseline yet for "${step.baselineKey}" (${viewport.width}×${viewport.height}). Approve it in Visual Baselines to enable regression diffs.`,
              });
            } else {
              const baselineBytes = await callbacks.loadArtifactBytes(matchingBaseline.artifactId);
              if (!baselineBytes) {
                throw new Error(`Approved baseline artifact "${matchingBaseline.artifactId}" is missing`);
              }
              const diff = comparePngBuffers(baselineBytes, actualPng, {
                threshold: step.threshold ?? 0.01,
              });
              const diffArtifactId = await callbacks.saveArtifact({
                kind: "visual_diff",
                filename: `visual-diff-${step.baselineKey}.png`,
                contentType: "image/png",
                data: diff.diffPngBuffer,
              });
              const compStatus = diff.matched ? "matched" : "diff_detected";
              const comp = await callbacks.recordVisualComparison({
                runId,
                projectId,
                baselineId: matchingBaseline.id,
                baselineKey: step.baselineKey,
                viewport,
                actualArtifactId,
                baselineArtifactId: matchingBaseline.artifactId,
                diffArtifactId,
                diffPixels: diff.diffPixels,
                totalPixels: diff.totalPixels,
                diffRatio: diff.diffRatio,
                threshold: step.threshold ?? 0.01,
                status: compStatus,
              });
              await callbacks.emit({
                kind: "visual_compared",
                comparisonId: comp.id,
                baselineKey: step.baselineKey,
                status: compStatus,
                diffRatio: diff.diffRatio,
                threshold: step.threshold ?? 0.01,
                actualArtifactId,
                baselineArtifactId: matchingBaseline.artifactId,
                diffArtifactId,
              });
              await callbacks.emit({
                kind: "assertion_result",
                stepIndex: i,
                description: `Visual regression "${step.baselineKey}"`,
                passed: diff.matched,
                expected: `diffRatio <= ${((step.threshold ?? 0.01) * 100).toFixed(2)}%`,
                actual: `${(diff.diffRatio * 100).toFixed(2)}% (${diff.diffPixels} px)`,
              });
              if (!diff.matched) {
                throw new Error(
                  `Visual diff exceeded threshold for "${step.baselineKey}": ${(diff.diffRatio * 100).toFixed(2)}% > ${((step.threshold ?? 0.01) * 100).toFixed(2)}%`,
                );
              }
            }
            break;
          }

          case "captureScreen": {
            shouldCaptureScreen = true;
            customScreenLabel = step.label;
            break;
          }

          default: {
            const _exhaustive: never = step;
            return _exhaustive;
          }
        }

        const durationMs = Date.now() - startedAt;
        let capturedScreenId: ScreenId | undefined;
        if (shouldCaptureScreen && page.url().startsWith("http")) {
          const observed = await recordObservedScreen(i, customScreenLabel);
          capturedScreenId = observed.id;
          if (previousScreen && previousScreen.fingerprint !== observed.fingerprint) {
            await recordTransition(previousScreen, observed, label, i, "passed", durationMs, stepNetworkCount);
          }
          previousScreen = observed;
        }

        await callbacks.emit({
          kind: "step_completed",
          stepIndex: i,
          label: redactor.redactText(label),
          status: "passed",
          durationMs,
          screenId: capturedScreenId,
        });
      } catch (error) {
        if (callbacks.signal?.aborted) {
          outcome = "canceled";
          firstError = "Run canceled while executing browser steps";
          await callbacks.emit({
            kind: "step_completed",
            stepIndex: i,
            label: redactor.redactText(label),
            status: "failed",
            durationMs: Date.now() - startedAt,
            error: "Run canceled",
          });
          break;
        }
        const durationMs = Date.now() - startedAt;
        const message = redactor.redactText(error instanceof Error ? error.message : String(error));
        failedSteps += 1;
        firstError ??= message;

        let failureScreenId: ScreenId | undefined;
        if (page.url().startsWith("http")) {
          const failScreen = await recordObservedScreen(i, `Failure: ${label}`).catch(() => null);
          if (failScreen) {
            failureScreenId = failScreen.id;
            await recordTransition(previousScreen, failScreen, label, i, "failed", durationMs, stepNetworkCount);
            previousScreen = failScreen;
          }
        }

        await callbacks.emit({
          kind: "step_completed",
          stepIndex: i,
          label: redactor.redactText(label),
          status: "failed",
          durationMs,
          error: message,
          screenId: failureScreenId,
        });
        // Stop journey on first failing step so downstream dependent steps don't cascade misleadingly
        outcome = "failed";
        break;
      }
    }

    if (outcome === "passed" && failedSteps > 0) {
      outcome = "failed";
    }

    return {
      outcome,
      summary:
        outcome === "passed"
          ? `Passed all ${scenario.browserSteps.length} browser steps`
          : outcome === "canceled"
            ? "Run canceled"
            : `Failed: ${firstError ?? "browser step error"}`,
      errorMessage: firstError,
      storageStateJson: capturedStorageState,
    };
  } finally {
    callbacks.signal?.removeEventListener("abort", onAbort);
    if (tracePath) {
      try {
        await context.tracing.stop({ path: tracePath });
        const rawTraceBytes = await readFile(tracePath);
        const sanitizedBytes = await sanitizeTraceZip(rawTraceBytes, redactor);
        const traceArtifactId = await callbacks.saveArtifact({
          kind: "trace",
          filename: `run-${runId}.trace.zip`,
          contentType: "application/zip",
          data: sanitizedBytes,
        });
        await callbacks.emit({
          kind: "artifact_saved",
          artifactId: traceArtifactId,
          artifactKind: "trace",
          filename: `run-${runId}.trace.zip`,
        });
      } catch {
        // Ignore trace save failures during teardown
      } finally {
        await rm(tracePath, { force: true }).catch(() => {});
      }
    }
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
