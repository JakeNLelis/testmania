# Contributing

Testmania is at the starter stage. Documentation, focused design proposals, issue reports, and small improvements are welcome.

## Before you begin

1. Read the [product direction](docs/product.md), [architecture](docs/architecture.md), and [engineering standards](docs/engineering.md).
2. Check existing issues and discuss substantial changes before building them. Identify the problem, expected behavior, tradeoffs, and any compatibility impact.
3. Create a `feat/` branch from the latest `dev` for each feature. Keep changes focused and avoid unrelated formatting or dependency updates.
4. Describe what changed, why, and how you verified it in the pull request. Link the relevant issue when one exists, and state any limitations or tests you could not run.

## Branches and pull requests

- `main` is the release branch.
- `staging` is the integration branch for reviewing changes before release.
- `dev` is the integration branch for ongoing development.
- `feat/<short-description>` branches start from `dev` and target `dev` in a pull request. Use a separate branch for each feature.

For changes that are not features, use a descriptive branch such as `fix/<short-description>` or `docs/<short-description>` from `dev`, and open the pull request against `dev`. Maintainers promote changes through pull requests from `dev` to `staging`, then from `staging` to `main`. These branch names describe the workflow; automated deployment and branch protection are not configured by this guide.

To contribute from a fork, create the fork on GitHub, then run:

```bash
git clone https://github.com/YOUR_USERNAME/testmania.git
cd testmania
git remote add upstream https://github.com/JakeNLelis/testmania.git
git fetch upstream
git switch -c feat/short-description upstream/dev
# Make and verify the change, then commit it.
git push -u origin feat/short-description
```

Open a pull request from your fork's feature branch to **`JakeNLelis/testmania:dev`**. GitHub may select `main` by default, so check the base branch before submitting. Collaborators working directly in the repository can use `origin/dev` instead of `upstream/dev`.

## Setting up and testing

Follow the [local or Docker setup](README.md#run-locally) in the README. Run `pnpm build`, `pnpm typecheck`, and `pnpm test` for changes affecting the workspace. Docker changes should also be checked with `docker compose config` and, when Docker is available, a container startup and health check. Do not ask contributors to use credentials or paid services to run basic checks when a local fixture can cover the behavior.

## Using coding agents

Agents may help with research, code, tests, and documentation. Contributors remain responsible for reviewing generated output, external dependencies, licensing, security, and the evidence in their pull requests. Project-local skills are optional; see [their inventory](.agents/SKILLS.md). Never paste secrets or private application artifacts into prompts, issues, or pull requests.

## Licensing

The license for Testmania itself has not been selected. Third-party materials retain their own licenses, recorded with the copied skills. Confirm the project's contribution and licensing terms once the maintainers publish them.
