# Product direction

## Goal

Help a developer or tester understand what happened during an automated test by connecting a real browser journey to screens, actions, assertions, and evidence. The primary installation target is a local or self-hosted environment. A future hosted, multi-user service is possible but is not part of the first delivery.

## First usable slice: proposed

Run one browser journey against a bundled example application, capture visited screen states and actions, and show the run's status, failures, and screenshots in a navigable visual map. Support a dedicated test account where the journey requires authentication. Define success and failure using explicit assertions; a screenshot alone is evidence, not an assertion.

The details, including automatic discovery versus a predefined journey and the first authentication mechanism, need to be decided before implementation. Nothing in this repository currently performs these functions.

## Later candidates

- Standalone API testing and correlation between browser actions and observed requests.
- AI-assisted exploration, planning, and analysis with explicit provider choice. Existing tests should be runnable without AI when their execution does not depend on it.
- User-authorized ChatGPT plan integration where officially supported, separately billed API providers, and compatible local models. Availability, permissions, and model capabilities must be verified when implemented.
- Visual regression against approved baselines, in addition to human-readable screenshots and possible AI visual review. These are different capabilities.
- Multiple test accounts and roles, manual SSO session capture, and expiry handling. Login tests must remain possible even if a session is reused.
- Docker Compose deployment, followed by optional multi-user hosting, PostgreSQL, object storage, and remotely isolated workers as needed.

These are directions, not promises, implemented features, or an ordered release schedule.
