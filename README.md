# Testmania

Testmania is an open-source, local-first and self-hosted web testing workspace for running real browser journeys and backend API checks, visualizing observed screen-flow maps, reviewing visual regression diffs, and conducting responsive design reviews.

**License status:** Testmania's own license has not yet been selected. Third-party skills and dependencies retain their own licenses.

## Implemented capabilities

- **Projects, environments & dedicated test accounts**: Manage target application URLs (protected by an SSRF/URL policy guard), synthetic form-login accounts with encrypted passwords and Playwright `storageState` session reuse/expiry checks, and user-driven manual SSO session import. Login flows can always be tested cleanly with `freshSession: true`.
- **Real browser & API execution (`@testmania/browser`)**: Isolated Playwright `BrowserContext` journeys with explicit assertions (visibility, text, URL, zero console errors, real DOM WCAG 2.5.8 24×24px touch targets, horizontal overflow), Playwright `APIRequestContext` standalone REST API suites sharing session state, DOM-first automated app discovery crawls, and optional Playwright `.trace.zip` artifacts.
- **Live observed screen-flow map (`@testmania/web`)**: Real captured PNG screenshots rendered as interactive `@xyflow/react` nodes connected by observed action transitions, streamed over SSE, paired with an accessible list/table view toggle, step/assertion/network evidence tabs, printable HTML reports, and redacted ZIP evidence bundles. Unvisited states are never fabricated.
- **Visual regression vs. visual evidence**: Deterministic `pngjs` + `pixelmatch` pixel-diff comparison against explicitly approved `VisualBaseline` records with diff highlights and an approval workflow.
- **Design review & responsive previews**: Real Desktop (`1280×800`), Tablet (`768×1024`), and Mobile (`393×852`) Playwright captures, uploaded reference mockup or optional server-side Figma REST frame import, persisted coordinate pin annotations, and human approval tracking.
- **Optional AI providers (`@testmania/ai`)**: Deterministic browser, API, discovery, and visual-diff runs require **zero AI calls**. Optional opt-in adapters support local OpenAI-compatible models (Ollama/LM Studio/vLLM), OpenAI API keys, Anthropic Console API keys (Claude subscription tokens are explicitly rejected), and the officially supported open-source/local **Sign in with ChatGPT** OAuth 2.0 PKCE plan-usage flow. AI triage is explicitly labeled advisory only.
- **Formal verification**: Project-local formal verification skill (`.agents/skills/verify-run-lifecycle`) and exhaustive state-space verifier (`pnpm verify:formal`) covering the run lifecycle state machine (`packages/core/src/state-machine.ts`).
- **Bundled example app (`apps/example-app`)**: Self-contained local "Pulseboard" target with synthetic `admin`/`editor`/`viewer` accounts, auth/session expiry, REST API CRUD, and visual/assertion regression flags so contributors can verify passing and failing runs end-to-end with zero paid services.

## Documentation

- [Domain glossary](GLOSSARY.md)
- [Product direction & status](docs/product.md)
- [Architecture & storage seams](docs/architecture.md)
- [Architecture decisions](docs/decisions/)
- [Research: Open Design AI audit](docs/research/open-design-ai-audit.md) and [AI providers & auth](docs/research/ai-providers-and-auth.md)
- [Engineering & review standards](docs/engineering.md)
- [Contributing](CONTRIBUTING.md)
- [Security & privacy model](SECURITY.md)
- [Agent guidance](AGENTS.md) and [project-local skills](.agents/SKILLS.md)

## Run locally

Install Node.js 24 (Node 22.13+ also works with built-in `node:sqlite`) and enable Corepack, then run:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @testmania/browser exec playwright install chromium
pnpm dev
```

Open `http://127.0.0.1:5173`. `pnpm dev` starts four local processes:
- Dashboard (`http://127.0.0.1:5173`) proxying `/api` to the server
- API server (`http://127.0.0.1:43123`) persisting SQLite metadata and artifacts in `.testmania/`
- Playwright test worker polling the API server
- Bundled Pulseboard example app (`http://127.0.0.1:43199`)

Click **Seed Pulseboard Example App** on Overview, then click **Start Live Run** to watch a real authenticated browser journey stream screenshots and assertions live.

### Verification commands

```bash
pnpm build          # TypeScript + Vite production build across all packages and apps
pnpm typecheck      # Strict typecheck across all workspaces
pnpm test           # Unit, API, SQLite persistence, AI mock-OAuth, and real Playwright E2E tests
pnpm verify:formal  # Exhaustive BFS formal check of run lifecycle state machine invariants
```

## Run with Docker Compose

With Docker Engine and Compose installed:

```bash
docker compose up --build
```

Open `http://127.0.0.1:48173` (override host port with `TESTMANIA_WEB_PORT`). SQLite metadata, encrypted secrets key, and artifacts persist across restarts in the `testmania_data` volume mounted to `/data` in the `server` container. The `worker` container bundles Playwright Chromium for both test runs and 3-viewport Design Review responsive captures, and includes `host.docker.internal` mapping for testing targets running on your host as well as the bundled `example-app` container (`http://example-app:43199`). The `web` nginx proxy forwards `/auth/callback` to `server:43123` so Sign in with ChatGPT loopback callbacks work through the published web port (`TESTMANIA_CHATGPT_REDIRECT_URI`).

Stop and remove containers/network with `docker compose down` (add `-v` only if you want to wipe persisted data). This Compose configuration is designed for local self-hosting and does not include hosted multi-user authentication or public internet hardening.
