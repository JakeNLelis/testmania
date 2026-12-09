import {
  ArrowRight,
  CheckCircle2,
  Circle,
  FlaskConical,
  FolderKanban,
  Layers,
  Play,
  Sparkles,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { type ProjectDetail, type WorkspaceOverview, api } from "../lib/api.js";
import { Badge, Button, Card, EmptyState, Select, statusTone } from "./ui/primitives.js";

export function OverviewView({
  overview,
  projectDetail,
  onSeedExample,
  onSelectRun,
  onNavigate,
}: {
  overview: WorkspaceOverview | null;
  projectDetail: ProjectDetail | null;
  onSeedExample: () => Promise<void>;
  onSelectRun: (runId: string) => void;
  onNavigate: (tab: "overview" | "projects" | "scenarios" | "runs" | "visual" | "reviews" | "providers") => void;
}) {
  const [quickScenarioId, setQuickScenarioId] = useState("");
  const [quickEnvId, setQuickEnvId] = useState("");
  const [launching, setLaunching] = useState(false);

  const scenarios = projectDetail?.scenarios ?? [];
  const environments = projectDetail?.environments ?? [];
  const chosenScenarioId = quickScenarioId || scenarios[0]?.id || "";
  const chosenEnvId = quickEnvId || environments[0]?.id || "";

  const passRate =
    overview && overview.runsTotal > 0
      ? Math.round((overview.runsPassed / overview.runsTotal) * 100)
      : null;

  const handleQuickRun = async () => {
    if (!chosenScenarioId || !chosenEnvId) {
      toast.error("Seed the example workspace or configure a scenario and environment first");
      return;
    }
    setLaunching(true);
    try {
      const res = await api.createRun({ scenarioId: chosenScenarioId, environmentId: chosenEnvId });
      toast.success("Run queued — switching to Live Screen-Flow Map");
      onSelectRun(res.run.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start run");
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[#0c1118] m-0">
            Testmania Workspace
          </h1>
          <p className="text-sm text-[#526275] mt-1 mb-0">
            Local-first web testing · real Playwright journeys, observed screen maps, visual diffs, and design reviews.
          </p>
        </div>
        {(!overview || overview.projectsCount === 0) && (
          <Button onClick={onSeedExample}>
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            Seed Pulseboard Example App
          </Button>
        )}
      </div>

      {/* Main 12-col layout echoing the reference dashboard hierarchy */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 space-y-5">
          {/* 4 Soft Mist KPI Tiles */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <Card surface="soft" className="p-4">
              <div className="flex items-center justify-between text-[#526275]">
                <FolderKanban className="w-4 h-4" aria-hidden="true" />
                <span className="text-xs font-medium">Projects</span>
              </div>
              <div className="text-3xl font-bold tracking-tight tabular-nums text-[#0c1118] mt-3">
                {overview?.projectsCount ?? 0}
              </div>
              <div className="text-xs text-[#526275] mt-1">
                {overview?.scenariosCount ?? 0} scenario(s)
              </div>
            </Card>

            <Card surface="soft" className="p-4">
              <div className="flex items-center justify-between text-[#526275]">
                <FlaskConical className="w-4 h-4" aria-hidden="true" />
                <span className="text-xs font-medium">Total Runs</span>
              </div>
              <div className="text-3xl font-bold tracking-tight tabular-nums text-[#0c1118] mt-3">
                {overview?.runsTotal ?? 0}
              </div>
              <div className="text-xs text-[#526275] mt-1">
                {overview?.runsActive ?? 0} active now
              </div>
            </Card>

            <Card surface="soft" className="p-4">
              <div className="flex items-center justify-between text-[#526275]">
                <Workflow className="w-4 h-4" aria-hidden="true" />
                <span className="text-xs font-medium">Pass Rate</span>
              </div>
              <div className="text-3xl font-bold tracking-tight tabular-nums text-[#0c1118] mt-3">
                {passRate === null ? "—" : `${passRate}%`}
              </div>
              <div className="text-xs text-[#526275] mt-1 tabular-nums">
                {overview?.runsPassed ?? 0} passed · {overview?.runsFailed ?? 0} failed
              </div>
            </Card>

            <Card surface="soft" className="p-4">
              <div className="flex items-center justify-between text-[#526275]">
                <Layers className="w-4 h-4" aria-hidden="true" />
                <span className="text-xs font-medium">Visual & Review</span>
              </div>
              <div className="text-3xl font-bold tracking-tight tabular-nums text-[#0c1118] mt-3">
                {overview?.baselinesCount ?? 0}
              </div>
              <div className="text-xs text-[#526275] mt-1">
                baselines · {overview?.reviewsCount ?? 0} review(s)
              </div>
            </Card>
          </div>

          {/* Recent Runs Table */}
          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#0c1118] m-0">Recent Runs</h2>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("runs")}>
                View all runs
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            </div>

            {!overview || overview.recentRuns.length === 0 ? (
              <EmptyState
                title="No test runs executed yet"
                description="Seed the bundled Pulseboard Example App and trigger a run on the right to see live screenshots, screen-flow transitions, and assertion evidence."
                action={
                  <Button size="sm" onClick={onSeedExample}>
                    Seed Example Workspace
                  </Button>
                }
              />
            ) : (
              <>
                <ul className="sm:hidden space-y-2.5 list-none p-0 m-0">
                  {overview.recentRuns.map((item) => (
                    <li key={item.run.id} className="rounded-2xl border border-[#e2e8f0] p-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectRun(item.run.id)}
                          className="text-left text-sm font-semibold text-[#0c1118] hover:underline cursor-pointer bg-transparent border-0 p-0"
                        >
                          {item.scenarioName}
                        </button>
                        <Badge tone={statusTone(item.run.status)}>{item.run.status}</Badge>
                      </div>
                      <div className="text-xs text-[#526275] flex flex-wrap justify-between gap-2 tabular-nums">
                        <span>
                          {item.run.stats.screensObserved} screens · {item.run.stats.assertionsPassed}/
                          {item.run.stats.assertionsTotal} assertions
                        </span>
                        <span>{new Date(item.run.createdAt).toLocaleTimeString()}</span>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <caption className="sr-only">Recent Testmania runs</caption>
                    <thead>
                      <tr className="border-b border-[#e2e8f0] text-left text-xs text-[#526275]">
                        <th scope="col" className="py-2.5 pr-3">Scenario</th>
                        <th scope="col" className="py-2.5 pr-3">Status</th>
                        <th scope="col" className="py-2.5 pr-3">Evidence</th>
                        <th scope="col" className="py-2.5 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.recentRuns.map((item) => (
                        <tr
                          key={item.run.id}
                          className="border-b border-[#eef2f6] last:border-0 hover:bg-[#f7fafd]"
                        >
                          <td className="py-3 pr-3">
                            <button
                              type="button"
                              onClick={() => onSelectRun(item.run.id)}
                              className="text-left font-semibold text-[#0c1118] hover:underline cursor-pointer bg-transparent border-0 p-0"
                            >
                              {item.scenarioName}
                            </button>
                            <div className="text-xs text-[#526275]">
                              {item.projectName} · {item.environmentName}
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            <Badge tone={statusTone(item.run.status)}>{item.run.status}</Badge>
                          </td>
                          <td className="py-3 pr-3 text-xs text-[#526275] tabular-nums">
                            {item.run.stats.screensObserved} screens · {item.run.stats.assertionsPassed}/
                            {item.run.stats.assertionsTotal} assertions
                          </td>
                          <td className="py-3 text-right text-xs text-[#526275] tabular-nums">
                            {new Date(item.run.createdAt).toLocaleTimeString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </div>

        {/* Right Rail: High-Contrast Dark Launch Panel + Real Workspace Checklist */}
        <div className="xl:col-span-4 space-y-5">
          <Card surface="dark" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#94a3b8]">
                Run Launcher
              </span>
              <Badge tone={overview && overview.runsActive > 0 ? "warn" : "pass"}>
                {overview && overview.runsActive > 0 ? `${overview.runsActive} running` : "Worker ready"}
              </Badge>
            </div>
            <div>
              <h2 className="text-lg font-bold text-white m-0">Execute Real Journey</h2>
              <p className="text-xs text-[#cbd5e1] mt-1 mb-0">
                Runs Playwright in an isolated context and streams observed screens live.
              </p>
            </div>

            {scenarios.length === 0 ? (
              <Button variant="inverted" className="w-full" onClick={onSeedExample}>
                Seed Example App First
              </Button>
            ) : (
              <div className="space-y-3">
                <div>
                  <label htmlFor="quick-scenario" className="block text-xs text-[#cbd5e1] mb-1">
                    Scenario
                  </label>
                  <select
                    id="quick-scenario"
                    value={chosenScenarioId}
                    onChange={(e) => setQuickScenarioId(e.target.value)}
                    className="w-full min-h-10 rounded-xl bg-[#1a202c] border border-white/15 px-3 text-sm text-white"
                  >
                    {scenarios.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.kind}] {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="quick-env" className="block text-xs text-[#cbd5e1] mb-1">
                    Environment
                  </label>
                  <select
                    id="quick-env"
                    value={chosenEnvId}
                    onChange={(e) => setQuickEnvId(e.target.value)}
                    className="w-full min-h-10 rounded-xl bg-[#1a202c] border border-white/15 px-3 text-sm text-white"
                  >
                    {environments.map((env) => (
                      <option key={env.id} value={env.id}>
                        {env.name} ({env.baseUrl})
                      </option>
                    ))}
                  </select>
                </div>
                <Button variant="inverted" className="w-full" onClick={handleQuickRun} disabled={launching}>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  {launching ? "Queueing Run..." : "Start Live Run"}
                </Button>
              </div>
            )}
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-[#0c1118] m-0">Workspace Readiness</h2>
            <ul className="space-y-2.5 list-none p-0 m-0 text-sm">
              {[
                {
                  done: (overview?.projectsCount ?? 0) > 0,
                  label: "Configure project & target URL",
                  action: () => onNavigate("projects"),
                },
                {
                  done: (overview?.runsTotal ?? 0) > 0,
                  label: "Run browser, API, or discovery test",
                  action: () => onNavigate("scenarios"),
                },
                {
                  done: (overview?.baselinesCount ?? 0) > 0,
                  label: "Approve initial visual baseline",
                  action: () => onNavigate("visual"),
                },
                {
                  done: (overview?.reviewsCount ?? 0) > 0,
                  label: "Capture responsive design review",
                  action: () => onNavigate("reviews"),
                },
              ].map((step) => (
                <li key={step.label}>
                  <button
                    type="button"
                    onClick={step.action}
                    className="w-full text-left flex items-center gap-3 p-2.5 rounded-xl hover:bg-[#edf2f7] cursor-pointer bg-transparent border-0"
                  >
                    {step.done ? (
                      <CheckCircle2 className="w-4 h-4 text-[#0f7a4e] shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#94a3b8] shrink-0" aria-hidden="true" />
                    )}
                    <span className={step.done ? "text-[#526275] line-through" : "text-[#0c1118] font-medium"}>
                      {step.label}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
