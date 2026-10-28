# First complete browser run

- The six notice captures passed geometry checks at 390/320/1440 with light/dark OS preferences.
- Exit 1 occurred at the first previous-message assertion: `previous button must move to an earlier user message`.
- The test subscribed to any `scrollend`, including the pending resize/programmatic positioning event. That event did not prove completion of the requested button action.
- The test now waits for the render-frame boundary after resizing and accepts only a `scrollend` that reaches the requested direction or the actual bottom. It still times out after 5 seconds. No sleeps, product changes or weakened boundary checks were used.
- The browser printed `SCROLL_QA_BROWSER_CLEANED` on failure. Earlier captures and the first failing unit-test result remain preserved.

## Second attempt

- Previous and next navigation completed with the corrected event condition.
- The remote synthetic-input socket failed with `inbox_socket_error`. Joining a URL that already ended in `/` produced `//ws`.
- The fixture now constructs `/ws` with `new URL`. Product navigation and server code are unchanged. The browser cleanup receipt was printed again.

## Slot-wait interruption

- The next attempt reached its 240-second monitor limit while waiting for a test slot. It had not started the browser checks.
- A persistent fixture occupied one test slot and Android occupied the other global slot. A separate capture command requested another slot.
- The isolated fixture and browser now run as one UI QA command under one test slot. This changes scheduling, not slot limits or test assertions. The prior fixture receives SIGINT and completes its existing cleanup before the combined run starts.
