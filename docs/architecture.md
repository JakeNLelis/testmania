# Architecture

## Status

This document describes the intended boundaries, not an implemented system. The repository currently contains documentation and project-scoped skills only. Final technologies, data model, APIs, worker protocol, and deployment design remain open decisions.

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

The `apps/` and `packages/` directories contain orientation documents only. Create executable packages and interfaces when their behavior is designed and implemented.

## Deployment and storage

The first target is local operation, with Docker Compose as an intended easy self-hosting option. Persist metadata and artifacts across restarts. Proposed defaults are SQLite and the local filesystem; use explicit storage boundaries and migrations, and test any eventual move to PostgreSQL and object storage. A storage interface alone does not guarantee portability.

Treat local configuration as private. Bind local services appropriately, separate the worker's permissions from the API, and design for test targets on the host as well as within Docker networks. Decide the supported host networking setup per platform when Docker is implemented.

## Technology candidates

TypeScript, pnpm workspaces, React, Vite, Fastify, Playwright, React Flow, and SQLite have been discussed as a coherent candidate stack; none is installed or finalized. Laravel Go is a beta candidate for a Go backend and should be assessed against the TypeScript option with a focused run, event, storage, and worker-coordination prototype. A Go backend and TypeScript worker imply a cross-language protocol and contributor setup cost.

Record consequential decisions and their alternatives in `docs/decisions/` when accepted. Avoid building an elaborate plugin framework or distributed infrastructure before real requirements justify it.
