# Security & privacy

## Reporting vulnerabilities

Please do not publish credentials, browser session files, private screenshots, traces, customer data, or detailed exploitable vulnerabilities in public issues or pull requests. Until a private vulnerability reporting channel is established, request a private contact channel from a maintainer without including exploit details.

## Implemented local security & privacy controls

- **Encryption at rest (`packages/core/src/security.ts`)**: Test account passwords, saved Playwright `storageState` sessions, AI API keys, and ChatGPT OAuth tokens are encrypted with AES-256-GCM (`SecretBox`) using `TESTMANIA_SECRET_KEY` or an auto-generated `0600` local keyfile under `TESTMANIA_DATA_DIR/secret.key`. Raw secrets are never returned by public API endpoints.
- **Per-run secret redaction (`ScopedRedactor`)**: Each run creates its own scoped redactor (never a process-wide mutable singleton) that scrubs registered passwords plus Bearer/Basic tokens, API keys, and sensitive headers from events, network previews, HTML reports, ZIP exports, and advisory AI prompts. Password inputs and `[data-sensitive="true"]` elements are blurred during Playwright screenshots.
- **URL & SSRF policy (`validateTargetUrl`)**: Only `http:` and `https:` URLs without embedded credentials are permitted. Cloud metadata and link-local hosts (`169.254.169.254`, `169.254.0.0/16`, `metadata.google.internal`, `0.0.0.0`, IPv6 link-local) are always blocked. Local targets (`127.0.0.1`, `localhost`, `host.docker.internal`) are allowed only when `allowLocalTargets` is enabled for local development/self-hosting.
- **Provider credential policy & what leaves the machine**:
  - Deterministic browser, API, discovery, and visual-diff tests send **nothing** to AI providers.
  - Local OpenAI-compatible servers (e.g. Ollama) keep prompts on the local machine.
  - Hosted AI providers (OpenAI API, Anthropic Console API, Sign in with ChatGPT) receive data only when the user explicitly triggers an AI action; DOM summaries and screenshots require explicit per-provider opt-in toggles.
  - Anthropic integration accepts standard Console API keys only and rejects Claude subscription session/OAuth tokens.
  - Sign in with ChatGPT uses OpenAI's official open-source loopback OAuth 2.0 PKCE flow (`127.0.0.1/auth/callback`, proxied via `web` in Docker Compose when `TESTMANIA_CHATGPT_REDIRECT_URI` is set), JWKS ID-token verification, platform-restricted host ID/keyfile storage (`0600` on POSIX, `icacls` user-only ACL on Windows), and `store: false` on Responses API requests.
  - Figma frame imports send the user's PAT directly to the local server for that request and never persist it in browser `localStorage`.
- **Isolated browser contexts & SSO policy**: Every run uses a fresh Playwright `BrowserContext`. Manual SSO session capture requires user-driven sign-in and never bypasses MFA, CAPTCHAs, or provider restrictions.

## Remaining limitations (local single-user mode)

- Local and Docker Compose setups run in single-user mode (`owner_id = 'local'`) with no Testmania user login wall; bind ports to `127.0.0.1` only and do not expose them directly to the public internet.
- `validateTargetDestination` performs lexical and DNS-resolution SSRF protection (blocking loopback/private/link-local/IPv4-mapped IPv6 unless `allowLocalTargets` is enabled) and browser/API runners enforce it on redirects and subresources; a future hosted multi-tenant deployment should additionally add network-layer egress firewalling, user authentication, tenant authorization, and hardened browser sandboxing.
- Formal verification (`pnpm verify:formal`) covers `packages/core/src/state-machine.ts` invariants only and is not a security audit of the full application.
