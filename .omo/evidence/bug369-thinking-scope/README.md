# Bug 369 evidence: session-scoped thinking level

Work 7487d263, branch `fix/thinking-level-isolation-7487d263`, base dev `b986ac11`.

## Fail first (gateway half)

`bun test test/unit/thinking-scope.test.ts` on the unchanged gateway code (only `src/thinking-scope.ts` and the guards
present), 2026-11-19 KST:

```
(pass) a clamped selection reports the requested level, else the applied one
(pass) the last level entry of a session file wins, and a missing file or entry gives null
(fail) a work stores main's live level at creation and its session starts there, also after a gateway restart
(fail) a work keeps the requested level of a clamped main selection
(fail) an unreadable main state takes main's last recorded level from its session file
(fail) no readable main level refuses the work instead of starting it at another level
(fail) a rotated main session starts at the old session's level, also after a gateway restart
(fail) a rotation whose level cannot be read is refused and keeps the old session
(pass) a fresh conversation with no carried level leaves the start level to the engine's configured default
 3 pass
 6 fail
```

After the change: 9 pass, 0 fail.

## Engine build

`bun test/fixtures/contract-engine.ts` installed stock `omo-ai@5.1.51`, applied the 11 manifest patches with the
gateway's applier and verified every original and patched hash (`buildPatched`): it printed
`CONTRACT_ENGINE <tmp>/zgw-contract-engine/5.1.51-81f644e27f9be9c4/omo/5.1.51-zgw.7/node_modules/.bin/omo`.

## Existing test fakes

Seven unit fakes answered `get_state` without `thinkingLevel`, which the real engine always reports
(`modes/rpc/rpc-session-state.js`). With the no-silent-fallback rule (operator decision D2), their work starts were
refused (`main_thinking_level_unavailable`) and rotations refused (`session_thinking_level_unknown`). The fakes now
report `thinkingLevel: "high"` like the engine; no assertion was removed or relaxed.

`test/contract/model-thinking.contract.test.ts` asserted that the remembering RPC path writes the shared memory. That
is the behavior bug 369 removes; it now asserts the shared memory is not written, and its other checks are unchanged.

## Fail first (real flow, revision 6 engine)

`bun run heavy test -- bun test test/contract/thinking-scope.contract.test.ts` with `ZGW_OMO_BIN` set to the
built revision 6 contract engine (`5.1.51-zgw.6`) and the new gateway code, 2026-11-19 KST:

```
(fail) a new gateway session starts at the configured default, not the model default or the shared memory
       received thinkingLevel "low" (shared memory), expected "high" (configured default)
(fail) gateway conversations keep their own thinking level, apart from the shared per-model memory
       main session: Expected "high", Received "low"
 0 pass
 2 fail
```

## First mutation run (survivors found, guards strengthened)

The first local run (seeds 1060629321 and 922680137, files in `mutation/`) left 8 survivors in the gateway
regions: non-string selection fields, a selection level that differs from `thinkingLevel`, a level entry on the first
line of a session file, and the `retiredThinkingLevel` fallback (notice and `return null`). The guards now cover each
case. One survivor, deleting `if (!path) return null;`, is equivalent: `readFileSync` on a null or empty path throws
and the catch below already returns null; it is listed with that reason. The two engine sentinels of that run did
not start: the mutation child sets its own `TMPDIR`, so the guard needs `ZGW_OMO_BIN` (as `bun run test:mutation`
passes it).

## Gate run 1 (failed, fixed)

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`, started 16:57 KST: unit shared run
5101 pass, 5 fail; `private-strings.test.ts` 27 pass, 1 fail; the contract stage did not start.

- The 5 failures were agent session tests whose fake engine (`test/fixtures/agent-session.ts`) answered `get_state`
  without `thinkingLevel`, so the new rule refused their rotations (`session_thinking_level_unknown`). The fake now
  reports a level like the engine.
- The private-string failure was the operator's name in the new bug 369 note text (`docs/patch-notes-next.md`, one
  line). It now says "the operator" in Korean. No other changed file holds it.

After the gate run, two mutation survivors of a second run (seeds 565419503, 250405767) led to two more guard
assertions: the refusal's HTTP status 503, and no creation level when a carried level exists but the session file
already exists (a resume).

## Mutation result (local, new random seed per run, survivors 0)

New tests: 17 ordinary (gateway guards 10, engine guards 5, contract 2) and 5 mutation sentinels, 5/22 = 23%.
Each sentinel's last run on the final code (JSON files in `mutation/`):

| Sentinel | Seed | Killed |
| --- | --- | --- |
| engine `settings-manager.js` shared-memory gate | 1407155912 | 8/8 |
| engine `agent-session.js` session level and switch | 1490355724 | 8/8 |
| level readers (`src/thinking-scope.ts`) | 1727246226 | 12/12 |
| work start level (`src/work.ts`) | 768283994 | 12/12 |
| rotation level carry (`src/hub.ts`) | 972991291 | 12/12 |

The two engine sentinels ran again on the final tree because their guard loader changed (seeds 265703755 and
164080910 had also killed 8/8 before). The level-reader sentinel ran in run 2; the guards changed after it only for
the work and rotation sentinels, so only those two ran again (operator rule: do not repeat a check that passed on the same code and input). Equivalent mutant
excluded: `src/thinking-scope.ts` `if (!path) return null;` deletion (reason above).

## Final tree (branch rebuilt on origin/dev b7bb8e1c, HEAD 3a8d53ef)

The branch was moved onto the cleaned dev with only this work's commits (the cherry-picked bug 369 note was already
in dev). `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`, started 18:47 KST:

- tsc passed. Unit: shared run 310 files, 5147 pass, 0 fail; the 4 alone files passed, including
  `private-strings.test.ts` 28/28 (tracked files and Git history).
- Contract: shared run 92 files, 288 pass, 1 fail; the 3 alone files passed. Both bug 369 contract tests passed:
  `THINKING_SCOPE {"created":"high","afterSwitch":"high","rotated":"medium","work":"medium","sharedMemoryUnchanged":true}`.
- The one failure: `test/contract/agent-list-tool.contract.test.ts:51`, the agent delete got 409 instead of 200 (the
  response body was not logged; candidates `agent_busy` and `agent_collaboration_busy`). The same file alone on the
  same tree passed (1 pass, 0 fail), and it passed in the earlier contract shared run. The delete refusal
  (`hub.deleteAgentConversation`) does not read or set thinking levels. GUESS: a race under shared-run load.
  Recorded under bug 342 (operator decision: record the bug and merge bug 369).

Security scan on 7d7a43bc: `~/.bun/bin/zigmini scan <worktree>`. The first run exited 3 (`didScan` false,
`freshness` `probe_failed`, the production gateway was slow to answer); the second run exited 0 with
`SECURITY_SCAN_SUMMARY` didScan true, total 0.
