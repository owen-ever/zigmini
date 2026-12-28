# The notice with a real gateway, bridge and engine (work 3733c3bb, 2026-12-28)

`bun run heavy test --clean-env -- sh -c 'bun run typecheck && bun test ./test/unit/update-cleanup.test.ts && bun test ./test/contract/update-cleanup.contract.test.ts'`

An isolated home, the contract engine (OMO 5.1.188 with zigmini's changes) with its real memory tool, and a scripted model. No subscription, no network.

| Checked | How |
|---|---|
| One notice after main's first answer | an older database, a memory and two rule files with old sentences, one message of the owner |
| Nothing while an update is unfinished | `state.json` without a result: two answers, no notice; with the result the next answer brings it |
| Main tidies its memory | the memory file named in the notice is gone |
| The rule files stay | both files have the same text as before |
| None after a restart | two more answers after a restart, still one notice |
| Nothing outdated | the gateway logs `nothing_found`, and the model gets no notice |
| An interrupted notice comes once more | the model refuses the first one; the second one runs while the gateway restarts, and none follows |
| A new installation gets none | the gateway logs `new_install` at its first start |
| Skipped versions come in one notice | an older database that knows neither item: one notice names both, `work-watch` and `goal-monitor` |
| A later version brings only its new item | the database knows `work-watch` only: one notice with `goal-monitor` |

A rolled-back update runs the old version, which has no items; only the unfinished state is checked here.

Two earlier runs failed in the second case. The reason was the scripted model: after a refused notice the engine joins it with the owner's next message, and the
model answered the notice again instead of the owner. The gateway's code was not changed for it.

```
(pass) work 3733c3bb guard: a-new-installation-records-every-item-at-its-first-start-and-gets-no-notice [21.28ms]
(pass) work 3733c3bb guard: a-start-of-a-used-installation-records-nothing-and-keeps-what-is-recorded [15.87ms]
(pass) work 3733c3bb guard: nothing-outdated-ends-the-items-without-waking-main [16.86ms]
(pass) work 3733c3bb guard: main-gets-one-message-with-the-items-the-sentences-and-where-they-are [17.49ms]
(pass) work 3733c3bb guard: only-the-items-that-are-found-go-out-and-the-others-are-done [15.35ms]
(pass) work 3733c3bb guard: the-notice-waits-for-an-answer-to-the-owner [16.44ms]
(pass) work 3733c3bb guard: an-update-that-may-still-be-rolled-back-sends-and-records-nothing [15.50ms]
(pass) work 3733c3bb guard: a-session-that-does-not-know-an-item-leaves-it-waiting [15.34ms]
(pass) work 3733c3bb guard: a-busy-main-gets-the-notice-after-its-next-turn [15.53ms]
(pass) work 3733c3bb guard: a-finished-notice-never-comes-again [15.72ms]
(pass) work 3733c3bb guard: the-end-of-the-notices-turn-counts-also-when-the-engine-answers-the-send-after-it [16.17ms]
(pass) work 3733c3bb guard: an-interrupted-notice-comes-once-more-after-the-next-answer-and-then-never [16.45ms]
(pass) work 3733c3bb guard: a-restart-in-the-middle-of-the-notice-brings-it-once-more-and-only-for-what-is-left [16.43ms]
(pass) work 3733c3bb guard: the-notice-is-finished-only-by-a-normal-answer-of-its-own-run [15.04ms]
(pass) work 3733c3bb guard: without-memories-only-the-rule-files-are-searched [15.99ms]
(pass) work 3733c3bb guard: many-or-long-sentences-are-cut-and-counted [16.22ms]
(pass) work 3733c3bb guard: a-file-that-cannot-be-read-is-logged-and-the-item-waits [14.48ms]
(pass) work 3733c3bb guard: the-work-watch-item-finds-the-replaced-habits-and-not-the-monitors-that-stay [0.32ms]
(pass) work 3733c3bb guard: the-goal-monitor-item-finds-a-monitor-that-is-kept-for-the-goal-or-the-cache [0.07ms]
(pass) work 3733c3bb guard: main-says-where-the-engine-keeps-its-memories [0.18ms]
(pass) work 3733c3bb guard: the-end-of-a-turn-says-whether-the-owner-got-an-answer [55.36ms]
(pass) work 3733c3bb guard: the-notice-is-a-hidden-message-that-starts-a-turn-of-main [15.60ms]
(pass) work 3733c3bb guard: a-busy-main-gets-no-notice [132.59ms]
(pass) work 3733c3bb guard: a-work-report-and-a-message-wait-while-the-turn-of-the-notice-starts [17.55ms]
(pass) work 3733c3bb guard: a-notice-the-engine-refuses-frees-the-line-again [16.35ms]
(pass) work 3733c3bb guard: the-look-asks-mains-open-session-and-an-old-one-gives-nothing [16.23ms]
 26 pass
 0 fail
Ran 26 tests across 1 file. [569.00ms]
(pass) after an update main gets one notice once it answered the owner, tidies its memory, and the rule files stay as they are [9888.29ms]
(pass) main stays asleep when nothing is outdated, and an interrupted notice comes once more, also over a gateway restart [8831.59ms]
(pass) an update over two versions brings one notice with both items, and a later version only its own item [7575.03ms]
 3 pass
 0 fail
 20 expect() calls
Ran 3 tests across 1 file. [26.34s]
```
