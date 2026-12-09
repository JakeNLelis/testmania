import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { dirname } from "node:path";
import { createRemoteJWKSet, jwtVerify } from "jose";

export const CHATGPT_DEFAULT_ENDPOINTS = {
  issuer: "https://auth.openai.com",
  authorizeUrl: "https://auth.openai.com/api/accounts/authorize",
  tokenUrl: "https://auth.openai.com/api/accounts/oauth/token",
  revokeUrl: "https://auth.openai.com/api/accounts/oauth/revoke",
  jwksUrl: "https://auth.openai.com/.well-known/jwks.json",
  apiBaseUrl: "https://api.openai.com/v1",
  manageUsageUrl: "https://chatgpt.com/#settings/Usage",
} as const;

export const CHATGPT_PLAN_USAGE_SCOPE = "chatgpt.tokens.use.direct";
export const CHATGPT_REQUESTED_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "resource.invoke",
  CHATGPT_PLAN_USAGE_SCOPE,
].join(" ");

export interface ChatGptEndpoints {
  issuer: string;
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  jwksUrl: string;
  apiBaseUrl: string;
}

export class ChatGptPlanError extends Error {
  readonly code:
    | "subscription_sharing_usage_limit_exceeded"
    | "subscription_sharing_user_not_eligible"
    | "plan_usage_not_granted"
    | "invalid_id_token"
    | "oauth_error"
    | "stream_incomplete";
  readonly status: number;
  readonly manageUsageUrl: string;

  constructor(
    code: ChatGptPlanError["code"],
    message: string,
    status = 400,
    manageUsageUrl: string = CHATGPT_DEFAULT_ENDPOINTS.manageUsageUrl,
  ) {
    super(message);
    this.name = "ChatGptPlanError";
    this.code = code;
    this.status = status;
    this.manageUsageUrl = manageUsageUrl;
  }
}

export interface ChatGptTokenRecord {
  email: string | null;
  issuer: string;
  subject: string;
  clientId: string;
  extAgentHostId: string;
  idToken: string;
  accessToken: string;
  refreshToken: string | null;
  tokenType: string;
  expiresAt: string;
  scopes: string[];
  planUsageEnabled: boolean;
  savedAt: string;
}

export function getOrCreateHostId(hostFilePath: string): string {
  if (existsSync(hostFilePath)) {
    try {
      const parsed = JSON.parse(readFileSync(hostFilePath, "utf8")) as { ext_agent_host_id?: string };
      if (typeof parsed.ext_agent_host_id === "string" && parsed.ext_agent_host_id.startsWith("urn:")) {
        return parsed.ext_agent_host_id;
      }
    } catch {
      // Regenerate below if corrupted
    }
  }
  mkdirSync(dirname(hostFilePath), { recursive: true });
  const hostId = `urn:uuid:${randomUUID()}`;
  writeFileSync(hostFilePath, `${JSON.stringify({ ext_agent_host_id: hostId }, null, 2)}\n`, {
    mode: 0o600,
  });
  try {
    chmodSync(hostFilePath, 0o600);
  } catch {
    // Ignore on non-POSIX filesystems
  }
  return hostId;
}

export function createOAuthChallenge(): {
  verifier: string;
  challenge: string;
  state: string;
  nonce: string;
} {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(24).toString("base64url");
  return { verifier, challenge, state, nonce };
}

export function buildChatGptAuthorizeUrl(params: {
  redirectUri: string;
  extAgentHostId: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  issuedClientId?: string | null;
  idTokenHint?: string | null;
  loginHint?: string | null;
  agentNameHint?: string;
  endpoints?: Partial<ChatGptEndpoints>;
}): string {
  const endpoints = { ...CHATGPT_DEFAULT_ENDPOINTS, ...params.endpoints };
  const url = new URL(endpoints.authorizeUrl);
  const isReturning = Boolean(params.issuedClientId);

  url.searchParams.set("client_id", isReturning ? params.issuedClientId! : "dynamic_agent_client");
  if (!isReturning) {
    url.searchParams.set("agent_name_hint", params.agentNameHint ?? "Testmania");
  }
  url.searchParams.set("ext_agent_host_id", params.extAgentHostId);
  if (isReturning && params.idTokenHint) {
    url.searchParams.set("id_token_hint", params.idTokenHint);
  }
  if (isReturning && params.loginHint) {
    url.searchParams.set("login_hint", params.loginHint);
  }
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", CHATGPT_REQUESTED_SCOPES);
  url.searchParams.set("resource", endpoints.apiBaseUrl);
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("code_challenge", params.codeChallenge);
  return url.toString();
}

