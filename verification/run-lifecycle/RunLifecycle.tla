--------------------------- MODULE RunLifecycle ---------------------------
(*
 * TLA+ specification mirroring packages/core/src/state-machine.ts (`transitionRun`).
 * Models one Run competing across multiple workers, cancellation requests,
 * lease expiries (worker crashes), completions, and bounded retries.
 *)
EXTENDS Naturals

CONSTANTS Workers, MaxRetries

VARIABLES status, attempt, claimedBy, hasLease, cancelRequested

Vars == <<status, attempt, claimedBy, hasLease, cancelRequested>>

TerminalStatuses == {"passed", "failed", "canceled", "timed_out", "crashed"}
RetryableStatuses == {"failed", "canceled", "timed_out", "crashed"}
AllStatuses == {"queued", "claimed", "running"} \cup TerminalStatuses

Init ==
  /\ status = "queued"
  /\ attempt = 1
  /\ claimedBy = "none"
  /\ hasLease = FALSE
  /\ cancelRequested = FALSE

Claim(w) ==
  /\ status = "queued"
  /\ cancelRequested = FALSE
  /\ status' = "claimed"
  /\ claimedBy' = w
  /\ hasLease' = TRUE
  /\ UNCHANGED <<attempt, cancelRequested>>

Start(w) ==
  /\ status = "claimed"
  /\ claimedBy = w
  /\ IF cancelRequested
     THEN /\ status' = "canceled"
          /\ claimedBy' = "none"
          /\ hasLease' = FALSE
     ELSE /\ status' = "running"
          /\ UNCHANGED <<claimedBy, hasLease>>
  /\ UNCHANGED <<attempt, cancelRequested>>

Heartbeat(w) ==
  /\ status \in {"claimed", "running"}
  /\ claimedBy = w
  /\ hasLease' = TRUE
  /\ UNCHANGED <<status, attempt, claimedBy, cancelRequested>>

RequestCancel ==
  /\ status \notin TerminalStatuses
  /\ IF status = "queued"
     THEN /\ status' = "canceled"
          /\ claimedBy' = "none"
          /\ hasLease' = FALSE
          /\ cancelRequested' = TRUE
     ELSE /\ cancelRequested' = TRUE
          /\ UNCHANGED <<status, claimedBy, hasLease>>
  /\ UNCHANGED <<attempt>>

Complete(w, outcome) ==
  /\ status \in {"claimed", "running"}
  /\ claimedBy = w
  /\ ~(status = "claimed" /\ outcome = "passed")
  /\ status' = IF cancelRequested /\ outcome = "passed" THEN "canceled" ELSE outcome
  /\ claimedBy' = "none"
  /\ hasLease' = FALSE
  /\ UNCHANGED <<attempt, cancelRequested>>

LeaseExpired ==
  /\ status \in {"claimed", "running"}
  /\ status' = IF cancelRequested THEN "canceled" ELSE "crashed"
  /\ claimedBy' = "none"
  /\ hasLease' = FALSE
  /\ UNCHANGED <<attempt, cancelRequested>>

Retry ==
  /\ status \in RetryableStatuses
  /\ attempt <= MaxRetries
  /\ status' = "queued"
  /\ attempt' = attempt + 1
  /\ claimedBy' = "none"
  /\ hasLease' = FALSE
  /\ cancelRequested' = FALSE

Next ==
  \/ \E w \in Workers : Claim(w)
  \/ \E w \in Workers : Start(w)
  \/ \E w \in Workers : Heartbeat(w)
  \/ \E w \in Workers, o \in {"passed", "failed", "canceled", "timed_out"} : Complete(w, o)
  \/ RequestCancel
  \/ LeaseExpired
  \/ Retry

Spec == Init /\ [][Next]_Vars

TypeOK ==
  /\ status \in AllStatuses
  /\ attempt \in 1..(MaxRetries + 1)
  /\ claimedBy \in Workers \cup {"none"}
  /\ hasLease \in BOOLEAN
  /\ cancelRequested \in BOOLEAN

LeaseOwnershipInv ==
  (status \in {"claimed", "running"}) <=> (claimedBy /= "none" /\ hasLease = TRUE)

CancelSupremacyInv ==
  ~(cancelRequested = TRUE /\ status = "passed")

BoundedRetriesInv ==
  attempt <= MaxRetries + 1

=============================================================================
