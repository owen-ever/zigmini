# Improvement 822 on the real web page (isolated gateway, real bridge and engine, scripted model)

2026-12-26 02:46 to 02:48 KST. Browser: `aside repl`, a tab of its own for each step, closed afterwards. Gateway:
`.omo/evidence/b8b9b24d/812/guard-card-web-qa.ts . <stop-file> ko 15000`, so every other dialog ends after 15 seconds. The page
is in Korean. The check could not finish here (`baseline_mismatch`: the invented baseline is not the one of the installed gateway),
so the cards say "check failed". The contract tests cover the card with findings.

| Step | Seen on the page |
|---|---|
| main commits a file | the commit is refused, a card opens, main is idle after 0.6 seconds |
| 20 seconds later (the limit is 15) | the card still waits: "기한 없음 · 답변 대기", both choices and "답변하고 이어가기" |
| "새 세션" | main's session file changes at once; the open card doesn't hold it. The same card is in the chat and in the inbox |
| "이번만 그대로 진행" in the inbox | the card says "답변이 전달됐습니다."; main's new session answers the message with the choice |
| main's new session runs the same commit | it runs without a second card; the repository's newest commit changes from `init` to `e2e` |
| main commits other content | refused again with a new card: the approval doesn't cover it |
| the file changes, main commits again | the older card closes: "파일이 바뀐 뒤 git을 다시 실행해서 닫았습니다. 바뀐 내용은 새 카드가 묻습니다." A new card waits, and the inbox has only that one |

The pictures were looked at and deleted, because they show the path of the temporary folder. The gateway's own restart after a session
change is in `contract-green.txt`.
