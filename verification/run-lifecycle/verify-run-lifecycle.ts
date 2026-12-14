import {
  type RunLifecycleState,
  type RunTransitionAction,
  canTransitionStatus,
  isTerminalRunStatus,
  transitionRun,
} from "../../packages/core/src/state-machine.js";

const WORKERS = ["w1", "w2"] as const;
const MAX_RETRIES_BOUND = 2;
const LEASE_TIMESTAMP = "2026-12-09T00:05:00.000Z";

interface TraceStep {
  action: RunTransitionAction;
  prev: RunLifecycleState;
  next: RunLifecycleState;
}

interface Violation {
  invariant: string;
  explanation: string;
  trace: TraceStep[];
}

function stateKey(state: RunLifecycleState): string {
  return [
    state.status,
    state.attempt,
    state.maxRetries,
    state.claimedBy ?? "null",
    state.leaseExpiresAt ? "leased" : "none",
    state.cancelRequested ? "1" : "0",
  ].join("|");
}

function allActions(): RunTransitionAction[] {
  const actions: RunTransitionAction[] = [
    { kind: "request_cancel" },
    { kind: "lease_expired" },
    { kind: "retry" },
  ];
  for (const workerId of WORKERS) {
    actions.push({ kind: "claim", workerId, leaseExpiresAt: LEASE_TIMESTAMP });
    actions.push({ kind: "start", workerId });
    actions.push({ kind: "heartbeat", workerId, leaseExpiresAt: LEASE_TIMESTAMP });
    for (const outcome of ["passed", "failed", "canceled", "timed_out"] as const) {
      actions.push({ kind: "complete", workerId, outcome });
    }
  }
  return actions;
}

function checkStateInvariants(state: RunLifecycleState): { invariant: string; explanation: string } | null {
  // INV-1: Lease exclusivity & cleanliness
  const activeLease = state.status === "claimed" || state.status === "running";
  if (activeLease && (!state.claimedBy || !state.leaseExpiresAt)) {
    return {
      invariant: "INV-1 (Lease Ownership)",
      explanation: `Active status "${state.status}" must hold both claimedBy and leaseExpiresAt`,
    };
  }
  if (!activeLease && (state.claimedBy !== null || state.leaseExpiresAt !== null)) {
    return {
      invariant: "INV-1 (Lease Cleanliness)",
      explanation: `Non-active status "${state.status}" still carries claimedBy="${state.claimedBy}" or leaseExpiresAt`,
    };
  }

  // INV-5: Bounded attempts
  if (state.attempt < 1 || state.attempt > state.maxRetries + 1) {
    return {
      invariant: "INV-5 (Bounded Retries)",
      explanation: `Attempt ${state.attempt} exceeded bound [1, ${state.maxRetries + 1}]`,
    };
  }

  return null;
}

function checkTransitionInvariants(
  prev: RunLifecycleState,
  action: RunTransitionAction,
  next: RunLifecycleState,
): { invariant: string; explanation: string } | null {
  // INV-2: Cancel supremacy
  if (prev.cancelRequested && !isTerminalRunStatus(prev.status) && next.status === "passed") {
    return {
      invariant: "INV-2 (Cancel Supremacy)",
      explanation: `Run with cancelRequested=true transitioned from "${prev.status}" to "passed" on action "${action.kind}"`,
    };
  }

  // INV-3: No premature pass before running
  if (prev.status !== "running" && next.status === "passed") {
    return {
      invariant: "INV-3 (No Premature Pass)",
      explanation: `Run reached "passed" directly from "${prev.status}" without entering "running"`,
    };
  }

  // INV-4: Worker lease authority
  if (
    (action.kind === "start" || action.kind === "heartbeat" || action.kind === "complete") &&
    prev.claimedBy !== action.workerId
  ) {
    return {
      invariant: "INV-4 (Worker Lease Authority)",
      explanation: `Worker "${action.workerId}" executed "${action.kind}" while lease holder was "${prev.claimedBy ?? "none"}"`,
    };
  }

  // INV-6: Terminal immutability of passed
  if (prev.status === "passed") {
    return {
      invariant: "INV-6 (Passed Immutability)",
      explanation: `Terminal "passed" run accepted action "${action.kind}" and moved to "${next.status}"`,
    };
  }

  // INV-7: Allowed status edge consistency
  if (prev.status !== next.status && !canTransitionStatus(prev.status, next.status)) {
    return {
      invariant: "INV-7 (Status Graph Consistency)",
      explanation: `transitionRun moved "${prev.status}" -> "${next.status}", which is disallowed by canTransitionStatus`,
    };
  }

  return null;
}

