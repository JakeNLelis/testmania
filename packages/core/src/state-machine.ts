import { z } from "zod";

export const RunStatusSchema = z.enum([
  "queued",
  "claimed",
  "running",
  "passed",
  "failed",
  "canceled",
  "timed_out",
  "crashed",
]);

export type RunStatus = z.infer<typeof RunStatusSchema>;

export const TERMINAL_RUN_STATUSES: ReadonlySet<RunStatus> = new Set([
  "passed",
  "failed",
  "canceled",
  "timed_out",
  "crashed",
]);

export const RETRYABLE_RUN_STATUSES: ReadonlySet<RunStatus> = new Set([
  "failed",
  "timed_out",
  "crashed",
  "canceled",
]);

export type RunTransitionAction =
  | { kind: "claim"; workerId: string; leaseExpiresAt: string }
  | { kind: "start"; workerId: string }
  | { kind: "heartbeat"; workerId: string; leaseExpiresAt: string }
  | { kind: "request_cancel" }
  | { kind: "complete"; workerId: string; outcome: "passed" | "failed" | "canceled" | "timed_out" }
  | { kind: "lease_expired" }
  | { kind: "retry" };

export interface RunLifecycleState {
  status: RunStatus;
  attempt: number;
  maxRetries: number;
  claimedBy: string | null;
  leaseExpiresAt: string | null;
  cancelRequested: boolean;
}

export type TransitionResult =
  | { ok: true; next: RunLifecycleState }
  | { ok: false; code: string; reason: string };

const ALLOWED_STATUS_EDGES: Record<RunStatus, ReadonlySet<RunStatus>> = {
  queued: new Set(["claimed", "canceled"]),
  claimed: new Set(["running", "canceled", "crashed", "failed", "timed_out"]),
  running: new Set(["passed", "failed", "canceled", "timed_out", "crashed"]),
  passed: new Set(),
  failed: new Set(["queued"]),
  canceled: new Set(["queued"]),
  timed_out: new Set(["queued"]),
  crashed: new Set(["queued"]),
};

export function isTerminalRunStatus(status: RunStatus): boolean {
  return TERMINAL_RUN_STATUSES.has(status);
}

export function canTransitionStatus(from: RunStatus, to: RunStatus): boolean {
  return ALLOWED_STATUS_EDGES[from].has(to);
}

export function canCancelRun(state: Pick<RunLifecycleState, "status">): boolean {
  return !isTerminalRunStatus(state.status);
}

export function canRetryRun(state: Pick<RunLifecycleState, "status" | "attempt" | "maxRetries">): boolean {
  return RETRYABLE_RUN_STATUSES.has(state.status) && state.attempt <= state.maxRetries;
}

/**
 * Pure, deterministic state machine for Testmania Run execution lifecycle.
 * Designed to eliminate claim/cancel/heartbeat/crash/retry race conditions.
 */
