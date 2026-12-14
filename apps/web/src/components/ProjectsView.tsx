import { Globe, KeyRound, Plus, ShieldCheck, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { type ProjectDetail, type TestAccount, api } from "../lib/api.js";
import { Badge, Button, Card, EmptyState, Field, Input, ModalDialog, Select, Textarea, statusTone } from "./ui/primitives.js";

export function ProjectsView({
  projectDetail,
  onReload,
  onProjectCreated,
}: {
  projectDetail: ProjectDetail | null;
  onReload: () => Promise<void>;
  onProjectCreated: (projectId: string) => void;
}) {
  const [projectOpen, setProjectOpen] = useState(false);
  const [envOpen, setEnvOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [ssoAccount, setSsoAccount] = useState<TestAccount | null>(null);

  const [projName, setProjName] = useState("");
  const [projDesc, setProjDesc] = useState("");
  const [projRepo, setProjRepo] = useState("");

  const [envName, setEnvName] = useState("Local");
  const [envUrl, setEnvUrl] = useState("http://127.0.0.1:43199");

  const [accName, setAccName] = useState("");
  const [accRole, setAccRole] = useState("admin");
  const [accMode, setAccMode] = useState<"form" | "sso_manual">("form");
  const [accLoginUrl, setAccLoginUrl] = useState("/login");
  const [accUser, setAccUser] = useState("");
  const [accPass, setAccPass] = useState("");
  const [accUsernameSelector, setAccUsernameSelector] = useState('input[name="email"], input[type="email"]');
  const [accPasswordSelector, setAccPasswordSelector] = useState('input[name="password"], input[type="password"]');
  const [accSubmitSelector, setAccSubmitSelector] = useState('button[type="submit"]');
  const [accCheckUrl, setAccCheckUrl] = useState("/api/auth/me");
  const [accAuthCheckSelector, setAccAuthCheckSelector] = useState("");
  const [ssoJson, setSsoJson] = useState("");

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createProject({
        name: projName,
        description: projDesc,
        repoUrl: projRepo.trim() || null,
      });
      toast.success(`Created project "${res.project.name}"`);
      setProjectOpen(false);
      setProjName("");
      setProjDesc("");
      setProjRepo("");
      onProjectCreated(res.project.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create project");
    }
  };

  const handleCreateEnv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectDetail) return;
    try {
      await api.createEnvironment(projectDetail.project.id, {
        name: envName,
        baseUrl: envUrl,
        allowLocalTargets: true,
      });
      toast.success("Environment saved");
      setEnvOpen(false);
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add environment");
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectDetail) return;
    try {
      await api.createAccount(projectDetail.project.id, {
        name: accName,
        role: accRole,
        loginMode: accMode,
        loginUrl: accLoginUrl,
        username: accUser,
        password: accPass || undefined,
        usernameSelector: accUsernameSelector.trim() || undefined,
        passwordSelector: accPasswordSelector.trim() || undefined,
        submitSelector: accSubmitSelector.trim() || undefined,
        authCheckUrl: accCheckUrl.trim() || null,
        authCheckSelector: accAuthCheckSelector.trim() || null,
        reuseSession: true,
      });
      toast.success("Test account saved (credentials encrypted at rest)");
      setAccountOpen(false);
      setAccName("");
      setAccUser("");
      setAccPass("");
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create account");
    }
  };

  const handleImportSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ssoAccount) return;
    try {
      await api.updateAccountSession(ssoAccount.id, ssoJson);
      toast.success("Encrypted Playwright storageState saved for session reuse");
      setSsoAccount(null);
      setSsoJson("");
      await onReload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid storageState JSON");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0c1118] m-0">
            Projects, Environments & Test Accounts
          </h1>
          <p className="text-sm text-[#526275] mt-1 mb-0">
            Configure target application URLs and dedicated synthetic test accounts with encrypted session reuse.
          </p>
        </div>
        <Button onClick={() => setProjectOpen(true)}>
          <Plus className="w-4 h-4" aria-hidden="true" />
          New Project
        </Button>
      </div>

      {!projectDetail ? (
        <Card>
          <EmptyState
            title="No project selected"
            description="Create a project or seed the bundled Pulseboard Example App from Overview."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {/* Environments */}
          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#0c1118] m-0 flex items-center gap-2">
                  <Globe className="w-4 h-4" aria-hidden="true" />
                  Target Environments
                </h2>
                <p className="text-xs text-[#526275] m-0 mt-0.5">
                  SSRF guard allows local dev targets while blocking cloud metadata endpoints.
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setEnvOpen(true)}>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add URL
              </Button>
            </div>

            {projectDetail.environments.length === 0 ? (
              <EmptyState title="No environments" description="Add a base URL (such as http://127.0.0.1:43199) to run tests." />
            ) : (
              <ul className="space-y-2.5 list-none p-0 m-0">
                {projectDetail.environments.map((env) => (
                  <li
                    key={env.id}
                    className="rounded-2xl border border-[#d5e0eb] bg-[#f7fafd] p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#0c1118]">{env.name}</div>
                      <div className="text-xs font-mono text-[#526275] truncate">{env.baseUrl}</div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete environment ${env.name}`}
                      onClick={async () => {
                        await api.deleteEnvironment(env.id);
                        toast.success("Environment removed");
                        await onReload();
                      }}
                    >
                      <Trash2 className="w-4 h-4 text-[#b42318]" aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            {projectDetail.project.repoUrl && (
              <div className="rounded-xl bg-[#edf2f7] p-3 text-xs text-[#334155]">
                <strong>Linked repository:</strong>{" "}
                <a href={projectDetail.project.repoUrl} target="_blank" rel="noreferrer" className="underline">
                  {projectDetail.project.repoUrl}
                </a>
              </div>
            )}
          </Card>

          {/* Dedicated Test Accounts */}
          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#0c1118] m-0 flex items-center gap-2">
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  Dedicated Test Accounts
                </h2>
                <p className="text-xs text-[#526275] m-0 mt-0.5">
                  Passwords & Playwright storageState are AES-256-GCM encrypted at rest and never returned in API responses.
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setAccountOpen(true)}>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Account
              </Button>
            </div>

            {projectDetail.accounts.length === 0 ? (
              <EmptyState
                title="No test accounts"
                description="Add a dedicated form-login or user-driven SSO session account."
              />
            ) : (
              <ul className="space-y-2.5 list-none p-0 m-0">
                {projectDetail.accounts.map((acc) => (
                  <li key={acc.id} className="rounded-2xl border border-[#d5e0eb] bg-[#f7fafd] p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-[#0c1118]">{acc.name}</div>
                        <div className="text-xs text-[#526275]">
                          Role: <strong>{acc.role}</strong> · Mode:{" "}
                          <code>{acc.loginMode === "sso_manual" ? "Manual SSO Session" : "Form Login"}</code>
                          {acc.username ? ` · ${acc.username}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge tone={statusTone(acc.sessionStatus)}>session: {acc.sessionStatus}</Badge>
                        {acc.hasPassword && (
                          <Badge tone="neutral">
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                            encrypted
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setSsoAccount(acc)}>
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        Import SSO / storageState
                      </Button>
                      {acc.hasSession && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            await api.updateAccountSession(acc.id, null);
                            toast.success("Saved session cleared");
                            await onReload();
                          }}
                        >
                          Clear Session
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete account ${acc.name}`}
                        onClick={async () => {
                          await api.deleteAccount(acc.id);
                          toast.success("Account deleted");
                          await onReload();
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#b42318]" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <ModalDialog open={projectOpen} onClose={() => setProjectOpen(false)} title="Create Project">
        <form onSubmit={handleCreateProject} className="space-y-4">
          <Field label="Project Name" htmlFor="prj-name">
            <Input id="prj-name" value={projName} onChange={(e) => setProjName(e.target.value)} required placeholder="Checkout Web App" />
          </Field>
          <Field label="Description" htmlFor="prj-desc">
            <Textarea id="prj-desc" rows={2} value={projDesc} onChange={(e) => setProjDesc(e.target.value)} />
          </Field>
          <Field label="Repository URL (optional)" htmlFor="prj-repo">
            <Input id="prj-repo" type="url" value={projRepo} onChange={(e) => setProjRepo(e.target.value)} placeholder="https://github.com/org/repo" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setProjectOpen(false)}>Cancel</Button>
            <Button type="submit">Create Project</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={envOpen} onClose={() => setEnvOpen(false)} title="Add Target Environment">
        <form onSubmit={handleCreateEnv} className="space-y-4">
          <Field label="Environment Name" htmlFor="env-name">
            <Input id="env-name" value={envName} onChange={(e) => setEnvName(e.target.value)} required />
          </Field>
          <Field label="Base URL" htmlFor="env-url" hint="Must use http:// or https://; cloud metadata IPs are blocked.">
            <Input id="env-url" type="url" value={envUrl} onChange={(e) => setEnvUrl(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEnvOpen(false)}>Cancel</Button>
            <Button type="submit">Save Environment</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        title="Add Dedicated Test Account"
        description="Use synthetic test accounts only. For Google/SSO, pick Manual SSO Session and import captured storageState after signing in yourself."
      >
        <form onSubmit={handleCreateAccount} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Account Name" htmlFor="acc-name">
              <Input id="acc-name" value={accName} onChange={(e) => setAccName(e.target.value)} required placeholder="QA Editor" />
            </Field>
            <Field label="Role Label" htmlFor="acc-role">
              <Input id="acc-role" value={accRole} onChange={(e) => setAccRole(e.target.value)} required placeholder="admin / editor / viewer" />
            </Field>
          </div>
          <Field label="Authentication Mode" htmlFor="acc-mode">
            <Select id="acc-mode" value={accMode} onChange={(e) => setAccMode(e.target.value as "form" | "sso_manual")}>
              <option value="form">Username / Password Form Login</option>
              <option value="sso_manual">Manual Google / Enterprise SSO Session Reuse</option>
            </Select>
          </Field>
          {accMode === "form" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Login Path / URL" htmlFor="acc-login-url">
                  <Input id="acc-login-url" value={accLoginUrl} onChange={(e) => setAccLoginUrl(e.target.value)} />
                </Field>
                <Field label="Auth Check Endpoint (for expiry check)" htmlFor="acc-check-url">
                  <Input id="acc-check-url" value={accCheckUrl} onChange={(e) => setAccCheckUrl(e.target.value)} placeholder="/api/auth/me" />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Username / Email" htmlFor="acc-user">
                  <Input id="acc-user" value={accUser} onChange={(e) => setAccUser(e.target.value)} required />
                </Field>
                <Field label="Password (encrypted at rest)" htmlFor="acc-pass">
                  <Input id="acc-pass" type="password" value={accPass} onChange={(e) => setAccPass(e.target.value)} required />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Username Selector" htmlFor="acc-username-selector">
                  <Input
                    id="acc-username-selector"
                    value={accUsernameSelector}
                    onChange={(e) => setAccUsernameSelector(e.target.value)}
                    placeholder='input[name="email"], input[type="email"]'
                    className="font-mono text-xs"
                  />
                </Field>
                <Field label="Password Selector" htmlFor="acc-password-selector">
                  <Input
                    id="acc-password-selector"
                    value={accPasswordSelector}
                    onChange={(e) => setAccPasswordSelector(e.target.value)}
                    placeholder='input[name="password"], input[type="password"]'
                    className="font-mono text-xs"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Submit Button Selector" htmlFor="acc-submit-selector">
                  <Input
                    id="acc-submit-selector"
                    value={accSubmitSelector}
                    onChange={(e) => setAccSubmitSelector(e.target.value)}
                    placeholder='button[type="submit"]'
                    className="font-mono text-xs"
                  />
                </Field>
                <Field label="Auth Check Selector (optional)" htmlFor="acc-check-selector">
                  <Input
                    id="acc-check-selector"
                    value={accAuthCheckSelector}
                    onChange={(e) => setAccAuthCheckSelector(e.target.value)}
                    placeholder='[data-testid="user-session"]'
                    className="font-mono text-xs"
                  />
                </Field>
              </div>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAccountOpen(false)}>Cancel</Button>
            <Button type="submit">Save Account</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(ssoAccount)}
        onClose={() => setSsoAccount(null)}
        title={`Import Session State — ${ssoAccount?.name ?? ""}`}
        description="Paste Playwright storageState JSON captured via user-driven sign-in. Testmania never bypasses MFA or Google/SSO restrictions."
      >
        <form onSubmit={handleImportSession} className="space-y-4">
          <Field label="Playwright storageState JSON" htmlFor="sso-json" hint='Must contain "cookies" or "origins" arrays.'>
            <Textarea
              id="sso-json"
              rows={6}
              value={ssoJson}
              onChange={(e) => setSsoJson(e.target.value)}
              placeholder='{"cookies": [], "origins": []}'
              required
              className="font-mono text-xs"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSsoAccount(null)}>Cancel</Button>
            <Button type="submit">Save Encrypted Session</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
