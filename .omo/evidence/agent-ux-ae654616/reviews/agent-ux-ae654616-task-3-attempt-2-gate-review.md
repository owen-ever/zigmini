# Todo 3 independent gate review - attempt 2

```json
{
  "type": "AdversarialVerify",
  "recommendation": "APPROVE",
  "status": "verified",
  "goalId": "agent-ux-ae654616-task-3",
  "attempt": 2,
  "commit": "55a647a18dcf75cec055513fc042962663da6dae",
  "parent": "ee2380a2",
  "originalIntent": "Make agent definition-change status reflect what the current session actually loaded, including gateway reattachment, engine restart, and concurrent definition saves.",
  "desiredOutcome": "Keep stale visible when saved and running definitions differ; do not let a retired session's delayed response make its replacement appear current. Still record a valid current-session snapshot.",
  "userOutcomeReview": "The original misleading-success reproduction now rejects the obsolete operation, preserves the replacement's high-thinking snapshot, and reports stale:true after restoring the saved low-thinking definition. Independent lifecycle probes and the actual-engine resume contract passed. No stated todo 3 criterion was found to fail.",
  "blockers": [],
  "resolvedFindings": ["T3-R1"],
  "checks": {
    "focusedUnits": "86 pass, 0 fail, 154 expect calls; UNITS_EXIT=0",
    "typecheck": "tsc --noEmit; TYPECHECK_EXIT=0",
    "contracts": "22 pass, 0 fail, 213 expect calls; CONTRACTS_EXIT=0",
    "independentProbes": "Original reproduction success/failure variants and nine additional lifecycle/overlap/reattach cases passed; PROBE_EXIT=0",
    "diffCheck": "DIFF_CHECK_EXIT=0",
    "identity": "Author and committer owen-ever; no Co-authored-by trailer",
    "privacy": "No home absolute path, local username, or Co-authored-by match in the six files changed by the fix"
  },
  "evidenceGaps": [
    "No separate attempt-2 code-review report, standalone manual-QA matrix, original-user transcript, or notepad path was supplied or found in the inspected task artifacts. The plan, review rounds, executor evidence, prior independent gate report, and direct verification supply the applicable intent and behavioral matrix.",
    "LSP initialization failed because workspace TypeScript 7.0.2 provides no tsserver.js. The repository typecheck passed.",
    "The executor's historical red run, mutation run, and production-home before/after scan were inspected but not independently repeated. They are not represented as reviewer-executed proof.",
    "Initial background validation handles exposed no final receipt through the available tools, which have no bash_output or monitor. After the processes exited, direct runs supplied the complete passing results recorded here. Initial background exit statuses are not claimed.",
    "Full test:all, full security-baseline/history scanning, browser QA, and final dev integration were outside this focused backend gate and were not run."
  ]
}
```

## Finding disposition

**No blocking findings. T3-R1 is resolved.** References below are to the reviewed worktree `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t3fix` at commit `55a647a1` unless stated otherwise.

`src/hub.ts:3014` captures the rotation sequence before requesting extension state. The post-await check at `src/hub.ts:3027-3028` rejects when the connection generation, session handle, or rotation sequence no longer matches. The check runs after both successful and rejected RPCs and before snapshot emission at `src/hub.ts:3065`, startup notices, or question reconciliation. This addresses the asynchronous ownership boundary shared by callers of `ensureSession`; it does not merely repair the API projection.

The same handle deliberately occurs in old and replacement opens. The generation check protects that case. The session check protects native closure without a generation change. The durable rotation check protects retirement even if a handle remains equal. There is no asynchronous suspension between this validation and snapshot emission.

The implementation still accepts a valid current open. Fresh opens with matching hashes record controls and SHA; fresh RPC failures retain the explicitly required old-extension fallback. Reattached or resumed sessions do not use that fallback to invent a current snapshot.

## Independent reproduction of the original failure

