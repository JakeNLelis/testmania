import { createHash } from "node:crypto";
import { chromium } from "playwright";
import {
  type Environment,
  type ObservedScreen,
  type ObservedTransition,
  type ProjectId,
  type RunId,
  type Scenario,
  type ScopedRedactor,
  type UrlPolicy,
  type Viewport,
  createId,
  resolveTargetUrl,
  validateTargetDestination,
} from "@testmania/core";
import { type AccountWithSecrets, type BrowserRunCallbacks, authenticateContext } from "./browser-runner.js";
import { installContextUrlGuard } from "./url-guard.js";

const UNSAFE_LINK_PATTERN = /\b(logout|sign\s*out|delete|destroy|remove|reset|revoke|billing|pay|purchase)\b/i;

export interface DiscoveryRunResult {
  outcome: "passed" | "failed" | "canceled";
  summary: string;
  errorMessage: string | null;
  discoveredUrls: string[];
}

/**
 * DOM-first Playwright crawler that discovers reachable same-origin screens,
 * captures real screenshots + observed transitions, and audits real DOM WCAG 2.5.8,
 * horizontal overflow, missing labels/alt attributes, and broken images.
 */
export async function runDiscoveryScenario(params: {
  runId: RunId;
  projectId: ProjectId;
  scenario: Scenario;
  environment: Environment;
  account: AccountWithSecrets | null;
  redactor: ScopedRedactor;
  callbacks: BrowserRunCallbacks;
}): Promise<DiscoveryRunResult> {
  const { runId, scenario, environment, account, redactor, callbacks } = params;
  const config = scenario.discoveryConfig ?? {
    startPath: "/",
    maxPages: 6,
    maxDepth: 2,
    includeTouchTargetAudit: true,
    includeOverflowAudit: true,
    includeA11yAudit: true,
    allowFormSubmission: false,
  };
  const policy: UrlPolicy = {
    allowLocalTargets: environment.allowLocalTargets,
    allowedHosts: environment.allowedOrigins.map((o) => {
      try {
        return new URL(o).host;
      } catch {
        return o;
      }
    }),
  };
  const viewport: Viewport = scenario.viewport ?? { width: 1280, height: 800 };
  const baseOrigin = new URL(environment.baseUrl).origin;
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

  await installContextUrlGuard(context, policy);

  const onAbort = () => {
    void context.close().catch(() => {});
    void browser.close().catch(() => {});
  };
  if (callbacks.signal?.aborted) {
    onAbort();
    return { outcome: "canceled", summary: "Discovery canceled", errorMessage: null, discoveredUrls: [] };
  }
  callbacks.signal?.addEventListener("abort", onAbort, { once: true });

  const page = await context.newPage();
  const visited = new Map<string, ObservedScreen>();
  const queue: Array<{ url: string; depth: number; fromScreen: ObservedScreen | null; actionLabel: string }> = [];
  let failedSteps = 0;
  let firstError: string | null = null;

  try {
    if (account && !scenario.freshSession) {
      const auth = await authenticateContext({
        context,
        page,
        environment,
        account,
        redactor,
        callbacks,
      });
      if (!auth.ok) {
        return {
          outcome: "failed",
          summary: "Discovery authentication failed",
          errorMessage: auth.reason,
          discoveredUrls: [],
        };
      }
    }

    const startResolved = resolveTargetUrl(environment.baseUrl, config.startPath, {
      allowLocalTargets: environment.allowLocalTargets,
    });
    if (!startResolved.ok) {
      return {
        outcome: "failed",
        summary: "Invalid discovery start URL",
        errorMessage: startResolved.reason,
        discoveredUrls: [],
      };
    }

    queue.push({ url: startResolved.normalizedUrl, depth: 0, fromScreen: null, actionLabel: `Open ${config.startPath}` });
    let stepIndex = 0;

    while (queue.length > 0 && visited.size < config.maxPages) {
      if (callbacks.signal?.aborted) {
        return {
          outcome: "canceled",
          summary: "Discovery canceled",
          errorMessage: null,
          discoveredUrls: Array.from(visited.keys()),
        };
      }

      const next = queue.shift()!;
      const normalized = new URL(next.url);
      const canonical = `${normalized.origin}${normalized.pathname}`;
      if (visited.has(canonical)) continue;

      const startedAt = Date.now();
      await callbacks.emit({
        kind: "step_started",
        stepIndex,
        label: `Discover ${normalized.pathname}`,
        stepKind: "discovery",
      });

      try {
        await page.goto(next.url, { waitUntil: "networkidle", timeout: 20_000 });
        const landedUrl = new URL(page.url());
        const landedCanonical = `${landedUrl.origin}${landedUrl.pathname}`;
        const title = await page.title().catch(() => landedUrl.pathname);
        const heading = await page
          .locator("h1")
          .first()
          .innerText({ timeout: 1000 })
          .then((t) => t.trim())
          .catch(() => title);

        const png = await page.screenshot({ type: "png", fullPage: false });
        const fingerprint = createHash("sha256")
          .update(`${landedUrl.pathname}|${title}|${heading}`)
          .digest("hex")
          .slice(0, 16);
        const artifactId = await callbacks.saveArtifact({
          kind: "screenshot",
          filename: `discover-${stepIndex + 1}-${fingerprint}.png`,
          contentType: "image/png",
          data: png,
        });

        const screen: ObservedScreen = {
          id: createId("scr"),
          runId,
          screenKey: landedUrl.pathname,
          url: redactor.redactText(landedUrl.toString()),
          title: redactor.redactText(title),
          label: redactor.redactText(heading || title || landedUrl.pathname),
          fingerprint,
          artifactId,
          viewport,
          stepIndex,
          observedAt: new Date().toISOString(),
        };
        visited.set(canonical, screen);
        visited.set(landedCanonical, screen);
        await callbacks.emit({ kind: "screen_observed", screen });

        if (next.fromScreen) {
          const transition: ObservedTransition = {
            id: createId("trn"),
            runId,
            fromScreenId: next.fromScreen.id,
            toScreenId: screen.id,
            actionLabel: next.actionLabel,
            stepIndex,
            status: "passed",
            durationMs: Date.now() - startedAt,
            networkCount: 1,
            observedAt: new Date().toISOString(),
          };
          await callbacks.emit({ kind: "transition_observed", transition });
        }

        // Real DOM audits (touch targets, horizontal overflow, basic a11y, broken images)
        const audit = await page.evaluate(
          ({ checkTouch, checkOverflow, checkA11y }) => {
            const issues: Array<{
              category: "touch_target" | "overflow" | "a11y" | "broken_asset";
              severity: "info" | "warning" | "error";
              message: string;
              selector?: string;
            }> = [];

            if (checkOverflow && document.documentElement.scrollWidth > window.innerWidth + 1) {
              issues.push({
                category: "overflow",
                severity: "warning",
                message: `Horizontal overflow: scrollWidth ${document.documentElement.scrollWidth}px > ${window.innerWidth}px`,
              });
            }

            if (checkTouch) {
              const interactive = Array.from(
                document.querySelectorAll<HTMLElement>('button, a[href], input:not([type="hidden"]), select'),
              );
              let smallCount = 0;
              for (const el of interactive) {
                const rect = el.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0 && (rect.width < 24 || rect.height < 24)) {
                  smallCount += 1;
                }
              }
              if (smallCount > 0) {
                issues.push({
                  category: "touch_target",
                  severity: "warning",
                  message: `${smallCount} interactive element(s) smaller than WCAG 2.5.8 24×24px minimum`,
                });
              }
            }

            if (checkA11y) {
              const unlabeledInputs = Array.from(
                document.querySelectorAll<HTMLInputElement>('input:not([type="hidden"]), select, textarea'),
              ).filter((el) => {
                if (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")) return false;
                if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) return false;
                return !el.closest("label");
              });
              if (unlabeledInputs.length > 0) {
                issues.push({
                  category: "a11y",
                  severity: "error",
                  message: `${unlabeledInputs.length} form control(s) missing programmatic <label> or aria-label`,
                });
              }

              const missingAlt = Array.from(document.querySelectorAll<HTMLImageElement>("img")).filter(
                (img) => !img.hasAttribute("alt"),
              );
              if (missingAlt.length > 0) {
                issues.push({
                  category: "a11y",
                  severity: "warning",
                  message: `${missingAlt.length} image(s) missing alt attribute`,
                });
              }

              const brokenImgs = Array.from(document.querySelectorAll<HTMLImageElement>("img")).filter(
                (img) => img.complete && img.naturalWidth === 0,
              );
              if (brokenImgs.length > 0) {
                issues.push({
                  category: "broken_asset",
                  severity: "error",
                  message: `${brokenImgs.length} broken image asset(s) with naturalWidth === 0`,
                });
              }
            }

            const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]")).map((a) => ({
              href: a.href,
              label: (a.innerText || a.getAttribute("aria-label") || a.getAttribute("href") || "").trim(),
            }));

            return { issues, links };
          },
          {
            checkTouch: config.includeTouchTargetAudit,
            checkOverflow: config.includeOverflowAudit,
            checkA11y: config.includeA11yAudit,
          },
        );

        await callbacks.emit({
          kind: "discovery_finding",
          url: redactor.redactText(landedUrl.toString()),
          category: "screen",
          severity: "info",
          message: `Discovered screen "${screen.label}" with ${audit.links.length} link(s)`,
        });

        for (const issue of audit.issues) {
          await callbacks.emit({
            kind: "discovery_finding",
            url: redactor.redactText(landedUrl.toString()),
            category: issue.category,
            severity: issue.severity,
            message: issue.message,
            selector: issue.selector,
          });
        }

        if (next.depth < config.maxDepth) {
          for (const link of audit.links) {
            if (!link.href.startsWith("http://") && !link.href.startsWith("https://")) continue;
            if (UNSAFE_LINK_PATTERN.test(link.label) || UNSAFE_LINK_PATTERN.test(link.href)) continue;
            const parsedLink = new URL(link.href);
            if (parsedLink.origin !== baseOrigin) continue;
            const linkCanonical = `${parsedLink.origin}${parsedLink.pathname}`;
            if (!visited.has(linkCanonical)) {
              queue.push({
                url: link.href,
                depth: next.depth + 1,
                fromScreen: screen,
                actionLabel: link.label ? `Link: ${link.label}` : `Navigate ${parsedLink.pathname}`,
              });
            }
          }
        }

        await callbacks.emit({
          kind: "step_completed",
          stepIndex,
          label: `Discover ${landedUrl.pathname}`,
          status: "passed",
          durationMs: Date.now() - startedAt,
          screenId: screen.id,
        });
      } catch (error) {
        if (callbacks.signal?.aborted) {
          await callbacks.emit({
            kind: "step_completed",
            stepIndex,
            label: `Discover ${normalized.pathname}`,
            status: "failed",
            durationMs: Date.now() - startedAt,
            error: "Discovery canceled",
          });
          return {
            outcome: "canceled",
            summary: "Discovery canceled",
            errorMessage: null,
            discoveredUrls: Array.from(visited.keys()),
          };
        }
        const message = redactor.redactText(error instanceof Error ? error.message : String(error));
        failedSteps += 1;
        firstError ??= message;
        await callbacks.emit({
          kind: "step_completed",
          stepIndex,
          label: `Discover ${normalized.pathname}`,
          status: "failed",
          durationMs: Date.now() - startedAt,
          error: message,
        });
      }
      stepIndex += 1;
    }

    const failed = failedSteps > 0 || visited.size === 0;
    return {
      outcome: failed ? "failed" : "passed",
      summary: failed
        ? `Discovery failed (${failedSteps} step error(s)): ${firstError ?? "no screens discovered"}`
        : `Discovered ${visited.size} unique screen(s) from ${config.startPath}`,
      errorMessage: failed ? (firstError ?? "No screens were discovered") : null,
      discoveredUrls: Array.from(visited.keys()),
    };
  } finally {
    callbacks.signal?.removeEventListener("abort", onAbort);
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
