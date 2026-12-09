import type { ProviderProfile } from "@testmania/core";
import {
  type ChatGptEndpoints,
  ChatGptPlanError,
  type ChatGptTokenRecord,
  listChatGptModels,
  refreshChatGptTokens,
  streamChatGptResponse,
} from "./chatgpt-oauth.js";

export interface ProviderSecretsInput {
  apiKey: string | null;
  oauthTokensJson: string | null;
}

export interface AiCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  imageDataUrl?: string;
  timeoutMs?: number;
  chatgptEndpoints?: Partial<ChatGptEndpoints>;
  onTokenRefresh?: (updatedRecord: ChatGptTokenRecord) => Promise<void>;
}

export interface AiCompletionResult {
  text: string;
  model: string;
  providerKind: ProviderProfile["kind"];
}

export async function generateAiText(
  profile: ProviderProfile,
  secrets: ProviderSecretsInput,
  req: AiCompletionRequest,
): Promise<AiCompletionResult> {
  const timeoutMs = req.timeoutMs ?? 45_000;

  if (profile.kind === "chatgpt_oauth") {
    if (!secrets.oauthTokensJson) {
      throw new ChatGptPlanError("oauth_error", "ChatGPT profile is not connected. Sign in first.", 401);
    }
    let record = JSON.parse(secrets.oauthTokensJson) as ChatGptTokenRecord;
    if (!record.planUsageEnabled) {
      throw new ChatGptPlanError(
        "plan_usage_not_granted",
        "You signed in with ChatGPT identity, but ChatGPT plan usage (chatgpt.tokens.use.direct) was not granted.",
        403,
      );
    }
    if (Date.parse(record.expiresAt) <= Date.now() + 60_000 && record.refreshToken) {
      record = await refreshChatGptTokens(record, req.chatgptEndpoints);
      await req.onTokenRefresh?.(record);
    }
    const streamed = await streamChatGptResponse({
      accessToken: record.accessToken,
      model: profile.model,
      instructions: req.systemPrompt,
      inputText: req.userPrompt,
      imageDataUrl: req.imageDataUrl,
      endpoints: req.chatgptEndpoints,
      timeoutMs,
    });
    return { text: streamed.text, model: profile.model, providerKind: profile.kind };
  }

  if (profile.kind === "anthropic_api") {
    if (!secrets.apiKey) {
      throw new Error(`Anthropic profile "${profile.name}" is missing an API key.`);
    }
    if (secrets.apiKey.startsWith("sk-ant-oat")) {
      throw new Error("Unsupported Claude subscription token. Use a standard Anthropic API key.");
    }
    const baseUrl = (profile.baseUrl ?? "https://api.anthropic.com").replace(/\/+$/, "");
    const content: Array<Record<string, unknown>> = [{ type: "text", text: req.userPrompt }];
    if (req.imageDataUrl) {
      const match = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(req.imageDataUrl);
      if (match) {
        content.push({
          type: "image",
          source: { type: "base64", media_type: match[1], data: match[2] },
        });
      }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "x-api-key": secrets.apiKey,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: profile.model,
          max_tokens: 1500,
          system: req.systemPrompt,
          messages: [{ role: "user", content }],
        }),
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => ({}))) as {
        content?: Array<{ type: string; text?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(`Anthropic API error (HTTP ${res.status}): ${json.error?.message ?? "unknown"}`);
      }
      const text = (json.content ?? [])
        .filter((part) => part.type === "text" && typeof part.text === "string")
        .map((part) => part.text)
        .join("\n")
        .trim();
      if (!text) throw new Error("Anthropic API returned an empty response");
      return { text, model: profile.model, providerKind: profile.kind };
    } finally {
      clearTimeout(timer);
    }
  }

  // OpenAI API or OpenAI-compatible (Ollama, LM Studio, vLLM, OpenRouter)
  const baseUrl = (
    profile.baseUrl ?? (profile.kind === "openai_api" ? "https://api.openai.com/v1" : "http://127.0.0.1:11434/v1")
  ).replace(/\/+$/, "");
  if (profile.kind === "openai_api" && !secrets.apiKey) {
    throw new Error(`OpenAI profile "${profile.name}" is missing an API key.`);
  }

  const userContent: string | Array<Record<string, unknown>> = req.imageDataUrl
    ? [
        { type: "text", text: req.userPrompt },
        { type: "image_url", image_url: { url: req.imageDataUrl } },
      ]
    : req.userPrompt;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(secrets.apiKey ? { Authorization: `Bearer ${secrets.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: profile.model,
        messages: [
          { role: "system", content: req.systemPrompt },
          { role: "user", content: userContent },
        ],
        temperature: 0.1,
      }),
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(`Provider API error (HTTP ${res.status}): ${json.error?.message ?? "unknown"}`);
    }
    const text = json.choices?.[0]?.message?.content?.trim() ?? "";
    if (!text) throw new Error("Provider returned an empty completion");
    return { text, model: profile.model, providerKind: profile.kind };
  } finally {
    clearTimeout(timer);
  }
}

export async function listProviderModels(
  profile: ProviderProfile,
  secrets: ProviderSecretsInput,
  chatgptEndpoints?: Partial<ChatGptEndpoints>,
): Promise<Array<{ id: string; label: string }>> {
  if (profile.kind === "chatgpt_oauth") {
    if (!secrets.oauthTokensJson) return [];
    const record = JSON.parse(secrets.oauthTokensJson) as ChatGptTokenRecord;
    const models = await listChatGptModels(record.accessToken, chatgptEndpoints);
    return models.map((m) => ({ id: m.slug, label: m.displayName }));
  }

  if (profile.kind === "anthropic_api") {
    return [
      { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
      { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
    ];
  }

  const baseUrl = (
    profile.baseUrl ?? (profile.kind === "openai_api" ? "https://api.openai.com/v1" : "http://127.0.0.1:11434/v1")
  ).replace(/\/+$/, "");
  const res = await fetch(`${baseUrl}/models`, {
    headers: secrets.apiKey ? { Authorization: `Bearer ${secrets.apiKey}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Failed to list models from ${baseUrl}/models (HTTP ${res.status})`);
  }
  const json = (await res.json()) as { data?: Array<{ id: string }> };
  return (json.data ?? []).map((m) => ({ id: m.id, label: m.id }));
}
