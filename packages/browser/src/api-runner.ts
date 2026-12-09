import { request as playwrightRequest } from "playwright";
import {
  type ApiAssertion,
  type Environment,
  type RunEventPayload,
  type Scenario,
  ScopedRedactor,
  resolveTargetUrl,
} from "@testmania/core";

export interface ApiRunCallbacks {
  emit: (payload: RunEventPayload) => Promise<void>;
  signal: AbortSignal;
}

export interface ApiRunResult {
  outcome: "passed" | "failed" | "canceled";
  summary: string;
  errorMessage: string | null;
}

function readJsonPath(data: unknown, path: string): unknown {
  const segments = path.split(".").filter(Boolean);
  let current: unknown = data;
  for (const seg of segments) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const idx = Number(seg);
      current = Number.isInteger(idx) ? current[idx] : undefined;
    } else if (typeof current === "object") {
      current = (current as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return current;
}

function evaluateApiAssertion(
  assertion: ApiAssertion,
  response: { status: number; headers: Record<string, string>; json: unknown; durationMs: number },
): { passed: boolean; description: string; expected: string; actual: string } {
  switch (assertion.kind) {
    case "status":
      return {
        passed: response.status === assertion.expected,
        description: `HTTP status equals ${assertion.expected}`,
        expected: String(assertion.expected),
        actual: String(response.status),
      };
    case "jsonPathEquals": {
      const actual = readJsonPath(response.json, assertion.path);
      return {
        passed: JSON.stringify(actual) === JSON.stringify(assertion.expected),
        description: `JSON path "${assertion.path}" equals expected`,
        expected: JSON.stringify(assertion.expected),
        actual: JSON.stringify(actual),
      };
    }
    case "jsonPathTruthy": {
      const actual = readJsonPath(response.json, assertion.path);
      const passed = Array.isArray(actual) ? actual.length >= 0 : Boolean(actual);
      return {
        passed,
        description: `JSON path "${assertion.path}" is present`,
        expected: "truthy / defined",
        actual: actual === undefined ? "undefined" : typeof actual,
      };
    }
    case "headerContains": {
      const found = Object.entries(response.headers).find(
        ([key]) => key.toLowerCase() === assertion.header.toLowerCase(),
      );
      const value = found?.[1] ?? "";
      return {
        passed: value.toLowerCase().includes(assertion.expected.toLowerCase()),
        description: `Header "${assertion.header}" contains "${assertion.expected}"`,
        expected: assertion.expected,
        actual: value || "<missing>",
      };
    }
    case "maxLatencyMs":
      return {
        passed: response.durationMs <= assertion.maxMs,
        description: `Latency ≤ ${assertion.maxMs}ms`,
        expected: `<= ${assertion.maxMs}ms`,
        actual: `${response.durationMs}ms`,
      };
    default: {
      const _exhaustive: never = assertion;
      return _exhaustive;
    }
  }
}

/**
 * Standalone backend/API scenario executor backed by Playwright APIRequestContext.
 * Supports shared browser storageState cookies when requested, without launching a browser window.
 */
export async function runApiScenario(params: {
  scenario: Scenario;
  environment: Environment;
  storageStateJson?: string | null;
  redactor: ScopedRedactor;
  callbacks: ApiRunCallbacks;
}): Promise<ApiRunResult> {
  const { scenario, environment, storageStateJson, redactor, callbacks } = params;
  const anonContext = await playwrightRequest.newContext({
    baseURL: environment.baseUrl,
    extraHTTPHeaders: environment.defaultHeaders,
  });
  const authContext = storageStateJson
    ? await playwrightRequest.newContext({
        baseURL: environment.baseUrl,
        extraHTTPHeaders: environment.defaultHeaders,
        storageState: JSON.parse(storageStateJson),
      })
    : null;

  let failedCount = 0;
  let firstError: string | null = null;

  try {
    for (let i = 0; i < scenario.apiSteps.length; i += 1) {
      if (callbacks.signal.aborted) {
        return { outcome: "canceled", summary: "API run canceled", errorMessage: null };
      }
      const step = scenario.apiSteps[i]!;
      await callbacks.emit({
        kind: "step_started",
        stepIndex: i,
        label: step.name,
        stepKind: `api:${step.method}`,
      });

      const resolved = resolveTargetUrl(environment.baseUrl, step.pathOrUrl, {
        allowLocalTargets: environment.allowLocalTargets,
      });
      if (!resolved.ok) {
        failedCount += 1;
        firstError ??= resolved.reason;
        await callbacks.emit({
          kind: "step_completed",
          stepIndex: i,
          label: step.name,
          status: "failed",
          durationMs: 0,
          error: resolved.reason,
        });
        continue;
      }

      const ctx = step.useAccountSession ? authContext ?? anonContext : anonContext;
      const startedAt = Date.now();
      try {
        const res = await ctx.fetch(resolved.normalizedUrl, {
          method: step.method,
          headers: step.headers,
          data: step.body,
          timeout: Math.min(scenario.timeoutMs, 30_000),
        });
        const durationMs = Date.now() - startedAt;
        const text = await res.text();
        let json: unknown = undefined;
        try {
          json = JSON.parse(text);
        } catch {
          // Non-JSON response body
        }

        const headers = res.headers();
        await callbacks.emit({
          kind: "network_observed",
          stepIndex: i,
          method: step.method,
          url: redactor.redactText(resolved.normalizedUrl),
          status: res.status(),
          durationMs,
          responsePreview: redactor.redactText(text.slice(0, 400)),
        });

        let stepFailed = false;
        let stepError: string | undefined;
        for (const assertion of step.assertions) {
          const check = evaluateApiAssertion(assertion, {
            status: res.status(),
            headers,
            json,
            durationMs,
          });
          await callbacks.emit({
            kind: "assertion_result",
            stepIndex: i,
            description: check.description,
            passed: check.passed,
            expected: redactor.redactText(check.expected),
            actual: redactor.redactText(check.actual),
          });
          if (!check.passed) {
            stepFailed = true;
            stepError ??= `${check.description}: expected ${check.expected}, got ${check.actual}`;
          }
        }

        if (stepFailed) {
          failedCount += 1;
          firstError ??= stepError ?? "API assertion failed";
        }
        await callbacks.emit({
          kind: "step_completed",
          stepIndex: i,
          label: step.name,
          status: stepFailed ? "failed" : "passed",
          durationMs,
          error: stepError,
        });
      } catch (error) {
        const durationMs = Date.now() - startedAt;
        const message = redactor.redactText(error instanceof Error ? error.message : String(error));
        failedCount += 1;
        firstError ??= message;
        await callbacks.emit({
          kind: "step_completed",
          stepIndex: i,
          label: step.name,
          status: "failed",
          durationMs,
          error: message,
        });
      }
    }

    return {
      outcome: failedCount === 0 ? "passed" : "failed",
      summary:
        failedCount === 0
          ? `All ${scenario.apiSteps.length} API step(s) passed`
          : `${failedCount} of ${scenario.apiSteps.length} API step(s) failed`,
      errorMessage: firstError,
    };
  } finally {
    await anonContext.dispose();
    if (authContext) await authContext.dispose();
  }
}