I reran the original attempt-1 report's controlled transport probe, not just the executor's new regression test. It uses real Hub, Store, AgentApi, and the repository wire-level fake RPC. A wrapper delays delivery of the first successful `zgw.agent_warnings` response after the underlying command has completed. The failure variant throws `obsolete_transport_failure` after the same delay. No source files were edited for these probes.

Sequence:

1. Create definition A with low thinking and request commands.
2. Hold A's warning response using an entered/release promise pair.
3. Deliver disconnected/ready lifecycle transitions.
4. Save B with high thinking, open the replacement, and receive its matching applied record.
5. Release A's response, capture the obsolete operation's rejection, and assert the applied event sequence did not change.
6. Save A again without reopening the replacement. Assert the last native open still has high thinking and the API says stale:true.

Observed output:

```json
{"lateResponse":"success","beforeLateStale":false,"savedThinking":"low","activeThinking":"high","staleAfterRestoringA":true,"obsoleteError":"stale_open_session","appliedOrder":["high"]}
{"lateResponse":"failure","beforeLateStale":false,"savedThinking":"low","activeThinking":"high","staleAfterRestoringA":true,"obsoleteError":"stale_open_session","appliedOrder":["high"]}
```

The attempt-1 probe is reproducible from `.omo/evidence/agent-ux-ae654616-task-3-gate-review.md`, section Reproduction R1. For this attempt, the initial `commands` promise captures its error immediately; the late completion must be `stale_open_session`, the replacement event sequence must remain unchanged, and the restored-A assertion must be true rather than the old bug-demonstrating false. The failure variant injects rejection after the same release signal. Both variants completed successfully in the clean environment below.

The checked-in regressions additionally cover a replacement that is already mixed: it opens with high thinking while the extension reports saved low-thinking A. Both obsolete success and failure responses leave that replacement at null SHA and stale:true/unknown. This is distinct from the original probe's initially consistent B session.

## Adversarial matrix executed for this gate

All added reviewer probes use promise/event barriers before the action and bounded waits, not sleeps. Each fixture uses its own temporary store and wire-level RPC server and closes them in its finalizer.

| Class | Action and observable result | Evidence |
| --- | --- | --- |
| Late success, older generation | Original probe above: the old request rejects; only high remains in the applied history; saving low leaves stale true. | Original probe output above; `test/unit/agent-session.guards.ts:92-134` also passed. |
| Late failure, older generation | Injected delayed rejection cannot take the legacy fallback or append a low snapshot. | Original failure probe above; failure guard in the same parameterized test passed. |
| Reused native handle | Old and replacement RPCs use the same `rpc-<conversation>` handle across generations; mixed replacement stays unknown. | Explicit equal-handle assertion in `test/unit/agent-session.guards.ts:118-119`; passing focused unit run. |
| After session_closed | Hold warning RPC, deliver session_closed, then release success or failure. Both old operations reject; no applied record or startup warning is emitted. A subsequent normal open records a matching SHA and stale false. | Independent `LIFECYCLE` probes for session_closed success/failure; checked-in closed guard. |
| After automatic retirement | Hold warning RPC, deliver two distinct quota compaction failures, await close_session, then release success or failure. Both reject without appending an applied snapshot or old warning. Replacement open records normally. | Independent `LIFECYCLE` auto-retirement success/failure; checked-in rotated guard. |
| Manual rotate during pending RPC | Actual `rotateSession(..., "manual")` rejects with turn_running while opening; no rotation event occurs. Releasing either RPC outcome lets the still-current open record normally. Manual rotation then succeeds, followed by a valid replacement record. | Independent `LIFECYCLE` manual-rotate success/failure; `src/hub.ts:1391-1394`. |
| Durable retirement epoch with unchanged handle | Inject a rotation event while warning delivery is held; release cannot append any new event or issue get_commands. | `test/unit/agent-session.guards.ts:135-181`, rotation-record variant. This is an explicit state-boundary test, not a claim that manual rotation admits this state. |
| Two overlapping opens | Hold the engine's open response and start two command-discovery calls. Release once: one native open, one applied record, both callers complete, stale false. | Independent `OVERLAPPING_OPENS {callers:2,nativeOpens:1,appliedRecords:1,stale:false}`. |
| Reattach during pending RPC | Open A; reconnect with attached:true and hold its report; reconnect again and let the new attachment report B. Releasing either obsolete success or failure rejects the old call and leaves the latest mixed snapshot unchanged. | Independent `REATTACH_PENDING` success/failure, appliedUnchanged:true, stale:true, staleReason:unknown. |
| No over-blocking | Valid opens after closed/retired sessions record matching SHA. Manual rotation refuses only while opening and succeeds afterward. Concurrent command discovery does not suppress the single valid record. | Independent lifecycle and overlap probes plus fresh-open unit and HTTP contracts. |
| Real engine cold resume | Same session files and durable IDs survive native SIGKILL/restart. Native retains fake-1/low despite changed creation defaults; model/thinking changes stay unknown, body-only change becomes current. | Real-engine output below. |

