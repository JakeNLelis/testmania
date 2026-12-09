import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FolderKanban,
  Home,
  Layers,
  Menu,
  MonitorSmartphone,
  Workflow,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Toaster, toast } from "sonner";
import { DesignReviewsView } from "./components/DesignReviewsView.js";
import { OverviewView } from "./components/OverviewView.js";
import { ProjectsView } from "./components/ProjectsView.js";
import { ProvidersView } from "./components/ProvidersView.js";
import { RunsView } from "./components/RunsView.js";
import { ScenariosView } from "./components/ScenariosView.js";
import { VisualBaselinesView } from "./components/VisualBaselinesView.js";
import { Badge, Select } from "./components/ui/primitives.js";
import {
  type Project,
  type ProjectDetail,
  type ProviderProfile,
  type WorkspaceOverview,
  api,
} from "./lib/api.js";

type NavKey = "overview" | "projects" | "scenarios" | "runs" | "visual" | "reviews" | "providers";

const NAV_ITEMS: ReadonlyArray<{ key: NavKey; label: string; icon: typeof Home }> = [
  { key: "overview", label: "Overview", icon: Home },
  { key: "runs", label: "Runs & Map", icon: Activity },
  { key: "scenarios", label: "Scenarios", icon: Workflow },
  { key: "projects", label: "Projects", icon: FolderKanban },
  { key: "visual", label: "Visual Diffs", icon: Layers },
  { key: "reviews", label: "Design Review", icon: MonitorSmartphone },
  { key: "providers", label: "AI Providers", icon: Cpu },
];

