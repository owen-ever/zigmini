# Todo 3 independent gate review

```json
{
  "type": "AdversarialVerify",
  "recommendation": "REJECT",
  "status": "needs-fix",
  "commit": "2cc630fb36677820bd0ccc2a282800edce5a16ab",
  "parent": "04c35fea8f43da23e51ad431848521678ccc0b2b",
  "originalIntent": "Make definition-change status describe the definition the current agent session actually loaded, including gateway reattachment and engine restart.",
  "desiredOutcome": "Never show an agent as current when its saved definition differs from the running session; preserve conservative unknown states and old-extension compatibility.",
  "userOutcomeReview": "All 13 planned scenarios have passing focused coverage, including a reproduced real-engine restart. An additional controlled reconnect race can overwrite the current session's applied record with an obsolete open's receipt, then hide a real thinking-level mismatch.",
  "blockers": [
    {
      "id": "T3-R1",
      "severity": "high",
      "violatedCriterion": "IS-14; todo 3(c) and 3(d)",
      "observation": "The warning RPC await has no subsequent generation/ownership check. A late result from an obsolete open writes agent.applied after the replacement session's record. Saving the old definition then returns stale:false although the replacement open used different thinking controls.",
      "evidencePointer": "2cc630fb:src/hub.ts:3017-3061; this report, Reproduction R1"
    }
  ]
}
```

## Blocking finding

### T3-R1: obsolete opens can replace the current applied snapshot

**Location:** `src/hub.ts:3017-3025`, emission at `src/hub.ts:3061` (all source references are at commit `2cc630fb`).

`ensureSession` checks `generation` before entering the asynchronous warning request (`src/hub.ts:2999`). It does not check generation, readiness, or session ownership after that request completes or fails. A disconnect clears `rt.sessionId` and `rt.opening` (`src/hub.ts:940-954`), so another open can finish while the old request remains unresolved. The old continuation subsequently writes its own snapshot as the latest `agent.applied`. `summary()` correctly selects the latest event, but that event now describes the wrong session.

This fails the actual user outcome in IS-14, not merely a preferred implementation style. In the controlled reproduction, the replacement open receives `thinking: high`. Its applied record is initially correct. Releasing the old `thinking: low` open's receipt appends a low record after the high record. Saving the low definition then reports `stale: false` without reopening the high session.

**Required correction:** after the warning RPC settles, reject/discard an obsolete open before emitting snapshots, warnings, or updating owner-dependent state. Check the captured generation as well as current ownership; the fixture deliberately reuses a native session ID, so ID equality alone is insufficient. Add a deterministic regression with a held warning response, disconnect/reconnect, a completed replacement open, and release of the old response. Verify that the obsolete operation cannot overwrite the newer applied event or clear stale.

### Reproduction R1

Executed against the detached target commit, using the repository's real Hub, Store, AgentApi and wire-level fake RPC fixture. Only the first warning response's delivery was held by a promise. No production source or test file was edited. No sleeps or paid model calls were used. This is a controlled transport-scheduling probe, not a claim that the real-engine restart test reproduced this interleaving.

Sequence:

1. Create A with `thinking: low` and start command discovery.
2. Hold delivery of A's `zgw.agent_warnings` response after the fixture has answered it.
3. Deliver Hub disconnected/ready lifecycle transitions.
4. Save B with `thinking: high`; finish its new open and matching applied record.
5. Release A's old response and await its original command-discovery request.
6. Save A again without reopening the replacement session; inspect AgentApi and the last `open_session` frame.

Observed output, exit code 0:

```json
{
  "beforeLateStale": false,
  "afterLateStale": true,
  "savedThinking": "low",
  "activeOpenThinking": "high",
  "staleAfterRestoringA": false,
  "appliedSha": "dbd1c521db51ad4d5e96142f79eff5f37ca8b957e76e634c8ce9c7cff19cdb3b",
  "definitionSha": "dbd1c521db51ad4d5e96142f79eff5f37ca8b957e76e634c8ce9c7cff19cdb3b",
  "appliedRecordOrder": ["high", "low"]
}
```

Reproducible probe body (run with `bun -e` in a checkout of the target commit under the clean environment below):

