import { request as playwrightRequest } from "playwright";
import {
  type ApiAssertion,
  type Environment,
  type RunEventPayload,
  type Scenario,
  ScopedRedactor,
  type UrlPolicy,
  resolveTargetUrl,
} from "@testmania/core";
import { fetchWithRedirectPolicy } from "./url-guard.js";

export interface ApiRunCallbacks {
  emit: (payload: RunEventPayload) => Promise<void>;
  signal?: AbortSignal;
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
 * Never falls back to anonymous requests when `useAccountSession` is true, enforces
 * URL/DNS/redirect destination policy on every hop, and redacts all emitted/persisted failures.
 */
export async function runApiScenario(params: {
  scenario: Scenario;
  environment: Environment;
  storageStateJson?: string | null;
  redactor: ScopedRedactor;
  callbacks: ApiRunCallbacks;
}): Promise<ApiRunResult> {
  const { scenario, environment, storageStateJson, redactor, callbacks } = params;

  for (const [k, v] of Object.entries(environment.defaultHeaders)) {
    if (/authorization|cookie|token|secret|key/i.test(k)) {
      redactor.addSecret(v);
    }
  }
  for (const step of scenario.apiSteps) {
    for (const [k, v] of Object.entries(step.headers ?? {})) {
      if (/authorization|cookie|token|secret|key/i.test(k)) {
        redactor.addSecret(v);
      }
    }
  }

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
      if (callbacks.signal?.aborted) {
        return { outcome: "canceled", summary: "API run canceled", errorMessage: null };
      }
      const step = scenario.apiSteps[i]!;
      await callbacks.emit({
        kind: "step_started",
        stepIndex: i,
        label: step.name,
        stepKind: `api:${step.method}`,
      });

      if (step.useAccountSession && !authContext) {
        const msg = `Authentication required for API step "${step.name}", but no valid account session is available`;
        failedCount += 1;
        firstError ??= msg;
        await callbacks.emit({
          kind: "step_completed",
          stepIndex: i,
          label: step.name,
          status: "failed",
          durationMs: 0,
          error: msg,
        });
        continue;
      }

      const resolved = resolveTargetUrl(environment.baseUrl, step.pathOrUrl, policy);
      if (!resolved.ok) {
        const safeReason = redactor.redactText(resolved.reason);
        failedCount += 1;
        firstError ??= safeReason;
        await callbacks.emit({
          kind: "step_completed",
          stepIndex: i,
          label: step.name,
          status: "failed",
          durationMs: 0,
          error: safeReason,
        });
        continue;
      }

      const ctx = step.useAccountSession ? authContext! : anonContext;
      const startedAt = Date.now();
      try {
        const { response: res, finalUrl } = await fetchWithRedirectPolicy({
          context: ctx,
          url: resolved.normalizedUrl,
          method: step.method,
          headers: step.headers,
          data: step.body,
          timeout: Math.min(scenario.timeoutMs, 30_000),
          policy,
          signal: callbacks.signal,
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
        for (const [hk, hv] of Object.entries(headers)) {
          if (/set-cookie|authorization|x-api-key|token|secret/i.test(hk)) {
            redactor.addSecret(hv);
          }
        }

        await callbacks.emit({
          kind: "network_observed",
          stepIndex: i,
          method: step.method,
          url: redactor.redactText(finalUrl),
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
          const safeExpected = redactor.redactText(check.expected);
          const safeActual = redactor.redactText(check.actual);
          const safeDesc = redactor.redactText(check.description);

          await callbacks.emit({
            kind: "assertion_result",
            stepIndex: i,
            description: safeDesc,
            passed: check.passed,
            expected: safeExpected,
            actual: safeActual,
          });
          if (!check.passed) {
            stepFailed = true;
            stepError ??= `${safeDesc}: expected ${safeExpected}, got ${safeActual}`;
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
        if (callbacks.signal?.aborted) {
          await callbacks.emit({
            kind: "step_completed",
            stepIndex: i,
            label: step.name,
            status: "failed",
            durationMs: Date.now() - startedAt,
            error: "Run canceled",
          });
          return { outcome: "canceled", summary: "API run canceled", errorMessage: null };
        }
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
      errorMessage: firstError ? redactor.redactText(firstError) : null,
    };
  } finally {
    await anonContext.dispose();
    if (authContext) await authContext.dispose();
  }
}