function formatAction(action: RunTransitionAction): string {
  switch (action.kind) {
    case "claim":
      return `claim(${action.workerId})`;
    case "start":
      return `start(${action.workerId})`;
    case "heartbeat":
      return `heartbeat(${action.workerId})`;
    case "complete":
      return `complete(${action.workerId}, ${action.outcome})`;
    case "request_cancel":
    case "lease_expired":
    case "retry":
      return action.kind;
  }
}

export function verifyRunLifecycle(): {
  ok: boolean;
  distinctStates: number;
  transitionsEvaluated: number;
  acceptedTransitions: number;
  violation: Violation | null;
} {
  const actions = allActions();
  const visited = new Map<string, TraceStep[]>();
  const queue: Array<{ state: RunLifecycleState; trace: TraceStep[] }> = [];

  for (let maxRetries = 0; maxRetries <= MAX_RETRIES_BOUND; maxRetries += 1) {
    const initial: RunLifecycleState = {
      status: "queued",
      attempt: 1,
      maxRetries,
      claimedBy: null,
      leaseExpiresAt: null,
      cancelRequested: false,
    };
    const key = stateKey(initial);
    visited.set(key, []);
    queue.push({ state: initial, trace: [] });
  }

  let transitionsEvaluated = 0;
  let acceptedTransitions = 0;

  while (queue.length > 0) {
    const { state, trace } = queue.shift()!;

    const stateErr = checkStateInvariants(state);
    if (stateErr) {
      return {
        ok: false,
        distinctStates: visited.size,
        transitionsEvaluated,
        acceptedTransitions,
        violation: { ...stateErr, trace },
      };
    }

    for (const action of actions) {
      transitionsEvaluated += 1;
      const result = transitionRun(state, action);
      if (!result.ok) continue;

      acceptedTransitions += 1;
      const step: TraceStep = { action, prev: state, next: result.next };
      const nextTrace = [...trace, step];

      const transErr = checkTransitionInvariants(state, action, result.next);
      if (transErr) {
        return {
          ok: false,
          distinctStates: visited.size,
          transitionsEvaluated,
          acceptedTransitions,
          violation: { ...transErr, trace: nextTrace },
        };
      }

      const nextStateErr = checkStateInvariants(result.next);
      if (nextStateErr) {
        return {
          ok: false,
          distinctStates: visited.size,
          transitionsEvaluated,
          acceptedTransitions,
          violation: { ...nextStateErr, trace: nextTrace },
        };
      }

      const key = stateKey(result.next);
      if (!visited.has(key)) {
        visited.set(key, nextTrace);
        queue.push({ state: result.next, trace: nextTrace });
      }
    }
  }

  return {
    ok: true,
    distinctStates: visited.size,
    transitionsEvaluated,
    acceptedTransitions,
    violation: null,
  };
}

const report = verifyRunLifecycle();
if (!report.ok && report.violation) {
  console.error(`\n[FORMAL VERIFICATION FAILED] ${report.violation.invariant}`);
  console.error(`Reason: ${report.violation.explanation}`);
  console.error("Shortest counterexample trace:");
  report.violation.trace.forEach((step, idx) => {
    console.error(
      `  ${idx + 1}. ${formatAction(step.action)}: ${step.prev.status}(attempt=${step.prev.attempt}, owner=${step.prev.claimedBy ?? "none"}, cancel=${step.prev.cancelRequested}) -> ${step.next.status}(attempt=${step.next.attempt}, owner=${step.next.claimedBy ?? "none"}, cancel=${step.next.cancelRequested})`,
    );
  });
  process.exit(1);
} else {
  console.log(
    `[FORMAL VERIFICATION PASSED] Exhaustively checked ${report.distinctStates} distinct reachable states and ${report.transitionsEvaluated} transitions (${report.acceptedTransitions} accepted) across workers={${WORKERS.join(",")}} and maxRetries=0..${MAX_RETRIES_BOUND}. All 7 safety invariants hold.`,
  );
}
