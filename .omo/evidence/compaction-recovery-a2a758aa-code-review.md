# Code review: fix/compaction-recovery-a2a758aa (origin/dev...549084d4)

Reviewer: omo-native-code-reviewer (st_01a187a8), one read-only pass.
Report path fallback: no ulw-loop plan (agentToolkit.status() gave no currentAttemptDir).

- codeQualityStatus: WATCH
- recommendation: APPROVE (no CRITICAL/HIGH; fix the MEDIUM doc items before dev merge)
- Skill-perspective check: the `remove-ai-slops` and `programming` skills are not installed in this session (only `bun-1-4`). I applied their criteria from the task prompt instead. Tests use real-bridge contracts and behaviour guards with mutation regions. I found no tautological, deletion-only, or constant-mirroring tests, no fixed sleeps (the new tests use only `waitForEvent`/`t.wait`), and no untyped escape hatches beyond boundary casts. No skill violation beyond nit 8.

## Verified claims
- A: `prompt()` closes only an engine-refused input (`main.input.handled` with reason `prompt_rejected`). The match is exact: `OmoCommandError`, command `prompt`, code `REQUIRED_COMPACTION_REFUSAL`, not a native command, and not consumed (src/hub.ts:1848). Unknown delivery stays open.
- B: manual rotation proceeds when only residue holds it (`residualTurn`, src/hub.ts:1359). The residue identity is re-checked after the async close (src/hub.ts:1309). `finishRetirement` interrupts the leftover turn and clears the wake. Automatic rotations still filter on `main_turn` holds, so `completeTurn("interrupted")` only fires on the residue or fresh-session paths.
- B2: `compactionFailuresInRow` counts distinct requestIds after the last `session.rotated` and stops at `completed`. The `session.compaction` failed event is emitted before the check, `compactionSeen` dedupes repeated terminals, and the rotation resets the count. The old session is detached synchronously, so late events are unrouted and no second fresh session follows.
- D: the private-key block is removed before flattening. Spans from `runtimeOccurrences` (start/end present for runtime scans, src/security-check.ts:134-140) are redacted before the cut. Models come from the cache, so no engine call sits on the log path. `scripts/secret-scan.*.json` ship in package `files`.
- Admission: the release closure works even if retirement already released it (Set delete guard). A guard covers the "old ack must not release new admission" case.
- Manifest: all 8 files the recovery patch touches are in the manifest (67 paths). The manifest is `revision: 3` with candidate `5.1.48-zgw.3`. No zgw.3 is installed under `~/.zigmini/omo`, so revising zgw.3 before release breaks no immutable artifact.
- Privacy: the only home-path pattern in the diff is the synthetic `/Users/${canary}` test input (compaction-failure-log guards). No real user name.
- English and Korean operator docs say the same thing.
- Targeted run: `bun test` on compaction-deadlock, compaction-failure-log, model-control and engine-5148-recovery gave 56 pass, 0 fail.

## CRITICAL
None.

## HIGH
None. No blockers.

## MEDIUM (should-fix)
1. host/omo-check/patches/README.md:7. The recorded manifest SHA-256 is stale. The README says `ff6e2547…2387`, which is the manifest at c5e3e920. 79bb09b7 (bugs 226/227) changed 4 `patchedSha256` values, and the manifest at HEAD hashes to `07e4348410f0e089a958a17baf61b0d9b3f4bad19bf5bc99bc77734fa5f4d0d9` (checked with `git show 549084d4:<manifest> | shasum -a 256`). Fix: update line 7.
2. docs/patch-notes-next.md:111 and :146. The detail status for bugs 223/224 still says "검토 지적 수정 중(dev 머지 보류)", but the table rows 84-85 say "수정 완료·배포 대기(dev 머지)", and 549084d4 integrated the review fixes. Fix: align both detail lines with the table.
3. src/hub.ts:735 with docs/operator.md:135 and operator.ko.md (same paragraph). `knownModels` is filled only when `models()` runs, which happens when a client asks for the model list. After a gateway restart, a compaction failure before any client fetches the list logs `provider/model: "unknown"`. The docs say `unknown` means "a provider/model the engine did not list". That reduces the bug-223 diagnostic exactly when it matters. Fix: either document "or the list was not fetched since start", or seed the cache from the session's `get_state`/open result with no extra engine call.

## LOW (nits)
4. src/hub.ts:1848. The refused path does not check `rt.sessionId === sessionId`. After `openFreshSession` retires the session, a late refusal from the old session emits a second `main.input.handled` for an input `completeTurn("interrupted")` already closed. It also shows the "compaction-required ... press 새 세션" error after the rotation already happened. Fix: hoist `sessionId` and require it to still match before the refusal handling and the error.
5. src/hub.ts:1801-1803. Holding admission through the prompt RPC deliberately blocks manual rotation until the RPC settles (guard "manual rotation waits for user prompt admission until its RPC settles"). This is correct for the review race. But if an engine ever holds a `prompt` RPC open while compaction runs, "새 세션" returns `turn_running` again (deadlock B in another shape). No test covers a never-settling prompt RPC. Watch item; confirm the zgw.3 prompt RPC always settles before blocking compaction work.
6. src/hub.ts:1434 (and `compactionSeen`). Failures without a string `requestId` never count, so B2 never fires on an engine that omits it. That is acceptable with zgw.3, but worth a comment.
7. src/hub.ts:1379-1382. `openFreshSession` returns silently when `omoStatus !== "ready"`, `maintenanceId` is set, or `rt.rotating` is true. Nothing retries until the next failure. Consider a log line.
8. src/hub.ts:1416-1418. The lazy `import("./security-check.ts")` and its comment "only a failure needs them" are misleading, because src/main.ts:7 already imports the module statically. A plain import is simpler.
9. src/hub.ts sanitizeProviderError. The truncated output is 513 characters (512 plus "…"), but the docs say "at most 512 characters". Cosmetic.
10. host/omo-bridge/model-control.ts:33-42. The top-level `provider/modelId` now mirror the *current* model, not the requested one. During a held switch they report the old model, and when there is no current model they are omitted. Hub ignores the return value (src/hub.ts:760) and the contract test was updated, so nothing breaks. Note the semantic change for other callers.

## Not independently verified
- The patched file hashes against a real pristine 5.1.48 install (would need a build). The real-engine contract evidence under `.omo/evidence/` was not re-run.
- Full `test:all`, contract, and mutation suites were not run (out of scope for this pass).
