---
name: verify-run-lifecycle
description: Exhaustively model-check Testmania's run lifecycle state machine (`transitionRun`, `canTransitionStatus`, `canCancelRun`, `canRetryRun`) against worker claim/cancel/heartbeat/crash/retry race invariants. Use whenever editing `packages/core/src/state-machine.ts` or run leasing/completion/cancellation/retry logic in `apps/server/src/storage/sqlite-repository.ts`.
---
# Verify Testmania Run Lifecycle Invariants

This project-local verification skill checks that Testmania's run execution state machine cannot suffer from worker split-brain leases, cancellation overwrites (a racing worker turning a canceled run into `"passed"`), premature `"passed"` completions before running, unauthorized cross-worker mutations, dangling terminal leases, or unbounded retries.

## Covered Code & Sync Record

- **Primary verified code:** `packages/core/src/state-machine.ts` (`transitionRun`, `canTransitionStatus`, `isTerminalRunStatus`, `canCancelRun`, `canRetryRun`)
- **Transactional callers that rely on these invariants:** `apps/server/src/storage/sqlite-repository.ts` (`claimNextRun`, `startRun`, `heartbeatRun`, `requestCancelRun`, `completeRun`, `retryRun`, `reapStaleRuns`)
- **Verification artifacts:**
  - Direct executable exhaustive BFS model checker: `verification/run-lifecycle/verify-run-lifecycle.ts` (runs directly against the compiled TypeScript implementation with zero hand-translation drift)
  - Companion TLA+ specification for TLC / `/statechart`: `verification/run-lifecycle/RunLifecycle.tla` and `verification/run-lifecycle/RunLifecycle.cfg`
- **Last confirmed sync commit:** `bb02696` (update this commit hash only after confirming the checker and TLA+ model still describe `packages/core/src/state-machine.ts` and `sqlite-repository.ts`)

## Checked Invariants (Plain English)

1. **INV-1 (Lease Ownership & Cleanliness):** A run in `"claimed"` or `"running"` always has a non-null `claimedBy` worker and `leaseExpiresAt`; a `"queued"` or terminal run never retains a worker lease.
2. **INV-2 (Cancel Supremacy):** Once `cancelRequested` is true on an active run, no racing worker completion can move the run to `"passed"`.
3. **INV-3 (No Premature Pass):** A run can never transition to `"passed"` from `"queued"` or `"claimed"` without first entering `"running"`.
4. **INV-4 (Worker Lease Authority):** A worker that does not hold `claimedBy` can never execute `start`, `heartbeat`, or `complete`.
5. **INV-5 (Bounded Retries):** `attempt` always stays in `1 .. maxRetries + 1`, and retries are rejected once the budget is exhausted.
6. **INV-6 (Passed Immutability):** Once a run reaches `"passed"`, no action can mutate it.
7. **INV-7 (Status Graph Consistency):** Every status change accepted by `transitionRun` is allowed by `canTransitionStatus`.

## How to Run

1. Run the direct exhaustive state-space verifier against the real TypeScript code:
   ```bash
   pnpm verify:formal
   ```
   This explores every reachable state and interleaving across `workers = {w1, w2}` and `maxRetries = 0..2` (takes < 1 second; requires only Node.js + `tsx`).

2. Optional TLC / TLA+ run (when `tla2tools.jar` is available locally):
   ```bash
   java -XX:+UseParallelGC -cp /path/to/tla2tools.jar tlc2.TLC -config verification/run-lifecycle/RunLifecycle.cfg verification/run-lifecycle/RunLifecycle.tla
   ```
   When running TLC on `RunLifecycle.tla`, read every result with the pstack `/statechart` skill so invariant violations appear as shortest paths in plain words and passing runs produce a state chart.

## Interpreting Failures

- **Real code bug:** If `pnpm verify:formal` prints `[FORMAL VERIFICATION FAILED]` with a shortest counterexample trace (for example, `claim(w1) -> start(w1) -> request_cancel -> complete(w1, passed)` reaching `passed`), fix the bug in `packages/core/src/state-machine.ts` (never weaken the invariant to force a pass!).
- **Intentional behavior change:** If a product change intentionally introduces a new status or legal transition, update `transitionRun`, `canTransitionStatus`, `verification/run-lifecycle/verify-run-lifecycle.ts`, and `verification/run-lifecycle/RunLifecycle.tla` together, rerun `pnpm verify:formal`, verify that a broken scratch variant still fails, and advance the **Last confirmed sync commit** above.

## Scope, Bounds, Assumptions & Limitations

- **Verified:** All interleavings of a single run's lifecycle across 2 competing workers (`w1`, `w2`) and retry budgets `0..2` in `transitionRun`.
- **Assumptions:** SQLite `BEGIN IMMEDIATE` transactions in `apps/server/src/storage/sqlite-repository.ts` execute each read-transition-write step atomically.
- **Not covered by this check:** Network partitions, clock skew on `leaseExpiresAt`, multi-process PostgreSQL row locking (not yet implemented), browser execution logic, or cryptographic security. Those are covered separately by unit, integration, and browser tests.
- Use `/maintain-formal-verification-skill` to bring this verification skill back in line if covered files change without rerunning it.