The nine independent lifecycle/overlap/reattach cases ended with `PROBE_EXIT=0`. Both original reproduction variants also completed without assertion failures. Expected fixture rejection/compaction log messages were emitted; they were not test failures.

## Todo 3 criteria and user outcome

| Plan criterion | Checked result |
| --- | --- |
| (a) Internal endpoint returns merged SHA | `src/main.ts:667-681` returns `mergeAgentDefinition(agent, defaults)`; the SHA already existed, so an extra edit was unnecessary. |
| (b) Extension reports its actual startup snapshot | `host/omo-bridge/agent-control.ts:127-129,152-154,201-205`; the loaded SHA survives a later save and clears on failed reload. The focused extension test passed. |
| (c), cases 1, 2 | Editing a live definition and reattaching after gateway restart retain the older applied SHA and stale true. Unit and real HTTP/WebSocket contracts passed. |
| (c), cases 3 and 3-prime | Saving a different model or thinking level during open produces sha:null/mixed:true and stale:true/unknown; outgoing controls are checked independently. |
| (d), cases 4 and 5 | No session and no post-rotation applied record is fresh; a live unrecorded attachment is stale/unknown. The API four-branch guard and live-attachment guard passed. |
| (c), cases 6 and 7 | Reattachment with failed/missing RPC leaves known A untouched or unknown state unknown; it does not invent an applied event. Unit variants and known/unknown HTTP contracts passed. |
| (c), case 8 | A fresh session with failed RPC records the open-time SHA as the specified legacy fallback. Unit and HTTP contract passed. |
| (c), case 9 | Equal-SHA reattach is idempotent; unequal-SHA reattach becomes mixed/unknown. Unit guard passed. |
| (c), cases 11 and 12 | Model/thinking changes on file resume remain unknown; body-only changes can establish the new SHA when stored controls agree. Both unit branches and the actual engine passed. |
| (c), case 13 | A new file records matching extension SHA and model/thinking controls. Unit and normal open contracts passed. |
| Must NOT hash knowledge or rules.md contents | `src/agent/definition.ts:152-175` hashes canonical merged fields/body. The internal endpoint reads agent.md and defaults.md, not knowledge or rules.md contents. |
| Async extension of IS-14, T3-R1 | Delayed retired-session results no longer overwrite current applied state; all specifically requested adversarial classes were exercised as above. |

The plan deliberately skips numeric case 10; its 13 cases include 3-prime. Extra coverage includes resumed missing/malformed/legacy records, saves before or after the extension read, notification-policy retention, and absence of duplicate startup warnings.

## Commands and independently observed results

Executed in the read-only target worktree at `55a647a1` on 2026-11-05. No paid providers were used. The native resume harness configures local HTTP fake-1/fake-2 models, a temporary HOME and agent directory, and isolated ports. The only selected test engine was `~/.zigmini/omo/5.1.51-zgw.4/node_modules/.bin/omo`; it was not modified.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  bun test test/unit/agent-session.test.ts test/unit/agent-control.test.ts test/unit/agent-api.test.ts
# 86 pass, 0 fail, 154 expect calls; 2.09 seconds; UNITS_EXIT=0

env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run typecheck
# tsc --noEmit; TYPECHECK_EXIT=0

