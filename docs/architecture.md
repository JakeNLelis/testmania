# Architecture

## Current layout

| Location | Responsibility |
| --- | --- |
| `packages/core/` | Branded IDs, Zod boundary schemas, pure run lifecycle state machine (`transitionRun`), SSRF/URL policy guard, AES-256-GCM `SecretBox`, and per-run `ScopedRedactor`. |
| `packages/browser/` | Playwright browser journey executor, standalone `APIRequestContext` runner, DOM-first discovery & WCAG/overflow auditor, `pngjs`/`pixelmatch` visual diff comparator, 3-viewport responsive capture, manual SSO session helper, and HTML/ZIP report exporters. |
| `packages/ai/` | Optional AI adapters: official Sign in with ChatGPT OSS OAuth 2.0 PKCE + JWKS + streaming Responses API, OpenAI API, Anthropic Console API, OpenAI-compatible/local models (Ollama), prompt-injection-hardened NL scenario planner, and consent-gated advisory failure triage. |
| `apps/server/` | Fastify REST + SSE API, SQLite `TestmaniaRepository` (WAL mode, versioned migrations, `owner_id` columns), local `FilesystemArtifactStore`, worker leasing/heartbeat/reaper coordination, and example workspace seeding. |
| `apps/worker/` | Independent Playwright worker polling `apps/server` over HTTP with leased claims, heartbeats, cancellation polling, timeout enforcement, and idempotent event streaming. |
| `apps/web/` | React 19 + Vite 8 + Tailwind CSS v4 dashboard, `@xyflow/react` live screen-flow map, visual baseline diff workbench, responsive design review with persisted annotations, and AI provider settings. |
| `apps/example-app/` | Bundled "Pulseboard" target application with synthetic `admin`/`editor`/`viewer` accounts, auth/session expiry, CRUD REST API, and intentional visual/assertion regression toggles. |
| `verification/run-lifecycle/` | Exhaustive BFS formal verifier running directly against `packages/core/src/state-machine.ts` plus companion TLA+ specification (`RunLifecycle.tla`). |
| `docs/` | Product scope, architecture, ADRs (`docs/decisions/`), and primary-source research (`docs/research/`). |
| `.agents/skills/` | Project-local optional agent skills, including `.agents/skills/verify-run-lifecycle/`. |

## Key boundaries & seams

1. **Storage & artifact seams (`apps/server/src/storage/types.ts`)**: Business logic and HTTP routes depend on `TestmaniaRepository` and `ArtifactStore` rather than SQLite directly. Every top-level table stores `owner_id` (default `'local'`) to prepare for future multi-user PostgreSQL and object storage adapters (see [ADR 0001](decisions/0001-storage-and-worker-coordination.md)).
2. **Worker coordination over HTTP**: `apps/worker` never opens the SQLite file directly. Runs progress through `packages/core`'s pure `transitionRun` state machine via leased claim/start/heartbeat/event/complete endpoints with `(run_id, seq)` idempotency and a stale-lease reaper for crash recovery.
3. **Unified Playwright execution (`packages/browser`)**: Browser journeys, automated discovery, and standalone REST API checks share one Playwright runtime and encrypted `storageState` format (see [ADR 0002](decisions/0002-playwright-browser-and-api-execution.md)).
4. **Explicit AI & privacy boundary (`packages/ai`)**: Deterministic runs make zero AI calls. External data transfer is opt-in per provider with explicit DOM and screenshot consent toggles and per-run secret redaction.
