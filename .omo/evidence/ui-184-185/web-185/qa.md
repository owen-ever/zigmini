# Bug 185: web QA

Baseline: `55fd077a29e5084f84123f5c6cd498918d93a984`.
Product change: only the `.messages` right margin in `web/style.css`.
Data: synthetic long history in the real isolated gateway and shipped web client.
The later live input uses the local synthetic provider, never a real model service.

## Results

| Scenario | Result | Evidence |
| --- | --- | --- |
| Original 390x844 overlap | Reproduced; message right 390px, nav left 336px | `before-390.png`, `reproduction.md` |
| Compaction notices, 390/320/1440, light and dark preference | PASS; six captured frames inspected directly | `notice-{390,320,1440}-{light,dark}.png` |
| Last ordinary reply, same six conditions | PASS; no overlaps or horizontal overflow | `message-{390,320,1440}-{light,dark}.png`, `browser-report.json` |
| Previous / next user message | PASS; scroll position 4208 then 4333 | `browser-report.json` |
| Live unread message while scrolled away | PASS; unread marker appears after actual socket input | `browser-report.json`, `test/fixtures/scroll-nav-browser.mjs` |
| Double-click to bottom | PASS; at bottom and unread marker cleared | `browser-report.json` |
| Keyboard focus | PASS; previous button receives focus | `browser-report.json` |
| Original CSS restored in browser | Boundary check rejects it | `browser-report.json` |
| Focused regression and typecheck | 8 passed, 0 failed; typecheck exit 0 | Parent command output; original failure in `reproduction.md` |
| Source mutation | 24/24 killed, survivors 0, seed 48631686, exit 0 | `mutation/2026-10-23T101555.363Z-chat-overflow-web-seed48631686.json` |

The message viewport ends 10px before the navigation buttons at every checked width:
326/336 at 390, 256/266 at 320, and 1376/1386 at 1440.
Both OS color preferences were explicitly set and checked with `matchMedia`.
The app retains its existing dark colors in both conditions; no new theme was added.
The parent directly opened all twelve final captures.

## Verification and resource notes

- New unit cases: two. Both are source-mutation guards (100%, above the required 20%).
- Mutations change CSS declarations, including removal and zeroing of the new gutter. They are not randomized input values.
- `bun run test:mutation chat-overflow-web` used the shared mutation slot and a task-specific runner lock. The old common lock was not used.
- The final browser command used one shared test slot for both its server and Chrome. It exited 0 and printed `SCROLL_QA_BROWSER_CLEANED` after browser and fixture cleanup.
- Aside official REPL could open the page but did not expose viewport configuration. BrowserSkill supported viewport configuration but not color-scheme emulation. Both task sessions were closed. The final matrix used owned headless Chrome with a fresh profile and fake microphone/camera devices.
- The first manually launched Chrome lost its CDP session between evaluation cells. No matching process remained. Its profile was removed before the single-process QA runner replaced that approach.
- The interrupted standalone gateway left temporary folders but no processes. The existing `owned-processes.py` returned empty remaining/stopped lists for both exact fixture roots. Both folders were then removed. No other test folder was removed.
- First fixture-start, browser event-wait, socket-path and slot-wait failures remain in `first-start-failure.md` and `first-browser-failure.md`. Product CSS did not change to accommodate these harness corrections.
- Full repository gates, security inspection and the single independent reviewer remain separate requirements.
