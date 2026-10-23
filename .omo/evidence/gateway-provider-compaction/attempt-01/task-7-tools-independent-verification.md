needs-fix

# Task7 tools independent verification (runtime and utility lanes)

Scope: this report judges only the two task7 tool lanes against their assigned criteria. It is NOT the final task7 approval and NOT a final gate approval. Parent-owned real provider calls, web UI and Android checks stay open. I wrote only this report. I made no fix, commit, live call, or delegation.

Inputs read: the full plan (task 7, S1-S3, verification), both DoneClaims, the utility source and unit guards, the mutation runner, the candidate-binding code, the offline/mutation/security receipts, and `git diff --check` for the lane commits. I did not re-run whole suites. Each lane keeps its own recorded same-input results.

## Verdicts

| Lane | Verdict |
| --- | --- |
| Runtime (`~/Developer/zigmini-gateway-compaction-784504a7-runtime`, branch `test/compaction-runtime`) | **needs-fix (FAIL)** |
| Utility (`~/Developer/zigmini-gateway-compaction-784504a7-live`, commit 28fbcec) | **confirmed for the offline/structural scope; needs-fix is NOT raised, but it carries the open gaps listed below. It is not live-semantic proof.** |

## Runtime lane: FAIL

The lane's own DoneClaim declares itself "INCOMPLETE blocker handoff". I agree with that and did not find evidence that overturns it.

1. No verified atomic commit exists. HEAD is still 0ed126c. Seven tracked files are modified and the runtime evidence is untracked. There is no CHANGELOG-bound commit with the required author, and no security scan ran (staged, tracked, history, package). Missing evidence is FAIL.
2. Requested contract command failed: 12 passed, 6 failed, exit 1. Unchanged continuity and ownership contracts reported compaction admission failure.
3. Requested runtime command failed: 2 passed, 6 failed, exit 1, 502 s.
4. Required criteria with no passing evidence: production overflow route (timed out waiting for hard_limit_trigger); manual success through the gateway (timed out waiting for compaction_end); concurrent input during refusal/timeout/partial/empty; pending input exactly once through failure/restart; goal/todo/running-child continuity with explicit recovery; stale revision, SDK stand-down and GPT native replay in an actual-runtime scenario; whole/split/update/repeat/UTF-8 outbound matrix; speculative and idle handoff; prior .5 rules / snapshot:false / no history injection (assertions added, not finally verified).
5. Partial passes (threshold-1 799999, threshold+1 800001, structured refusal via the actual adapter, resident invalidation on success only, 1000000 window / 128000 output geometry) were observed on an intermediate source and on a prepared candidate. The DoneClaim itself does not promote them to final lane passes, and I agree. Later fixture edits invalidate the binding to the checked source.
6. Typecheck: the actual `tsc --noEmit` passed twice on intermediate source. No clean final-source group exists. LSP is unavailable (TypeScript 7 has no tsserver.js). So typecheck is not bound to the final source.
7. Mutation: seeds 3216185209 and 16127995 killed 8/8 each, survivors 0, and combined guards were 118/128 including ten new runtime scenarios. These are reused existing guards on a source that has since changed. The DoneClaim does not claim a new executable-mutant bundle for the runtime additions. That is not enough for the 20% rule on new guards.
8. Candidate identity: the executed tree was 4bdfdbd5... but task6 attested bda5d536.... The difference is exactly two paths: rpc-mode.js (13512 -> 13997 bytes) and the new .omo-engine-prepared stamp (7 bytes). The cause is the upstream launcher's first-launch preparation, not a compaction defect. The lane did not edit the candidate. The utility lane and the parent's attempt-07-preparation proof use the prepared tree as the bound baseline. The runtime lane's own receipts were written against the unprepared baseline, so they should be re-bound by the parent.
9. `git --no-pager diff --check` on the runtime working tree printed nothing (no whitespace error). There is no commit to check.
10. The uncommitted tree contains no home-path leak (tracked and untracked files scanned for the home folder and for `/Users/<name>`: 0 hits).

Runtime exact gaps for the parent: diagnose the compaction admission failure in the unchanged contract tests, the missing hard_limit_trigger and compaction_end events, and the failing failed-notice and active-goal scenarios; then re-bind the lane to the prepared candidate; then run the security scan and create the verified commit. These are test or fixture defects the lane did not resolve. I did not establish whether any is a product defect.

## Utility lane: findings

Verified from code and receipts:

