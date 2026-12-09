# 0001: SQLite metadata storage, filesystem artifacts, and leased worker coordination

Date: 2026-12-08
Status: Accepted

## Context

Testmania must run locally and in Docker Compose with zero external database or message-broker dependencies, while keeping storage, worker coordination, credentials, and ownership boundaries clean enough to move to PostgreSQL, object storage, and multi-tenant workers later.

## Decision

1. **Metadata persistence**: Use Node.js built-in `node:sqlite` (`DatabaseSync`) in WAL mode with versioned SQL migrations behind an explicit `TestmaniaRepository` seam in `apps/server`. Every top-level record includes an `owner_id` column (defaulting to `'local'` in single-user mode) so future multi-tenant queries enforce explicit ownership predicates rather than assuming a single global workspace.
2. **Artifact storage**: Store binary artifacts (PNG screenshots, visual diffs, reference mockups, Playwright traces, ZIP exports) behind an `ArtifactStore` seam backed by the local filesystem (`.testmania/artifacts` or `TESTMANIA_DATA_DIR/artifacts`) with path-traversal validation and SHA-256 content digests.
3. **Worker coordination**: Coordinate `apps/worker` with `apps/server` over authenticated local HTTP endpoints using leased claims (`claimed_by`, `lease_expires_at`, `heartbeat`), explicit run state transitions, and sequenced idempotent event ingestion (`(run_id, seq)` unique constraint). A stale-lease reaper transitions abandoned runs to `crashed` while preserving partial evidence.

## Considered Options

- **PostgreSQL + Redis/BullMQ from day one**: Rejected because it violates the local-first requirement that fresh contributors run locally without external services or containers.
- **`better-sqlite3`**: Rejected because native C++ addon compilation breaks across Node 22/24 and slim Docker images without build toolchains; `node:sqlite` ships natively in Node 22.13+ and Node 24 with zero native build step.
- **Direct shared SQLite writes from both server and worker**: Rejected because multi-process write contention causes `SQLITE_BUSY` failures and tightly couples the worker to the database driver instead of an HTTP coordination boundary that also works for remote workers.

## Consequences

- Local contributors get instant persistence across restarts with `pnpm dev` and zero setup.
- Docker Compose persists `.testmania` data via a single mounted volume shared only with the server (the worker communicates over HTTP and never requires direct DB file access).
- Moving to PostgreSQL and S3/object storage later requires implementing a PostgreSQL `TestmaniaRepository` adapter and an S3 `ArtifactStore` adapter, plus testing concurrent row locking (`FOR UPDATE SKIP LOCKED`) — as noted in `docs/architecture.md`, the seam makes portability structured but PostgreSQL behavior must still be tested directly when added.
