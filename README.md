# Testmania

Testmania is an early-stage, open-source project for running and reviewing automated web tests. Its intended interface maps screens and the paths between them, with screenshots and failures connected to each run.

**Status: early starter.** The workspace runs a dashboard, an API health endpoint, and an idle worker. Browser testing, screen maps, AI integrations, persistence, and releases are not implemented. Testmania's own license remains undecided.

The initial direction is local and self-hosted. A first usable slice should test a web journey against an example application, capture evidence, and present the visited screens and outcomes. Browser and API testing, test accounts, optional AI assistance, and a future multi-user deployment are part of the broader direction; see [product scope](docs/product.md) for their status.

## Start here

- [Architecture and repository layout](docs/architecture.md)
- [Engineering and review standards](docs/engineering.md)
- [Contributing](CONTRIBUTING.md)
- [Agent guidance](AGENTS.md) and [project-scoped skill inventory](.agents/SKILLS.md)
- [Security reporting](SECURITY.md)

## Run locally

Install Node.js 24 and enable Corepack, then run:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://127.0.0.1:5173`. The dashboard checks the API at `http://127.0.0.1:43123/api/health` through the Vite proxy. Stop all three processes with Ctrl+C. Use `pnpm build`, `pnpm typecheck`, and `pnpm test` to verify the workspace. To change the API port, set `PORT` for the server and `TESTMANIA_API_URL` to the matching URL for Vite.

## Run with Docker

With Docker Engine and Compose installed, run `docker compose up --build` and open `http://127.0.0.1:48173`. Set `TESTMANIA_WEB_PORT` to use a different host port. Stop it with Ctrl+C, then run `docker compose down` to remove its containers and network. This starter stores no application data and does not yet include browser binaries; the worker is idle until test execution is implemented. The Compose setup is for local use and does not provide authentication or a public deployment configuration.