```typescript
import { fixture, load, definition } from "./test/unit/agent-session.guards.ts";
import { within } from "./test/contract/harness.ts";
import { strictEqual } from "node:assert/strict";

const modules = await load(process.cwd() + "/src");
await fixture(modules, async t => {
  const aSource = definition("thinking: low");
  const id = t.files.create(aSource);
  const conv = t.hub.createConversation("Coach", id);
  const get = async () => (await t.api.handle(
    new Request(`http://fixture.invalid/api/agents/${id}`), true
  )).json();
  const a = await get();
  const client = Reflect.get(t.hub, "omo");
  const command = client.command.bind(client);
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  let delay = true;
  client.command = async (type, params) => {
    const result = await command(type, params);
    if (type === "extension_request" && params?.name === "zgw.agent_warnings" && delay) {
      delay = false;
      entered.resolve();
      await within(release.promise, "release first warnings", 5000);
    }
    return result;
  };
  t.rpc.duringOpen(() => a.definitionSha);
  const first = t.hub.commands(conv.id);
  await within(entered.promise, "first warnings", 5000);
  await t.hub.onOmoStatus("disconnected");
  await t.hub.onOmoStatus("ready");
  t.files.save(id, definition("thinking: high"));
  const b = await get();
  t.rpc.duringOpen(() => b.definitionSha);
  await t.hub.commands(conv.id);
  const before = await get();
  release.resolve();
  await first;
  const afterLate = await get();
  t.files.save(id, aSource);
  const restoredA = await get();
  const lastOpen = t.rpc.calls.filter(c => c.type === "open_session").at(-1);
  strictEqual(lastOpen?.thinkingLevel, "high");
  strictEqual(restoredA.stale, false); // Demonstrates the bug, not the desired behavior.
  console.log("MISLEADING_SUCCESS_PROBE", JSON.stringify({
    beforeLateStale: before.stale,
    afterLateStale: afterLate.stale,
    savedThinking: "low",
    activeOpenThinking: lastOpen?.thinkingLevel,
    staleAfterRestoringA: restoredA.stale,
    appliedSha: restoredA.appliedSha,
    definitionSha: restoredA.definitionSha,
    appliedRecordOrder: t.store.eventsAfter(conv.id, 0)
      .filter(e => e.type === "agent.applied").map(e => e.data.thinking),
  }));
});
```

A second fault-injection probe delivered `onOmoStatus("disconnected")` during the warning request and rejected it with `omo_disconnected`. The continuation still appended an applied snapshot with `hasSession:false`. This confirms that the catch/fallback path also lacks the lifecycle check; it is supporting evidence for R1, not a separate finding. The wire fixture still accepted subsequent commands, so its resolved command-discovery result is not evidence that a disconnected real engine would accept them.

## Reproduced checks

All commands ran in a detached throwaway checkout of `2cc630fb`, with `node_modules` symlinked to the main checkout. The worker's changing worktree was read only; no fixes were implemented.

| Check | Observed result |
| --- | --- |
| Clean-environment unit tests: agent-session, agent-control, agent-api, agent-compaction | 81 pass, 0 fail, 116 expect calls; exit 0. The test entrypoints execute their guard arrays. |
| Requested contract command, plus agent-control endpoint contract | 22 pass; the real-engine test failed before bridge readiness because an inherited runtime slot was b. This is an existing harness/environment issue, not a task-3 production regression. |
| Real-engine resume contract with the same pinned engine and a fully clean environment | 1 pass, 0 fail, 42 expect calls; exit 0. All three model/thinking/body restart cases reproduced. |
| `bun run typecheck` | `tsc --noEmit`, exit 0. |
| `git --no-pager diff 04c35fea 2cc630fb --check` | Exit 0. |
| LSP diagnostics | Unavailable: TypeScript 7.0.2 provides no `tsserver.js`. Repository typecheck used instead. |
| R1 controlled reconnect/late-receipt probe | Reproduced false stale followed by false fresh, as shown above. |
| Commit identity/privacy | Author is `owen-ever`; parent is the requested commit; no Co-authored-by trailer. No home absolute paths or local username found in any of the 22 changed files. |

Clean environment used for units and the successful real-engine run:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test \
  test/unit/agent-session.test.ts test/unit/agent-control.test.ts \
  test/unit/agent-api.test.ts test/unit/agent-compaction.test.ts

env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  bun run heavy test -- env \
  "ZGW_OMO_BIN=$HOME/.zigmini/omo/5.1.51-zgw.4/node_modules/.bin/omo" \
  bun test test/contract/agent-session-resume.contract.test.ts
```

The initially requested contract environment only unsets `ZIGMINI_HOME` and `ZGW_HOME`; the harness inherits other bridge settings. Its observed failure was `omo bridge slot b is not starting or active ...; not starting`. Removing the inherited environment made the real-engine test pass without edits. The other 22 contracts already passed, so only the failed real-engine file was rerun after this material environment correction.

Initial background runs exposed no final receipts through the available tool surface, which lacks `bash_output` and `monitor`. After checking that test processes had exited, direct runs supplied the recorded evidence above. A diff pager left by the background typecheck command was terminated, and the final diff check disabled the pager. Initial background exit statuses are not claimed as verified.

## Planned-case and branch matrix

