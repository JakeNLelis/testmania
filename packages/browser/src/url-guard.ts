import type { APIRequestContext, APIResponse, BrowserContext } from "playwright";
import { type UrlPolicy, validateTargetDestination } from "@testmania/core";

export async function installContextUrlGuard(
  context: BrowserContext,
  policy: UrlPolicy,
  onBlocked?: (url: string, reason: string) => void,
): Promise<void> {
  await context.route("**/*", async (route) => {
    const reqUrl = route.request().url();
    if (!reqUrl.startsWith("http://") && !reqUrl.startsWith("https://")) {
      await route.continue();
      return;
    }
    const check = await validateTargetDestination(reqUrl, policy);
    if (!check.ok) {
      onBlocked?.(reqUrl, check.reason);
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export async function fetchWithRedirectPolicy(params: {
  context: APIRequestContext;
  url: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  data?: unknown;
  timeout: number;
  policy: UrlPolicy;
  signal?: AbortSignal;
  maxHops?: number;
}): Promise<{ response: APIResponse; finalUrl: string }> {
  const maxHops = params.maxHops ?? 5;
  let currentUrl = params.url;
  let currentMethod = params.method;
  let currentData = params.data;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    if (params.signal?.aborted) {
      throw new Error("Request aborted");
    }

    const check = await validateTargetDestination(currentUrl, params.policy);
    if (!check.ok) {
      throw new Error(`Destination blocked by URL policy: ${check.reason}`);
    }

    const fetchPromise = params.context.fetch(check.normalizedUrl, {
      method: currentMethod,
      headers: params.headers,
      data: currentData,
      timeout: params.timeout,
      maxRedirects: 0,
    });

    const response = await (params.signal
      ? new Promise<APIResponse>((resolve, reject) => {
          const onAbort = () => reject(new Error("Request aborted"));
          if (params.signal!.aborted) {
            onAbort();
            return;
          }
          params.signal!.addEventListener("abort", onAbort, { once: true });
          fetchPromise.then(
            (res) => {
              params.signal!.removeEventListener("abort", onAbort);
              resolve(res);
            },
            (err) => {
              params.signal!.removeEventListener("abort", onAbort);
              reject(err);
            },
          );
        })
      : fetchPromise);

    if (!REDIRECT_STATUSES.has(response.status())) {
      return { response, finalUrl: check.normalizedUrl };
    }

    const location = response.headers()["location"];
    if (!location) {
      return { response, finalUrl: check.normalizedUrl };
    }
    if (hop === maxHops) {
      throw new Error(`Exceeded maximum redirect hops (${maxHops})`);
    }

    currentUrl = new URL(location, check.normalizedUrl).toString();
    if (response.status() === 303 || ((response.status() === 301 || response.status() === 302) && currentMethod === "POST")) {
      currentMethod = "GET";
      currentData = undefined;
    }
  }

  throw new Error("Redirect loop terminated unexpectedly");
}
