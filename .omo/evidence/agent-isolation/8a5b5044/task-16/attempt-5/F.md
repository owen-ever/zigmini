# Todo 16 attempt 5: F14 (identity race) closed at the cause

Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16d, HEAD 3eb1391a4db9d4837ff4e32dd62947112f94a09e (merge of origin/dev dea0753c) + uncommitted attempts 1-5.

## Cause (confirmed by code flow and reproduction)
Attempt 4 decided "this open created the file" from existsSync before the engine's open_session; whatever id the engine then reported
was recorded as the conversation's identity. A copy of agent X's file written between the check and the open was recorded as created
and bound as X.

## Fix
- The engine's open_session takes durableSessionId and applies it only when that open creates the file (session-manager; capability
  durable_session_id). An existing file keeps its own header id.
- The Hub chooses the identity itself before the open: claimAgentSessionIdentity (src/hub.ts) records a fresh id for the conversation's
  path in the existing omo_ledger row and sends it as durableSessionId. A file the gateway already chose an id for keeps that id (a reopen
  before the engine wrote it, an attach after a gateway restart).
- Admission compares the id the engine reports with that record (admitAgentSessionIdentity). A file planted in the gap keeps its own
  header id, so it is refused as agent_session_identity_mismatch and the planted id is never recorded. The time window is not shrunk;
  the decision no longer depends on it.
- Only managed agents (registered agent with agent tools; managedAgent()) are checked; main, work and unmanaged agents are unchanged.

## Fail-first (attempt-4 tree rebuilt, same inputs)
- logs/ff-a4-contracts.log: the new contract case T16-A identity race (beforeOpen plant) bound as X and read X's thread secret.
- verifier round 4 RACE bound as X and leaked; H2 recorded the planted id (logs/ff-a4-units.log, logs/v4-hub-post.log).

## Fixed tree
- Ownership contract --rerun-each 3 on the merged tree: logs-t16d/contract-x3.log 48/0 (16 cases x 3), the race case refused, nothing read.
- Verifier probes rounds 1-4 (logs/v1234-post-final.log, before the merge): every forged form refused, 0 forged leaks; RACE refused
  (mismatch, recorded id is not X). Failing probe asserts pin attempt-4 behaviour (copies now "unrecorded", old message, old admit
  signature, round-3 Z4 deletes X's record by hand).
- Cases with no pre-seeded ledger rows: HUB_GUARDS and the contract start from empty stores.