export function App() {
  const [nav, setNav] = useState<NavKey>("overview");
  const [railExpanded, setRailExpanded] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [apiStatus, setApiStatus] = useState<"checking" | "online" | "offline">("checking");
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderProfile[]>([]);

  const loadGlobal = useCallback(async () => {
    try {
      const [h, ov, prjRes, prvRes] = await Promise.all([
        api.health(),
        api.overview(),
        api.listProjects(),
        api.listProviders(),
      ]);
      setApiStatus(h.status === "ok" ? "online" : "offline");
      setOverview(ov);
      setProjects(prjRes.projects);
      setProviders(prvRes.providers);
      setSelectedProjectId((prev) =>
        prev && prjRes.projects.some((p) => p.id === prev) ? prev : prjRes.projects[0]?.id ?? null,
      );
    } catch {
      setApiStatus("offline");
    }
  }, []);

  const loadProjectDetail = useCallback(async (projectId: string | null) => {
    if (!projectId) {
      setProjectDetail(null);
      return;
    }
    try {
      const detail = await api.getProject(projectId);
      setProjectDetail(detail);
    } catch {
      setProjectDetail(null);
    }
  }, []);

  useEffect(() => {
    void loadGlobal();
  }, [loadGlobal]);

  useEffect(() => {
    void loadProjectDetail(selectedProjectId);
  }, [selectedProjectId, loadProjectDetail]);

  const handleSeedExample = async () => {
    try {
      const res = await api.seedExample();
      toast.success(
        res.created
          ? "Seeded Pulseboard Example App project with 5 ready-to-run scenarios"
          : "Pulseboard Example App already exists",
      );
      await loadGlobal();
      setSelectedProjectId(res.project.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to seed example app");
    }
  };

  const openRun = (runId: string) => {
    setSelectedRunId(runId);
    setNav("runs");
  };

  return (
    <div className="min-h-dvh bg-[#ebf0f5] text-[#0c1118] flex flex-col md:flex-row">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop Floating Dark Rail (echoing reference aesthetic) */}
      <aside
        className={`hidden md:flex flex-col justify-between dark-surface bg-[#0d1015] text-white rounded-[24px] m-3 p-3 shrink-0 transition-[width] duration-150 ${
          railExpanded ? "w-56" : "w-[72px]"
        }`}
      >
        <div className="space-y-4">
          <div className={`flex items-center px-1.5 pt-1 ${railExpanded ? "justify-between" : "flex-col gap-2.5"}`}>
            <span className="font-bold tracking-tight text-sm whitespace-nowrap overflow-hidden">
              {railExpanded ? (
                <>
                  testmania<span className="text-[#34d399]">.</span>
                </>
              ) : (
                <>
                  tm<span className="text-[#34d399]">.</span>
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => setRailExpanded((v) => !v)}
              aria-label={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
              className="w-7 h-7 rounded-full bg-white text-[#0d1015] inline-flex items-center justify-center cursor-pointer hover:bg-[#e2eaf2] shrink-0"
            >
              {railExpanded ? (
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav aria-label="Primary" className="space-y-1.5">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = nav === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setNav(key)}
                  aria-current={active ? "page" : undefined}
                  aria-label={railExpanded ? undefined : label}
                  title={railExpanded ? undefined : label}
                  className={`w-full min-h-11 rounded-2xl flex items-center gap-3 px-3 transition-colors cursor-pointer ${
                    active
                      ? "bg-white text-[#0d1015] font-semibold"
                      : "text-[#9aa6b5] hover:bg-[#1b212c] hover:text-white"
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  {railExpanded && <span className="text-sm truncate">{label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="px-2 pb-1 text-[11px] text-[#7c8da1] truncate">
          {railExpanded ? "Local self-hosted mode" : "Local"}
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="md:hidden dark-surface bg-[#0d1015] text-white px-4 py-3 flex items-center justify-between gap-3">
        <span className="font-bold text-base tracking-tight">
          testmania<span className="text-[#34d399]">.</span>
        </span>
        <div className="flex items-center gap-2">
          <Badge tone={apiStatus === "online" ? "pass" : apiStatus === "offline" ? "fail" : "warn"}>
            {apiStatus}
          </Badge>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
            className="min-h-10 min-w-10 rounded-xl bg-white/10 inline-flex items-center justify-center text-white cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <nav aria-label="Mobile" className="md:hidden dark-surface bg-[#0d1015] text-white px-3 pb-3 grid grid-cols-2 gap-1.5">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setNav(key);
                setMobileMenuOpen(false);
              }}
              aria-current={nav === key ? "page" : undefined}
              className={`min-h-10 px-3 py-2 rounded-xl flex items-center gap-2 text-sm cursor-pointer ${
                nav === key ? "bg-white text-[#0d1015] font-semibold" : "text-[#cbd5e1] bg-white/5"
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="px-4 md:px-7 pt-4 pb-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {projects.length > 0 && (
              <Select
                aria-label="Active project"
                value={selectedProjectId ?? ""}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-auto min-w-[220px] bg-white/90"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          </div>

          <div className="hidden md:flex items-center gap-2.5" role="status" aria-live="polite">
            <Badge tone={apiStatus === "online" ? "pass" : apiStatus === "offline" ? "fail" : "warn"}>
              API {apiStatus === "online" ? "Connected" : apiStatus === "checking" ? "Checking" : "Unavailable"}
            </Badge>
            <Badge tone="neutral">SQLite · Local</Badge>
          </div>
        </div>

        <main id="main-content" tabIndex={-1} className="flex-1 px-4 md:px-7 pb-8 pt-2 max-w-[1440px] w-full">
          {nav === "overview" && (
            <OverviewView
              overview={overview}
              projectDetail={projectDetail}
              onSeedExample={handleSeedExample}
              onSelectRun={openRun}
              onNavigate={setNav}
            />
          )}

          {nav === "runs" && (
            <RunsView
              projectId={selectedProjectId}
              selectedRunId={selectedRunId}
              onSelectRun={setSelectedRunId}
              providers={providers}
              onRefreshGlobal={() => void loadGlobal()}
            />
          )}

          {nav === "scenarios" && (
            <ScenariosView
              projectDetail={projectDetail}
              providers={providers}
              onReload={async () => {
                await loadGlobal();
                await loadProjectDetail(selectedProjectId);
              }}
              onRunCreated={openRun}
            />
          )}

          {nav === "projects" && (
            <ProjectsView
              projectDetail={projectDetail}
              onReload={async () => {
                await loadGlobal();
                await loadProjectDetail(selectedProjectId);
              }}
              onProjectCreated={async (id) => {
                await loadGlobal();
                setSelectedProjectId(id);
              }}
            />
          )}

          {nav === "visual" && (
            <VisualBaselinesView
              projectId={selectedProjectId}
              onRefreshGlobal={() => void loadGlobal()}
            />
          )}

          {nav === "reviews" && (
            <DesignReviewsView
              projectDetail={projectDetail}
              onReload={async () => {
                await loadGlobal();
                await loadProjectDetail(selectedProjectId);
              }}
            />
          )}

          {nav === "providers" && (
            <ProvidersView providers={providers} onReload={loadGlobal} />
          )}
        </main>
      </div>

      <Toaster position="bottom-right" richColors />
    </div>
  );
}
