# Product direction & capability status

## Goal

Help developers and testers understand what actually happened during automated web tests by connecting real browser journeys and backend API checks to observed screens, actions, explicit assertions, visual diffs, and inspectable evidence. Testmania is local-first and self-hosted, with storage and ownership seams designed so a future hosted multi-user deployment can be built cleanly.

## Implemented (Local & Self-Hosted)

- **Projects, environments, suites, scenarios & run history** persisted in SQLite (`node:sqlite`) with filesystem artifact storage.
- **Real browser & API testing** via Playwright (`BrowserContext` journeys + `APIRequestContext` backend suites sharing session cookies) against any allowed target URL, including the bundled Pulseboard example app.
- **Automated DOM-first discovery & auditing**: Same-origin crawler with safe-action filtering, real DOM WCAG 2.5.8 `24×24px` touch target checks, horizontal overflow detection, and basic accessibility/broken-image checks.
- **Live observed screen-flow map**: Interactive `@xyflow/react` graph where every node is a real captured PNG screenshot and every edge is an observed transition, paired with an accessible list/table view, linked assertion/network/console tabs, printable HTML reports, and redacted ZIP evidence bundles.
- **Visual regression (separate from visual evidence and AI)**: Deterministic `pngjs`/`pixelmatch` diffs against explicitly approved `VisualBaseline` records with an explicit approval workflow.
- **Design reviews & responsive previews**: Desktop/Tablet/Mobile viewport captures, uploaded mockup or optional server-side Figma REST import, persisted pin annotations, and human review approvals.
- **Dedicated test accounts & session reuse**: Encrypted credentials and Playwright `storageState`, automatic expiry detection, dedicated `freshSession` login-flow testing, and user-driven manual SSO session capture/import (never bypassing MFA or IdP policies).
- **Optional AI assistance**: Local Ollama / OpenAI-compatible servers, OpenAI API keys, Anthropic Console API keys (Claude subscription tokens explicitly rejected), and official open-source/local Sign in with ChatGPT OAuth PKCE plan-usage integration. All deterministic tests run without AI; AI visual/failure analysis is strictly advisory.
- **Docker Compose self-hosting** with persistent SQLite & artifact storage and Playwright Chromium in the worker container.

## External prerequisites & not-yet-implemented hosted capabilities

- **Live external AI / Figma / SSO sign-in**: Connecting real ChatGPT Plus/Pro plan usage, OpenAI/Anthropic APIs, Figma frames, or Google/enterprise SSO requires the user's own accounts/keys and interactive sign-in where applicable.
- **Hosted multi-user deployment (proposed / future)**: PostgreSQL repository adapter, S3/object storage adapter, Testmania user authentication, tenant authorization, remote worker sandboxing, and public deployment hardening are not yet implemented; local mode is explicitly single-user (`owner_id = 'local'`).
- **License selection**: Testmania's own software license has not yet been chosen.