export async function verifyChatGptIdToken(params: {
  idToken: string;
  expectedClientId: string;
  expectedNonce: string;
  endpoints?: Partial<ChatGptEndpoints>;
}): Promise<{ subject: string; email: string | null; issuer: string }> {
  const endpoints = { ...CHATGPT_DEFAULT_ENDPOINTS, ...params.endpoints };
  const jwks = createRemoteJWKSet(new URL(endpoints.jwksUrl));
  try {
    const { payload } = await jwtVerify(params.idToken, jwks, {
      issuer: endpoints.issuer,
      audience: params.expectedClientId,
    });
    if (payload.nonce !== params.expectedNonce) {
      throw new ChatGptPlanError("invalid_id_token", "ID token nonce mismatch", 401);
    }
    if (typeof payload.sub !== "string" || !payload.sub) {
      throw new ChatGptPlanError("invalid_id_token", "ID token missing subject claim", 401);
    }
    return {
      subject: payload.sub,
      email: typeof payload.email === "string" ? payload.email : null,
      issuer: endpoints.issuer,
    };
  } catch (error) {
    if (error instanceof ChatGptPlanError) throw error;
    throw new ChatGptPlanError(
      "invalid_id_token",
      `Failed to verify ChatGPT ID token: ${error instanceof Error ? error.message : String(error)}`,
      401,
    );
  }
}

export async function exchangeChatGptCode(params: {
  code: string;
  clientId: string;
  codeVerifier: string;
  redirectUri: string;
  expectedNonce: string;
  extAgentHostId: string;
  endpoints?: Partial<ChatGptEndpoints>;
}): Promise<ChatGptTokenRecord> {
  const endpoints = { ...CHATGPT_DEFAULT_ENDPOINTS, ...params.endpoints };
  if (params.clientId === "dynamic_agent_client") {
    throw new ChatGptPlanError(
      "oauth_error",
      "Cannot exchange authorization code with placeholder dynamic_agent_client; an issued client_id is required.",
      400,
    );
  }
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: params.clientId,
    code: params.code,
    code_verifier: params.codeVerifier,
    redirect_uri: params.redirectUri,
    resource: endpoints.apiBaseUrl,
  });

  const res = await fetch(endpoints.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ChatGptPlanError(
      "oauth_error",
      `Token exchange failed (HTTP ${res.status}): ${String(data.error_description ?? data.error ?? "unknown_error")}`,
      res.status,
    );
  }

  if (typeof data.id_token !== "string" || typeof data.access_token !== "string") {
    throw new ChatGptPlanError("invalid_id_token", "Token endpoint response missing id_token or access_token", 400);
  }

  const identity = await verifyChatGptIdToken({
    idToken: data.id_token,
    expectedClientId: params.clientId,
    expectedNonce: params.expectedNonce,
    endpoints,
  });

  const scopes =
    typeof data.scope === "string"
      ? data.scope.split(/\s+/).filter(Boolean)
      : [];
  const planUsageEnabled = scopes.includes(CHATGPT_PLAN_USAGE_SCOPE);
  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
  const now = Date.now();

  return {
    email: identity.email,
    issuer: identity.issuer,
    subject: identity.subject,
    clientId: params.clientId,
    extAgentHostId: params.extAgentHostId,
    idToken: data.id_token,
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : null,
    tokenType: typeof data.token_type === "string" ? data.token_type : "Bearer",
    expiresAt: new Date(now + expiresIn * 1000).toISOString(),
    scopes,
    planUsageEnabled,
    savedAt: new Date(now).toISOString(),
  };
}

