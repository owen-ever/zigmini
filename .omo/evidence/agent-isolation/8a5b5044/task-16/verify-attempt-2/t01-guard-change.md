# Todo 16 verify attempt 2: the T01 guard change (item 5)

Source: `git -C <wt> diff -- test/unit/agent-isolation-t01.guards.ts` (HEAD fb53d08f vs the worktree), read by the verifier. Compared with
attempt 1 (verify-attempt-1/old-test-changes.md row 2), only the guard "T01 5.1.79 new: thread_close and thread_archive ..." changed.

| Part | Attempt 1 | Attempt 2 | Verdict |
|---|---|---|---|
| Allowed runs on an owned thread | `{thread:"self"}`, `{thread:"thr-1"}`, `{thread_id:"thr-1"}`, `{}` ran (2 tools x 4 = 8) | `{thread:"thr-1"}`, `{thread_id:"thr-1"}` run (2 tools x 2 = 4) | follows decision 3755c9bf: own session is no longer an allowed target; the two owned-thread forms are kept |
| Self forms | (allowed) | `{thread:"self"}`, `{}`, `{thread: ctx.sessionId}` each rejected with `self_refused` (new negatives, 6 calls) | stronger: three self forms per tool are now asserted refused |
| Foreign forms | `thr-2`, `main` -> `not_owned` | unchanged | unchanged |
| `strictEqual(runs, ...)` | 8 | 4 | the count drops exactly by the 2 x 2 self forms that are now refused; no owned-thread run was removed |
| Descriptor, authorizeTool, toolStatus, heldToolRequest, foreign same-name tool | as attempt 1 | unchanged | unchanged |
| Context grant | `resources: []`, `owned.sessions: ["thr-1"]` | unchanged | unchanged |

Other attempt-2 edits to shared test files, read in the diff:
- test/unit/agent-isolation-t01-gate.test.ts: `toEqual(["thread_close","read"])` became `.sort()` + `toEqual(["read","thread_close"])`. Same set, order-insensitive; not weaker for what the test asserts (which grants reach the policy).
- test/fixtures/agent-child-engine.ts: additive `received(token, ms)` (subscribe-before-trigger, bounded); `respond` emits a "request" event. No existing behaviour changed.
- test/fixtures/agent-terminal-engine.ts: additive `cli(...)` and `socketPath`. No existing behaviour changed.
- test/unit/agent-isolation-t13.guards.ts: `PATCHED`/`LINKED` exported and the loader generalized (`buildEngineTree`); the todo 13 guards still pass in the 36-file unit run (see verify-attempt-2.json).

Verdict: the guard change follows the decision and weakens nothing else.

One divergence the guard does not pin (finding F10 in verify-attempt-2.json): the gateway mirror reads `a.thread ?? a.thread_id ?? "self"`, the
engine reads only `thread` (an omitted `thread` is self). `{thread_id:"thr-1"}` therefore runs in the gateway mirror but is refused by the engine
(`agent_thread_self_refused`, verifier W2 `close.thread_id`). Both refuse every self form; the gateway mirror has no production caller.
