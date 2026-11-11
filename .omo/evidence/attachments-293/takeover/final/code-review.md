# F2 final code review, attachments 293 (fifth review)

- Tree: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`
- Reviewed: HEAD `f6b1bd9a85306b5b59401146d0597083aebcc6bd` plus uncommitted changes, compared with `origin/dev` (`d80f8429`)
- recommendation: APPROVE
- verdict: confirmed
- blockers: none

## Fifth review: D7

**Verdict: correct and minimal, no blocker.**

- **Cause and fix:** the limit notice had no path that ended it. `web/attachments.js:193-198` now clears it in `forget()` when the count falls below `MAX_DOCUMENTS`. `forget()` is the only code that shrinks `draft.items`, so the × button and a removal during selection are both covered, and the following `notify()` redraws the note.
- **Minimal:** the production change is that one condition plus one constant, also used by the existing limit check at `:238`. `web/attachments.d.ts:79` only declares the already exported `refuseSend`, with no runtime effect.
- **No regression:** the IME guards in `key` and `composition` and the chip rendering are untouched by the diff. Only the limit notice is cleared, and the guard proves another notice survives a removal.
- **Evidence:** `r3-d7-01-red.log` shows 70 pass, 2 fail, with both new guards failing. `r3-d7-02-green.log` shows 72 pass, 0 fail, across the compose, slash and reference suites. `r3-d7-03-machine-mutants-all.log`, `r3-d7-04-mutation-runner.log` and `r3-d7-06-boundary.log` pass. The done claim records typecheck exit 0, and 64 mutants killed in the full enumeration.

**Ruling on the recorded follow-up: non-blocking, keep as a follow-up.** Removing only a reference does not pass through `forget()`, and `renderReferences` does not redraw the document note, so the notice stays until the next chip removal or Send. The same mismatch appears the other way: with 3 chips and 3 distinct referenced documents, removing a chip clears the notice while the total is still over the limit. Both are display-only. The notice does not block Send, the send path at `web/app.js:2062-2065` re-evaluates the real total on every attempt, and no plan criterion requires the note to track references. D7 did not make either case worse. Fixing it needs a combined count port in `web/app.js` and a browser check.

A smaller existing limit: the notice is compared as translated text, so changing language after it appears leaves it in place until the next send.

Everything below is carried from the fourth review, which covered D6, the mutation runtime and D5.

## originalIntent

Pick a file on the gateway Mac with `@` from the existing web or enrolled Android client, with no setup. The recipient agent then reads only that sealed copy, per file and per conversation, including HTML, MD, TXT and text, scanned or mixed PDFs.

## desiredOutcome

The agent receives the selected document's content page by page, correctly labelled, inside the plan's budgets and authority limits. The owner can revoke a sent file and is told what that cannot take back.

## userOutcomeReview

This delta removes repeated text on the OCR route and keeps the file and slash menus on screen on a phone-width layout. The mutation speed-up dropped no mutant. Earlier blockers B1, B2, B3 and R1 stay fixed, and nothing in this delta reopens them.

## (1) D6: FIXED at the cause

- **Cause:** the service joined the `document.text` result to the `document.ocr` result, and the helper's OCR result already held the native section plus Vision's reading of the same text.
- **Fix:** `service.ts:355` uses the OCR result alone. `DocumentRead.swift:140,198` writes only recognized lines that the native text lacks.
- **C3:** the plan requires OCR on every page and page-labelled native and OCR blocks, with no content dropped by a threshold heuristic. Both labels remain and every page is still recognized. The filter removes only whole lines equal to a native line, ignoring whitespace and case, so the dropped text is still present in the native section. Lines Vision splits or reads differently are kept, so a repeat can remain but content is not lost.
- **Real fixtures:** the new guards run the real helper and `AttachmentService.pdfDocument` on `all.pdf`. The text page's line and the mixed page's header each appear once, and the mixed and scanned pages keep their scan lines, including Korean.
- **Red then green:** `d6-red.log` shows 12 pass, 3 fail, with exactly the duplicate cases failing. `d6-green.log` shows 15 pass, 0 fail. `d6-documents-native.log` shows 47 pass and `d6-affected.log` 181 pass.
- **Changed expectation:** the dense-page test moved from 2 x 70,000 to 70,000 bytes. That is justified, because the old value assumed the duplication. 70,000 is still above the 48 KiB single-response limit, so truncation is still caught.
- **Binaries:** the recomputed reader source digest `4985f907...` and binary `39aff6bd...` match `manifest.json`. `strings` finds no test-only marker in the shipped reader.

## (2) Mutation runtime: no weakening found

| Question | Finding | Basis |
| --- | --- | --- |
| No mutant dropped | Confirmed. `attachment-pdf-budget` went from 8 to 10 rules, `attachment-read-ocr` stays at 14, and the API rule files are unchanged. | rule counts against HEAD; `mutation-time-{before,after}-*.log` (17, 16, 4, 8, 14 in both) |
| Survivors | 0 in every after run, and `d6-mutation.log` reports 10 mutants, 0 survivors. | logs listed above |
| Swift mutants still rebuild | Confirmed by reading. A Swift mutant receives only `shared.fixtures` plus `DOCUMENT_READER_SOURCE`, with no `DOCUMENT_READER_PREBUILT`, so `build()` compiles it. If a prebuilt were supplied, the pinned source digest would fail the assertion. | `native-harness.ts:45-58,82-84`; `attachment-pdf-budget.test.ts` `run` |
| Reuse is safe | The child verifies both the source and binary digests before reuse. | `native-harness.ts:47-49` |
| Broken guard still caught | Confirmed for all five files: each run exits 1 and reports `survived`. | `mutation-time-broken-guard-*.log` |
| Kill check | Still requires the named watcher to appear in `killedBy`. The clean control still runs every guard. | `attachment-pdf-budget.test.ts:89`; `attachment-read-ocr.test.ts:72` |

The kill check is unchanged in strength, but a mutant now runs only its named watcher, so the record no longer shows whether other guards would also catch it. That is disclosed and non-blocking.

## (3) D5: correct and bounded

- `--menu-lift` keeps its previous value: `top - min(top, ...above)` equals the old `max(0, top - above)`.
- `--menu-room` is `max(0, edge - 14)`, the 6 px gap plus an 8 px margin, so it cannot go negative.
- `max-height` is `min(360px, 45vh, var(--menu-room, 360px))`. Where the room is 360 px or more the old value applies, and if the variable is absent the fallback leaves the old behaviour.
- **Slash menu:** it shares the rule and the variable. The implementer's browser measurements show it at 8 to 353.5 px on 390 x 844 with its own scrolling, and unchanged at 360 px on 1440 x 1000.
- `resize` is registered once at mount. Lift and room are also recalculated on render and when opening the file menu.
- **Evidence:** `r2-d5-01-red.log` shows 69 pass, 1 fail, and `r2-d5-02-green.log` 70 pass. The browser figures come from the done claim and were not repeated here.

## Non-blocking findings

| ID | Status | Finding | Location |
| --- | --- | --- | --- |
| M1 | CONFIRMED (read) | `await build()` sits outside the `try` in the two mutation tests, so a failed build leaves that run's temporary root for manual cleanup. | `test/mutation/attachment-pdf-budget.test.ts`, `attachment-read-ocr.test.ts` |
| D5a | GUESS | The composer growing as text wraps moves the tray without a tray resize, so an open slash menu's room can be stale by that growth until the next render. Only matters on a phone-width layout with chips. | `web/attachments.js` `lift` |
| D5b | CONFIRMED (read, disclosed) | When the edge is near the top of the screen, the room shrinks toward 0 and the menu may be too short to show its header. | `web/attachments.js` `lift` |

Carried from the third review and unchanged: R2 to R5, W2, W3, W5, A1, and N1 to N14 except where earlier reviews closed them. W4 is addressed by D5.

## Slop and overfit pass

The `remove-ai-slops` and `programming` skills were not available, so their criteria were applied directly. The new D6 guards assert behaviour on real PDFs, and the D5 guard fixes computed values in four layouts. No deletion-only or tautological tests were found in this delta.

## Checked artifact paths

- `.omo/evidence/attachments-293/takeover/f-fix-documents/done-claim-mutation-time.json`, `d6-{red,green,mutation,documents-native,affected}.log`, `mutation-time-{before,after,broken-guard}-*.log`
- `.omo/evidence/attachments-293/takeover/f-fix-web/done-claim-r2-d5.json` (its red and green results were taken from the claim)
- Working-tree diff of `host/document-reader/DocumentRead.swift`, `src/attachments/service.ts`, `web/attachments.js`, `web/style.css`, `test/mutation/attachment-{pdf-budget,read-ocr}.test.ts` and `test/fixtures/attachments/{api,documents}/**`, plus the new guard in `test/unit/attachment-compose.machine.ts`
- `test/fixtures/attachments/documents/native-harness.ts:30-60`

## Evidence gaps

- No command was run in this review. Reading and the raw logs settled each point.
- Q03 was not re-run after D6. Its OCR-route sentinels are covered by the real-fixture guards, but the end-to-end scenario itself has not run on this tree.
- `bun run test:all`, the full `bun run test:mutation`, the security scan and the full runtime suite were not run by this review, and the done claim records that the full mutation run was not done.
- Browser and screenshot results for D5 were not repeated, and screenshots were not opened.
- Plan lines 268-522 were not read, apart from references in the done claims.
- No real or paid model was called, and `~/.zigmini/data` was not opened.
