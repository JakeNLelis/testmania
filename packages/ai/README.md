# `@testmania/ai`

Optional AI provider adapters for Testmania:
- Official **Sign in with ChatGPT** open-source / local ChatGPT plan usage (OAuth 2.0 Authorization Code + PKCE `S256`, dynamic client registration, JWKS ID-token verification, `GET /v1/models`, streaming `POST /v1/responses` with `store: false, stream: true`).
- **OpenAI API key** adapter.
- **Anthropic API key** adapter (standard API keys only; unsupported Claude subscription tokens are rejected).
- **OpenAI-compatible / Local model** adapter (Ollama, LM Studio, vLLM, OpenRouter).
- Prompt-injection-hardened natural-language scenario planner and consent-gated advisory failure analysis.