env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- \
  env ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.51-zgw.4/node_modules/.bin/omo" \
  bun test test/contract/agent-session.contract.test.ts \
    test/contract/agent-session-resume.contract.test.ts test/contract/agent-api.contract.test.ts
# 22 pass, 0 fail, 213 expect calls; 33.66 seconds; CONTRACTS_EXIT=0

git --no-pager diff 55a647a1^ 55a647a1 --check
# DIFF_CHECK_EXIT=0
```

Actual-engine result excerpt:

```json
{"change":"model","sameFile":true,"sameDurableId":true,"openModel":"fake-2","openThinking":"low","storedModel":"fake-1","storedThinking":"low","appliedSha":null,"stale":true,"staleReason":"unknown"}
{"change":"thinking","sameFile":true,"sameDurableId":true,"openModel":"fake-1","openThinking":"high","storedModel":"fake-1","storedThinking":"low","appliedSha":null,"stale":true,"staleReason":"unknown"}
{"change":"body","sameFile":true,"sameDurableId":true,"openModel":"fake-1","openThinking":"low","storedModel":"fake-1","storedThinking":"low","appliedSha":"2a286316cadcff79ea1126a2eae22913cef87836380834aa4488fa71cefac239","savedSha":"2a286316cadcff79ea1126a2eae22913cef87836380834aa4488fa71cefac239","stale":false}
```

The first two excerpt objects omit their savedSha fields only for readability. The real-engine test completed in 31.45 seconds and printed `cleanup=gateway,bridge,native,fake-model,sockets,temp-roots`. Wire-level contracts printed their corresponding gateway/RPC/socket/temp-home cleanup receipts. All validation with complete receipts passed without changing code or test expectations.

## Direct skill-perspective and overfit/slop review

Loaded the installed read-only `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` from `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied their review criteria directly to the fix diff, new fixture/tests, original todo-3 production diff, and associated lifecycle logic. Their cleanup/refactoring workflows do not authorize edits in this reviewer-only task.

- **Excessive or useless tests:** no blocker. Five new guards distinguish old-generation success/failure, native closure, real automatic retirement, and a durable epoch boundary with unchanged handle. Their behavioral differences correspond to the three independent guard inputs. The existing HTTP and native-resume tests observe different boundaries rather than repeating a mocked predicate.
- **Deletion-only or requested-removal tests:** none. Absence-of-event checks protect an actual replacement's state and are paired with stale values, command behavior, or successful normal opens. They do not grep for removed source or merely count deleted code.
- **Tautological assertions:** none in the fix. The decisive checks compare outgoing low/high controls with independently saved definitions, latest durable events, and API state. The original reproduction independently asserts high native input and stale:true after restoring low. Current-open positive controls prevent an implementation that drops every report from passing.
- **Implementation-mirroring:** the direct rotation-record guard is narrower than an end-to-end lifecycle and does not prove manual rotation itself. This limitation is explicitly acknowledged by the executor and was independently covered with the actual manual-rotation admission probe. The automatic-retirement guard exercises actual Hub events. Mutation anchors instrument production text; they are not behavior assertions.
- **Unnecessary production extraction, parsing, or normalization:** none added by the fix. Four production lines reuse existing generation, session identity, and durable event sequence. No helper layer, parser, normalizer, dependency, or new retry policy was introduced. Original todo-3 deep model comparison uses the standard library and its resumed-definition reread is required by the named concurrent-save cases.
- **Async correctness and isolation:** fixture data and rejection status are captured before suspension, then released explicitly. Tests have bounded entered/settled waits and finally release held replies before fixture teardown. No new fixed sleep or polling test was found. Real-engine restart waits on subscribed transport/gateway events.
- **Type discipline and boundaries:** the new lifecycle check uses existing typed values without casts or suppressions. External SHA narrowing and old-record shape checks implement the specified compatibility boundary. The existing generic `Error("stale_open_session")`, large Hub module, and loose event record types are maintenance notes, not new criterion failures or permission to broaden this fix.
- **Comments, abstractions, duplication, dead code, and scope drift:** the one new production comment explains handle reuse. The fixture pause method is used by the guards and materially controls the asynchronous race. Parameterization shares setup without hiding the asserted behavior. No dead production helper, source cleanup, test weakening, schema change, or unrelated feature was added by `55a647a1`.
- **Mutation evidence:** `task-3-fix-after.txt:240-257` contains seed 387660295, 66 killed, zero survived, and explicit mutations of all three post-RPC conditions. Its sole equivalence exclusion concerns distinct event types never sharing a sequence. I inspected the mutation region and result entries; I did not rerun mutations and do not substitute their count for behavioral proof.

