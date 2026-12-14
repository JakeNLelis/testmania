import { Compass, Play, Plus, Sparkles, Terminal, Trash2, Workflow } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { type BrowserStep, type ProjectDetail, type ProviderProfile, api } from "../lib/api.js";
import { Badge, Button, Card, EmptyState, Field, Input, ModalDialog, Select, Textarea } from "./ui/primitives.js";

export function ScenariosView({
  projectDetail,
  providers,
  onReload,
  onRunCreated,
}: {
  projectDetail: ProjectDetail | null;
  providers: ProviderProfile[];
  onReload: () => Promise<void>;
  onRunCreated: (runId: string) => void;
}) {
  const [selectedEnvId, setSelectedEnvId] = useState<string>("");
  const [suiteOpen, setSuiteOpen] = useState(false);
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [suiteName, setSuiteName] = useState("");
  const [suiteDesc, setSuiteDesc] = useState("");

  const [scSuiteId, setScSuiteId] = useState("");
  const [scName, setScName] = useState("");
  const [scKind, setScKind] = useState<"browser" | "api" | "discovery">("browser");
  const [scAccountId, setScAccountId] = useState("");
  const [scFreshSession, setScFreshSession] = useState(false);
  const [scCaptureTrace, setScCaptureTrace] = useState(true);
  const [nlPrompt, setNlPrompt] = useState("");
  const [planProviderId, setPlanProviderId] = useState("");
  const [planning, setPlanning] = useState(false);
  const [stepsJson, setStepsJson] = useState(
    JSON.stringify(
      [
        { kind: "goto", pathOrUrl: "/", label: "Open homepage" },
        { kind: "assertVisible", selector: "h1" },
        { kind: "assertNoHorizontalOverflow" },
      ],
      null,
      2,
    ),
  );
  const [apiStepsJson, setApiStepsJson] = useState(
    JSON.stringify(
      [
        {
          name: "Health check",
          method: "GET",
          pathOrUrl: "/api/health",
          assertions: [{ kind: "status", expected: 200 }],
        },
      ],
      null,
      2,
    ),
  );
  const [discoveryStart, setDiscoveryStart] = useState("/");
  const [discoveryMaxPages, setDiscoveryMaxPages] = useState(6);

  const envId = selectedEnvId || projectDetail?.environments[0]?.id || "";

  const handleRunScenario = async (scenarioId: string) => {
    if (!envId) {
      toast.error("Add a target environment before running scenarios");
      return;
    }
    try {
      const res = await api.createRun({ scenarioId, environmentId: envId });
      toast.success("Run queued — opening live screen map");
      onRunCreated(res.run.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not launch run");
    }
  };

  const handlePlanWithAi = async () => {
    const providerId = planProviderId || providers[0]?.id;
    const baseUrl = projectDetail?.environments.find((e) => e.id === envId)?.baseUrl;
    if (!providerId || !baseUrl || !nlPrompt.trim()) {
      toast.error("Select an AI provider, environment, and enter a workflow description");
      return;
    }
    setPlanning(true);
    try {
      const planned = await api.planScenarioWithAi({ providerId, prompt: nlPrompt, baseUrl });
      setStepsJson(JSON.stringify(planned.steps, null, 2));
      toast.success(`Planned ${planned.steps.length} editable step(s) with ${planned.model}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI planning failed");
    } finally {
      setPlanning(false);
    }
  };

  const handleCreateSuite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectDetail) return;
    try {
      await api.createSuite(projectDetail.project.id, { name: suiteName, description: suiteDesc });
      toast.success("Suite created");
      setSuiteOpen(false);
      setSuiteName("");
      setSuiteDesc("");
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create suite");
    }
  };

  const handleCreateScenario = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetSuite = scSuiteId || projectDetail?.suites[0]?.id;
    if (!targetSuite) {
      toast.error("Create a suite first");
      return;
    }
    try {
      const payload: Record<string, unknown> = {
        name: scName,
        kind: scKind,
        accountId: scAccountId || null,
        freshSession: scFreshSession,
        captureTrace: scCaptureTrace,
        naturalLanguagePrompt: nlPrompt.trim() || null,
      };
      if (scKind === "browser") {
        payload.browserSteps = JSON.parse(stepsJson) as BrowserStep[];
      } else if (scKind === "api") {
        payload.apiSteps = JSON.parse(apiStepsJson);
      } else {
        payload.discoveryConfig = {
          startPath: discoveryStart,
          maxPages: discoveryMaxPages,
          maxDepth: 2,
          includeTouchTargetAudit: true,
          includeOverflowAudit: true,
          includeA11yAudit: true,
          allowFormSubmission: false,
        };
      }
      await api.createScenario(targetSuite, payload);
      toast.success("Scenario saved");
      setScenarioOpen(false);
      setScName("");
      setNlPrompt("");
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save scenario (check step JSON)");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0c1118] m-0">
            Suites, Scenarios & Discovery
          </h1>
          <p className="text-sm text-[#526275] mt-1 mb-0">
            Run deterministic browser journeys, Playwright API checks, or DOM-first screen discovery crawls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {projectDetail && projectDetail.environments.length > 0 && (
            <Select
              aria-label="Target environment for scenario execution"
              value={envId}
              onChange={(e) => setSelectedEnvId(e.target.value)}
              className="w-auto min-w-[200px]"
            >
              {projectDetail.environments.map((env) => (
                <option key={env.id} value={env.id}>
                  Target: {env.name}
                </option>
              ))}
            </Select>
          )}
          <Button variant="secondary" onClick={() => setSuiteOpen(true)} disabled={!projectDetail}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            New Suite
          </Button>
          <Button
            onClick={() => {
              setScSuiteId(projectDetail?.suites[0]?.id ?? "");
              setScenarioOpen(true);
            }}
            disabled={!projectDetail || projectDetail.suites.length === 0}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            New Scenario
          </Button>
        </div>
      </div>

      {!projectDetail || projectDetail.suites.length === 0 ? (
        <Card>
          <EmptyState
            title="No test suites yet"
            description="Create a suite or seed the bundled Pulseboard Example App to get ready-to-run browser, API, and discovery scenarios."
          />
        </Card>
      ) : (
        <div className="space-y-5">
          {projectDetail.suites.map((suite) => {
            const suiteScenarios = projectDetail.scenarios.filter((s) => s.suiteId === suite.id);
            return (
              <Card key={suite.id} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-[#0c1118] m-0">{suite.name}</h2>
                    {suite.description && (
                      <p className="text-xs text-[#526275] mt-0.5 mb-0">{suite.description}</p>
                    )}
                  </div>
                  <Badge tone="neutral">{suiteScenarios.length} scenario(s)</Badge>
                </div>

                {suiteScenarios.length === 0 ? (
                  <p className="text-sm text-[#526275] m-0">No scenarios in this suite yet.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {suiteScenarios.map((scenario) => {
                      const Icon =
                        scenario.kind === "api"
                          ? Terminal
                          : scenario.kind === "discovery"
                            ? Compass
                            : Workflow;
                      const account = projectDetail.accounts.find((a) => a.id === scenario.accountId);
                      return (
                        <div
                          key={scenario.id}
                          className="rounded-2xl border border-[#d5e0eb] bg-[#f7fafd] p-4 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <Badge tone="dark">
                                <Icon className="w-3 h-3" aria-hidden="true" />
                                {scenario.kind}
                              </Badge>
                              <div className="flex items-center gap-1.5">
                                {scenario.freshSession && <Badge tone="warn">fresh login</Badge>}
                                {account && <Badge tone="neutral">{account.role}</Badge>}
                              </div>
                            </div>
                            <h3 className="text-sm font-bold text-[#0c1118] mt-2.5 mb-1">{scenario.name}</h3>
                            {scenario.description && (
                              <p className="text-xs text-[#526275] m-0">{scenario.description}</p>
                            )}
                            <p className="text-xs font-mono text-[#64748b] mt-2 mb-0">
                              {scenario.kind === "browser"
                                ? `${scenario.browserSteps.length} step(s) · ${scenario.viewport.width}×${scenario.viewport.height}`
                                : scenario.kind === "api"
                                  ? `${scenario.apiSteps.length} API request(s)`
                                  : `Crawl ${scenario.discoveryConfig?.startPath ?? "/"} (max ${scenario.discoveryConfig?.maxPages ?? 6} pages)`}
                            </p>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e2e8f0]">
                            <Button size="sm" onClick={() => handleRunScenario(scenario.id)}>
                              <Play className="w-3.5 h-3.5" aria-hidden="true" />
                              Run Now
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete scenario ${scenario.name}`}
                              onClick={async () => {
                                await api.deleteScenario(scenario.id);
                                toast.success("Scenario deleted");
                                await onReload();
                              }}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-[#b42318]" aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <ModalDialog open={suiteOpen} onClose={() => setSuiteOpen(false)} title="Create Suite">
        <form onSubmit={handleCreateSuite} className="space-y-4">
          <Field label="Suite Name" htmlFor="suite-name">
            <Input id="suite-name" value={suiteName} onChange={(e) => setSuiteName(e.target.value)} required />
          </Field>
          <Field label="Description" htmlFor="suite-desc">
            <Textarea id="suite-desc" rows={2} value={suiteDesc} onChange={(e) => setSuiteDesc(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSuiteOpen(false)}>Cancel</Button>
            <Button type="submit">Create Suite</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={scenarioOpen}
        onClose={() => setScenarioOpen(false)}
        title="Create Scenario"
        description="Deterministic scenarios execute with zero AI calls. Optionally draft browser steps from plain English when an AI provider is configured."
      >
        <form onSubmit={handleCreateScenario} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Suite" htmlFor="sc-suite">
              <Select id="sc-suite" value={scSuiteId} onChange={(e) => setScSuiteId(e.target.value)}>
                {projectDetail?.suites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Scenario Type" htmlFor="sc-kind">
              <Select id="sc-kind" value={scKind} onChange={(e) => setScKind(e.target.value as "browser" | "api" | "discovery")}>
                <option value="browser">Browser Journey (Playwright)</option>
                <option value="api">Backend API Suite (APIRequestContext)</option>
                <option value="discovery">Automated App Discovery Crawl</option>
              </Select>
            </Field>
          </div>

          <Field label="Scenario Name" htmlFor="sc-name">
            <Input id="sc-name" value={scName} onChange={(e) => setScName(e.target.value)} required placeholder="Verify task creation flow" />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Test Account (optional)" htmlFor="sc-acc">
              <Select id="sc-acc" value={scAccountId} onChange={(e) => setScAccountId(e.target.value)}>
                <option value="">Unauthenticated</option>
                {projectDetail?.accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.role})</option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-col justify-end gap-2 text-xs text-[#334155]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={scFreshSession} onChange={(e) => setScFreshSession(e.target.checked)} />
                Fresh unauthenticated session (for login tests)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={scCaptureTrace} onChange={(e) => setScCaptureTrace(e.target.checked)} />
                Capture Playwright trace ZIP
              </label>
            </div>
          </div>

          {scKind === "browser" && (
            <>
              <div className="rounded-xl bg-[#edf2f7] p-3 space-y-2">
                <Field label="Natural-Language Workflow (optional AI draft)" htmlFor="sc-nl">
                  <Textarea
                    id="sc-nl"
                    rows={2}
                    value={nlPrompt}
                    onChange={(e) => setNlPrompt(e.target.value)}
                    placeholder="Sign in, navigate to /tasks, create a high priority task, and assert no console errors."
                  />
                </Field>
                {providers.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    <Select
                      aria-label="AI provider for planning"
                      value={planProviderId || providers[0]?.id}
                      onChange={(e) => setPlanProviderId(e.target.value)}
                      className="max-w-[220px]"
                    >
                      {providers.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </Select>
                    <Button size="sm" variant="secondary" onClick={handlePlanWithAi} disabled={planning}>
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      {planning ? "Planning..." : "Draft Steps with AI"}
                    </Button>
                  </div>
                )}
              </div>

              <Field label="Browser Steps JSON" htmlFor="sc-steps">
                <Textarea
                  id="sc-steps"
                  rows={7}
                  value={stepsJson}
                  onChange={(e) => setStepsJson(e.target.value)}
                  className="font-mono text-xs"
                />
              </Field>
            </>
          )}

          {scKind === "api" && (
            <Field label="API Steps JSON" htmlFor="sc-api-steps">
              <Textarea
                id="sc-api-steps"
                rows={7}
                value={apiStepsJson}
                onChange={(e) => setApiStepsJson(e.target.value)}
                className="font-mono text-xs"
              />
            </Field>
          )}

          {scKind === "discovery" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Start Path" htmlFor="disc-start">
                <Input id="disc-start" value={discoveryStart} onChange={(e) => setDiscoveryStart(e.target.value)} />
              </Field>
              <Field label="Max Pages" htmlFor="disc-max">
                <Input
                  id="disc-max"
                  type="number"
                  min={1}
                  max={25}
                  value={discoveryMaxPages}
                  onChange={(e) => setDiscoveryMaxPages(Number(e.target.value))}
                />
              </Field>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setScenarioOpen(false)}>Cancel</Button>
            <Button type="submit">Save Scenario</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
