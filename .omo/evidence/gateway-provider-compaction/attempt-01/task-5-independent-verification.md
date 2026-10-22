# Task 5 independent verification

Date: 2026-10-21.

## Verdict: needs-fix

The gateway notice implementation, recovery categories, request deduplication, paired documents, and display fixture inputs are supported by code inspection and the recorded unit/mutation evidence. The work watcher does not retain the compaction failure meaning across restart reconciliation. The task5 atomic commit and claim-inclusive final security receipt were also not available at the audit boundary. These are not UI or provider failures: those executions remain mandatory task7 gates.

This is an independent task5 verification, not the final gate review. The available GPT route was used after the original provider rejected the worker before execution. No work was delegated.

## Audit boundary and exact comparison

- Reviewed worktree: `~/Developer/zigmini-gateway-compaction-784504a7-notices`, branch `feat/compaction-notices`.
- Read the approved plan at `~/Developer/zigmini-gateway/.omo/plans/gateway-provider-compaction.md`, including S3, task5 acceptance criteria, the executable QA procedure, task7 deferrals, and final gates.
- Read `task-5-DoneClaim.md`, `task-5-success.json`, `task-5-failure.json`, and both mutation artifacts in this report's directory. The claim and staged evidence were still being finalized during review; the later claim includes command 9 and the completed cleanup receipt.
- At the final pre-report probe, HEAD was still `a547f246ff9a787bee9795b173dc2700424f7930`, the shared-writing baseline, not the task5 implementation commit.
- Independently ran `git diff --check HEAD^ HEAD`: exit 0. This checks the preceding shared-writing integration, so it is **not** committed-task5 evidence.
- Read the complete task5 `git diff HEAD`, including all 22 files present in that initial diff, then read the subsequently staged DoneClaim and second mutation evidence. Independently ran `git diff --check HEAD`: exit 0 for the actual implementation changes.
- The requested atomic subject, `feat(gateway): explain compaction progress and recovery`, had not appeared in HEAD. No task5 commit SHA or post-commit tree binding can be confirmed from this snapshot.

## Missing task5 criteria

### 1. Work-watcher failure meaning is lost after reconciliation

S3 requires the work watcher and restart state to use the same failure/cancellation meaning. The implementation shares the classifier, but its failure and terminal-ID state live only in memory.

Evidence:

- `src/work-watch.ts:87-89` initializes an empty terminal-ID set and `lastError: null`.
- `src/work-watch.ts:278-295` clears all live signals in `pause()` and `beginObserving()`.
- `src/work-watch.ts:352-365` records a compaction failure only in the current live object.
- `src/work-watch.ts:382-399` reconciles only streaming/stopped state, without restoring a compaction outcome.
- `src/work-watch.ts:119-122` excludes watcher alerts from work reports; the verdict path does not reconstruct the prior compaction failure from those alerts.
- The new watcher guard in `test/unit/compaction-notices.guards.ts:153-185` tests failure categories, duplicate terminal delivery, cancellation, and new-run recovery. It does not restart the watcher.

I ran one targeted, provider-free probe against the real `WorkWatcher` class in the resident Bun kernel. This addressed a specific concern not exercised by the passing suites. A read-only in-memory Store stand-in returned one accepted instruction, no reports or decisions, and no conversations for background evaluation. The clock remained fixed. No DB or file was opened by the probe.

Probe sequence:

```text
resume()
observe(agent_start)
observe(compaction_end, requestId=verification-compact,
        accepted=false, failure.kind=refused)
observe(agent_settled)
verdict()
pause(); beginObserving(); resume()
runtime(workId, false)
verdict()
stop()
```

Observed results:

```text
before: state=broken, reason=compaction_failed,
        evidence.signal=compaction_failed, evidence.message=refused
after:  state=unknown, reason=stopped
```

No explicit new run occurred between those verdicts. The safe failure meaning was lost solely through reconciliation. This is a gateway state-folding result, not a candidate-dependent runtime or UI result.

Required correction: retain or reconstruct the relevant safe compaction outcome across reconciliation, while still clearing it for an explicit new run. Add the missing restart regression in the existing watcher test location. Do not claim that the Hub restart guard proves watcher restart behavior.

### 2. Atomic task5 completion evidence is not yet bound

Task5's approved commit criterion includes the implementation, paired documents, and CHANGELOG in one verified increment. At this audit boundary those files were staged, but HEAD remained the baseline. The requested `HEAD^..HEAD` check consequently checked another change.

