# QA-T25-A (adversarial)

Same tree, command and gateway setup as H.md.

## Contract `QA-T25-A: YAML web and skills, a forged ACK digest and forged client values make no grant and no applied state` (pass)

| Input | Observed value |
| --- | --- |
| Agent file with `tools: { web: true }` and `skills: [alpha]` | `mode: managed`, `baseline: []`, 0 grants; catalog `all` has no row with a granted operation |
| Engine answers the install with another content digest for the current revision | no activate frame sent; session `{ state: pending, revision: null }`, agent `pending`, `appliedRevision = null` |
| The definition itself | `GET /api/agents/:id` `stale: false` (definition applied) while the tool policy is not: the two values stay separate |
| Client values `?appliedRevision=N&state=applied` and header `x-zigmini-applied-revision: 0` | ignored; the answer is the same pending state |

## Unit `QA-T25-A: no internal route writes a one-step policy ACK for a managed agent session` (pass)

Before: `POST /internal/agent-tools/policy-ack` let a signed agent-session call write a one-step `revision` ACK for its durable session; `appliedRevision()` counts that kind, so `start()` treated the session as applied (todo 2 handoff, doneclaim risks). Fail-first: fail-first.log (route present). After: the route and the bridge constant are gone; the route answers 404 `not_found`; the only writers of a session ACK are the Hub's own push paths (install, then activate; or the one-step ACK of an unbound session in process). `test/unit/agent-tool-resume.test.ts` now ACKs the way the Hub does (install + activate in the ledger) and keeps its assertions (start refused before the ACK, an older revision refused after a revoke).

## "Same-name model"

Read as: a model value or definition SHA that matches the current one must not stand in for the tool ACK. Covered: `stale: false` with a pending tool policy (above); `policyApplication` has no model or definition input (F.md).

## Guards

`a bound session without any ACK is pending`, `this revision with other content (digest) is not applied`, `the expected digest follows the mode` (a managed digest does not apply a legacy agent's policy) and `a grant the owner added shows in the full catalog row of that tool only` (another MCP server's `scan` grant shows in no catalog row).
