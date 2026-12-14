# Architecture

## Status

The workspace includes a React/Vite dashboard, Fastify health endpoint, and idle Node.js worker in a TypeScript pnpm monorepo. Docker Compose packages these processes for local use. Test runs, data storage, APIs beyond health, worker coordination, and a hosted deployment remain unimplemented.

## Direction

Use a monorepo and begin with a modular application: a visual dashboard and application API coordinate a separate browser-test worker. The worker emits structured run evidence; the API stores and exposes it; the dashboard renders screens, transitions, failures, and run progress. Separate processes do not require distributed services or a queue broker in the first version.

The system should distinguish a Testmania user from an account used to access the application under test. A project groups tests, runs, and environments. A screen map is derived from observed events: it must not present guessed transitions or unvisited screens as verified. Retain enough evidence to inspect the cause of a failure, subject to user-configurable privacy and retention.

## Intended layout

| Location | Intended responsibility |
| --- | --- |
| `apps/web/` | Dashboard and screen map. |
| `apps/server/` | Application API, project configuration, and run coordination. |
| `apps/worker/` | Browser and API test execution and evidence capture. |
| `packages/` | Shared code only when a clear boundary warrants it. |
| `docs/` | Product, architectural, and contributor guidance. |
| `.agents/skills/` | Project-local optional agent skills and supporting files. |

The `apps/` directories contain the executable starter. The `packages/` directories contain orientation documents only; create shared packages when their behavior and boundaries are designed.

## Deployment and storage

The first target is local operation, with Docker Compose available for local self-hosting. The current starter stores no metadata or artifacts. Proposed defaults are SQLite and the local filesystem; when implemented, persist data across restarts, use explicit storage boundaries and migrations, and test any eventual move to PostgreSQL and object storage. A storage interface alone does not guarantee portability.

Treat local configuration as private. Bind local services appropriately, separate the worker's permissions from the API, and design for test targets on the host as well as within Docker networks. Decide the supported host networking setup per platform when Docker is implemented.

## Technology candidates

TypeScript, pnpm workspaces, React, Vite, and Fastify are used by the starter. Playwright, React Flow, and SQLite remain candidates and are not installed. Laravel Go was considered as a beta backend alternative; this starter uses Fastify based on the project owner's selection.

Record consequential decisions and their alternatives in `docs/decisions/` when accepted. Avoid building an elaborate plugin framework or distributed infrastructure before real requirements justify it.
