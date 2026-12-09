import { randomUUID } from "node:crypto";
import Fastify from "fastify";

interface DemoUser {
  email: string;
  password: string;
  name: string;
  role: "admin" | "editor" | "viewer";
}

export interface DemoTask {
  id: string;
  title: string;
  status: "open" | "in_progress" | "done";
  priority: "low" | "medium" | "high";
  assignee: string;
  createdAt: string;
}

export const DEMO_USERS: readonly DemoUser[] = [
  { email: "admin@demo.test", password: "AdminPass!2026", name: "Avery Admin", role: "admin" },
  { email: "editor@demo.test", password: "EditorPass!2026", name: "Ellis Editor", role: "editor" },
  { email: "viewer@demo.test", password: "ViewerPass!2026", name: "Val Viewer", role: "viewer" },
];

function initialTasks(): DemoTask[] {
  return [
    {
      id: "task-101",
      title: "Verify checkout invoice totals",
      status: "in_progress",
      priority: "high",
      assignee: "Avery Admin",
      createdAt: "2026-12-01T09:00:00.000Z",
    },
    {
      id: "task-102",
      title: "Audit mobile navigation touch targets",
      status: "open",
      priority: "medium",
      assignee: "Ellis Editor",
      createdAt: "2026-12-02T11:30:00.000Z",
    },
    {
      id: "task-103",
      title: "Publish release checklist",
      status: "done",
      priority: "low",
      assignee: "Val Viewer",
      createdAt: "2026-12-03T14:15:00.000Z",
    },
  ];
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function layoutHtml(opts: {
  title: string;
  user: DemoUser | null;
  activeNav: "dashboard" | "tasks" | "settings" | "login";
  visualRegression?: boolean;
  body: string;
}): string {
  const accent = opts.visualRegression ? "#dc2626" : "#111827";
  const bannerBg = opts.visualRegression ? "#fef2f2" : "#ffffff";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(opts.title)} | Pulseboard Example</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #edf2f7; color: #0f172a; line-height: 1.5; }
    header { background: ${accent}; color: #f8fafc; padding: 0.9rem 1.5rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
    .brand { font-weight: 700; font-size: 1.1rem; letter-spacing: -0.02em; color: #fff; text-decoration: none; }
    nav { display: flex; gap: 0.75rem; align-items: center; }
    nav a { color: #cbd5e1; text-decoration: none; padding: 0.45rem 0.75rem; border-radius: 0.5rem; font-size: 0.9rem; min-height: 36px; display: inline-flex; align-items: center; }
    nav a[aria-current="page"], nav a:hover { background: rgba(255,255,255,0.14); color: #fff; }
    main { max-width: 960px; margin: 1.75rem auto; padding: 0 1.25rem; }
    .card { background: ${bannerBg}; border: 1px solid #dbe4ee; border-radius: 1rem; padding: 1.25rem 1.5rem; margin-bottom: 1.25rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 1rem; margin-bottom: 1.25rem; }
    .kpi-value { font-size: 2rem; font-weight: 700; margin: 0.25rem 0; }
    .muted { color: #475569; font-size: 0.9rem; }
    .btn { background: ${accent}; color: #fff; border: 0; border-radius: 0.65rem; padding: 0.6rem 1rem; min-height: 40px; cursor: pointer; font-weight: 600; font-size: 0.9rem; }
    .btn-secondary { background: #e2e8f0; color: #0f172a; }
    input, select { width: 100%; padding: 0.55rem 0.75rem; border: 1px solid #cbd5e1; border-radius: 0.6rem; font-size: 0.95rem; min-height: 40px; }
    label { display: block; font-weight: 600; font-size: 0.875rem; margin-bottom: 0.35rem; }
    .field { margin-bottom: 0.9rem; }
    .alert { padding: 0.8rem 1rem; border-radius: 0.7rem; background: #fee2e2; color: #991b1b; border: 1px solid #fecaca; margin-bottom: 1rem; }
    .ok { background: #dcfce7; color: #166534; border-color: #bbf7d0; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.75rem 0.6rem; border-bottom: 1px solid #e2e8f0; }
    .badge { display: inline-block; padding: 0.2rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 600; background: #e2e8f0; color: #1e293b; }
    .badge.done { background: #dcfce7; color: #166534; }
    .badge.in_progress { background: #fef3c7; color: #92400e; }
    .user-chip { display: inline-flex; align-items: center; gap: 0.6rem; font-size: 0.85rem; }
  </style>
</head>
<body>
  <header>
    <a href="/" class="brand">Pulseboard</a>
    ${
      opts.user
        ? `<nav aria-label="Primary">
            <a href="/" ${opts.activeNav === "dashboard" ? 'aria-current="page"' : ""}>Dashboard</a>
            <a href="/tasks" ${opts.activeNav === "tasks" ? 'aria-current="page"' : ""}>Tasks</a>
            <a href="/settings" ${opts.activeNav === "settings" ? 'aria-current="page"' : ""}>Settings</a>
          </nav>
          <div class="user-chip" data-testid="user-session">
            <span>${escapeHtml(opts.user.name)} (${escapeHtml(opts.user.role)})</span>
            <button type="button" class="btn btn-secondary" id="logout-btn" data-testid="logout-btn">Sign out</button>
          </div>`
        : `<nav aria-label="Primary"><a href="/login" aria-current="page">Sign in</a></nav>`
    }
  </header>
  <main>
    ${opts.body}
  </main>
  <script>
    const logoutBtn = document.getElementById("logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        window.location.href = "/login";
      });
    }
  </script>
</body>
</html>`;
}

export function createExampleApp(options?: { logger?: boolean }) {
  const app = Fastify({ logger: options?.logger ?? false });
  const sessions = new Map<string, DemoUser>();
  let tasks: DemoTask[] = initialTasks();
  let workspaceTitle = "Pulseboard Engineering";

  function getSessionUser(cookieHeader: string | undefined): DemoUser | null {
    const sid = parseCookie(cookieHeader, "pb_session");
    if (!sid) return null;
    return sessions.get(sid) ?? null;
  }

  app.get("/api/health", async () => ({ status: "ok", app: "pulseboard-example" }));

  app.post("/api/reset", async () => {
    tasks = initialTasks();
    workspaceTitle = "Pulseboard Engineering";
    return { status: "reset", taskCount: tasks.length };
  });

  app.post("/api/auth/login", async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const user = DEMO_USERS.find((u) => u.email === email && u.password === password);
    if (!user) {
      return reply.code(401).send({ error: "Invalid email or password" });
    }
    const sid = randomUUID();
    sessions.set(sid, user);
    reply.header("set-cookie", `pb_session=${encodeURIComponent(sid)}; Path=/; HttpOnly; SameSite=Lax`);
    return { user: { email: user.email, name: user.name, role: user.role } };
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const sid = parseCookie(request.headers.cookie, "pb_session");
    if (sid) sessions.delete(sid);
    reply.header("set-cookie", "pb_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax");
    return { ok: true };
  });

  app.post("/api/auth/expire", async (request) => {
    const sid = parseCookie(request.headers.cookie, "pb_session");
    if (sid) sessions.delete(sid);
    return { expired: true };
  });

  app.get("/api/auth/me", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.code(401).send({ error: "Unauthenticated" });
    return { user: { email: user.email, name: user.name, role: user.role } };
  });

  app.get("/api/tasks", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    return { tasks, count: tasks.length };
  });

  app.post("/api/tasks", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (user.role === "viewer") return reply.code(403).send({ error: "Viewer role is read-only" });
    const body = (request.body ?? {}) as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const priority =
      body.priority === "low" || body.priority === "medium" || body.priority === "high"
        ? body.priority
        : "medium";
    if (!title) return reply.code(400).send({ error: "Task title is required" });
    const created: DemoTask = {
      id: `task-${100 + tasks.length + 1}`,
      title,
      status: "open",
      priority,
      assignee: user.name,
      createdAt: new Date().toISOString(),
    };
    tasks.unshift(created);
    return reply.code(201).send({ task: created });
  });

  app.patch("/api/tasks/:id", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (user.role === "viewer") return reply.code(403).send({ error: "Viewer role is read-only" });
    const { id } = request.params as { id: string };
    const found = tasks.find((t) => t.id === id);
    if (!found) return reply.code(404).send({ error: "Task not found" });
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (body.status === "open" || body.status === "in_progress" || body.status === "done") {
      found.status = body.status;
    }
    if (typeof body.title === "string" && body.title.trim()) {
      found.title = body.title.trim();
    }
    return { task: found };
  });

  app.delete("/api/tasks/:id", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (user.role !== "admin") return reply.code(403).send({ error: "Admin role required" });
    const { id } = request.params as { id: string };
    const index = tasks.findIndex((t) => t.id === id);
    if (index === -1) return reply.code(404).send({ error: "Task not found" });
    const [removed] = tasks.splice(index, 1);
    return { deleted: removed };
  });

  app.post("/api/settings", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.code(401).send({ error: "Authentication required" });
    if (user.role !== "admin") return reply.code(403).send({ error: "Admin role required" });
    const body = (request.body ?? {}) as Record<string, unknown>;
    if (typeof body.workspaceTitle === "string" && body.workspaceTitle.trim()) {
      workspaceTitle = body.workspaceTitle.trim();
    }
    return { workspaceTitle };
  });

  app.get("/login", async (_request, reply) => {
    const html = layoutHtml({
      title: "Sign in",
      user: null,
      activeNav: "login",
      body: `
        <section class="card" style="max-width:440px;margin:2rem auto;">
          <h1>Sign in to Pulseboard</h1>
          <p class="muted">Bundled Testmania example target using synthetic test accounts.</p>
          <div id="login-error" class="alert" role="alert" hidden></div>
          <form id="login-form">
            <div class="field">
              <label for="email">Email</label>
              <input id="email" name="email" type="email" autocomplete="username" required placeholder="admin@demo.test" />
            </div>
            <div class="field">
              <label for="password">Password</label>
              <input id="password" name="password" type="password" autocomplete="current-password" required />
            </div>
            <button type="submit" class="btn" data-testid="login-submit">Sign in</button>
          </form>
        </section>
        <script>
          document.getElementById("login-form").addEventListener("submit", async (e) => {
            e.preventDefault();
            const err = document.getElementById("login-error");
            err.hidden = true;
            const res = await fetch("/api/auth/login", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                email: document.getElementById("email").value,
                password: document.getElementById("password").value,
              }),
            });
            if (!res.ok) {
              const data = await res.json().catch(() => ({ error: "Sign in failed" }));
              err.textContent = data.error || "Sign in failed";
              err.hidden = false;
              return;
            }
            window.location.href = "/";
          });
        </script>
      `,
    });
    return reply.type("text/html; charset=utf-8").send(html);
  });

  app.get("/", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.redirect("/login");
    const query = request.query as { regression?: string };
    const visualRegression = query.regression === "visual";
    const openCount = tasks.filter((t) => t.status === "open").length;
    const progressCount = tasks.filter((t) => t.status === "in_progress").length;
    const doneCount = tasks.filter((t) => t.status === "done").length;

    const html = layoutHtml({
      title: "Dashboard",
      user,
      activeNav: "dashboard",
      visualRegression,
      body: `
        <h1 data-testid="dashboard-heading">${escapeHtml(workspaceTitle)}</h1>
        <p class="muted">Welcome back, ${escapeHtml(user.name)}. Manage active QA tasks and review workspace settings.</p>
        <div class="grid">
          <div class="card"><div class="muted">Open tasks</div><div class="kpi-value" data-testid="kpi-open">${openCount}</div></div>
          <div class="card"><div class="muted">In progress</div><div class="kpi-value" data-testid="kpi-progress">${progressCount}</div></div>
          <div class="card"><div class="muted">Completed</div><div class="kpi-value" data-testid="kpi-done">${doneCount}</div></div>
        </div>
        <section class="card">
          <h2>Quick actions</h2>
          <p class="muted">Jump straight to the task backlog or verify role-gated settings.</p>
          <div style="display:flex;gap:0.75rem;flex-wrap:wrap;">
            <a href="/tasks" class="btn" style="text-decoration:none;display:inline-flex;align-items:center;" data-testid="go-tasks">Open Tasks</a>
            <a href="/settings" class="btn btn-secondary" style="text-decoration:none;display:inline-flex;align-items:center;" data-testid="go-settings">Workspace Settings</a>
          </div>
        </section>
      `,
    });
    return reply.type("text/html; charset=utf-8").send(html);
  });

  app.get("/tasks", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.redirect("/login");
    const query = request.query as { regression?: string };
    const visualRegression = query.regression === "visual";
    const brokenAssert = query.regression === "broken-assert";
    const rows = tasks
      .map(
        (task) => `
      <tr data-testid="task-row-${escapeHtml(task.id)}">
        <td><a href="/tasks/${escapeHtml(task.id)}">${escapeHtml(task.title)}</a></td>
        <td><span class="badge ${escapeHtml(task.status)}">${escapeHtml(task.status)}</span></td>
        <td>${escapeHtml(task.priority)}</td>
        <td>${escapeHtml(task.assignee)}</td>
      </tr>`,
      )
      .join("");

    const html = layoutHtml({
      title: "Tasks",
      user,
      activeNav: "tasks",
      visualRegression,
      body: `
        <h1 data-testid="tasks-heading">${brokenAssert ? "Tasks Service Degraded" : "Tasks Backlog"}</h1>
        ${brokenAssert ? '<div class="alert" role="alert" data-testid="injected-bug-banner">Simulated failure: release readiness banner missing.</div>' : '<p class="muted" data-testid="release-ready-banner">Release pipeline ready — all tasks synced.</p>'}
        ${
          user.role !== "viewer"
            ? `<section class="card">
                <h2>Create task</h2>
                <div id="task-feedback" class="alert ok" role="status" hidden></div>
                <form id="create-task-form" style="display:grid;grid-template-columns:2fr 1fr auto;gap:0.75rem;align-items:end;">
                  <div>
                    <label for="task-title">Task title</label>
                    <input id="task-title" name="title" required placeholder="Verify login error banner" />
                  </div>
                  <div>
                    <label for="task-priority">Priority</label>
                    <select id="task-priority" name="priority">
                      <option value="high">High</option>
                      <option value="medium" selected>Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>
                  <button type="submit" class="btn" data-testid="create-task-submit">Add task</button>
                </form>
              </section>`
            : '<p class="muted" data-testid="viewer-readonly-note">Viewer role has read-only access to tasks.</p>'
        }
        <section class="card">
          <h2>Active tasks (${tasks.length})</h2>
          <table>
            <thead><tr><th scope="col">Title</th><th scope="col">Status</th><th scope="col">Priority</th><th scope="col">Assignee</th></tr></thead>
            <tbody id="tasks-body">${rows}</tbody>
          </table>
        </section>
        <script>
          const form = document.getElementById("create-task-form");
          if (form) {
            form.addEventListener("submit", async (e) => {
              e.preventDefault();
              const title = document.getElementById("task-title").value.trim();
              const priority = document.getElementById("task-priority").value;
              const res = await fetch("/api/tasks", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ title, priority }),
              });
              if (res.ok) {
                const { task } = await res.json();
                const tbody = document.getElementById("tasks-body");
                const tr = document.createElement("tr");
                tr.innerHTML = '<td><a href="/tasks/' + task.id + '">' + task.title + '</a></td><td><span class="badge open">open</span></td><td>' + task.priority + '</td><td>' + task.assignee + '</td>';
                tbody.prepend(tr);
                const fb = document.getElementById("task-feedback");
                fb.textContent = "Created task: " + task.title;
                fb.hidden = false;
                form.reset();
              }
            });
          }
        </script>
      `,
    });
    return reply.type("text/html; charset=utf-8").send(html);
  });

  app.get("/tasks/:id", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.redirect("/login");
    const { id } = request.params as { id: string };
    const task = tasks.find((t) => t.id === id);
    if (!task) return reply.code(404).type("text/html").send("<h1>Task not found</h1>");

    const html = layoutHtml({
      title: task.title,
      user,
      activeNav: "tasks",
      body: `
        <p><a href="/tasks">← Back to tasks</a></p>
        <section class="card">
          <h1 data-testid="task-detail-title">${escapeHtml(task.title)}</h1>
          <p class="muted">ID: ${escapeHtml(task.id)} · Priority: ${escapeHtml(task.priority)} · Assignee: ${escapeHtml(task.assignee)}</p>
          <p>Status: <span class="badge ${escapeHtml(task.status)}" data-testid="task-detail-status">${escapeHtml(task.status)}</span></p>
        </section>
      `,
    });
    return reply.type("text/html; charset=utf-8").send(html);
  });

  app.get("/settings", async (request, reply) => {
    const user = getSessionUser(request.headers.cookie);
    if (!user) return reply.redirect("/login");

    const html = layoutHtml({
      title: "Settings",
      user,
      activeNav: "settings",
      body: `
        <h1>Workspace Settings</h1>
        ${
          user.role === "admin"
            ? `<section class="card">
                <div id="settings-saved" class="alert ok" role="status" hidden>Settings updated</div>
                <form id="settings-form">
                  <div class="field">
                    <label for="workspace-title">Workspace title</label>
                    <input id="workspace-title" name="workspaceTitle" value="${escapeHtml(workspaceTitle)}" required />
                  </div>
                  <button type="submit" class="btn" data-testid="save-settings">Save settings</button>
                </form>
              </section>
              <script>
                document.getElementById("settings-form").addEventListener("submit", async (e) => {
                  e.preventDefault();
                  const res = await fetch("/api/settings", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ workspaceTitle: document.getElementById("workspace-title").value }),
                  });
                  if (res.ok) document.getElementById("settings-saved").hidden = false;
                });
              </script>`
            : `<section class="card"><div class="alert" role="alert" data-testid="admin-required">Read-only role (${escapeHtml(user.role)}): admin permission required to edit workspace settings.</div></section>`
        }
      `,
    });
    return reply.type("text/html; charset=utf-8").send(html);
  });

  return app;
}
