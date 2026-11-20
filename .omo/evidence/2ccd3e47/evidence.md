# Work 2ccd3e47 evidence: bugs 399, 401, 402

Base: origin/dev 367a1562. Lane A fix/git-guard-card-399-401-2ccd3e47 (424bdada bug 401, 2d9ae20a + ae2e7513 bug 399, 7dc51d84 e2e test). Lane B fix/merge-queue-origin-402-2ccd3e47 (ebf0b7ec bug 402).

## Failing before, passing after (unit and guard tests)

- Bug 401: tests of 424bdada run against src/work.ts, src/store.ts, host/omo-bridge/task-control.ts of 367a1562 (temporary detached worktree): 191 pass, 8 fail (the 8 new bug 401 tests). After the fix: work 118/118, decision-store 62/62, work-question-handoff 19/19.
- Bug 399: new tests on the pre-399 guard: 27 pass, 6 fail (node report), and the stale-denial follow-up: 33 pass, 2 fail before ae2e7513. After: git-guard unit + memory 44/44.
- Bug 402: tests of ebf0b7ec run against src/merge and src/cli/merge-check.ts of 367a1562: 33 pass, 5 fail (the bug 402 tests). After: 38/38.

## End to end (real gateway, bridge, engine, scripted model; heavy test slot)

test/contract/git-guard-work.contract.test.ts on lane A HEAD:
```
GIT_GUARD_WORK_E2E {"mainBetweenWorkDenialAndResult":{"mainCallSpannedWorkDenial":true,"guardDenial":false},"refused":{"scope":"work:997d4692-3905-4de9-b4f7-7d49da662d98","title":"Git security check: commit refused","committed":false},"proceed":{"cardStatus":"delivered","commit":"e2e"},"work":{"status":"completed","reports":["completed"]}}
GIT_GUARD_WORK_E2E cleanup=gateway,bridge,native,fake-model,temp-repo
(pass) real gateway: a work commit card is delivered after proceed, main gets no work denial, and the work completes [9455.95ms]
 1 pass
 0 fail
```
The same test with the old code (temporary detached worktrees, then moved to the Trash):
```
== r399
error: expect(received).toContain(expected)
Expected to contain: "ZGW_GIT_GUARD_WAITED seen clean"
Received: "{\"role\":\"assistant\",\"content\":[{\"type\":\"text\",\"text\":\"ZGW_GIT_GUARD_WAITED seen blocked\"}],\"api\":\"openai-completions\",\"provider\":\"fake\",\"model\":\"fake-1\",\"usage\":{\"input\":10,\"output\":5,\"cacheRead\":0,\"cacheWrite\":0,\"totalTokens\":15,\"cost\":{\"input\":0,\"output\":0,\"cacheRead\":0,\"cacheWrite\":0,\"total\":0},\"costUnknown\":true},\"stopReason\":\"s
(fail) real gateway: a work commit card is delivered after proceed, main gets no work denial, and the work completes [6886.79ms]
 0 pass
 1 fail
error: script "heavy" exited with code 1

== r401
error: expect(received).toMatchObject(expected)
- Expected  - 1
+ Received  + 2
(fail) real gateway: a work commit card is delivered after proceed, main gets no work denial, and the work completes [6936.52ms]
 0 pass
 1 fail
error: script "heavy" exited with code 1
```
- 399 reverted (guard files of 424bdada): main's eval call that spans the work's denial says "blocked": main took the work's denial (production cases 1 and 2).
- 401 reverted (src/work.ts of 367a1562): the answered work card ends in needs_review / receipt_unknown (production symptom).

## Mutation (lane runs, fresh seeds, heavy mutation slot)

- work-question-handoff: seed 442605723, 16/16 killed.
- git-guard: seed 247659423 10/10 (node), seed 1343425411 146/146 (node, all candidates), seed 622686188 10/10, seed 2074457634 147/147 (all candidates, after ae2e7513).
- merge-check: seed 1306583318, 32/32. merge-turn: seed 215476284, 40/40.
