# Engineering standards

## Implementation and review

- Model the user-visible behavior and failure modes first. Keep business logic separate from HTTP, persistence, browser automation, and provider-specific integrations.
- Validate data at trust boundaries. Use explicit types and return useful failures; avoid unsafe casts, ignored promises, unbounded retries, hidden side effects, and silent fallback.
- Design for cancellation, worker crashes, timeouts, partial artifacts, duplicate events, and interrupted runs when implementing execution. Give each run an unambiguous state and preserve evidence needed to explain it.
- Use dependencies for a concrete need. Prefer maintained packages with compatible licenses and document non-obvious choices. Do not add code, indirection, comments, configuration, or features solely to look comprehensive.
- Treat generated code and AI claims as unverified. Review behavior, dependency versions, licenses, public interfaces, accessibility, and error handling against the actual repository.

## Tests and evidence

Test behavior rather than mirroring implementation details. Include negative and edge cases where they change the outcome. Use isolated test data and explicit assertions; UI screenshots do not establish correctness by themselves. Test authentication success, expiry and failure; test provider timeouts and invalid responses; test worker failures and artifact persistence where applicable.

Make every reported test and command reproducible. Record skipped tests and distinguish unit, integration, browser, Docker, and hosted checks. Never hide failures through broad mocks, unconditional passing, deleted assertions, retries without investigation, or snapshot updates without review.

## Security and privacy

- Use dedicated test accounts. Never commit API keys, passwords, cookies, tokens, browser storage state, real user data, or sensitive screenshots and traces.
- Protect stored secrets and artifacts, redact sensitive values in logs and reports, and make external AI data transfer explicit. Test redaction rather than assuming it works.
- Treat pages under test and model responses as untrusted. Constrain navigation, tool execution, file access, and network access; distinguish intentionally allowed local targets from internal services. Plan for SSRF and prompt injection when introducing remote or multi-user execution.
- Isolate browser contexts and worker workloads. Limit test concurrency and resource use; add authentication, authorization, and tenant isolation before exposing a hosted service.
- Docker is a packaging tool, not a complete security boundary. Choose a browser sandbox and container configuration appropriate to the deployment, and verify it on supported platforms.

## UI quality

Use accessible semantic elements, keyboard navigation, visible focus, reduced-motion support, readable contrast, and useful states. Show real run status and evidence; don't ship nonfunctional controls or fabricate data. Test the screen map at narrow viewports and with large graphs before claiming support.

## Decisions

Mark speculative work as proposed. Record architecture decisions with context, alternatives, consequences, and verification; update docs when behavior changes. Do not claim production readiness, universal model compatibility, or measured performance without evidence.