Required completion evidence: the actual task5 SHA/tree, its complete file list, and `git diff --check HEAD^ HEAD` against that commit. This verifier did not create a commit or stage any files.

### 3. Final claim-inclusive security result is not captured here

`task-5-DoneClaim.md` command 8 reports the existing fixed security suite passing 19 tests in 42.80 seconds. Its command and scope are consistent with `test/unit/private-strings.test.ts:19-47`: tracked files, ref-reachable history and metadata, package contents, and Android sources. No scanner or allowlist change appears in the task5 diff.

However, the final claim says the claim-inclusive tracked-file security check **gates** the atomic commit. The inspected machine artifacts contain unit/typecheck/mutation summaries, but no final claim-inclusive security result tied to the staged task5 tree. The earlier 19-test result must not be relabeled as that later receipt.

Required completion evidence: the existing fixed check's final result covering the final task5 files, with a tree/file boundary. Preserve the earlier passing evidence; do not rerun identical suites merely for reassurance. Any correction under finding 1 changes the input and needs its affected checks.

## Confirmed implementation and evidence

| Criterion | Evidence and assessment |
| --- | --- |
| Actual Hub event path | `src/main.ts:215-218` routes native events through work ownership, then the Hub. `src/hub.ts:1724-1737` resolves the current session owner before the compaction switch. `src/hub.ts:1835-1869` emits existing `session.compaction`, `notice`, and `error` events. `src/hub.ts:2553-2555` persists events before publication. This is not an alternate renderer. |
| All 13 failure kinds and next actions | `src/omo/client.ts:14-20` defines the finite public union. `src/hub.ts:73-88` maps model errors to settings, auth errors to login, quota to recovery, organization denial to account checks, and other failures to explicit retry. `test/unit/compaction-notices.guards.ts:91-108` checks every category through a real Hub and isolated Store. |
| Safe old events | `src/omo/client.ts:28-39` uses structured kinds, not raw-text regex classification. Unknown kinds and unstructured errors become `provider`. `test/unit/compaction-notices.guards.ts:133-150` includes raw text containing misleading quota/timeout terms and checks generic output. |
| Real cancellation versus extension failure | The classifier treats an abort as cancellation only when there is no structured failure and no extension-cancel sentinel. A structured failed extension cancellation remains failed. The terminal matrix checks cancellation, extension failure, missing result, explicit acceptance, and legacy result objects. This confirms gateway interpretation, not the future candidate's actual abort emission. |
| Safe public payloads | The Hub constructs allowlisted lifecycle and recovery fields. It does not forward raw error, rejection cause, provider, or model diagnostics. The guards put the public synthetic `PRIVATE_FIXTURE` marker in all those fields and reject its appearance in emitted events. |
| RequestId deduplication | `src/hub.ts:2542-2550` searches persisted lifecycle events after session rotation. Start replay sees any matching lifecycle record; terminal replay requires a terminal record. The guard at `test/unit/compaction-notices.guards.ts:109-125` repeats starts/ends, creates a new Hub over the same Store, replays the request, and checks a distinct request. This proves Hub-object replacement, not a real gateway process restart. |
| Background silence | `blockingCompaction` excludes explicit nonblocking, speculative, and idle events. The guard at `test/unit/compaction-notices.guards.ts:126-132` checks that these produce no chat or lifecycle events. |
| Current-run watcher behavior | `src/work-watch.ts:320-327,352-365` clears failure on `agent_start`, shares the outcome classifier, suppresses background events, and ignores repeated terminal IDs within its live object. All category/new-run checks exist. Restart preservation remains finding 1. |
| Unit result | `task-5-success.json:16-23` records the exact isolated heavy-slot command for `bun test test/unit/hub.test.ts test/unit/work-watch.test.ts`, exit 0, 138 passed, 0 failed, 566 ms. `task-5-failure.json:4-21` records five baseline guard failures. These are captured result summaries, not independently rerun test logs. |
| Typecheck | `task-5-success.json:24-29` and DoneClaim commands 5 and 9 report `tsc --noEmit` exit 0. The claim records unavailable language servers rather than treating their absence as clean diagnostics. Kotlin compilation remains task7. |
| Actual bounded mutation | Both detailed artifacts contain eight concrete before/after code mutations, assertion kill reasons, no survivors, and no equivalent exclusions. Seed 1701652942 reports 35 candidates and 1,122 ms; seed 1527634371 reports 35 candidates and 1,096 ms. The latter includes Hub dedup mutants. |
| Mutation runner and guard ratio | `package.json` invokes `scripts/mutation-run.ts`; the runner discovers filtered mutation filenames. `test/mutation/compaction-notices.test.ts:14-37` requires a passing control, caps the selected sample with `.slice(0, 8)`, and asserts no survivors under a 120-second test bound. DoneClaim command 9 records the changed `ZGW_MUTATION_SLICE=1/1` input and 150-second outer bounds. Five guards among eight new gateway tests exceed 20%; the additional Android display method does not invalidate that threshold. |
| Paired documents | `docs/manual.md:60-66` and `docs/manual.ko.md:60-66`, plus `docs/operator.md:94-100` and `docs/operator.ko.md:111-117`, cover automatic same-provider selection, fixed overrides, precedence, explicit cross-provider transmission, safe recovery, cancellation, and no automatic replay. Operator documents explicitly require the accompanying engine patch. README stayed unchanged. |
| Release/issue records and scope | `CHANGELOG.md:7` records this unit and deferred gates. `docs/patch-notes-next.md:407-413` carries bug 177 with uncertainty and pending integration explicit. The diff changes no product renderer, protocol/schema, version, compat, or engine manifest. |

