# Bug 298 follow-up: Chrome's same-press keyup (work 9bce158b)

## Finding (confirmed by two operator records on Chrome 154, macOS Korean input)

- Records: sessions `ga2zn5` and `mmq5zy` of the temporary check-page recorder on the isolated gateway (port 18798). A copy of `ga2zn5` is in the main checkout evidence `execution-2db2011d/bug298-operator-chrome-ga2zn5.json` (untracked).
- Order of the one native Enter press that commits the composition: `keydown Enter keyCode 229 isComposing true` (t) -> `input` -> `compositionend` -> `keyup Enter 13` (t) -> `keydown Enter 13` (t). All three key events carry the same `timeStamp` t (5987.0 in `mmq5zy`). The real keyup comes about 120 ms later.
- Before this fix, the derived keyup lowered the guard (`web/slash.js` keyup, non-letter key), so the second keydown picked the highlighted command (`web/app.js` slashMenuKey -> pickSlashCommand). Both records show the pick on the first press.
- The earlier tests missed it: B02 put the keyup after the second keydown, B03 had no second keydown.

## Fix

- `web/slash.js` `slashComposition`: `composingKey(ev)` remembers an Enter/Tab keydown seen inside the composition (key and timeStamp). A keyup or keydown with the same key and timeStamp belongs to that press: the keyup does not lower the guard and the keydown is consumed.
- `web/app.js`: the composing early return calls `slashIme.composingKey(ev)`; the keyup listener passes `ev.timeStamp`.
- No timer. A later native press always has a later timeStamp.

## Tests

- New guard case B07 (recorded Chrome order, Enter and Tab, plus a plain message that still sends once). It failed before the fix with the operator's symptom (pick on the first press, menu closed) and passes after.
- B04 adds the keyCode 229 / isComposing false keydown after compositionend (no send, no pick), which kills the surviving logical-flip mutant of the early-return line.
- New pure test for `composingKey` press matching.
- `bun test test/unit/slash-ime.test.ts test/unit/attachment-compose`: 71 pass, 0 fail.

## Mutation (heavy mutation slot, fresh seeds)

| Run | Seed | Result | Note |
|---|---|---|---|
| 1 | 809144389 | 11/12 | survivor: `press = null;` in `release()` (statement-drop); the statement was removed (unobservable for real input) |
| 2 | 1362190072 | 11/12 | survivor: early-return `||` -> `&&`; B04 case added |
| 3 | 1994511947 | 12/12 | `mutation.raw.txt` |
| reseed | 1362190072 | 12/12 | `mutation-reseed-1362190072.raw.txt` (same seed as run 2, after the B04 case) |
| reseed | 809144389 | 12/12 | `mutation-reseed-809144389.raw.txt` (candidate list changed with the code, so not the same mutants as run 1) |

Result JSON files: `.omo/evidence/mutation/2026-11-19T13*-slash-ime-seed*.json`.

## Page check

- The isolated gateway served the fixed web (this diff applied to a copy of the integration tree's web) with the check-page recorder. An Aside tab replayed the recorded Chrome order on the real page: press 1 was consumed (no pick), menu open, banner "Enter #1: 조합만 끝남 / 메뉴 열림 → 정상"; press 2 picked `/옵션` from the menu, banner "Enter #2: /옵션 선택됨 (메뉴에서) → 통과". This is a replay, not live OS input; the operator's live check is separate.

## Not covered

- Safari: no record.
- The host-file picker (`web/attachments.js` `key`) lowers its own composition flag on a non-letter keyup in the same way; not changed here (bug 293 area), reported to main.
