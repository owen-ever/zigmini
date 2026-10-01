# Isolated Task7 runtime amendment

User approval, 2026-09-30:

> 별도 복사본 위에서 검증하는 방향으로 진행해

This supersedes the no-runtime-patch guard ONLY for a separate experimental
copy and its gateway integration tests. It does not authorize deployment,
operational pin acceptance, account/global-settings changes or permission-policy
changes. OMO 5.1.4 acceptance remains deferred to the user's chosen timing.

## Scope and deliverables

- Base: `/Users/janos/.zigmini-gateway/omo/5.0.1`, unchanged.
- Candidate: integration worktree `.omo/runtime/omo-5.0.1-task7`.
- A clonefile copy was made; representative agent-session.js inode numbers
  differ (base 162440342, candidate 163605258). No hard-link source edits.
- The candidate launcher selects unbundled `dist/cli.js`. Its RPC worker
  resolves the adjacent unbundled `session-worker.js`. Changes to unbundled
  modules must be proven through actual candidate RPC, not merely by reading
  source that the shipped bundle would never execute.
- Keep reproducible patches, source hashes, candidate manifest and QA evidence.
  The candidate runtime is a deliverable, not disposable test infrastructure.
- Terminate all owned test processes (including detached daemons); archive
  required diagnostics before removing only the owned temporary fixtures.

Approved mechanisms: exact input/permission-request correlation and safe,
atomic, idempotent retained-queue continuation without payload replay.
Resolve the gateway's transformed-command tracking regression without treating
ACK as native consumption. Legacy ambiguous records need honest reconciliation;
never fabricate identities or silently replay their payloads.

Acceptance remains the existing Task7 plan, including real authenticated
HTTP/WS clients, required-decision completion gates, new permission receipt
closure, ordinary recheck/replacement, queue/race/restart negative cases,
full regressions, typecheck/build, cleanup and independent review.
Overall count remains 22/32 until the existing verification/release gate passes.

The goal tool still reports the old goal as blocked and does not expose a
resume/amend operation; creating an amended goal was refused because that
goal is unfinished. This explicit user approval and amendment are authoritative;
the stale goal text is not a reason to stop authorized work.

Communication correction:

> 그런 이슈면 나한테 알림을 보내던 뭘 하던 해서 컨펌을 받으라고

For any genuinely new approval blocker, immediately identify what stopped and
the exact decision needed, proactively notify/request confirmation through the
gateway if necessary, and continue independent authorized work. Do not describe
stopped work as merely "in progress".