The plan has no case 10. Its 13 scenarios are 1-9, 3-prime, and 11-13; this is not missing coverage.

| Case | Expected behavior | Directly checked evidence |
| --- | --- | --- |
| 1 | Open A, save B: stale true | `live-edit-and-reattach-preserve-applied-sha-without-model-switch`; first-message HTTP/WebSocket contract. |
| 2 | Gateway restart and reattach retain A; save B remains stale | Reattach unit guard and `stale QA 2` contract. |
| 3 | Model save during open produces null/mixed and unknown | Guard and HTTP `stale QA 3/model`; outgoing fake-1 controls checked. |
| 3-prime | Thinking-only save race produces null/mixed and unknown | Guard and HTTP `stale QA 3/thinking`; outgoing low controls checked. |
| 4 | Never-opened/new post-rotation conversation is not stale | API four-branch guard and unrecorded-attachment guard. |
| 5 | Open session without applied record is stale/unknown | Unrecorded live attachment guard, including a record before rotation. |
| 6 | Known reattach with RPC failure retains A and remains stale | Failure and missing-field guards; known-session HTTP contract. |
| 7 | Unknown reattach with RPC failure stays unknown | Failure and missing-field guards; unknown-session HTTP contract. |
| 8 | Fresh open with RPC failure records gateway SHA for compatibility | Fresh-fallback guard and fresh-session HTTP contract. |
| 9 | Same-SHA reattach is idempotent; different SHA is mixed | `stale-9-reattach-same-sha-is-idempotent-and-different-sha-is-mixed`. |
| 11 | Model/thinking change followed by engine restart must not clear stale | Unit variants plus real-engine persisted-file restart. Native fake-1/low retained despite fake-2/high creation inputs; stale true/unknown. |
| 12 | Body-only change on resume can record B and clear stale | Unit body variant plus real engine; same durable ID and file, same stored controls, appliedSha equals B. |
| 13 | New file uses fresh-open equality rule and records controls | `stale-13-new-file-records-matching-extension-sha-and-controls` and real-engine initial opens. |

Additional branches checked: resumed same SHA, legacy records without controls, malformed records, no post-rotation record, resumed RPC failure/missing SHA, definition saves before/after extension read, absent model/thinking fallback, startup warnings not replayed on reattach, and reattach notification-policy retention.

`agent.applied` includes model/thinking on proven snapshots; mixed snapshots intentionally use null SHA and mixed:true. `summary()` returns appliedSha, marks unknown only for opened/unrecorded or null-SHA sessions, and excludes pre-rotation records. `Store.eventsAfter` explicitly orders by sequence and applies `seq > rotation`, so the ordinary last-event lookup is correct. R1 concerns an obsolete event being newly appended, not incorrect SQL ordering.

Missing session files do not crash: `openSession` always constructs a path from the thread or session directory, and `existsSync` handles absence. All fresh-open guards exercise this path.

Hash exclusion was checked at its actual construction and endpoint: `src/agent/definition.ts:152-179` hashes canonical merged fields/body; `src/main.ts:673-681` reads only agent.md and defaults.md. Knowledge contents and rules.md contents are not inputs. Rule-toggle fields are definition inputs, as intended. The endpoint already returned sha before this commit; no redundant main.ts edit was needed.

## Direct skill-perspective and overfit review

Loaded `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` from the installed read-only engine skill directory. Applied their review criteria without executing cleanup: the explicit reviewer role permits only this report artifact.

- **Excessive/useless tests:** no blocker. The parameterized cases distinguish separate lifecycle and compatibility branches required by rounds 3-5. Unit and HTTP coverage exercise different seams; the real-engine test checks the persistence fact that the wire fake cannot establish.
- **Deletion-only/removal-verification tests:** none introduced. Event-count assertions protect idempotence and prevent false applied records; they do not merely assert source removal.
- **Tautological tests:** no direct output-to-itself assertion found. Comparing appliedSha with definitionSha relates independently produced API state to the saved definition. The real-engine test also checks concrete fake-1/low controls and durable identity. It does not infer correctness from test counts.
- **Implementation-mirroring:** case labels follow the plan, but assertions target durable events, API stale state, and native command inputs. Mutation anchors are instrumentation, not behavior assertions. The missing asynchronous lifecycle test is substantive false confidence and is covered by R1.
- **Unnecessary extraction/parsing/normalization:** none introduced in production. `hasSession` is the needed read-only runtime query. Deep model comparison uses the standard library rather than custom normalization. The resumed-definition reread is bounded by SHA agreement and exists to handle the named save race.
- **Comments, duplication, dead code:** no required removal found. New lifecycle comments explain why creation defaults differ from stored controls. Fixture helpers are used repeatedly.
- **Type/boundary/error handling:** SHA is narrowed from the external RPC; legacy event shape checks support specified compatibility. The broad I/O catch during resumed-definition reread conservatively yields mixed rather than reporting success. Loose snapshot records and existing large modules remain maintenance notes, not criteria failures or a reason to expand this scoped task.
- **Async correctness:** R1 is the blocking finding. New test waits are subscribed to exact events and bounded; no new fixed sleep/poll test was found.
- **Test weakening:** the API expected-key update accounts for the new machine-consumed appliedSha field. The mutation-region correction excludes adjacent unchanged code while retaining the complete changed agent block. No failing behavior test was deleted or weakened in the diff.