- Commit 28fbcec: author owen-ever <215776236+owen-ever@users.noreply.github.com>; CHANGELOG Unreleased entry present in the same commit; `git diff --check 0ed126c..28fbcec` empty; working tree clean (0 changes); 21 files, additions only. No home path in any tracked or untracked file (0 hits).
- Limits enforced by code, before dispatch: `parseLiveArgs` requires every flag exactly once, rejects zero/negative/fractional/NaN/over-limit (6 / 6 / 360000 / 120000) and a missing `ZGW_OMO_BIN`, before any candidate, credential or SDK work. `LiveBudget.dispatch/query/input/check` throw before the counter advances. `modelRuntime.stream/streamSimple` are wrapped so `budget.dispatch` runs before the original call. Claude `query` calls `budget.query` before the SDK query starts. The GPT fetch observer counts each `/responses` and `/compact` start, including retries. The summary input estimate is checked in `observer.payload` during the compact phase, in the loopback proxy (Claude) and the fetch wrapper (GPT), before forwarding. Both runtime and SDK limits are therefore enforced as separate counters.
- Close on all exits: `runLiveSequence` closes the driver in `finally`. The driver close aborts the observer, disposes the RPC handler, removes listeners, resets the auth lane override, and stops the proxy/restores fetch. The worker clears timers and writes a result in `finally`. The parent kills the process group, reaps the tree and removes the temp root in `finally`.
- Real APIs, no credential copying: the real CLI factory (`createCliRuntimeFactory`), `createAgentSessionRuntime`, the RPC connection handler, `ModelRuntime` and `AuthStorage.create(sharedAuthPath)` are used. Settings, models, sessions and HOME are isolated temp files. The auth lane override reuses the runtime's own store. The proxy forwards headers in memory only.
- Actual assistant history: `prompt()` returns the last assistant message from `runtime.session.messages` and requires `stopReason === "stop"`.
- First-answer-only recall: `assertFirstAnswer` does exact JSON `deepStrictEqual` against the four facts (extra key or string schemaRevision fails). It runs once, right after compaction, and the sequence ends there. The follow-up prompt names the fields but contains no expected value. The ORIGINAL turn is the only one with the values, and the public tail has none; `prepare` requires the facts in `messagesToSummarize` and absent from the retained tail.
- Candidate binding: `bindCandidate` checks the layout, the manifest hash 0d5edba1..., revision 6, all manifest file hashes, the prepared tree 4bdfdbd5... and the prepared launcher graph 5f968bc0.... It records the as-built hashes. It does not accept an arbitrary modified tree.
- Mutation: three recorded seeds (14751352, 3914539988, 504829902) each show 8 mutants, 8 killed, 0 survivors, 0 timeouts, and the mutants are real code edits (for example the `&&` flipped to `||` in the input check, the wall check replaced by `void 0`). Control passes. Guards fail on the mutated code ("Missing expected exception"). New tests: 12 unit + 1 mutation; ten reusable guards give 76.9%, above 20%.
- Offline receipts: `semanticLiveEvidence: false` in the normal, dispatch-limit and query-limit receipts; limit runs show one provider start and native disposal. The DoneClaim says plainly that no real provider request was made and that synthetic answers are not semantic live proof. I found no claim to the contrary.
- Security: fixed scanner over the 21-file shipping set, 0 findings, 0 skipped; `private-strings.test.ts` 19 passed (recorded).
- Typecheck: recorded exit 0 on the committed source (LSP unavailable, same TypeScript 7 limit).

Utility gaps and risks (none blocks the offline-scope verdict; all go to the parent):

1. Mutation covers only the four `compaction-live.ts` budget lines. The native wrapper, the observer (proxy and fetch counters), the input check placement and the first-answer logic are not mutated. They are covered by the offline runs only, whose provider boundary is synthetic.
2. `verify()` sets `firstAnswerExact = true` unconditionally. It is reached only after `assertFirstAnswer` passes, so it is correct today, but it is a receipt flag and not an independent check.
3. If `createAgentSessionRuntime` throws before the handler exists, the runtime is not disposed by the driver. The parent's process-tree reap and temp removal still run. Low risk, not proven by a test.
4. Claude SDK-internal HTTP can exceed the SDK query count and is reported, not bounded (the DoneClaim says so). `AuthStorage` may refresh tokens in the shared store through its own API. Neither is a copy, but the parent should know before the live run.
5. The order of the real fields `responseModel`, `observedModel` and `replacementInput` for the native GPT path and the Claude proxy path has never run against a real provider. These paths are unproven until the parent's approved live calls.
6. The offline model-selection regex (`claude-sonnet-*`, `gpt-*-luna`) falls back to the first available model. A different model than expected could run live; the receipt records the requested and observed models, so it is visible, not silent.

## Scope gaps to the parent (open)

- Actual live calls for both providers (utility commands are in the utility DoneClaim; each may run once).
- Runtime lane: everything listed under "Runtime exact gaps"; plus a new bound baseline on the prepared candidate.
- Web UI and Android screen QA (plan QA 1-6) are not done by either lane.
- Whole task7 is NOT done and task8 must not start.
- Cleanup for this verification: no process, watcher, SDK or temp root was started by me.
