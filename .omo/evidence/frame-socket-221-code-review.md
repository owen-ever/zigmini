# Code review: bug 221 FrameSocket (staged change set)

Worktree: `~/Developer/zigmini-hotfix-b7a3c601`, branch `fix/schema10-hotfix-b7a3c601`, reviewed `git diff --cached`.
Reviewer: omo-native-code-reviewer (st_01a18613). Read-only, except for one throwaway scratch check in `/tmp`, which has been deleted.
No ulw-loop plan was active (`agentToolkit.status().currentAttemptDir` is undefined), so this report uses the fallback path.

- codeQualityStatus: WATCH
- recommendation: APPROVE (no CRITICAL or HIGH findings)

## Skill-perspective check

The `remove-ai-slops` and `programming` skills are not available in this session; the only listed skill is `bun-1-4`. I applied their criteria as given in the task prompt.
- Tests: no deletion-only, tautological, or constant-mirroring tests. The guards check behaviour against real sockets: a scripted raw TCP server and a real `Bun.serve` WebSocket server.
- Production code: no needless abstraction. `handshakeHead`, `parseFrame`, and `encodeFrame` are exported only so they can be tested, and that is reasonable. The `as unknown as OmoSocket` cast at `src/omo/client.ts:176` wraps an existing escape hatch (`as unknown as string[]`) and adds no new risk.
- No violation of either perspective beyond the test gap in M3.

## CRITICAL
None.

## HIGH
None.

## MEDIUM

**M1. An exception thrown by a handler now drops the engine connection.** (`src/omo/frame-socket.ts:126`, `:205`, `:230`/`:272`)
- `onopen` and `onmessage` run synchronously inside Bun's socket `data` callback.
- I checked with a scratch `Bun.connect` (Bun 1.4.2): when the `data` handler throws, Bun calls the socket `error` handler (`error handler Error: boom`). In FrameSocket that becomes `fail(1006, err.message)`, which leads to OmoClient's `onclose`. All pending requests are rejected with `omo_disconnected` and the client reconnects.
- Any throw from `OmoClient.handleLine`, then `handlers.onEvent`, then `generations.ts:321`, will do this. Any frames still unparsed in the same `merged` buffer are also lost.
- `receive()` updates `this.input` only after the loop (`:232-234`). So if a dispatch throws and the socket somehow stayed open, frames that were already delivered would be parsed and delivered again.
- I have not checked whether such throws happen in practice. This is a regression risk, not an observed failure. Bun's built-in WebSocket reports listener exceptions without closing the socket.
- Minimal fix: in `handle()`, call `onmessage` inside try/catch and report the error with `queueMicrotask(() => { throw error; })` (or `reportError`), then keep parsing. Do the same for `onopen` at `:205`.

**M2. The staged mutation evidence is stale and mostly shows survivors.** (`.omo/evidence/schema10-hotfix-b7a3c601/mutation-frame-socket/*.json`)
- All 7 files were written between 13:58:59 and 14:04:08. `src/omo/frame-socket.ts` and `test/unit/frame-socket.guards.ts` were last changed at 14:09:23.
- Six of the seven runs have survivors: seed 285069526 has 6, 1526810437 has 5, 1822547261 has 3, 1398482864 has 2, 391114315 has 2, and 1508658249 has 1.
- The only zero-survivor run, seed 532083797, mutated lines that are not in the current source, such as `if (end < 0) return;` and `const head = this.handshake.slice(0, end);`.
- So none of the staged evidence shows that the final guards kill mutants in the final code. Committing it suggests a mutation check that has not happened.
- Fix: unstage these files. Run `bun run test:mutation` once on the final tree, as AGENTS.md requires before a dev merge, and commit only that result.

**M3. Backpressure and lifecycle paths have no tests and are outside the mutation regions.** (`test/unit/frame-socket.guards.ts:377-383`; `src/omo/frame-socket.ts:135-180`, `:281-295`)
- Not covered: `write`/`flush` partial writes and drain, `close()` during CONNECTING, connection refused (no listener), the 1 s close timer, and exactly-once `onclose`.
- Large sends to the bridge (multi-MB prompts) are the realistic way to hit partial writes. On reading, the code looks correct: FIFO queue, `subarray` remainder, `flush` on drain. But nothing guards it.
- Fix: add one guard with a slow-reading `Bun.listen` server and a payload of several MB, sent while the server does not read. Assert that the bytes arrive intact and in order. Add one guard that calls `close()` before open and asserts a single `onclose` with code 1006. Extend `MUTATION_REGIONS` to cover `write` and `flush`.

