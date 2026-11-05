# agent-ux-ae654616 - plan-reviewer notes (round 6 OKAY, base origin/dev 15cabaaa)

## Rounds 1-2 (2026-11-04, base origin/dev 959e1606)

Round 1 (REJECT, 3 blockers) was fixed in the plan. Round 2 returned OKAY with these non-blocking notes. On 2026-11-05 they were folded into the plan text, so the executor no longer has to apply them separately:

1. GAP-4: the shell and code execution rows are not drawn today (`web/agents.js:532` skips `forbidden` rows; `test/fixtures/agent-web-qa.ts:97` checks `#pe-field-tools-bash` count 0). Folded into todo 8 (read-only rows, explanation, QA check update).
2. The `~/.zigmini` new-file check must exclude paths the production gateway writes itself (`data/`, `logs/`). Folded into Verification strategy.
3. Todo 13: use a save-specific key for the `agent_busy` save message (`agents.error.save.agent_busy`); do not change `agents.error.agent_busy`. Folded into todo 13.
4. Mutation filter: include the cleanup and `profile-prompt` pairs. After the re-grounding the cleanup rules live in `src/housekeeping/collectors/`, so the filter now adds `housekeeping-collectors`, `gc-web` and `profile-prompt`.
5. Todo 7: build the overlapping archive entry directly on disk in the test. Folded into todo 7.

## Re-grounding 2026-11-05 (origin/dev 959e1606 -> 15cabaaa)

- Line references in changed files (`web/app.js` +93, `src/hub.ts`, `src/main.ts`, `web/style.css`, `web/i18n/main.js`, `docs/manual*.md`, `docs/patch-notes-next.md`) were moved with the `git diff -U0` line map and checked against function names.
- Improvement 66 moved the cleanup rules into collectors. Todos 2 and 6 now add `agent-file-trash` and `agent-drafts` as collectors (`GC_KINDS`, collector file, `GC_COLLECTORS`, `web/gc.js` and `web/i18n/gc.js` labels).
- Bug 286: cleanup moves selected items to the macOS Trash after operator confirmation. IS-11, Must NOT have, todos 2, 6 and 16 now say so instead of "deleted after 30 days".
- Bug 270: `test:all` runs through `scripts/test-split.ts`; recorded in Verification strategy.
- Dependency matrix: todos 15-18 now list todo 2 as a direct dependency (todo 2 already listed them in Blocks).
- Bugs 282, 290, 166, 236 and the request-rule diagram sentence do not touch plan items.

## Rounds from 2026-11-05

### Round 3 - REJECT (1 blocker)

- Finding: todo 3(c) recorded the gateway-computed latest hash as applied when the `zgw.agent_warnings` RPC failed or returned no `appliedSha`, also on reattach. A session running definition A after B was saved would then record `agent.applied=B` and clear `stale` (violates IS-14).
- Change: todo 3(c) now splits the fallback. A fresh open (`data.attached !== true`) keeps today's gateway-computed hash (old-extension compatibility). A reattach (`data.attached === true`) records nothing, so the previous applied record stays; with no applied record after the last `session.rotated`, (d) gives `stale: true`, `staleReason: "unknown"`. New tests 6-8 and the failure QA cover A -> save B -> reattach with RPC failure -> stale stays, no record -> unknown, and fresh open with RPC failure. Guard `agent-session.guards.ts` added; mutation filter adds `agent-session`.

### Round 4 - REJECT (2 blockers)

1. Finding: todo 3 trusted the extension's `appliedSha` alone, but model and thinking level come from the definition the gateway read in `openSession` (`src/hub.ts:2894-2939`). A save between the two reads gives model A with prompt B and would show `stale:false`.
   Change: todo 3(c) compares `appliedSha` with the gateway's open-time hash `openSha`. Fresh open: equal -> `agent.applied {sha}`, different -> `agent.applied {sha: null, mixed: true}`. Reattach: same as last applied -> no record, different -> `sha: null`. (d) treats a null sha as `stale: true`, `staleReason: "unknown"`. Tests 3, 3' (model and thinking-level races through a fake OMO that saves during `open_session`) and 9 added; happy QA compares the fake OMO's `open_session` model with the recorded applied.
2. Finding: todo 21 showed success after `conversation.rotate`, but rotation only retires the session (`finishRetirement`, `src/hub.ts:1595-1620`, `rt.sessionId = null`); the new session opens on the next input.
   Change: todo 21 adds `open?: true` to `conversation.rotate` (`src/protocol.ts:167`); `src/main.ts:574-579` calls a new `hub.openAgentSession(conv)` (`ensureSession`) after a successful rotation of an agent conversation. The web shows success only when the `agent.applied` after `session.rotated` has the saved `definitionSha`. Server and contract tests require one new `open_session` and a matching `agent.applied` with no extra message; todo 26 E2E checks the same. Todo 21 category changed to unspecified-high; the header new-session button (todo 20) sends the same `open: true` when stale.

### Round 5 - REJECT (1 blocker)

- Finding: todo 3(c) assumed model and thinking level come from `openSha` whenever `attached !== true`. Resuming an existing session file keeps the stored model and thinking level (`src/hub.ts:2926`, `test/contract/cold-session-controls.contract.test.ts:16`). Run A -> save B with another model -> engine restart would record B and clear `stale`.
- Change: `openSession` checks whether the session file exists before `open_session` (`resumed`). `agent.applied` now also records `model` and `thinking`. A newly created session uses the round-4 rule. A resumed session compares with the last applied record: same sha -> no record; different sha but same model and thinking -> record the new sha; otherwise (or no or old-format record) -> `sha: null` (stale/unknown). The RPC-failure fallback with the gateway hash applies only to newly created sessions. Tests 11-13, a guard and a contract QA on the real engine (cold-session-controls style) added.

### Round 6 - OKAY

- No blocking issues and no notes. The reviewer checked the code and test references, the todo order and the IS-1..IS-27 links to delivering todos and QA. Runtime behavior and test results remain for the execution phase.
