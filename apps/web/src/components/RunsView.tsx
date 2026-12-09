import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  type ProviderProfile,
  type Run,
  type RunDetail,
  api,
  artifactContentUrl,
} from "../lib/api.js";
import { ScreenFlowMap } from "./ScreenFlowMap.js";
import { Badge, Button, Card, EmptyState, Select, statusTone } from "./ui/primitives.js";

type DetailTab = "steps" | "network" | "visual" | "artifacts" | "ai";

export function RunsView({
  projectId,
  selectedRunId,
  onSelectRun,
  providers,
  onRefreshGlobal,
}: {
  projectId: string | null;
  selectedRunId: string | null;
  onSelectRun: (runId: string) => void;
  providers: ProviderProfile[];
  onRefreshGlobal: () => void;
}) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [filter, setFilter] = useState<"all" | "passed" | "failed" | "active">("all");
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedScreenId, setSelectedScreenId] = useState<string | null>(null);
  const [tab, setTab] = useState<DetailTab>("steps");
  const [triageProviderId, setTriageProviderId] = useState<string>("");
  const [triageBusy, setTriageBusy] = useState(false);

  const loadRuns = async () => {
    try {
      const res = await api.listRuns(projectId ?? undefined);
      setRuns(res.runs);
      if (!selectedRunId && res.runs[0]) {
        onSelectRun(res.runs[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load runs");
    }
  };

  const loadDetail = async (runId: string) => {
    setLoading(true);
    try {
      const d = await api.getRun(runId);
      setDetail(d);
      setSelectedScreenId((prev) =>
        prev && d.screens.some((s) => s.id === prev) ? prev : d.screens[0]?.id ?? null,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load run details");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRuns();
  }, [projectId]);

  useEffect(() => {
    if (!selectedRunId) {
      setDetail(null);
      return;
    }
    void loadDetail(selectedRunId);

    // Subscribe to live SSE events while inspecting a run
    const sse = new EventSource(`/api/runs/${selectedRunId}/stream`);
    sse.addEventListener("run_event", () => {
      void loadDetail(selectedRunId);
      void loadRuns();
    });
    return () => {
      sse.close();
    };
  }, [selectedRunId]);

  useEffect(() => {
    if (!triageProviderId && providers[0]) {
      setTriageProviderId(providers[0].id);
    }
  }, [providers, triageProviderId]);

  const filteredRuns = useMemo(() => {
    return runs.filter((r) => {
      if (filter === "passed") return r.status === "passed";
      if (filter === "failed") return r.status === "failed" || r.status === "crashed" || r.status === "timed_out";
      if (filter === "active") return r.status === "queued" || r.status === "claimed" || r.status === "running";
      return true;
    });
  }, [runs, filter]);

  const activeScreen = detail?.screens.find((s) => s.id === selectedScreenId) ?? null;

  const assertions = useMemo(
    () => (detail?.events ?? []).filter((e) => e.payload.kind === "assertion_result"),
    [detail],
  );
  const steps = useMemo(
    () => (detail?.events ?? []).filter((e) => e.payload.kind === "step_completed"),
    [detail],
  );
  const networkEvents = useMemo(
    () => (detail?.events ?? []).filter((e) => e.payload.kind === "network_observed"),
    [detail],
  );
  const consoleErrors = useMemo(
    () => (detail?.events ?? []).filter((e) => e.payload.kind === "console_error"),
    [detail],
  );
  const findings = useMemo(
    () => (detail?.events ?? []).filter((e) => e.payload.kind === "discovery_finding"),
    [detail],
  );
  const aiAdvisories = useMemo(
    () => (detail?.events ?? []).filter((e) => e.payload.kind === "ai_advisory"),
    [detail],
  );

  const handleCancel = async () => {
    if (!detail) return;
    try {
      await api.cancelRun(detail.run.id);
      toast.success("Cancellation requested");
      await loadDetail(detail.run.id);
      await loadRuns();
      onRefreshGlobal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel run");
    }
  };

  const handleRetry = async () => {
    if (!detail) return;
    try {
      await api.retryRun(detail.run.id);
      toast.success("Run re-queued for retry");
      await loadDetail(detail.run.id);
      await loadRuns();
      onRefreshGlobal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not retry run");
    }
  };

  const handleApproveComparison = async (comparisonId: string) => {
    try {
      await api.approveVisualComparison(comparisonId, "Approved from Run Inspector");
      toast.success("Visual baseline updated");
      if (detail) await loadDetail(detail.run.id);
      onRefreshGlobal();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not approve baseline");
    }
  };

  const handleAiTriage = async () => {
    if (!detail || !triageProviderId) return;
    setTriageBusy(true);
    try {
      await api.aiTriageRun(detail.run.id, triageProviderId);
      toast.success("Advisory AI triage added");
      await loadDetail(detail.run.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI triage failed");
    } finally {
      setTriageBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0c1118] m-0">Runs & Live Screen Map</h1>
          <p className="text-sm text-[#526275] mt-1 mb-0">
            Follow live execution, inspect observed screens and transitions, and export verifiable evidence.
          </p>
        </div>
        <Button variant="outline" onClick={() => { void loadRuns(); if (selectedRunId) void loadDetail(selectedRunId); }}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Run history sidebar */}
        <Card surface="soft" className="lg:col-span-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0c1118] m-0 whitespace-nowrap">
              Run History ({filteredRuns.length})
            </h2>
            <div className="flex flex-wrap gap-1">
              {(["all", "passed", "failed", "active"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer capitalize ${
                    filter === f ? "bg-[#0d1015] text-white" : "text-[#526275] hover:bg-white/60"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {filteredRuns.length === 0 ? (
            <EmptyState
              title="No runs yet"
              description="Launch a scenario from Overview or Scenarios to watch screens and assertions appear live."
            />
          ) : (
            <ul className="space-y-2 list-none p-0 m-0 max-h-[640px] overflow-y-auto">
              {filteredRuns.map((run) => (
                <li key={run.id}>
                  <button
                    type="button"
                    onClick={() => onSelectRun(run.id)}
                    className={`w-full text-left rounded-2xl p-3.5 border transition-colors cursor-pointer ${
                      selectedRunId === run.id
                        ? "bg-white border-[#0d1015] shadow-xs"
                        : "bg-white/75 border-transparent hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[#526275]">{run.id}</span>
                      <Badge tone={statusTone(run.status)}>{run.status}</Badge>
                    </div>
                    <p className="text-sm font-semibold text-[#0c1118] mt-1 mb-0 truncate">
                      {run.summary ?? `Attempt #${run.attempt}`}
                    </p>
                    <div className="flex flex-wrap gap-3 text-xs text-[#526275] mt-2 tabular-nums">
                      <span>{run.stats.screensObserved} screens</span>
                      <span>{run.stats.assertionsPassed}/{run.stats.assertionsTotal} assertions</span>
                      <span>{new Date(run.createdAt).toLocaleTimeString()}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Main Screen-Flow Map & Run Inspector */}
        <div className="lg:col-span-8 space-y-5">
          {!detail ? (
            <Card>
              <EmptyState
                title={loading ? "Loading run..." : "Select a run to inspect"}
                description="Choose any run from the history list to explore its observed screen-flow graph, explicit assertions, and network evidence."
              />
            </Card>
          ) : (
            <>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={statusTone(detail.run.status)}>{detail.run.status.toUpperCase()}</Badge>
                      <span className="text-xs font-mono text-[#526275]">
                        {detail.run.id} · attempt {detail.run.attempt}/{detail.run.maxRetries + 1}
                      </span>
                      {detail.environment && (
                        <span className="text-xs text-[#526275]">· {detail.environment.name}</span>
                      )}
                    </div>
                    <h2 className="text-xl font-bold text-[#0c1118] mt-2 mb-0">
                      {detail.scenario?.name ?? detail.run.scenarioId}
                    </h2>
                    {detail.run.errorMessage && (
                      <div
                        role="alert"
                        className="mt-3 rounded-xl bg-[#fee4e2] border border-[#fecdca] text-[#911c13] p-3 text-sm flex items-start gap-2"
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{detail.run.errorMessage}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(detail.run.status === "queued" ||
                      detail.run.status === "claimed" ||
                      detail.run.status === "running") && (
                      <Button variant="danger" size="sm" onClick={handleCancel}>
                        <Square className="w-3.5 h-3.5" aria-hidden="true" />
                        Cancel
                      </Button>
                    )}
                    {(detail.run.status === "failed" ||
                      detail.run.status === "crashed" ||
                      detail.run.status === "timed_out" ||
                      detail.run.status === "canceled") &&
                      detail.run.attempt <= detail.run.maxRetries && (
                        <Button variant="secondary" size="sm" onClick={handleRetry}>
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          Retry
                        </Button>
                      )}
                    <a
                      href={`/api/runs/${detail.run.id}/report.html`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#cdd9e6] bg-white text-[#0c1118] hover:bg-[#f5f8fb] no-underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      HTML Report
                    </a>
                    <a
                      href={`/api/runs/${detail.run.id}/export.zip`}
                      download
                      className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#0d1015] text-white hover:bg-[#1e2430] no-underline"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      ZIP Bundle
                    </a>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                  <div className="rounded-2xl bg-[#edf2f7] p-3">
                    <div className="text-xs text-[#526275]">Steps</div>
                    <div className="text-lg font-bold tabular-nums text-[#0c1118]">
                      {detail.run.stats.stepsPassed}/{detail.run.stats.stepsTotal}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#edf2f7] p-3">
                    <div className="text-xs text-[#526275]">Assertions</div>
                    <div className="text-lg font-bold tabular-nums text-[#0c1118]">
                      {detail.run.stats.assertionsPassed}/{detail.run.stats.assertionsTotal}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#edf2f7] p-3">
                    <div className="text-xs text-[#526275]">Observed Screens</div>
                    <div className="text-lg font-bold tabular-nums text-[#0c1118]">
                      {detail.screens.length}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#edf2f7] p-3">
                    <div className="text-xs text-[#526275]">Network Calls</div>
                    <div className="text-lg font-bold tabular-nums text-[#0c1118]">
                      {detail.run.stats.apiCallsObserved}
                    </div>
                  </div>
                </div>
              </Card>

              {/* Visual Observed Screen-Flow Map */}
              <Card>
                <h3 className="text-base font-semibold text-[#0c1118] mt-0 mb-3">
                  Observed Screen-Flow Map
                </h3>
                <ScreenFlowMap
                  screens={detail.screens}
                  transitions={detail.transitions}
                  selectedScreenId={selectedScreenId}
                  onSelectScreen={setSelectedScreenId}
                />

                {activeScreen && (
                  <div className="mt-4 pt-4 border-t border-[#e2e8f0] grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <img
                      src={artifactContentUrl(activeScreen.artifactId)}
                      alt={`Selected screen: ${activeScreen.label}`}
                      className="w-full rounded-xl border border-[#cdd9e6]"
                    />
                    <div className="space-y-2 text-sm">
                      <Badge tone="dark">Step {activeScreen.stepIndex + 1}</Badge>
                      <h4 className="text-base font-bold text-[#0c1118] m-0">{activeScreen.label}</h4>
                      <p className="font-mono text-xs text-[#526275] break-all m-0">{activeScreen.url}</p>
                      <p className="text-xs text-[#526275] m-0">
                        Viewport: {activeScreen.viewport.width}×{activeScreen.viewport.height} · Observed{" "}
                        {new Date(activeScreen.observedAt).toLocaleTimeString()}
                      </p>
                      <a
                        href={artifactContentUrl(activeScreen.artifactId)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0c1118] underline"
                      >
                        Open full-resolution screenshot <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                )}
              </Card>

              {/* Linked Evidence Inspector Tabs */}
              <Card>
                <div
                  role="tablist"
                  aria-label="Run evidence sections"
                  className="flex flex-wrap gap-1 border-b border-[#e2e8f0] pb-3 mb-4"
                >
                  {(
                    [
                      ["steps", `Steps & Assertions (${steps.length + assertions.length})`],
                      ["network", `Network & Console (${networkEvents.length + consoleErrors.length})`],
                      ["visual", `Visual Diffs (${detail.comparisons.length})`],
                      ["artifacts", `Artifacts (${detail.artifacts.length})`],
                      ["ai", `Advisory AI (${aiAdvisories.length})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      id={`run-tab-${id}`}
                      type="button"
                      role="tab"
                      aria-selected={tab === id}
                      onClick={() => setTab(id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        tab === id ? "bg-[#0d1015] text-white" : "text-[#526275] hover:bg-[#ebf0f5]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div role="tabpanel" aria-labelledby={`run-tab-${tab}`}>

                {tab === "steps" && (
                  <div className="space-y-4">
                    {assertions.length > 0 && (
                      <div>
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#526275] mb-2">
                          Explicit Assertions
                        </h4>
                        <div className="space-y-2">
                          {assertions.map((ev) => {
                            const passed = Boolean(ev.payload.passed);
                            return (
                              <div
                                key={ev.seq}
                                className={`rounded-xl p-3 border text-sm ${
                                  passed
                                    ? "bg-[#f3fbf7] border-[#b7e4cf]"
                                    : "bg-[#fff5f5] border-[#fecdca]"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-[#0c1118] flex items-center gap-1.5">
                                    {passed ? (
                                      <CheckCircle2 className="w-4 h-4 text-[#0f7a4e]" aria-hidden="true" />
                                    ) : (
                                      <XCircle className="w-4 h-4 text-[#b42318]" aria-hidden="true" />
                                    )}
                                    {String(ev.payload.description ?? "")}
                                  </span>
                                  <Badge tone={passed ? "pass" : "fail"}>{passed ? "PASS" : "FAIL"}</Badge>
                                </div>
                                <div className="text-xs font-mono text-[#526275] mt-1.5 flex flex-wrap gap-4">
                                  <span>Expected: {String(ev.payload.expected ?? "")}</span>
                                  <span>Actual: {String(ev.payload.actual ?? "")}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {findings.length > 0 && (
                      <div>
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#526275] mb-2">
                          Discovery & DOM Audit Findings
                        </h4>
                        <ul className="space-y-1.5 list-none p-0 m-0 text-sm">
                          {findings.map((ev) => (
                            <li key={ev.seq} className="rounded-xl bg-[#f7fafd] border border-[#dce6f0] p-2.5 flex items-start justify-between gap-2">
                              <span>
                                <strong className="capitalize">{String(ev.payload.category)}:</strong>{" "}
                                {String(ev.payload.message)}
                              </span>
                              <Badge tone={ev.payload.severity === "error" ? "fail" : ev.payload.severity === "warning" ? "warn" : "neutral"}>
                                {String(ev.payload.severity)}
                              </Badge>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-[#526275] mb-2">
                        Step Timeline
                      </h4>
                      {steps.length === 0 ? (
                        <p className="text-sm text-[#526275]">No completed steps recorded yet.</p>
                      ) : (
                        <ol className="space-y-2 list-none p-0 m-0">
                          {steps.map((ev) => {
                            const status = String(ev.payload.status);
                            return (
                              <li
                                key={ev.seq}
                                className="rounded-xl border border-[#e2e8f0] p-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                              >
                                <div>
                                  <span className="font-mono text-xs text-[#526275] mr-2">
                                    #{Number(ev.payload.stepIndex ?? 0) + 1}
                                  </span>
                                  <span className="font-medium text-[#0c1118]">{String(ev.payload.label ?? "")}</span>
                                  {typeof ev.payload.error === "string" && (
                                    <p className="text-xs text-[#b42318] mt-1 mb-0">{ev.payload.error}</p>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs tabular-nums text-[#526275]">
                                    {Number(ev.payload.durationMs ?? 0)} ms
                                  </span>
                                  <Badge tone={statusTone(status)}>{status}</Badge>
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      )}
                    </div>
                  </div>
                )}

                {tab === "network" && (
                  <div className="space-y-4">
                    {consoleErrors.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase text-[#b42318]">Console & Page Errors</h4>
                        {consoleErrors.map((ev) => (
                          <div key={ev.seq} className="rounded-xl bg-[#fee4e2] text-[#911c13] p-3 text-xs font-mono">
                            [{String(ev.payload.source)}] {String(ev.payload.message)}
                          </div>
                        ))}
                      </div>
                    )}
                    {networkEvents.length === 0 ? (
                      <p className="text-sm text-[#526275]">No correlated network or API requests observed.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-[#e2e8f0] text-left text-[#526275]">
                              <th scope="col" className="py-2 pr-3">Step</th>
                              <th scope="col" className="py-2 pr-3">Method</th>
                              <th scope="col" className="py-2 pr-3">Status</th>
                              <th scope="col" className="py-2 pr-3">URL (Redacted)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {networkEvents.map((ev) => {
                              const status = Number(ev.payload.status ?? 0);
                              return (
                                <tr key={ev.seq} className="border-b border-[#eef2f6]">
                                  <td className="py-2 pr-3 font-mono">#{Number(ev.payload.stepIndex ?? 0) + 1}</td>
                                  <td className="py-2 pr-3 font-mono font-semibold">{String(ev.payload.method)}</td>
                                  <td className="py-2 pr-3">
                                    <Badge tone={status >= 400 ? "fail" : "pass"}>{status}</Badge>
                                  </td>
                                  <td className="py-2 pr-3 font-mono break-all text-[#334155]">
                                    {String(ev.payload.url)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {tab === "visual" && (
                  <div className="space-y-4">
                    {detail.comparisons.length === 0 ? (
                      <p className="text-sm text-[#526275]">
                        No visual regression comparisons were executed in this run. Add a <code>visualCompare</code> step to compare against approved baselines.
                      </p>
                    ) : (
                      detail.comparisons.map((comp) => (
                        <div key={comp.id} className="rounded-2xl border border-[#d5e0eb] p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h4 className="font-semibold text-sm text-[#0c1118] m-0">{comp.baselineKey}</h4>
                              <p className="text-xs text-[#526275] m-0 tabular-nums">
                                Diff: {(comp.diffRatio * 100).toFixed(2)}% ({comp.diffPixels}/{comp.totalPixels} px) · Threshold ≤{" "}
                                {(comp.threshold * 100).toFixed(2)}%
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge tone={statusTone(comp.status)}>{comp.status}</Badge>
                              {(comp.status === "no_baseline" || comp.status === "diff_detected") && (
                                <Button size="sm" onClick={() => handleApproveComparison(comp.id)}>
                                  Approve as Baseline
                                </Button>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {comp.baselineArtifactId && (
                              <div>
                                <div className="text-xs font-medium text-[#526275] mb-1">Approved Baseline</div>
                                <img
                                  src={artifactContentUrl(comp.baselineArtifactId)}
                                  alt="Approved baseline"
                                  className="w-full rounded-lg border border-[#d5e0eb]"
                                />
                              </div>
                            )}
                            <div>
                              <div className="text-xs font-medium text-[#526275] mb-1">Actual Capture</div>
                              <img
                                src={artifactContentUrl(comp.actualArtifactId)}
                                alt="Actual screenshot"
                                className="w-full rounded-lg border border-[#d5e0eb]"
                              />
                            </div>
                            {comp.diffArtifactId && (
                              <div>
                                <div className="text-xs font-medium text-[#b42318] mb-1">Pixel Diff</div>
                                <img
                                  src={artifactContentUrl(comp.diffArtifactId)}
                                  alt="Visual diff highlight"
                                  className="w-full rounded-lg border border-[#fecdca]"
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {tab === "artifacts" && (
                  <div className="space-y-2">
                    {detail.artifacts.length === 0 ? (
                      <p className="text-sm text-[#526275]">No artifacts stored for this run.</p>
                    ) : (
                      detail.artifacts.map((art) => (
                        <div
                          key={art.id}
                          className="rounded-xl border border-[#e2e8f0] p-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                        >
                          <div>
                            <div className="font-medium text-[#0c1118]">{art.filename}</div>
                            <div className="text-xs text-[#526275] font-mono">
                              {art.kind} · {(art.byteLength / 1024).toFixed(1)} KB · sha256:{art.sha256.slice(0, 12)}
                            </div>
                          </div>
                          <a
                            href={artifactContentUrl(art.id)}
                            download={art.filename}
                            className="text-xs font-semibold text-[#0c1118] underline"
                          >
                            Download
                          </a>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {tab === "ai" && (
                  <div className="space-y-4">
                    <div className="rounded-xl bg-[#f5f8fc] border border-[#d5e0eb] p-3.5 text-xs text-[#334155]">
                      <strong>Advisory Only:</strong> AI triage never replaces explicit assertions and is not a guarantee of UI correctness. Data leaves this machine only for the provider you select and respects its screenshot consent setting.
                    </div>

                    {providers.length === 0 ? (
                      <p className="text-sm text-[#526275]">
                        No AI providers configured. Deterministic test runs work without AI; configure an optional provider under AI Providers if you want advisory triage.
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          aria-label="Choose AI provider for advisory triage"
                          value={triageProviderId}
                          onChange={(e) => setTriageProviderId(e.target.value)}
                          className="max-w-xs"
                        >
                          {providers.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.model})
                            </option>
                          ))}
                        </Select>
                        <Button size="sm" onClick={handleAiTriage} disabled={triageBusy}>
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          {triageBusy ? "Analyzing..." : "Run Advisory Triage"}
                        </Button>
                      </div>
                    )}

                    {aiAdvisories.map((ev) => (
                      <div key={ev.seq} className="rounded-2xl border border-[#d5e0eb] bg-white p-4 space-y-2">
                        <div className="flex items-center justify-between text-xs text-[#526275]">
                          <span>
                            {String(ev.payload.providerName)} · <code>{String(ev.payload.model)}</code>
                          </span>
                          <Badge tone="warn">Advisory</Badge>
                        </div>
                        <p className="text-xs text-[#526275] italic m-0">{String(ev.payload.advisoryNotice)}</p>
                        <pre className="whitespace-pre-wrap text-sm text-[#0c1118] font-sans m-0">
                          {String(ev.payload.analysis)}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
