# Research: AI Providers, Sign in with ChatGPT, and Test Authentication

Date: 2026-12-08

This document captures verified primary-source research used to design Testmania's AI provider adapters, authentication/session-reuse model, and Playwright API testing support. Claims are separated from verified local tests.

## 1. Officially Supported Sign in with ChatGPT (ChatGPT Plan Usage for Open-Source / Local Apps)

### Primary Sources
- OpenAI Cookbook: [Integrating Sign in with ChatGPT in your open-source app](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt) (Sep 28, 2026)
- OpenAI Developers: [Overview – Sign in with ChatGPT (Open-Source)](https://developers.openai.com/siwc/token-sharing-open-source)
- OpenAI Developers: [Registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
- OpenAI Developers: [Models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- OpenAI Help Center: [Using your ChatGPT plan in other apps and sites](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) (Dec 2, 2026)

### Verified Protocol Details
1. **Eligibility & Terms**:
   - Self-serve ChatGPT plan usage is officially available for **open-source tools and personal projects running locally** (paid or remotely hosted apps require waitlist/commercial approval).
   - Tokens must remain local under the user's control (`0600` owner-only permissions). Relaying one user's ChatGPT plan as a shared multi-user proxy is prohibited.
   - Eligible users (e.g. ChatGPT Plus/Pro/Go/Business where enabled by workspace policy) explicitly approve plan usage during consent and manage limits in ChatGPT Settings → Usage.
   - Granting plan usage does **not** grant access to the user's ChatGPT conversations or memories.
2. **Host ID & Dynamic Client Registration (OAuth 2.0 Authorization Code + PKCE)**:
   - Persist a stable, opaque `ext_agent_host_id` per local installation (e.g. `urn:uuid:<v4>` or RFC 9278 JWK thumbprint).
   - Start a local HTTP loopback callback listener strictly on `127.0.0.1` (never `localhost`) with a consistent path (e.g. `http://127.0.0.1:<port>/auth/callback`).
   - Authorization URL: `https://auth.openai.com/api/accounts/authorize`
     - First-time registration: `client_id=dynamic_agent_client`, `agent_name_hint=Testmania`, `ext_agent_host_id=<host_id>`
     - Returning sign-in: reuse the saved issued `client_id` (e.g. `oaiapp_...`), omit `agent_name_hint`, optionally send `id_token_hint` / `login_hint`.
     - Common parameters: `response_type=code`, `redirect_uri=<exact loopback URI>`, `scope=openid profile email offline_access resource.invoke chatgpt.tokens.use.direct`, `resource=https://api.openai.com/v1`, `state=<random>`, `nonce=<random>`, `code_challenge_method=S256`, `code_challenge=<base64url(sha256(verifier))>`.
   - Callback returns `code`, `state`, and (on initial registration) the issued `client_id`. Save the issued `client_id` immediately before exchanging the code; never persist `dynamic_agent_client`.
   - Token exchange: `POST https://auth.openai.com/api/accounts/oauth/token` (form-encoded) with `grant_type=authorization_code`, `client_id`, `code`, `code_verifier`, `redirect_uri`, `resource=https://api.openai.com/v1`.
   - ID token validation: verify JWT signature against `https://auth.openai.com/.well-known/jwks.json`, verify `iss === "https://auth.openai.com"`, `aud` contains the issued `client_id`, `exp`, and `nonce`. Key the saved profile on `(issuer, sub, client_id)`.
   - **Scope check**: Enable AI inference only when the token response's granted scopes include `chatgpt.tokens.use.direct`.
   - Logout/disconnect: revoke refresh token at `POST https://auth.openai.com/api/accounts/oauth/revoke` and remove local credential record.
3. **Model Discovery & Inference**:
   - List models: `GET https://api.openai.com/v1/models` with `Authorization: Bearer <access_token>`. Filter `models` where `visibility === "list"`, displaying `display_name` and passing `slug` for inference.
   - Inference: `POST https://api.openai.com/v1/responses` with `Authorization: Bearer <access_token>`, `store: false`, `stream: true`. Consume SSE stream until `response.completed` (handle `response.output_text.delta` and `response.failed`).
   - Error handling: surface `subscription_sharing_usage_limit_exceeded` (HTTP 429) with a direct "Manage usage" link to ChatGPT Settings → Usage without retry loops; surface `subscription_sharing_user_not_eligible` (HTTP 403) without prompting futile re-login.
   - UI guidelines: show a "Continue with ChatGPT" button before sign-in, a "Using ChatGPT plan" indicator near active model controls, and a "Manage usage" action.

### Verification Boundary
- Protocol flow, PKCE `S256`, JWKS ID-token verification, scope gating, token refresh, SSE streaming (`response.completed`), and 429/403 error recovery are tested locally against an in-process mock OAuth/JWKS/Responses server.
- Live sign-in against `auth.openai.com` requires a real interactive user browser session with an eligible ChatGPT account (recorded as an external-credential prerequisite, never faked).

## 2. Other AI Providers & Unsupported Credential Policy

- **OpenAI API Key**: Standard `POST /v1/responses` or `/v1/chat/completions` with user-supplied API key stored encrypted at rest.
- **Anthropic API Key**: Standard `POST https://api.anthropic.com/v1/messages` with `x-api-key` and `anthropic-version: 2023-06-01`. **Policy**: Testmania explicitly does **not** collect, import, or reuse Claude subscription/session cookies or OAuth tokens.
- **OpenAI-Compatible / Local Models (Ollama, LM Studio, vLLM, OpenRouter)**: Configurable base URL (`http://127.0.0.1:11434/v1`, etc.), optional API key, model ID, and `/v1/models` probing. Local models keep prompts on the local machine.
- **Deterministic First**: All deterministic browser, API, discovery, and visual-diff workflows run with zero AI calls. AI is strictly opt-in for natural-language scenario planning and advisory failure/visual triage (explicitly labeled as advisory, never a correctness guarantee).

## 3. Authentication, Roles, and Google/SSO Session Reuse

### Primary Sources
- Playwright Documentation: [Authentication (`storageState`)](https://playwright.dev/docs/auth)
- Playwright Documentation: [API Testing (`APIRequestContext`)](https://playwright.dev/docs/api-testing)

### Design
- **Dedicated Test Accounts & Roles**: Projects define named test accounts with role tags (e.g. `admin`, `editor`, `viewer`), login mode (`form` or `sso_manual`), encrypted credentials, and optional session-reuse toggle.
- **Username/Password Form Login**: Worker executes configured login selectors/steps against the target login URL, validates an authenticated indicator (URL/selector or `/api/me` status), and optionally persists encrypted Playwright `storageState` for reuse.
- **Testing the Login Flow Itself**: Any scenario marked `freshSession: true` (such as login, logout, or invalid-password scenarios) always starts with an empty `BrowserContext` even if the account has cached `storageState`.
- **Session Expiry Handling**: Before running a journey with reused `storageState`, the worker optionally probes a configured auth-check endpoint/selector; if expired (`401`/`403` or redirect to login), it records `session_expired`, either re-authenticates automatically (for `form` accounts) or fails cleanly with an explicit "Re-capture SSO session" action (for `sso_manual` accounts).
- **Google / Enterprise SSO**: Automated headless sign-in against Google/IdPs is blocked by provider anti-automation policies and MFA. Testmania supports a **user-driven headed session capture** workflow (user signs in interactively in a local browser session and saves encrypted `storageState` locally via CLI helper or upload) and **never** attempts to bypass MFA, CAPTCHAs, or provider restrictions.
