import { Cpu, ExternalLink, Lock, Plus, RefreshCw, ShieldAlert, Trash2, Unlink } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { type ProviderProfile, api } from "../lib/api.js";
import { Badge, Button, Card, EmptyState, Field, Input, ModalDialog, Select } from "./ui/primitives.js";

const CHATGPT_MANAGE_USAGE_URL = "https://chatgpt.com/#settings/Usage";

export function ProvidersView({
  providers,
  onReload,
}: {
  providers: ProviderProfile[];
  onReload: () => Promise<void>;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("Local Ollama");
  const [kind, setKind] = useState<"openai_compatible" | "openai_api" | "anthropic_api">("openai_compatible");
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:11434/v1");
  const [model, setModel] = useState("llama3.2");
  const [apiKey, setApiKey] = useState("");
  const [consentDom, setConsentDom] = useState(false);
  const [consentScreenshots, setConsentScreenshots] = useState(false);

  const [oauthFlow, setOauthFlow] = useState<{
    attemptId: string;
    authorizeUrl: string;
    redirectUri: string;
    status: "pending" | "connected" | "error";
    error?: string | null;
  } | null>(null);
  const [modelsByProvider, setModelsByProvider] = useState<Record<string, Array<{ id: string; label: string }>>>({});

  const chatgptProfiles = providers.filter((p) => p.kind === "chatgpt_oauth");
  const otherProfiles = providers.filter((p) => p.kind !== "chatgpt_oauth");

  const handleStartChatGptSignIn = async (providerId?: string) => {
    try {
      const started = await api.startChatGptOAuth(providerId);
      setOauthFlow({
        attemptId: started.attemptId,
        authorizeUrl: started.authorizeUrl,
        redirectUri: started.redirectUri,
        status: "pending",
      });
      window.open(started.authorizeUrl, "_blank", "noopener,noreferrer");

      // Poll loopback status until completed or closed
      const poll = setInterval(async () => {
        try {
          const st = await api.getChatGptOAuthStatus(started.attemptId);
          setOauthFlow((prev) => (prev ? { ...prev, status: st.status, error: st.error } : null));
          if (st.status === "connected") {
            clearInterval(poll);
            toast.success("Connected with ChatGPT plan usage");
            await onReload();
          } else if (st.status === "error") {
            clearInterval(poll);
            toast.error(st.error ?? "Sign in with ChatGPT failed");
          }
        } catch {
          clearInterval(poll);
        }
      }, 2000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start Sign in with ChatGPT");
    }
  };

  const handleCreateProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createProvider({
        name,
        kind,
        baseUrl: kind === "openai_compatible" ? baseUrl : null,
        model,
        apiKey: apiKey.trim() || undefined,
        consentSendDom: consentDom,
        consentSendScreenshots: consentScreenshots,
      });
      toast.success("AI provider saved (key encrypted at rest)");
      setAddOpen(false);
      setApiKey("");
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save provider");
    }
  };

  const handleProbeModels = async (providerId: string) => {
    try {
      const res = await api.listProviderModels(providerId);
      setModelsByProvider((prev) => ({ ...prev, [providerId]: res.models }));
      toast.success(`Loaded ${res.models.length} model(s)`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load models");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0c1118] m-0">
            AI Providers & Privacy Controls
          </h1>
          <p className="text-sm text-[#526275] mt-1 mb-0">
            AI is strictly optional: all deterministic browser, API, discovery, and visual-diff tests run with zero AI calls.
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          Add API / Local Provider
        </Button>
      </div>

      {/* Data Transfer Disclosure */}
      <Card surface="soft" className="text-xs text-[#334155] space-y-1.5">
        <div className="font-semibold text-sm text-[#0c1118] flex items-center gap-2">
          <Lock className="w-4 h-4" aria-hidden="true" />
          What leaves this machine
        </div>
        <p className="m-0">
          • <strong>Local models (Ollama / LM Studio):</strong> Prompts remain on your local machine.
        </p>
        <p className="m-0">
          • <strong>Hosted API keys & Sign in with ChatGPT:</strong> Only sent when you explicitly click an AI action (Draft Steps or Advisory Triage). Secrets are redacted first, and DOM routes or screenshots are sent <strong>only</strong> if you opt in per provider below.
        </p>
        <p className="m-0">
          • <strong>Unsupported credentials policy:</strong> Testmania accepts standard Anthropic Console API keys only and rejects Claude subscription session/OAuth tokens.
        </p>
      </Card>

      {/* Official Sign in with ChatGPT (Open-Source / Local Plan Usage) */}
      <Card surface="dark" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Badge tone="pass">Official OSS OAuth 2.0 + PKCE</Badge>
            <h2 className="text-lg font-bold text-white mt-2 mb-1">Sign in with ChatGPT</h2>
            <p className="text-xs text-[#cbd5e1] m-0 max-w-2xl">
              Eligible ChatGPT Plus and Pro users running Testmania locally can authorize ChatGPT plan usage via OpenAI&apos;s loopback OAuth PKCE flow (<code className="text-white">127.0.0.1/auth/callback</code>) and public Responses API (<code className="text-white">store: false</code>). Grants no access to ChatGPT conversations or memories.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="inverted" onClick={() => handleStartChatGptSignIn()}>
              Continue with ChatGPT
            </Button>
            <a
              href={CHATGPT_MANAGE_USAGE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 min-h-10 px-4 py-2 text-sm font-medium rounded-xl border border-white/20 text-white hover:bg-white/10 no-underline"
            >
              Manage usage
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        {oauthFlow && (
          <div className="rounded-xl bg-white/10 p-3.5 text-xs text-white space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                OAuth Loopback Listener: <code>{oauthFlow.redirectUri}</code>
              </span>
              <Badge tone={oauthFlow.status === "connected" ? "pass" : oauthFlow.status === "error" ? "fail" : "warn"}>
                {oauthFlow.status}
              </Badge>
            </div>
            {oauthFlow.status === "pending" && (
              <p className="m-0 text-[#cbd5e1]">
                Complete sign-in in the opened browser tab, or{" "}
                <a href={oauthFlow.authorizeUrl} target="_blank" rel="noreferrer" className="underline text-white">
                  open authorization URL manually
                </a>
                .
              </p>
            )}
            {oauthFlow.error && <p className="m-0 text-[#fca5a5]">{oauthFlow.error}</p>}
          </div>
        )}

        {chatgptProfiles.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-white/15">
            {chatgptProfiles.map((p) => (
              <div key={p.id} className="rounded-xl bg-white/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-white">{p.oauthAccountEmail ?? p.name}</span>
                    {p.oauthPlanUsageEnabled ? (
                      <Badge tone="pass">Using ChatGPT plan</Badge>
                    ) : (
                      <Badge tone="warn">Identity only (plan usage not granted)</Badge>
                    )}
                  </div>
                  <p className="text-xs text-[#cbd5e1] m-0 mt-1 font-mono">
                    Model: {p.model} · Client: {p.oauthClientId ?? "pending"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="inverted" onClick={() => handleProbeModels(p.id)}>
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Refresh Models
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      await api.disconnectProvider(p.id);
                      toast.success("Disconnected and revoked ChatGPT token");
                      await onReload();
                    }}
                  >
                    <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                    Disconnect
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* API Key & Local Model Providers */}
      <Card className="space-y-4">
        <h2 className="text-base font-semibold text-[#0c1118] m-0 flex items-center gap-2">
          <Cpu className="w-4 h-4" aria-hidden="true" />
          API Key & Local Model Profiles ({otherProfiles.length})
        </h2>

        {otherProfiles.length === 0 ? (
          <EmptyState
            title="No API or local providers configured"
            description="Add a local Ollama server (http://127.0.0.1:11434/v1) or an OpenAI/Anthropic API key to enable optional natural-language planning and advisory triage."
          />
        ) : (
          <div className="space-y-3">
            {otherProfiles.map((p) => (
              <div key={p.id} className="rounded-2xl border border-[#d5e0eb] bg-[#f7fafd] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-[#0c1118]">{p.name}</span>
                      <Badge tone="neutral">{p.kind}</Badge>
                      {p.secretPreview && <Badge tone="pass">Key: {p.secretPreview}</Badge>}
                    </div>
                    <p className="text-xs font-mono text-[#526275] m-0 mt-1">
                      Model: {p.model} {p.baseUrl ? `· ${p.baseUrl}` : ""}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => handleProbeModels(p.id)}>
                      Probe Models
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete provider ${p.name}`}
                      onClick={async () => {
                        await api.deleteProvider(p.id);
                        toast.success("Provider deleted");
                        await onReload();
                      }}
                    >
                      <Trash2 className="w-4 h-4 text-[#b42318]" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {modelsByProvider[p.id]?.length ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-[#526275]">Available models:</span>
                    {modelsByProvider[p.id]!.slice(0, 8).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={async () => {
                          await api.updateProvider(p.id, { model: m.id });
                          toast.success(`Selected model ${m.id}`);
                          await onReload();
                        }}
                        className="px-2 py-1 rounded-lg bg-white border border-[#cdd9e6] font-mono cursor-pointer hover:bg-[#edf2f7]"
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-4 text-xs text-[#334155] pt-2 border-t border-[#e2e8f0]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={p.consentSendDom}
                      onChange={async (e) => {
                        await api.updateProvider(p.id, { consentSendDom: e.target.checked });
                        await onReload();
                      }}
                    />
                    Allow sending redacted route/DOM summaries
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={p.consentSendScreenshots}
                      onChange={async (e) => {
                        await api.updateProvider(p.id, { consentSendScreenshots: e.target.checked });
                        await onReload();
                      }}
                    />
                    Allow sending screenshots for advisory triage
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <ModalDialog open={addOpen} onClose={() => setAddOpen(false)} title="Add AI Provider Profile">
        <form onSubmit={handleCreateProvider} className="space-y-3.5">
          <Field label="Provider Type" htmlFor="prv-kind">
            <Select
              id="prv-kind"
              value={kind}
              onChange={(e) => {
                const next = e.target.value as typeof kind;
                setKind(next);
                if (next === "openai_compatible") {
                  setName("Local Ollama");
                  setBaseUrl("http://127.0.0.1:11434/v1");
                  setModel("llama3.2");
                } else if (next === "openai_api") {
                  setName("OpenAI API");
                  setModel("gpt-4.1-mini");
                } else {
                  setName("Anthropic API");
                  setModel("claude-sonnet-4-6");
                }
              }}
            >
              <option value="openai_compatible">Local / OpenAI-Compatible (Ollama, LM Studio, vLLM)</option>
              <option value="openai_api">OpenAI API Key</option>
              <option value="anthropic_api">Anthropic API Key (Console key only)</option>
            </Select>
          </Field>

          {kind === "anthropic_api" && (
            <div className="rounded-xl bg-[#fef0c7] text-[#9a5a00] p-2.5 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Use an Anthropic Console API key only. Claude subscription OAuth/session tokens are unsupported and blocked.</span>
            </div>
          )}

          <Field label="Profile Name" htmlFor="prv-name">
            <Input id="prv-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>

          {kind === "openai_compatible" && (
            <Field label="Base URL" htmlFor="prv-url">
              <Input id="prv-url" type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} required />
            </Field>
          )}

          <Field label="Model Identifier" htmlFor="prv-model">
            <Input id="prv-model" value={model} onChange={(e) => setModel(e.target.value)} required />
          </Field>

          <Field label={kind === "openai_compatible" ? "API Key (optional for local Ollama)" : "API Key (encrypted at rest)"} htmlFor="prv-key">
            <Input
              id="prv-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              required={kind !== "openai_compatible"}
            />
          </Field>

          <div className="space-y-2 text-xs text-[#334155]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={consentDom} onChange={(e) => setConsentDom(e.target.checked)} />
              Allow sending redacted route/DOM summaries
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={consentScreenshots} onChange={(e) => setConsentScreenshots(e.target.checked)} />
              Allow sending screenshots for advisory visual triage
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">Save Provider</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
