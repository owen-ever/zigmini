# Bug 442 evidence (work 0326cf10)

A work session's own engine notice (`ui.notify`) showed as a "Notice:" line in main's chat. The fix keeps it in the work's
record. Before-fix runs used a detached tree at origin/dev `6f2a83e2` with only the new test files copied in; after-fix
runs used branch `fix/bug442-work-notice-0326cf10`.

## Cause (confirmed by code flow and the before-fix runs)

1. A work session's `ui.notify` reaches the gateway as `extension_ui_request` / `method: "notify"`.
2. `src/work.ts` onEvent kept only a scheduled OMO check's notify in the work's record. Any other work's notify went on to
   `onUiEvent` -> `src/hub.ts` `handleScopedUiRequest`, which emitted `notice` to `owner.conv` (main).
3. Web and Android draw every `notice` of a conversation as a system line.

## Fix

`src/work.ts` `workNativeNotice()` turns every work-session notify into one record of that work (`work_updates`
observation, `sourceKey` `native-notice:<request id>`, `details` `{ origin: "native_notice", level }`), and onEvent stops
there. A scheduled OMO check's error stays a watch alert. Main reads the record with `zgw_work_get` and
`include_observations: true` (tool description updated in `host/omo-bridge/task-control.ts`). The engine is not patched.

## Results

| Check | Before fix | After fix | File |
| --- | --- | --- | --- |
| Unit (`work.test.ts` bug 442 cases, `work-notice.test.ts` guards) | 0 pass, 9 fail | 9 pass, 0 fail | `unit-before.log`, `unit-after.log` |
| Contract, real gateway and engine (`test/contract/work-notice.contract.test.ts`) | fail: main's chat got `notice` with the work's text (`conv: "main"`, seq 27) | pass, 7 checks | `contract-before.log`, `contract-after.log` |
| Web QA driver (`qa-driver.ts`) | work notice in main chat 1, work record empty | work notice in main chat 0, work record `observation` | `qa-before.log`, `qa-after.log` |
| Mutation (`test/mutation/work-notice.test.ts`) | - | seed 107621942, 9/9 killed, 0 survivors | `mutation.log`, `../mutation/2026-11-25T160548.087Z-work-notice-seed107621942.json` |

The contract test drives a test-only extension (`test/fixtures/notice-probe.ts`) that calls `ctx.ui.notify` from a tool
that the work session's scripted model calls (`test/fixtures/work-notice-model.ts`). This is the same RPC frame the engine
terminal sends for a background command's age.

## Web captures (Aside CLI `aside repl`, own background tab, closed after each run)

Screenshots stay local (`.omo/**/*.png` is not committed).

- `web-before-desktop.png`, `web-before-mobile.png`: "Notice: WORK-SESSION-ENGINE-NOTICE" right after the work's
  `zgw_notice_probe` permission card.
- `web-after-desktop.png`, `web-after-mobile.png`: the same place; the work's report card follows the probe card with no
  notice line. The work's "OmO Native: model profile ..." notice (a work-session notice in this test setup) is gone too.
- `web-after-bottom-desktop.png`, `web-after-bottom-mobile.png`: main's own notice ("Notice: MAIN-SESSION-ENGINE-NOTICE")
  and the gateway's `/version` notice still show.

## Android

No Android change: the app draws only the `notice` events the gateway sends (`android/core/.../Chat.kt:210`), and the
gateway no longer sends a work session's notify to main. `./android/build.sh test` was not needed (no Android file changed).
