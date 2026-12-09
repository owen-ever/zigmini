# Todo 25 attempt 2 progress (gateway work 8a5b5044)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t25 (attempt-1 bytes, uncommitted, base d0103dc2). Model: anthropic-subscription / claude-opus-5-5.
Input: verifier st_01a23f0c, verify-attempt-1.json (needs-fix, high) and verify-attempt-1/ (notes, probes, logs). The API behaviour is confirmed; the gap is tests only.

## Scope (from the orchestrator)

1. N1 (blocking): guard the skill-report parser `Hub.agentSkillsReport` (src/hub.ts:3340-3353) and the `/runtime` states `not_ready`, `unknown` and the `appliedSha` value. Each new test must fail on the attempt-1 bytes with the relevant line mutated by hand; the t05 spec and the todo-25 spec reach 0 survivors in todo-25 regions on fresh seeds (seed 1925273775 included).
2. N2: a committed contract case for the Hub's rotation handling from the verifier's V-ROT probe (pending during rotation, `/runtime` session none, applied after). It must fail on the verifier's hand mutants M1 (`rotating: false`) and M2 (`agentRuntime` ignores `rt.rotating`).
3. Not fixed here (pre-existing, todo-19 region; for todo 29's notes): N4 / B-t25-2 survivors agent-control.ts:978 (equality-flip x2), :980 (logical-flip, negation-removal), :988 (equality-flip) and omo-5.1.79-agent-isolation-t05.patch:156 (negation-removal). They survive on pristine d0103dc2 with only the anchor fix (verify-attempt-1/logs/b2-pristine.log, b3-pre-pristine.log). A t05 seed that samples them still fails the spec; that is not a todo-25 region.
4. No product behaviour change; owner-add tool set unchanged.
5. Evidence count correction (N5): attempt 1 had 16 guards and 20 new cases (80%), not 17/21/81%.

## Plan

- N1: one guard in test/unit/agent-isolation-t05.guards.ts (its MUTATION_REGIONS already hold `agentSkillsReport(`), using the existing `hubFixture` (real Hub + OmoClient over a wire double): `hub.agentRuntime` for no session, the extension's real report (applied, appliedSha = the report's own value, manifest, items), ready false, non-string appliedSha/manifest, malformed entries and lists, a failing request. Plus one contract case for `/runtime` over the real gateway (not_ready, unknown, appliedSha).
- N2: contract case from V-ROT in test/contract/agent-tool-application.contract.test.ts (engine fixture gains the held `zgw.continuity_readiness`).
- Proofs: all 13 `agentSkillsReport` mutants of the t05 spec against the t05 gateway guards (exhaustive, like the verifier's B3 probe); M1/M2 and hand mutants of the parser lines against the new contract cases (like the verifier's hub-mutants runner).

## Status

- [x] Review of the verifier's findings and probes.
- [x] Tests: 1 guard in test/unit/agent-isolation-t05.guards.ts; 2 contract cases in test/contract/agent-tool-application.contract.test.ts (the engine fixture gains a held continuity readiness and a failing skills report).
- [x] Proofs on hand mutants (mutation.md): 18/18 hub.ts mutants of the t05 spec killed; M1, M2, P1, P2, P3 each fail the new tests.
- [x] Gate once on the final bytes (doneclaim.json gates).
- [x] Evidence, doneclaim, cleanup, report.

## For todo 29's notes (not written to docs/patch-notes-next.md here)

- N4 / B-t25-2, wider than in attempt 1 (confirmed on pristine d0103dc2 with only the anchor fix): t05 gateway guards miss agent-control.ts:231 boolean-flip, :978 equality-flip x2 and logical-flip x2, :980 logical-flip and negation-removal, :988 equality-flip and logical-flip; the t05 engine guards miss omo-5.1.79-agent-isolation-t05.patch:156 negation-removal. Owner: todo 19 / todo 5 engine patch / todo 30. Any t05 seed sampling one of them fails `bun run test:mutation`.
- B-t25-1 (fixed in attempt 1), B-t25-3 (bug-418 lab, same on pristine; this attempt: gates/g-c418-pristine.log), T12 generate_image order-dependent (passes alone, gates/g-t12-alone.log): unchanged.
- N6 from the verifier (wording, todo 26): `no_session` while the engine is disconnected; a one-step `revision` row shows `stale`. Neither shows applied.

Resume point: done, not committed, nothing running.