export function transitionRun(
  state: RunLifecycleState,
  action: RunTransitionAction,
): TransitionResult {
  switch (action.kind) {
    case "claim": {
      if (state.status !== "queued") {
        return {
          ok: false,
          code: "INVALID_CLAIM",
          reason: `Cannot claim run in status "${state.status}"`,
        };
      }
      if (state.cancelRequested) {
        return {
          ok: false,
          code: "CANCEL_ALREADY_REQUESTED",
          reason: "Run has already been canceled and cannot be claimed",
        };
      }
      return {
        ok: true,
        next: {
          ...state,
          status: "claimed",
          claimedBy: action.workerId,
          leaseExpiresAt: action.leaseExpiresAt,
        },
      };
    }

    case "start": {
      if (state.status !== "claimed") {
        return {
          ok: false,
          code: "INVALID_START",
          reason: `Cannot start run in status "${state.status}"`,
        };
      }
      if (state.claimedBy !== action.workerId) {
        return {
          ok: false,
          code: "WORKER_MISMATCH",
          reason: `Run is claimed by "${state.claimedBy ?? "none"}", not "${action.workerId}"`,
        };
      }
      if (state.cancelRequested) {
        return {
          ok: true,
          next: {
            ...state,
            status: "canceled",
            claimedBy: null,
            leaseExpiresAt: null,
          },
        };
      }
      return {
        ok: true,
        next: {
          ...state,
          status: "running",
        },
      };
    }

    case "heartbeat": {
      if (state.status !== "claimed" && state.status !== "running") {
        return {
          ok: false,
          code: "INVALID_HEARTBEAT",
          reason: `Cannot heartbeat run in status "${state.status}"`,
        };
      }
      if (state.claimedBy !== action.workerId) {
        return {
          ok: false,
          code: "WORKER_MISMATCH",
          reason: `Run is owned by "${state.claimedBy ?? "none"}", not "${action.workerId}"`,
        };
      }
      return {
        ok: true,
        next: {
          ...state,
          leaseExpiresAt: action.leaseExpiresAt,
        },
      };
    }

    case "request_cancel": {
      if (isTerminalRunStatus(state.status)) {
        return {
          ok: false,
          code: "ALREADY_TERMINAL",
          reason: `Cannot cancel run in terminal status "${state.status}"`,
        };
      }
      if (state.status === "queued") {
        return {
          ok: true,
          next: {
            ...state,
            status: "canceled",
            claimedBy: null,
            leaseExpiresAt: null,
            cancelRequested: true,
          },
        };
      }
      return {
        ok: true,
        next: {
          ...state,
          cancelRequested: true,
        },
      };
    }

    case "complete": {
      if (state.status !== "claimed" && state.status !== "running") {
        return {
          ok: false,
          code: "INVALID_COMPLETE",
          reason: `Cannot complete run in status "${state.status}"`,
        };
      }
      if (state.claimedBy !== action.workerId) {
        return {
          ok: false,
          code: "WORKER_MISMATCH",
          reason: `Worker "${action.workerId}" does not hold the lease (holder: "${state.claimedBy ?? "none"}")`,
        };
      }
      if (state.status === "claimed" && action.outcome === "passed") {
        return {
          ok: false,
          code: "CANNOT_PASS_BEFORE_RUNNING",
          reason: "Run must enter running state before completing as passed",
        };
      }
      // Once cancellation has been requested, a racing worker cannot overwrite it with "passed".
      const resolvedOutcome: RunStatus =
        state.cancelRequested && action.outcome === "passed" ? "canceled" : action.outcome;
      return {
        ok: true,
        next: {
          ...state,
          status: resolvedOutcome,
          claimedBy: null,
          leaseExpiresAt: null,
        },
      };
    }

    case "lease_expired": {
      if (state.status !== "claimed" && state.status !== "running") {
        return {
          ok: false,
          code: "INVALID_LEASE_EXPIRY",
          reason: `Run in status "${state.status}" has no active lease`,
        };
      }
      return {
        ok: true,
        next: {
          ...state,
          status: state.cancelRequested ? "canceled" : "crashed",
          claimedBy: null,
          leaseExpiresAt: null,
        },
      };
    }

    case "retry": {
      if (!RETRYABLE_RUN_STATUSES.has(state.status)) {
        return {
          ok: false,
          code: "NOT_RETRYABLE",
          reason: `Cannot retry run in status "${state.status}"`,
        };
      }
      if (state.attempt > state.maxRetries) {
        return {
          ok: false,
          code: "RETRY_LIMIT_EXCEEDED",
          reason: `Run has exhausted its retry budget (${state.maxRetries})`,
        };
      }
      return {
        ok: true,
        next: {
          ...state,
          status: "queued",
          attempt: state.attempt + 1,
          claimedBy: null,
          leaseExpiresAt: null,
          cancelRequested: false,
        },
      };
    }

    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}