The supplied executor artifact `task-3-stale.txt:44` has a short public-code-review statement, but it does not explicitly cover the requested skill perspectives or overfit categories. No separate task-3 code-review report was supplied or found in the task evidence directory. This is an evidence gap, not an additional success-criterion blocker; the direct checks above do not pretend that a prior independent report exists.

## Checked artifact paths and exact evidence gaps

Original brief/criteria:

- `.omo/plans/agent-ux-ae654616.md`, todo 3 in full, scope constraints and verification strategy.
- `.omo/plans/agent-ux-ae654616.review-notes.md`, rounds 3-6 in full.
- Parent task brief naming commit, checkout isolation, checks, adversarial classes, identity and cleanup rules.

Target diff was inspected through `git show 2cc630fb` in the worker worktree; all runtime reads/tests then used the detached immutable checkout. Changed production and test paths inspected:

- `host/omo-bridge/agent-control.ts`
- `src/agent/api.ts`
- `src/hub.ts`
- `test/contract/agent-api.contract.test.ts`
- `test/contract/agent-session-resume.contract.test.ts`
- `test/contract/agent-session.contract.test.ts`
- `test/fixtures/agent-session.ts`
- `test/mutation/agent-session.test.ts`
- `test/unit/agent-api.guards.ts`
- `test/unit/agent-compaction.guards.ts`
- `test/unit/agent-control.test.ts`
- `test/unit/agent-session.guards.ts`

Supporting source inspected: `src/agent/definition.ts`, `src/main.ts` internal-agent endpoint, `src/store.ts` event query, `src/omo/generations.ts` RPC contract, `test/unit/agent-session.test.ts`, `test/contract/harness.ts`, `test/fixtures/inbox-server.ts`, mutation harness/runner excerpts, and package scripts.

Executor evidence inspected under `.omo/evidence/agent-ux-ae654616/`:

- `task-3-start.txt`
- `task-3-before.txt` (failure excerpts and terminal totals; baseline tests were not independently rerun)
- `task-3-after.txt`
- `task-3-stale.txt`
- `task-3-contract-recheck.txt`
- `task-3-mutation-before.txt` (structured result/summary excerpts)
- `task-3-mutation-recheck.txt` (structured result/summary excerpts)
- `task-3-mutation-region.txt`
- `task-3-mutation-full-before.txt` (structured result/summary excerpts)
- `task-3-mutation-after.txt`

Evidence limitations:

1. No distinct original-user transcript, task-3 code-review report, standalone manual-QA matrix or notepad path was provided. The full plan, review rounds, task brief, executor QA artifact and independently executed contracts supplied the applicable intent and matrix. The prior review's explicit overfit coverage cannot be confirmed.
2. Mutation result artifacts were inspected, including prior survivors, region changes and the final 61/61 session and 11/11 compaction records. Mutation execution itself was not repeated. These historical counts are not treated as independent proof or used to override R1.
3. The historical red test run and production-home before/after scan were not independently reproduced. No production DB was opened and no production API was called by this reviewer. Tests used isolated homes and fake providers.
4. Full `test:all`, full security baseline/history scan and browser QA were not run: this gate is the named backend/extension todo, not the final integration/deployment gate. Changed-file home-path scanning and the requested focused/runtime checks were performed.
5. Native restart was reproduced for the planned model/thinking/body cases. R1's interleaving was reproduced at the controlled RPC seam, not with a physical engine restart.

## Cleanup and artifact location

The SDK status probe returned `ULW_LOOP_PLAN_MISSING` for this child session, so this report uses the required fallback `.omo/evidence/agent-ux-ae654616-task-3-gate-review.md`. No JS eval tool was exposed; the SDK status call was executed through Bun's JavaScript CLI instead.

The test fixture's existing rmSync cleanup is limited to its mkdtemp-owned temporary roots. It does not violate the specified Trash rule for non-test files. The detached checkout had no tracked changes; only the node_modules symlink was untracked. The checkout was moved by absolute source path to `~/.Trash/verify-t3-st_01a1a9f4-2cc630fb`, then `git worktree prune` completed with exit code 0. The worker worktree, installed engine, main/dev branches and production processes were not modified.
