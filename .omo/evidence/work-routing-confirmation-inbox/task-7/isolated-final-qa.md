# Task7 isolated-runtime QA

Scope: complete Task7 on the user-approved OMO 5.0.1 copy. No production
activation, pin change, authentication change, or permission-policy widening.
Tasks 8-11 and F1-F3 are not claimed complete by this Task7 gate.

## Final evidence

All paths below are relative to this directory.

The independent gate found an uncorrelated idle waiter in the native identity
test and a missing race index. The corrected test now waits for idle strictly
after the exact input's consumed event, handles queued ACK through the guarded
resume API, and preserves every identity/history assertion. Both corrected
single executions of `bun test test/runtime
test/contract/decision-routing.contract.test.ts` passed **7/7**, in
`gate-correction-in-process.log` and `gate-correction-worker.log`. They supersede
the earlier runtime-suite rows for the final test tree. `races.json` now maps
18 unit scenarios and 12 real trace groups to retained evidence; `api.log`
indexes the current API acceptance while retaining its historical discovery.

| Scenario | Command / surface | Observed | Artifact |
| --- | --- | --- | --- |
| Gateway types and unit regressions | `bun run typecheck && bun run test` | 271 pass, 0 fail | `final-unit-build.log` |
| Original pinned runtime compatibility | Original `ZGW_OMO_BIN`, `bun run test:contract` | 41 pass, 0 fail | `final-original.log` |
| Candidate complete contract suite | Candidate `ZGW_OMO_BIN`, `bun run typecheck && bun run test:contract` | 41 pass, 0 fail | `final-candidate-2.log` |
| Candidate real runtime suite | Candidate `ZGW_OMO_BIN`, `bun test test/runtime` | 6 pass, 0 fail | `final-candidate-2.log` |
| Worker-mode real runtime suite | Candidate `omo-worker`, `ZGW_TEST_SESSION_RUNTIME=worker`, `bun test test/runtime` | 6 pass, 0 fail; protocol mode asserted | `final-worker.log` |
| Native transformed input identity | Real prompt, skill, template, duplicate text, cold reopen | Four distinct identities preserved | `final-candidate-2.log`, `final-worker.log`, `INPUT_IDENTITY_TRACE` |
| Atomic retained queue resume | Held native input, competing resumes, stale epoch, post-consumption repeat | One actual user consumption and one model request; no payload replay | Same logs, `ATOMIC_RESUME_TRACE` |
| Gateway legacy and transformed input | Authenticated WS, actual rotation and native history | Old ambiguous input not replayed; explicit close interrupts it; two transformed inputs complete once | Same logs, `GATEWAY_INPUT_IDENTITY_TRACE` |
| Native permission identity | Actual choices, wrong session, two identical-title ordinary selects | All five choices exercised; source/correlation persisted; unrelated selects do not resolve native permission | Same logs, `NATIVE_PERMISSION_IDENTITY_TRACE` |
| Optional denial feedback | Real authenticated main conversation and two actual dialog responses | Feedback is optional; Deny receipt delivered; file not written | Same logs, `NATIVE_FEEDBACK_TRACE` |
| Expired permission closure | Real internal work start, native expiry, HTTP request_permission, fresh native Allow, scoped report tool, explicit replacement, completed report | Initial completion refused; old required decision remains unresolved before and after new receipt; explicit link closes old; worker completes; two clients agree; new file exists | Same logs, `NATIVE_PERMISSION_CLOSURE_TRACE` |
| API and recovery | Real paired clients and gateway HTTP/WS | Competing answers 200/409; partial/comment-only 400; ordinary explicit replacement; native delivered only on candidate; automatic candidate queue resume; restart/resume; revoked client 401/4401 | `final-original.log`, `final-candidate-2.log`, `TASK7_REAL_SURFACE_TRACE` |
| Cleanup and preservation | Actual harness teardown and injected archive/drain failures | Exact owned processes exit; archive failure retains source; successful teardown removes its root | Contract logs, `HARNESS_*_TRACE` |
| Build and source whitespace | In-memory `Bun.build` for `src/main.ts`, `git diff --check` | Exit 0, one build output | `final-build.log` |
| Runtime public types and exact artifact hashes | Standalone TypeScript consumer smoke, all manifest hashes on original and candidate | Exit 0; input/queue/event/response/permission declarations compile; both hash sets match | `native-types.smoke.ts`, `final-artifact-check.log` |
| Final owned-resource scan | Exact roots from 94 archived fixture runs, cwd ownership plus descendants | No remaining owned process or original temporary path; candidate retained; production pin still 5.0.1 | `final-cleanup.json` |

Native tests use the real copied runtime, shipping `task-control.ts`, actual
gateway, authenticated HTTP/WS, and a deterministic local model provider.
Decision receipts and replacement IDs are not inserted by the test driver.
The model learns its own durable IDs from the real scoped report/list result.
Signals are registered before actions; expiry is a behavior under test.

The unchanged production runtime correctly retains `needs_review` where native
receipt correlation is absent and needs explicit continuation for the retained
queue case. Its compatibility pass is not a claim that it has the candidate's
new capabilities.

## Corrected failed attempts

- Independent gate `.omo/evidence/work-routing-confirmation-inbox-task-7-gate-review.md`
  (repository-relative path):
  6 pass / 1 fail, identified-user timeout. A prior/bootstrap idle could satisfy
  the old identity iteration. The input-specific consumption-to-idle ordering
  and queued-disposition handling above replace that uncorrelated wait.

- `permission-closure-gateway.log`: the fake provider's long tool IDs were
  normalized by the actual OpenAI-compatible transport, so the fixture could
  not identify its tool result. IDs were shortened below the real 40-character
  boundary. The real expiry/receipt/replacement/worker assertions remain.
- `final-candidate.log`: the older publication assertion counted every durable
  event as a publication. Native asked/replied audit events now share that log.
  The test now requires the remaining events to equal the exact single
  published event, excluding only the two typed native audit event kinds.
  `final-candidate-2.log` is the clean full rerun.

## Retained runtime artifact

`test/runtime/omo-5.0.1-task7.patch` and its JSON manifest capture all 17
modified/added runtime files. `test/runtime/README.md` describes exact-base
reproduction and both runtime modes. The original installation and candidate
pass read-only forward/reverse patch checks. The candidate directory remains
`.omo/runtime/omo-5.0.1-task7`; it is not a cleanup target.

TypeScript/Biome LSP integration is unavailable in this session. Explicit
TypeScript checking, build, and real tests provide the recorded checks.
Independent Task7 review is approved. `gate-review-correction.md` closes both
previous blockers and records an independent single execution with 7 pass,
0 fail (`delta-review.log`). The original full gate and its failed attempt
remain preserved. This approval does not activate the candidate in production.
