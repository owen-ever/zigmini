# Bug 809 on the real page, 2026-12-26 00:19 to 00:20 KST

An isolated gateway (temp home, own ports, fake model) with the engine `0.0.1-beta`, sha256 `47db5ff7…`. The limit for one turn
was 30 seconds instead of six hours. Browser: Aside CLI (`aside repl`), one tab of its own, closed at the end.

| Step | What the page shows | File |
|---|---|---|
| The limit has passed (a second session was stopped by it after 30,001 ms) | The card still has "Yes", "No" and "Send the answer". The work is "Waiting for input". | `1-card-after-limit.png` |
| "Yes", then "Send the answer" | "My answer: Yes", "The answer was delivered." The work is "Completed". | `2-card-answered.png` |

`run.txt` has the gateway's own view: the card was `pending` and `live` after the limit, then `delivered` with
`question_receipt`, and the limit never stopped the work. A first run at 00:17 gave the same result.
On the engine before the fix the same steps end with `engine_wait_closed` (`../809/gateway/red.txt`).

Run it: `bun run heavy test --clean-env -- bun .omo/evidence/f4429d19/screens/question-limit-qa.ts <folder for the results>`
