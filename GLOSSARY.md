# Testmania

Testmania is a local-first and self-hosted web testing workspace that runs real browser journeys and backend API checks, captures observed screen evidence, and presents screen-flow maps, visual diffs, and design reviews.

## Language

### Workspace & Configuration

**Project**:
The top-level container grouping **Environments**, **Test Accounts**, **Suites**, **Runs**, **Visual Baselines**, and **Design Reviews** for one application under test.
_Avoid_: Workspace, repo, app

**Environment**:
A named target deployment (such as Local, Staging, or Example App) specifying a base URL, allowed origins, and non-secret runtime headers for a **Project**.
_Avoid_: Target, stage, config

**Test Account**:
A dedicated identity used to authenticate against the application under test, optionally carrying encrypted **Session State** and a role label. Distinct from a future hosted Testmania user.
_Avoid_: User, login, credential

**Session State**:
Captured browser storage (cookies and origin `localStorage`) belonging to a **Test Account**, encrypted at rest and checked for expiry before reuse.
_Avoid_: Auth file, cookie jar

### Authoring & Planning

**Suite**:
A logical collection of **Scenarios** inside a **Project** that can be executed together or individually.
_Avoid_: Folder, group, collection

**Scenario**:
An executable test definition belonging to a **Suite**, typed as either a browser journey (`browser`), a backend HTTP check (`api`), or an automated interface crawl (`discovery`).
_Avoid_: Test case, spec, script

**Test Step**:
A single ordered browser action, API request, or explicit **Assertion** within a **Scenario**.
_Avoid_: Command, instruction

**Assertion**:
An explicit, falsifiable check against observable behavior (DOM visibility, text content, URL, HTTP status, JSON body, console errors, layout/WCAG metrics, or pixel diff threshold). A screenshot alone is never an **Assertion**.
_Avoid_: Verification, check

### Execution & Evidence

**Run**:
A single execution instance of a **Scenario** against an **Environment** (and optional **Test Account**), progressing through an explicit lifecycle (`queued` → `claimed` → `running` → `passed` | `failed` | `canceled` | `timed_out` | `crashed`).
_Avoid_: Job, execution, build

**Observed Screen**:
A distinct UI state actually reached during a **Run**, anchored by a real screenshot artifact, URL, page title, and structural fingerprint. Never fabricated for unvisited pages.
_Avoid_: Page, node, view

**Observed Transition**:
A directed edge connecting two **Observed Screens** caused by an executed **Test Step** during a **Run**, recording the trigger action, duration, status, and correlated network calls.
_Avoid_: Link, path, arrow

**Evidence Artifact**:
An immutable stored file produced by a **Run** or **Design Review** (screenshot PNG, visual diff PNG, Playwright trace ZIP, HTML report, or export ZIP), stored on disk or object storage outside the SQL metadata database.
_Avoid_: Attachment, blob, file

### Visual Review & AI

**Visual Baseline**:
An explicitly approved reference screenshot for a specific screen key, viewport, and **Project** used for deterministic pixel-level regression comparison. Distinct from general run evidence and AI review.
_Avoid_: Snapshot, golden

**Design Review**:
A structured review record comparing captured live screens (including multi-viewport responsive previews) against an optional reference design image, with coordinate **Annotations** and an explicit **Approval** status.
_Avoid_: Audit, mockup check

**Annotation**:
A pinned coordinate comment attached to an image or captured screen inside a **Design Review**, with open or resolved state.
_Avoid_: Pin, note, comment

**Approval**:
An explicit human review decision (`pending`, `changes_requested`, or `approved`) recorded on a **Design Review** or **Visual Baseline** update.
_Avoid_: Sign-off, verdict

**Provider Profile**:
A configured AI backend (**OpenAI API**, **Anthropic API**, **OpenAI-compatible / Local Ollama**, or **Sign in with ChatGPT**) with explicit opt-in controls governing what context may leave the machine.
_Avoid_: Model config, LLM key
