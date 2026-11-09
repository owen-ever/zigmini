# F4 ideal-state fidelity: attachment feature 293

- Tree: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`, HEAD `9975f987463f22419c863fde89b8de4274734f24`, based on origin/dev `2183330a`.
- Plan: `~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/plans/local-file-attachment-57e12875.md` (IS table, F4, Success criteria).
- Recommendation: APPROVE. Verdict: confirmed. Blockers: none.
- Method: read-only review of evidence and source. No command was run, because the evidence settled every point. No temp folder was made, no real or paid model was called, and nothing under `~/.zigmini/data` was opened.

## Intent

- originalIntent: an operator picks a file on the gateway Mac with `@`, from the existing web or enrolled phone, with no extra setup. The receiving agent reads the content of that file only.
- desiredOutcome: HTML, MD, TXT and text, scanned or mixed PDF content is actually read, every lifecycle action hits only the right file and conversation, existing flows keep working, and the work can be integrated.
- userOutcomeReview: met on HEAD within the authorized scope. No real model has yet read a PDF; see N1.

## Fidelity by IS row

| IS | Ruling | Observed use | Evidence |
| --- | --- | --- | --- |
| IS-1 pick gateway Mac files directly, no folder or device setup | Met | Web: `@` flow run on an isolated gateway at four sizes, with chip, send and same-origin download. Android: real emulator, enrolled device, picker navigated, searched and selected `q02-note.txt` to `ready`. **No preconfiguration:** `src/attachments/api.ts` gates only on trusted web or approved device, and no allowlist or opt-in setting exists in `src`. **Host, not device:** Android opens the gateway picker through `openHostFiles`; `PickVisualMedia` stays for images only. Refusals: unregistered 403, app-port browser 401 and approved 200 at HEAD; Android refusals 401. | `final/run-9975f987/runtime/coverage.json` Q01,Q02; `t8-ui-match/q15-result.json`; `t11-channels/browser/results.json`; `t3-finish/task-3-native.json` |
| IS-2 only the file as selected, no spread to other files or conversations | Met | At HEAD: three selected files returned by the native read tool with exact digests. Cross-conversation read and send refused (`attachment_revoked`, `attachment_scope_mismatch`). Leaf and ancestor swap, hardlink and FIFO refused with zero outside bytes through the real open boundary. Revoke beats read and does not resurrect after restore. | same `coverage.json` Q01,Q06,Q08,Q08-swap,Q08-ancestor,Q10,Q10-barrier; `final/run-9975f987/documents-native.log` (47 pass); `task-2/task-2-store.json`; `t6-impl/task-6-auth.json`; `t9-lifecycle/task-9-lifecycle.json` |
| IS-3 HTML, MD, TXT and text, scanned or mixed PDF content is really read | Met for the authorized scope; N1 stays open | HTML, MD and TXT sentinels read back. **Scanned, mixed and rotated PDFs:** real Vision OCR on real rasters returns the sentinels for all four fixtures. The page-image route delivers complete page coverage. The native route posts the files to `/v1/responses`. Native bounds, sandbox denial, CP949 and EUC-KR are real-binary tests at HEAD. Cold seed, compaction and provider change reread at HEAD. | same `coverage.json` Q03,Q18; `documents-native.log`; `t4-finish/task-4-documents.json` Q09,Q13,Q14; `task-5/task-5-engine.json` |
| IS-4 cancel, retry, switch, restart and revoke act on the exact file and conversation only | Met | At HEAD: not-ready refusal with draft kept, one message on retry, `submission_conflict` on a changed payload, crash recovery with corruption closed, canonical references and the combined cap of 4. Q16 busy, Trash and tombstone retry have named tests. Send clears the tray on all four web screens after defect D1 was fixed. | same `coverage.json` Q05,Q06,Q07,Q10,Q11,Q12; `final/run-9975f987/runtime/trace.jsonl`; `t9-lifecycle/task-9-lifecycle.json`; `t11-channels/browser/results-rerun-20261109.json` |
| IS-5 web and Android accessibility, existing images, commands and references kept | Met | Active option, query replacement, email, escaped and quoted `@`, cancel and chip removal pass at four sizes. Owner's real Korean IME pass. Android 48dp file rows, held approval, older-gateway warning with image send still working, reconnect. Android suite 705 tests, 0 failed, on sources whose hashes still match. | `t7-ui/owner-retest.json`; `t7-ime/owner-real-ime.json`; `t11-channels/browser/results.json`; `t8-android-ui/r2/q15-result.json`; `verification/reverify-t8-ui.json`; `final/run-9975f987/android.log` |
| IS-6 code, package and test work clear for the next integration | Met; N2-N4 stay open | No commits missing from origin/dev. Scans 0 findings. Package artifacts unchanged since T10 (hashes match HEAD), and the native gate passes on those shipped binaries. Both `test:all` stages pass once the required engine candidate is given. Every gate failure is explained below. | `final/gates.json`; `t10a-package/task-10-package.json`, `q17-last.log`; `final/run-9975f987/survivors/contract-stage.log`; `wave1/baseline.json`, `wave2/baseline.json` |

## Rulings requested

| Point | Ruling | Why |
| --- | --- | --- |
| Owner real-IME pass (`t7-ui/owner-retest.json`) | Accepted; closes IME-REAL | The recorded `web/attachments.js` hash `7b6c554d` equals commit `7f918709`, and `web/style.css` equals HEAD. The only later change to that file and `web/app.js` moves two refusal notices into `refuseSend`, which does not touch key, composition or commit handling. A retest is not needed. Older reverify files still listing IME-REAL as open predate this pass. |
| Web touch proven only by CDP emulation | Accepted as meeting IS-5, labelled as emulation | IS-5 and Q04 ask that touch works, and do not require a physical device. `Input.dispatchTouchEvent` goes through the browser's touch input path at 390 wide. The Aside `tap` runs are pointer selection, not touch, and are not counted. Android touch is real input on an emulator. Physical phone web touch was not observed; 24-29px targets follow the skill-menu match the owner ordered. Note, not a shortfall against the IS text. |
| Q03 real provider not run | Not a failure; open as N1 | Plan line 5 withholds configured-provider inference, line 469 requires separate explicit authorization, and F3 keeps payload and semantic proof separately labelled. Q03 passed at OCR and payload level. This does not prove that a real model understood a page image or native PDF, so it must not be reported as such. |
| J02-J07 open on 292/294 | Accepted as open, not 293 failures | No IS row depends on them. `joint-cases.json` matches `preparation/interface-matrix.md` lines 9-12: 292 implementation absent or provider pending, 294 design only. They remain required where applicable when those exist. Plan line 5 means they are still not complete. J01 is exercised in part. |
| File menus match the skill menu (owner command 11) | Met | Web CSS shares the slash-menu selector list, and panel, font, row and active styling match by measurement. The owner confirmed the look on the exact CSS. Android was reverified with screenshots, and its 48dp rows are the approved touch height. Android shows two full rows and scrolls to the rest; the plan sets no minimum. |
| `test:mutation` failures reproduced on origin/dev | Accepted as not caused by 293; open as N3 | Exit 1, 6 of 170 files. All 13 feature mutation files pass with 0 survivors. All 9 survivors reproduce on origin/dev with the same seed and ID. Their source lines are not in the diff, including the `release-pack.ts` line. `release-publish` and `security-web` fail with the same module-load errors on origin/dev. The failures still exist. |

## Unexplained failures: none renamed

- `test:all` at the exact command exited 1 with 7 contract failures. Each is the test's own guard demanding an explicit engine candidate. Those test files and `scripts/test-split.ts` have no diff from origin/dev, and CI sets `ZGW_OMO_BIN`. With the candidate, the contract stage passes (66 shared, 3 alone). It was not run on origin/dev; the identical code is the basis. See N2.
- The fresh-install flow fails one of 19 steps: `GET /api/gc` drops after about 23 seconds. It also fails on baseline `6eba9a63`, so it is not from this feature, but its cause is only a guess. It is N4, not a limitation.

## New items

- [ ] N1. Run real-provider Q03 with synthetic files, after explicit owner authorization, and record semantic results separately for the page-image and native PDF routes.
- [ ] N2. Make the local `test:all` dev-merge command work without a hand-set `ZGW_OMO_BIN`, or document the required candidate. Today the written command exits 1 regardless of the branch.
- [ ] N3. Clear or decide the 6 `test:mutation` failures that exist on origin/dev, and add `release-pack.test.ts` to the bug 299 list. AGENTS.md requires this check before a dev merge, so the merge needs a decision.
- [ ] N4. Find the cause of the `GET /api/gc` disconnect in the fresh-install flow and record it in `docs/open-issues.md`. It is not recorded there now.

## Notes

- `final/qa.md`, `final/compliance.md` and `final/code-review.md` did not exist at review time. The Success criteria table names `final/qa.md` for IS-5. They are the F1-F3 outputs of this same wave, so IS-5 was judged from its underlying sources. This report does not replace F3, and the plan still needs all four to approve.
- Android real-surface runs used the `HOST_SELECTOR_TESTING` fixture build, which only swaps trusted roots and adds barriers. The shipped selector is covered through the real gateway in `documents-native.log`.
- Reading a slash-menu composition-ending Enter is a pre-existing path in `reverify-t7.json` (SLASH-IME), found by code reading and not reproduced.
- The Android Save original button has no press evidence; download is proven on the server and web.
- Plan artifact names differ under `takeover/`; each was mapped by content (`t3-finish`, `t7-*`, `t8-*`, `final/run-9975f987/runtime`).

## Evidence gaps

- `remove-ai-slops` and `programming` could not be loaded here. The overfit pass was limited to the tests and diffs cited above, and full diff audit belongs to F2. One seen item: the `security-check` assertion on `src/hub.ts` is a source-string check, and hold behaviour is tested elsewhere.
- No F2 code review report existed to compare skill coverage against.
- Android, web browser and T10 package runs predate HEAD. They were accepted because the affected source hashes match, or the diff since is limited to the `refuseSend` move, docs and tests.
- Checked paths are under `.omo/evidence/attachments-293/takeover/` unless shown otherwise, as cited in the tables above.
