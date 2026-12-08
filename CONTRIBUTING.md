# Contributing

Testmania is at the foundation stage. Documentation, focused design proposals, issue reports, and small improvements are welcome. No application or development environment is available yet.

## Before you begin

1. Read the [product direction](docs/product.md), [architecture](docs/architecture.md), and [engineering standards](docs/engineering.md).
2. Check existing issues and discuss substantial changes before building them. Identify the problem, expected behavior, tradeoffs, and any compatibility impact.
3. Work from a fresh branch in your own checkout. Keep changes focused and avoid unrelated formatting or dependency updates.
4. Describe what changed, why, and how you verified it in the pull request. Link the relevant issue when one exists, and state any limitations or tests you could not run.

## Setting up and testing

There are no dependency installation, application startup, Docker, or test commands yet. The first implementation must document its prerequisites, local development commands, and meaningful automated checks in the same change. Do not ask contributors to use credentials or paid services to run basic checks when a local fixture can cover the behavior.

## Using coding agents

Agents may help with research, code, tests, and documentation. Contributors remain responsible for reviewing generated output, external dependencies, licensing, security, and the evidence in their pull requests. Project-local skills are optional; see [their inventory](.agents/SKILLS.md). Never paste secrets or private application artifacts into prompts, issues, or pull requests.

## Licensing

The license for Testmania itself has not been selected. Third-party materials retain their own licenses, recorded with the copied skills. Confirm the project's contribution and licensing terms once the maintainers publish them.