The prior gate report's section "Direct skill-perspective and overfit review" explicitly covers the same skills and all requested overfit categories. That is confirmed by reading the artifact, not inferred from its recommendation. No separate attempt-2 code-review report was supplied or present in the inspected task evidence. `task-3-fix-after.txt` describes implementation and verification but is not an independent code review and does not explicitly enumerate all skill categories. This is a documentation/evidence NOTE, not a blocker tied to a todo-3 success criterion; the direct pass above was performed independently.

## Checked artifacts and remaining limits

Criteria and review inputs:

- `.omo/plans/agent-ux-ae654616.md`: full todo 3, IS-14, scope and verification requirements.
- `.omo/plans/agent-ux-ae654616.review-notes.md`: rounds 3-6.
- `.omo/evidence/agent-ux-ae654616-task-3-gate-review.md` in the primary checkout: prior rejection, complete original reproduction, criterion matrix and skill-perspective review.
- The current task brief: requested adversarial classes, clean environments, pinned engine, identity/privacy checks and read-only scope.

Changed files in `55a647a1`, all inspected:

- `src/hub.ts`.
- `test/fixtures/agent-session.ts`.
- `test/unit/agent-session.guards.ts`.
- `.omo/evidence/agent-ux-ae654616/task-3-fix-start.txt`.
- `.omo/evidence/agent-ux-ae654616/task-3-fix-before.txt`.
- `.omo/evidence/agent-ux-ae654616/task-3-fix-after.txt`.

Additional inspected evidence/source:

- `.omo/evidence/agent-ux-ae654616/task-3-stale.txt`: original implementation, QA/cleanup narrative and historical raw contract results, including the corrected API expectation rerun.
- Original todo-3 production diff `04c35fea..2cc630fb` for `src/hub.ts`, `src/agent/api.ts`, and `host/omo-bridge/agent-control.ts`.
- `src/agent/api.ts:96-109`, `src/agent/definition.ts:152-175`, `src/main.ts:663-687`, `host/omo-bridge/agent-control.ts:120-219`.
- `src/hub.ts` connection-generation, closure, rotation/retirement, and full open/ensure-session paths.
- `test/unit/agent-session.guards.ts` in full; `test/unit/agent-api.guards.ts` fixture and stale-branch guard; `test/unit/agent-control.test.ts` startup snapshot and surrounding tests.
- `test/contract/agent-session.contract.test.ts` and `test/contract/agent-session-resume.contract.test.ts` in full.
- `test/mutation/agent-session.test.ts`; `test/fixtures/inbox-server.ts` setup excerpts; `test/contract/harness.ts` isolation/fake-provider/engine-selection excerpts.

The executor's five red failures were inspected in `task-3-fix-before.txt`; the reviewer did not alter the target to recreate an old revision. No mutation source was written by this reviewer. Only this gate report was authored; probes ran inline and reused existing fixture APIs. The reviewed worktree remained at `55a647a18dcf75cec055513fc042962663da6dae` with only its pre-existing untracked `node_modules` entry. No commits, merges, pushes, operating-engine changes, production DB reads, or production API calls were made.

Artifact placement: no JS eval tool was exposed, so the supplied SDK status query was executed in a separate Bun process. It returned `ULW_LOOP_PLAN_MISSING` for this child session. This report uses the instructed fallback under `.omo/evidence/`, in the primary checkout rather than writing into the read-only target worktree.