## Executable QA inputs: present, not passed

- `test/fixtures/compaction-ui.ts:8-46` accepts a validated request ID and `failure-duplicate`, `success`, `cancelled`, or `reconnect`. Failure input supports all 13 `failureKind` values. It subscribes before injection with a 15-second terminal bound.
- The display input enters the owned native-to-gateway proxy through `test/fixtures/inbox-server.ts:350-359`. The proxy identifies the current main-session link and attaches its native session ID. The synthetic start/end events therefore traverse the actual Hub.
- Reconnect uses the existing `server.restart()`. Closed proxy links are removed in the existing upstream close callback. No parallel gateway or renderer implementation was introduced.
- The CLI requires `ZGW_OMO_BIN`, bounds its display lifetime, exposes fixture-only `POST /scenario`, and emits a cleanup receipt after `server.stop()`. The candidate check is a prerequisite, not candidate identity/hash verification.
- `test/fixtures/android-inbox-live.ts:15-19` exposes the same scenario function through the existing FIFO-owned fixture.
- `android/core/src/test/resources/compaction-envelopes.json` supplies three public success/failure/cancellation envelope pairs. `test/unit/hub.test.ts:1725-1757` compares their shipped type/data with actual Hub output, including duplicate suppression. This keeps the display fixtures connected to production event construction.
- `GatewayLiveTest.kt:191-232` adds real HTTP/WS scenario inputs, kind/action/message checks, and restart-history counts. `CompactionNoticeScreenTest.kt:39-87` uses the actual application, live application/history folding, day/night configuration, 390dp by 844dp dimensions, marker exclusion, and screenshot output.
- None of those source inspections proves successful fixture startup, Android compilation, rendering, reconnection, cleanup, or visual quality with the task6 candidate.

## Task7 and later gates remain open

Task7 must still use the actual task6 candidate and record its identity. Required open executions are the web desktop/mobile and light/dark matrix for failure kinds, success, cancellation and reconnect; Android HTTP/WS live tests; Compose NATIVE rendering and inspection of every image; and the full Android test command. Fixture teardown, FIFO CLEANED acknowledgements, temporary-resource cleanup, and zero remaining owned processes also need execution evidence.

Candidate gateway/bridge/engine runtime continuity, production-size automatic boundaries, context and pending-input preservation, goal/todo/child continuity, and the separately authorized bounded Claude/GPT live checks remain open. Synthetic display injections are not actual compaction evidence. No candidate-dependent QA pass is claimed.

Task8 integrated checks, scoped final gate review, dev integration, and all deployment steps remain separate. This report authorizes none of them.

## Verification actions and cleanup

I did not rerun the recorded passing unit, mutation, typecheck, or security suites. I ran only read-only Git checks and the targeted in-memory watcher restart probe described above. An initial Git inspection entered an interactive pager; that owned terminal was terminated, and the successful comparisons used `git --no-pager`. Other inspection commands completed with exit 0.

The watcher probe called `stop()` in `finally`. No live provider, browser, Android runner, gateway service, production DB, commit, merge, push, or deployment was used. The only authored file is this verification report. The implementation owner's later cleanup receipt is recorded in DoneClaim; this audit did not independently inspect that owner's process tree.
