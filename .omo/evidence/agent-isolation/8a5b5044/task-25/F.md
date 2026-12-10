# QA-T25-F (failure, delay, other incarnation, rotation, unknown)

Same tree, command and gateway setup as H.md.

## Contract `QA-T25-F: a failed activate and another open's ACK never show applied` (pass)

| Step | Observed value |
| --- | --- |
| Session opens; the engine refuses the activate (`fixture_activate_refused`) | `application = { state: pending, appliedRevision: null, sessions: [{ state: installed, revision: start }] }` |
| Owner adds `read`; the engine answers the install with another open's binding digest | nothing recorded or activated (no activate frame for `start + 1`); `state = pending`, `appliedRevision = null`, `policy.appliedRevision = null` |

The held (delayed) activate is the H scenario's middle step: `installed`/`pending` until the activate lands.

## Unit guards (src/agent/tool-delivery.ts policyApplication)

All pass (gates/g-units.log); each is a mutation sentinel (mutation.md):

- an ACK under another incarnation's binding: session `stale`, agent `unknown`;
- a row an earlier gateway wrote (no digest, no binding): `unknown`;
- an open session without a live binding (no bind, bridge disconnected, generation changed): `unbound`, agent `unknown`;
- a rotating conversation: `pending` even with an applied ACK of its old file (query during rotation);
- this revision with other content: not applied;
- an older revision: `pending`, `appliedRevision` = that older revision;
- a bound session without any ACK: `pending`.

Rotation and reconnect are covered at this level (the Hub passes `rt.rotating`, and a binding only while `AgentToolBindings.isLive` holds for that conversation's current incarnation and durable session). A wire-level rotation was not run: the rotation path needs several more engine RPCs (continuity readiness, state) that the fixture would have to imitate; the state rule under test is the same function.

## Unknown model state

`policyApplication` takes no model input and `agentToolApplication` reads only the ledger ACK row and the live binding; `ConvRuntime.modelOrigin` (348) is not read (src/hub.ts agentToolApplication). A session whose model origin becomes `unknown` (disconnect paths in hub.ts) also loses its live binding, so it shows `unbound`, never `applied`.

## Pre-existing failures seen in the same run (not caused by this todo)

- `test/contract/agent-api.contract.test.ts`: 8 cases answer 503 on a session open (the old wire fixture reports no authority capability). The same 19 names fail in the known group on pristine d0103dc2 and on the final tree (gates/g-known.fails.txt = gates/g-known-pristine.fails.txt).
