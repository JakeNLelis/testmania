import JSZip from "jszip";
import {
  type EvidenceArtifact,
  type ObservedScreen,
  type ObservedTransition,
  type Run,
  type RunEvent,
  type Scenario,
  ScopedRedactor,
  type VisualComparison,
} from "@testmania/core";

export interface ReportBundleInput {
  run: Run;
  scenario: Scenario | null;
  screens: ObservedScreen[];
  transitions: ObservedTransition[];
  events: RunEvent[];
  comparisons: VisualComparison[];
  artifacts: EvidenceArtifact[];
  loadArtifactBytes: (artifactId: string) => Promise<Buffer | null>;
  redactor?: ScopedRedactor;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function generateRunHtmlReport(input: ReportBundleInput): Promise<string> {
  const redactor = input.redactor ?? new ScopedRedactor();
  const safeText = (text: string) => escapeHtml(redactor.redactText(text));

  const assertions = input.events.filter((e) => e.payload.kind === "assertion_result");
  const findings = input.events.filter((e) => e.payload.kind === "discovery_finding");
  const consoleErrors = input.events.filter((e) => e.payload.kind === "console_error");

  const screenCards: string[] = [];
  for (const screen of input.screens) {
    const bytes = await input.loadArtifactBytes(screen.artifactId);
    const dataUrl = bytes ? `data:image/png;base64,${bytes.toString("base64")}` : null;
    screenCards.push(`
      <article class="card">
        <h3>${safeText(screen.label)}</h3>
        <p class="muted">${safeText(screen.url)} · ${screen.viewport.width}×${screen.viewport.height}</p>
        ${
          dataUrl
            ? `<img src="${dataUrl}" alt="${safeText(screen.label)}" style="width:100%;border-radius:8px;border:1px solid #cbd5e1;" />`
            : `<p class="muted">Screenshot artifact unavailable.</p>`
        }
      </article>
    `);
  }

  const transitionRows = input.transitions
    .map(
      (t) => `
      <tr>
        <td>#${t.stepIndex + 1}</td>
        <td>${safeText(t.actionLabel)}</td>
        <td>${escapeHtml(t.status)}</td>
        <td>${t.durationMs} ms</td>
        <td>${t.networkCount}</td>
      </tr>`,
    )
    .join("");

  const assertionRows = assertions
    .map((ev) => {
      if (ev.payload.kind !== "assertion_result") return "";
      return `
        <tr>
          <td>${ev.payload.passed ? "PASS" : "FAIL"}</td>
          <td>${safeText(ev.payload.description)}</td>
          <td><code>${safeText(ev.payload.expected)}</code></td>
          <td><code>${safeText(ev.payload.actual)}</code></td>
        </tr>`;
    })
    .join("");

  const comparisonRows = input.comparisons
    .map(
      (c) => `
      <tr>
        <td>${safeText(c.baselineKey)}</td>
        <td>${c.viewport.width}×${c.viewport.height}</td>
        <td>${escapeHtml(c.status)}</td>
        <td>${(c.diffRatio * 100).toFixed(2)}% (${c.diffPixels}/${c.totalPixels} px)</td>
        <td>≤ ${(c.threshold * 100).toFixed(2)}%</td>
      </tr>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Testmania Report — ${safeText(input.scenario?.name ?? input.run.id)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 2rem; background: #edf2f7; color: #0f172a; line-height: 1.5; }
    main { max-width: 1080px; margin: 0 auto; }
    .card { background: #fff; border: 1px solid #dbe4ee; border-radius: 14px; padding: 1.25rem; margin-bottom: 1.25rem; break-inside: avoid; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1rem; }
    .kpi { font-size: 1.75rem; font-weight: 700; }
    .muted { color: #475569; font-size: 0.875rem; }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    th, td { text-align: left; padding: 0.6rem; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .badge { display: inline-block; padding: 0.2rem 0.6rem; border-radius: 999px; font-weight: 600; font-size: 0.8rem; background: #e2e8f0; }
    .badge.passed { background: #dcfce7; color: #166534; }
    .badge.failed, .badge.crashed, .badge.timed_out { background: #fee2e2; color: #991b1b; }
    @media print { body { background: #fff; padding: 0; } }
  </style>
</head>
<body>
  <main>
    <header class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap;">
        <div>
          <p class="muted" style="margin:0;">TESTMANIA RUN REPORT</p>
          <h1 style="margin:0.25rem 0;">${safeText(input.scenario?.name ?? input.run.scenarioId)}</h1>
          <p class="muted" style="margin:0;">Run ${escapeHtml(input.run.id)} · Attempt ${input.run.attempt} · Finished ${escapeHtml(input.run.finishedAt ?? "in progress")}</p>
        </div>
        <span class="badge ${escapeHtml(input.run.status)}">${escapeHtml(input.run.status.toUpperCase())}</span>
      </div>
      ${input.run.errorMessage ? `<p style="color:#991b1b;margin-top:0.75rem;"><strong>Error:</strong> ${safeText(input.run.errorMessage)}</p>` : ""}
    </header>

    <section class="grid">
      <div class="card"><div class="muted">Steps</div><div class="kpi">${input.run.stats.stepsPassed}/${input.run.stats.stepsTotal}</div></div>
      <div class="card"><div class="muted">Assertions</div><div class="kpi">${input.run.stats.assertionsPassed}/${input.run.stats.assertionsTotal}</div></div>
      <div class="card"><div class="muted">Observed Screens</div><div class="kpi">${input.screens.length}</div></div>
      <div class="card"><div class="muted">Observed Transitions</div><div class="kpi">${input.transitions.length}</div></div>
    </section>

    <section class="card">
      <h2>Explicit Assertions (${assertions.length})</h2>
      ${
        assertions.length > 0
          ? `<table><thead><tr><th>Outcome</th><th>Assertion</th><th>Expected</th><th>Actual</th></tr></thead><tbody>${assertionRows}</tbody></table>`
          : `<p class="muted">No assertions recorded.</p>`
      }
    </section>

    <section class="card">
      <h2>Observed Transitions (${input.transitions.length})</h2>
      ${
        input.transitions.length > 0
          ? `<table><thead><tr><th>Step</th><th>Action</th><th>Status</th><th>Duration</th><th>Network Calls</th></tr></thead><tbody>${transitionRows}</tbody></table>`
          : `<p class="muted">No transitions observed.</p>`
      }
    </section>

    ${
      input.comparisons.length > 0
        ? `<section class="card"><h2>Visual Regression Comparisons</h2><table><thead><tr><th>Baseline</th><th>Viewport</th><th>Status</th><th>Measured Diff</th><th>Threshold</th></tr></thead><tbody>${comparisonRows}</tbody></table></section>`
        : ""
    }

    ${
      findings.length > 0 || consoleErrors.length > 0
        ? `<section class="card"><h2>Discovery & Console Findings</h2><ul>${findings
            .map((f) =>
              f.payload.kind === "discovery_finding"
                ? `<li><strong>[${escapeHtml(f.payload.severity)}] ${escapeHtml(f.payload.category)}:</strong> ${safeText(f.payload.message)} (${safeText(f.payload.url)})</li>`
                : "",
            )
            .join("")}${consoleErrors
            .map((c) =>
              c.payload.kind === "console_error"
                ? `<li><strong>[${escapeHtml(c.payload.source)}]:</strong> ${safeText(c.payload.message)}</li>`
                : "",
            )
            .join("")}</ul></section>`
        : ""
    }

    <section>
      <h2>Observed Screens (${input.screens.length})</h2>
      <div class="grid">${screenCards.join("") || '<p class="muted">No screens captured.</p>'}</div>
    </section>
  </main>
</body>
</html>`;
}

export async function generateRunZipBundle(input: ReportBundleInput): Promise<Buffer> {
  const redactor = input.redactor ?? new ScopedRedactor();
  const zip = new JSZip();
  const html = await generateRunHtmlReport({ ...input, redactor });

  zip.file("report.html", html);
  zip.file(
    "run.json",
    JSON.stringify(
      redactor.redactObject({
        run: input.run,
        scenario: input.scenario,
        screens: input.screens,
        transitions: input.transitions,
        events: input.events,
        comparisons: input.comparisons,
        artifacts: input.artifacts,
      }),
      null,
      2,
    ),
  );

  for (const artifact of input.artifacts) {
    const bytes = await input.loadArtifactBytes(artifact.id);
    if (!bytes) continue;
    const folder =
      artifact.kind === "screenshot"
        ? "screens"
        : artifact.kind === "visual_diff" || artifact.kind === "visual_baseline"
          ? "diffs"
          : "artifacts";
    zip.file(`${folder}/${artifact.id}-${artifact.filename}`, bytes);
  }

  return await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
