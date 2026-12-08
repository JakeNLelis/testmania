# Testmania

Testmania is an early-stage, open-source project for running and reviewing automated web tests. Its intended interface maps screens and the paths between them, with screenshots and failures connected to each run.

**Status: planning and contributor foundation.** The repository does not yet contain a runnable application, test runner, Docker image, or published release. The framework, detailed tech stack, and Testmania's own license remain undecided.

The initial direction is local and self-hosted. A first usable slice should test a web journey against an example application, capture evidence, and present the visited screens and outcomes. Browser and API testing, test accounts, optional AI assistance, and a future multi-user deployment are part of the broader direction; see [product scope](docs/product.md) for their status.

## Start here

- [Architecture and repository layout](docs/architecture.md)
- [Engineering and review standards](docs/engineering.md)
- [Contributing](CONTRIBUTING.md)
- [Agent guidance](AGENTS.md) and [project-scoped skill inventory](.agents/SKILLS.md)
- [Security reporting](SECURITY.md)

There are no installation or run commands yet. Docker Compose is an intended self-hosting option, not a working deployment in this repository. Contributors should check the current files and scripts before suggesting commands.
