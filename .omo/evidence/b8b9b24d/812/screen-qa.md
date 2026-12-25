# Bug 812 on the real web page (isolated gateway, engine 0.0.1-beta, scripted model)

2026-12-26 00:07 to 00:12 KST. Browser: `aside repl`, one tab of its own, closed afterwards. Gateway: `guard-card-web-qa.ts` with a
card time of 3 minutes instead of 10. The page is in Korean. The check could not finish here (`baseline_mismatch`: the invented
baseline is not the one of the installed gateway), so the cards say "check failed". That card takes the same way as one with findings;
the contract tests cover the card with findings.

| Time | Step | Seen on the page |
|---|---|---|
| 00:08:30 | main commits a file | the commit is refused, a card opens, main's turn ends ("nothing is being worked on") |
| 00:08:40 | the inbox, after the turn | the card says "waiting for an answer", with both choices and "send the answer" (before the fix: only "check the current situation") |
| 00:08:47 | "Proceed this time" in the inbox | the card says that the answer was delivered; main gets the note |
| 00:08:57 | main runs the same commit again | it runs without a second card; the repository's newest commit changed from `init` to `e2e` |
| 00:09:12 | main commits other content | refused again, a new card opens; the approval doesn't cover it |
| 00:12:24 | nobody answered the second card | it is gone from the inbox. The chat card says: "제한 시간 안에 답이 없어 git 명령은 막힌 채 끝났습니다. 다시 실행하면 새 카드가 뜹니다." Main says nothing: it isn't told |

The pictures stay outside the repository, because they show the path of the temporary folder.