export async function refreshChatGptTokens(
  record: ChatGptTokenRecord,
  endpointsOverride?: Partial<ChatGptEndpoints>,
): Promise<ChatGptTokenRecord> {
  if (!record.refreshToken) {
    throw new ChatGptPlanError("oauth_error", "No refresh token available; sign in again.", 401);
  }
  const endpoints = { ...CHATGPT_DEFAULT_ENDPOINTS, ...endpointsOverride };
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: record.clientId,
    refresh_token: record.refreshToken,
    resource: endpoints.apiBaseUrl,
  });
  const res = await fetch(endpoints.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof data.access_token !== "string") {
    throw new ChatGptPlanError(
      "oauth_error",
      `Refresh failed (HTTP ${res.status}): ${String(data.error_description ?? data.error ?? "re-authentication required")}`,
      res.status,
    );
  }
  const scopes =
    typeof data.scope === "string" ? data.scope.split(/\s+/).filter(Boolean) : record.scopes;
  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 3600;
  const now = Date.now();
  return {
    ...record,
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : record.refreshToken,
    idToken: typeof data.id_token === "string" ? data.id_token : record.idToken,
    expiresAt: new Date(now + expiresIn * 1000).toISOString(),
    scopes,
    planUsageEnabled: scopes.includes(CHATGPT_PLAN_USAGE_SCOPE),
    savedAt: new Date(now).toISOString(),
  };
}

export async function revokeChatGptRefreshToken(
  clientId: string,
  refreshToken: string,
  endpointsOverride?: Partial<ChatGptEndpoints>,
): Promise<void> {
  const endpoints = { ...CHATGPT_DEFAULT_ENDPOINTS, ...endpointsOverride };
  const body = new URLSearchParams({
    client_id: clientId,
    token: refreshToken,
    token_type_hint: "refresh_token",
  });
  await fetch(endpoints.revokeUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  }).catch(() => {
    // Best-effort revocation; caller still removes local credentials
  });
}

export interface ChatGptModelChoice {
  slug: string;
  displayName: string;
}

export async function listChatGptModels(
  accessToken: string,
  endpointsOverride?: Partial<ChatGptEndpoints>,
): Promise<ChatGptModelChoice[]> {
  const endpoints = { ...CHATGPT_DEFAULT_ENDPOINTS, ...endpointsOverride };
  const res = await fetch(`${endpoints.apiBaseUrl}/models`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new ChatGptPlanError("oauth_error", `Model discovery failed (HTTP ${res.status})`, res.status);
  }
  const data = (await res.json()) as {
    models?: Array<{ slug?: string; display_name?: string; visibility?: string }>;
    data?: Array<{ id?: string }>;
  };
  if (Array.isArray(data.models)) {
    return data.models
      .filter((m) => m.visibility === "list" && typeof m.slug === "string")
      .map((m) => ({ slug: m.slug!, displayName: m.display_name ?? m.slug! }));
  }
  if (Array.isArray(data.data)) {
    return data.data
      .filter((m) => typeof m.id === "string")
      .map((m) => ({ slug: m.id!, displayName: m.id! }));
  }
  return [];
}

/**
 * Calls OpenAI's public Responses API with store=false and stream=true using the user's
 * Sign in with ChatGPT OAuth access token. Requires response.completed before returning.
 */