## LOW

- **L1. The wrong close code goes on the wire after a protocol error under OmoClient.** OmoClient sets `onerror = () => ws.close()` (`client.ts:226`). `protocolError` calls `onerror` first (`frame-socket.ts:276`). That `close()` sends 1000 and sets `readyState = 2`, so the 1002/1009 close at `:277` is skipped. The bridge then sees a normal 1000 close for a protocol error, which misleads diagnosis of exactly this bug class. The local `onclose` still reports the correct code. Fix: send the close frame (or set `readyState = 2` and send) before calling `onerror`.
- **L2. The reason for a connect failure is lost.** In `fail()`, `onerror` triggers OmoClient's `ws.close()` while the socket is CONNECTING. That calls `finish(1006, "", false)` (`:143`) before `fail`'s own `finish(1006, message)`, so the status detail is empty. This is cosmetic.
- **L3. `onclose` fires synchronously from `close()` during CONNECTING** (`:142-144`). The built-in WebSocket fires it asynchronously. OmoClient tolerates this: `stop()` sets `stopped` before `close()`, `onclose` checks `this.ws !== ws`, and retry goes through `setTimeout`. No defect today. It is worth a comment.
- **L4. RFC strictness gaps.**
  - Invalid UTF-8 is replaced instead of failing with 1007 (`:103`, `:246`, `:272`).
  - A close payload of length 1 and reserved or invalid close codes are not treated as 1002 (`:245`).
  - The handshake does not check the `Upgrade: websocket` and `Connection: Upgrade` response headers (`:194-203`).
  - The bridge is trusted local code, so the effect is minimal.
- **L5. Headers are not checked for CR/LF** (`:123`). The values come from the bridge token and the connection id, which are local configuration, but a CR/LF in them would inject request headers. Fix: in the constructor, throw if `/[\r\n]/` matches any name or value.
- **L6. Performance.**
  - `encodeFrame` masks with a per-byte `forEach` closure (`:34`); a plain `for` loop is cheaper for sends of several MB.
  - Receiving is linear, not quadratic: `inputNeeded` holds off merging until the whole frame is buffered. But one unfragmented 64 MB message is copied about four times (chunk copy `:209`, merge `:212`, `payload.slice()` `:261`, `whole` `:263`) before decoding.
  - Fix: for `fin && opcode !== 0` with no fragments pending, decode `payload` directly.
- **L7. Close details.** `finish()` drops any output still queued after `flush()` before `socket.end()` (`:292-293`), so under backpressure the close frame may never be sent. Separately, a `close()` reason longer than 123 bytes would produce an invalid control frame (`:152`); OmoClient passes none.

## Verified correct
- Handshake: random 16-byte key; accept is SHA-1 of key plus GUID (RFC example test); requires `HTTP/1.1 101 `; header lookup is case-insensitive; 16 KiB head limit; bytes after the head round-trip losslessly through latin1 and are parsed after `onopen`; IPv6 brackets are handled for both connect and `Host`.
- Framing: every client frame is masked with a fresh mask; 7-bit, 16-bit, and 64-bit lengths are encoded and parsed; RSV bits, masked server frames, unknown opcodes, and fragmented or oversized control frames are rejected; the size limit is checked from the header before buffering; fragment totals are limited; stray and interrupted continuations give 1002; pings are answered with masked pongs; a server close is echoed (1005 is echoed as 1000); the close handshake uses a 1 s timer that `finish` clears.
- Lifecycle: `finish()` makes `onclose` fire exactly once; `readyState` values are 0, 1, 2, 3, so OmoClient's `WebSocket.OPEN` check still works; `send()` before open throws (OmoClient checks first); writes after close are dropped; `close()` and `send()` from inside handlers are safe (CLOSING suppresses later messages, matching WHATWG); OmoClient's reconnect path is unchanged.
- Tests: no fixed sleeps. `setTimeout(pump, 0)` only paces chunks, and every wait is a bounded `within()` on an event or byte count.

## Blockers
None at CRITICAL or HIGH. Before merging to dev, M2 should be fixed: replace the stale mutation evidence with a run on the final code.
