# QA-T25-F, attempt 2 (added cases only; attempt-1 F.md stays valid)

## Contract `QA-T25-F: during a wire-level rotation the application is pending and /runtime has no open session; after it, applied again` (pass, gates/g-planqa.log)

Built from the verifier's V-ROT probe (verify-attempt-1/probes/zz-t25v-probe.test.ts.txt). Real gateway; the engine holds `zgw.continuity_readiness`, so the rotation stays in progress; the waits subscribe to the engine frame and the `session.transition` events before the action.

| Step | Observed |
| --- | --- |
| Session open, zero-grant policy activated | `application.state = applied`; `/runtime` `session: open` |
| `conversation.rotate` sent; readiness held; `session.transition active` seen | `application = { policyRevision: start, state: pending, appliedRevision: null, sessions: [{ state: pending, revision: null }] }`; `policy.appliedRevision = null`; `/runtime` `{ session: none, skills: null }` |
| Engine answers readiness `not_ready` (rotation refused); `session.transition` inactive | `application.state = applied`; `/runtime` `session: open` |

The case covers the Hub wiring the verifier's hand mutants changed: M1 (`agentToolApplication` passes `rotating: false`) and M2 (`agentRuntime` ignores `rt.rotating`). Both fail this case (mutation.md, dev/proof-hand-mutants.log).

The `/runtime` unknown state for a failed report is in H.md (contract and guard).