export async function streamChatGptResponse(params: {
  accessToken: string;
  model: string;
  instructions?: string;
  inputText: string;
  imageDataUrl?: string;
  endpoints?: Partial<ChatGptEndpoints>;
  timeoutMs?: number;
}): Promise<{ text: string }> {
  const endpoints = { ...CHATGPT_DEFAULT_ENDPOINTS, ...params.endpoints };
  const userContent: Array<Record<string, unknown>> = [{ type: "input_text", text: params.inputText }];
  if (params.imageDataUrl) {
    userContent.push({ type: "input_image", image_url: params.imageDataUrl });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 60_000);
  try {
    const res = await fetch(`${endpoints.apiBaseUrl}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        model: params.model,
        ...(params.instructions ? { instructions: params.instructions } : {}),
        input: [{ role: "user", content: userContent }],
        store: false,
        stream: true,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string };
      };
      const code = errBody.error?.code;
      const msg = errBody.error?.message ?? `HTTP ${res.status}`;
      if (res.status === 429 || code === "subscription_sharing_usage_limit_exceeded") {
        throw new ChatGptPlanError(
          "subscription_sharing_usage_limit_exceeded",
          `ChatGPT plan usage limit reached: ${msg}. Manage limits in ChatGPT Settings -> Usage.`,
          429,
        );
      }
      if (res.status === 403 || code === "subscription_sharing_user_not_eligible") {
        throw new ChatGptPlanError(
          "subscription_sharing_user_not_eligible",
          `This ChatGPT account or workspace is not eligible for plan usage: ${msg}`,
          403,
        );
      }
      throw new ChatGptPlanError("oauth_error", `Responses API error (HTTP ${res.status}): ${msg}`, res.status);
    }

    const rawText = await res.text();
    let collected = "";
    let completed = false;
    for (const block of rawText.split(/\r?\n\r?\n/)) {
      const dataLines = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim());
      if (dataLines.length === 0) continue;
      const payload = dataLines.join("\n");
      if (payload === "[DONE]") continue;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(payload) as Record<string, unknown>;
      } catch {
        continue;
      }
      const eventType = event.type;
      if (eventType === "response.output_text.delta" && typeof event.delta === "string") {
        collected += event.delta;
      } else if (eventType === "response.failed") {
        const respErr = (event.response as { error?: { code?: string; message?: string } } | undefined)?.error;
        throw new ChatGptPlanError(
          respErr?.code === "subscription_sharing_usage_limit_exceeded"
            ? "subscription_sharing_usage_limit_exceeded"
            : "oauth_error",
          `ChatGPT response failed: ${respErr?.message ?? respErr?.code ?? "unknown_error"}`,
          500,
        );
      } else if (eventType === "response.completed") {
        completed = true;
      }
    }

    if (!completed) {
      throw new ChatGptPlanError("stream_incomplete", "Response stream ended without response.completed", 502);
    }
    return { text: collected };
  } finally {
    clearTimeout(timer);
  }
}

export interface LoopbackCallbackHandle {
  redirectUri: string;
  waitForCallback: Promise<{ code: string; state: string; clientId: string | null }>;
  close: () => void;
}

/**
 * Starts a temporary HTTP loopback callback listener strictly on 127.0.0.1 with path /auth/callback
 * as required by OpenAI's Sign in with ChatGPT open-source specification.
 */
export async function startLoopbackCallbackServer(params: {
  expectedState: string;
  timeoutMs?: number;
}): Promise<LoopbackCallbackHandle> {
  let resolveCb!: (value: { code: string; state: string; clientId: string | null }) => void;
  let rejectCb!: (reason: Error) => void;
  const waitForCallback = new Promise<{ code: string; state: string; clientId: string | null }>(
    (resolve, reject) => {
      resolveCb = resolve;
      rejectCb = reject;
    },
  );

  let settled = false;
  let server: Server;

  const finish = (err: Error | null, result?: { code: string; state: string; clientId: string | null }) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (err) rejectCb(err);
    else if (result) resolveCb(result);
    server.close();
  };

  server = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (reqUrl.pathname !== "/auth/callback") {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }

    const state = reqUrl.searchParams.get("state") ?? "";
    const error = reqUrl.searchParams.get("error");
    const code = reqUrl.searchParams.get("code");
    const clientId = reqUrl.searchParams.get("client_id");

    if (state !== params.expectedState) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<h1>Invalid OAuth state</h1><p>Please restart Sign in with ChatGPT from Testmania.</p>");
      finish(new ChatGptPlanError("oauth_error", "OAuth callback state mismatch", 400));
      return;
    }

    if (error) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<h1>Sign-in canceled</h1><p>You can close this tab and return to Testmania.</p>");
      finish(new ChatGptPlanError("oauth_error", `Sign in with ChatGPT returned error: ${error}`, 400));
      return;
    }

    if (!code) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end("<h1>Missing authorization code</h1>");
      finish(new ChatGptPlanError("oauth_error", "Callback missing authorization code", 400));
      return;
    }

    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      "<!doctype html><html><body style='font-family:system-ui;padding:2rem;'><h1>Connected to Testmania</h1><p>You can close this browser tab and return to Testmania.</p></body></html>",
    );
    finish(null, { code, state, clientId });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("Could not bind loopback callback listener on 127.0.0.1");
  }
  const redirectUri = `http://127.0.0.1:${addr.port}/auth/callback`;

  const timer = setTimeout(() => {
    finish(new ChatGptPlanError("oauth_error", "Timed out waiting for ChatGPT sign-in callback", 408));
  }, params.timeoutMs ?? 300_000);
  timer.unref();

  return {
    redirectUri,
    waitForCallback,
    close: () => finish(new ChatGptPlanError("oauth_error", "OAuth sign-in flow canceled", 499)),
  };
}
