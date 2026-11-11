# F4 ideal-state fidelity: attachment feature 293 (delta on b2429ba7)

- Tree: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`, HEAD `b2429ba75399b38b55ca9c884de30292d08a8241`, contains origin/dev `d80f8429`.
- Plan: `~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/plans/local-file-attachment-57e12875.md` (IS table, F4, Success criteria).
- Recommendation: APPROVE. Verdict: confirmed. Blockers: none.
- Limit of this verdict: `test:mutation` is not counted as passed. The only complete record at this head is exit 1 and stopped early, and the re-run was not finished. IS-6 stays open on that one gate until the re-run lands.
- Method: read-only review of evidence and source. No command was run, because the evidence settled every point. No temp folder was made, no real or paid model was called, and nothing under `~/.zigmini/data` was opened.

## Intent

- originalIntent: an operator picks a file on the gateway Mac with `@`, from the existing web or enrolled phone, with no extra setup. The receiving agent reads the content of that file only.
- desiredOutcome: HTML, MD, TXT and text, scanned or mixed PDF content is actually read, every lifecycle action hits only the right file and conversation, existing flows keep working, and the work can be integrated.
- userOutcomeReview: met on this head within the authorized scope. No real model has yet read a PDF (N1). Owner revoke now works on both clients. The full mutation gate is not yet proven (N3).

## Fidelity by IS row

`RUN` below means `final/run-b2429ba7/`.

| IS | Ruling | Observed use at this head | Evidence |
| --- | --- | --- | --- |
| IS-1 pick gateway Mac files directly, no folder or device setup | Met | Runtime Q01 and Q02 pass again: unregistered and app-port browser refused, approved device works. No setup surface was added in the delta. **Host, not device:** unchanged. Web picker defects found by F3 are fixed and observed: refused rows say `Unsupported file type`, and `@many` plus Enter enters the folder with 50 rows, an empty search and `@` left in the composer (screenshot viewed). The menu now sits above the tray and notice at all four sizes. | `RUN/runtime/coverage.json`; `f-fix-web/done-claim.json`; `f-fix-web/aside/1440-dark-folder-enter.png`, `steps.jsonl` |
| IS-2 only the file as selected, no spread to other files or conversations | Met; N5 open | Q01, Q06, Q08 and Q10 pass at this head. New J01 runs: the attachment is absent from the agent files list and a clone's list, the files API answers 404 by name, and an absolute path or `../` read stops at an owner prompt with no tool result before an answer. The answered prompt path cannot be run because of bug 301, so it is not proven. | `RUN/runtime/coverage.json` Q01,Q06,Q08*,Q10*,J01-isolation,J01-traversal; `t11-channels/joint-cases.json` |
| IS-3 HTML, MD, TXT and text, scanned or mixed PDF content is really read | Met for the authorized scope; N1 open | **Text PDFs per page:** the real helper now honors page ranges, returning only the requested page, and each page is labelled from that page alone. **Scanned and mixed:** ranged OCR recognizes the requested page, each scan stays under its own heading, and an OCR page longer than one response is read to its end. Before this fix each call returned the whole document, and OCR text was cut at 48 KiB. Q03 passes at this head on the rebuilt helper: real Vision sentinels for text, scan, mixed and rotated, complete page-image coverage, native files to `/v1/responses`. **Limits:** one 600 s deadline per document, proven by killing a running helper and blocking the next; 20 MiB cap on prepared text. Tool-read OCR shares the two processing slots. Shipped helper hashes equal the ones the native gate used (47 pass). | `f-fix-documents/green-all.log`, `done-claim.json`, `done-claim-r1-b1r.json`; `RUN/runtime/coverage.json` Q03,Q18; `RUN/documents-native.log`; `verification/f2-q03/` |
| IS-4 cancel, retry, switch, restart and revoke act on the exact file and conversation only | Met | Q05, Q06, Q07, Q10, Q11, Q12 pass at this head. **Owner revoke, web:** two messages with the same file; revoking the first and reloading leaves the first chip Unavailable with no link or button and the second chip active, read from the server's per-grant field. **Android:** real taps; one POST with 200, state `revoked`, download 410, and after force-stop the block shows Unavailable with no status request. **Per grant:** `grantRevoked` is computed per grant and the stored message is not changed. J01-revoke: a revoke and cleanup leave UX source and outputs intact. OCR stops only when its last reader leaves or no live grant remains, so another grant of the same file keeps it. | `RUN/runtime/coverage.json`, `RUN/runtime/trace.jsonl`; `f-fix-web/done-claim-r1-b1r.json`; `f-fix-android/q15-result.json` revoke_flow, `44-grant-unavailable-after-restart.png`, `done-claim-b1r.json`; `t11-channels/joint-cases.json` J01 |
| IS-5 web and Android accessibility, existing images, commands and references kept | Met | Android gate exit 0 at this head; 718 tests with 0 failures on the b1r run, whose source hashes F1 and F2 pinned and which still match HEAD. Web compose suite 69 pass. Slash menu rises by the same shared rule; not separately captured. Earlier F4 rulings on the owner's IME pass and on CDP touch stand: the delta does not touch IME handling, and the owner has not re-tested this later UI. | `RUN/android.log`; `f-fix-android/final-android-test-b1r.log`; `f-fix-web/r1-b1r-06-unit-final.log`; `verification/f1.json`, `f2.json` |
| IS-6 code, package and test work clear for the next integration | Met except `test:mutation`, which is pending (N3) | No origin/dev commit is missing. `test:all` exit 0 (unit 235+4, contract 66+3) with the engine candidate set. Native, Android, runtime, contract and both scans pass. Bugs 299 and 301 are recorded, as is the fresh-install `/api/gc` failure (bug 297). Helpers were rebuilt; `document-package` tests and native launch pass on them. | `final/gates.json`; `RUN/test-all.log`; `RUN/scan-tree.log`, `RUN/scan-dev.log`; `docs/patch-notes-next.md` 297,299,301 |

## Rulings on open points

| Point | Ruling | Why |
| --- | --- | --- |
| `test:mutation` at this head | Not passed, not counted | Exit 1 at the 1800 s total limit: 172 files, 111 passed, 2 failed, 1 timed out, 58 not run. All 15 feature mutation files ran with no failure or timeout. `agent-rules` matches bug 299. `agent-web` reproduces on origin/dev at the same seed. `private-git-scope` timed out only with 1 s of budget left, and passes 9/9 on origin/dev at that seed. The 58 unrun files have no result at this head. |
| Q03 real provider | Not run; stays N1 | Plan line 5 withholds it and line 469 requires separate authorization. Payload and OCR proof is not proof that a real model understood a PDF. |
| J02-J07 | Stay open on 292/294 | `joint-cases.json` ties each to absent 292/294 symbols. J01 is now proven in two clauses and in part in the third; no 292 or 294 dependency. |
| F3 `needs-fix` at 9975f987 (`verification/f3.json`) | Its D1-D3 are fixed in the evidence; F3 itself has not been re-run | F4 observed the fixes above but does not replace F3. `final/qa.md` still describes the older head. D4 was a single unconfirmed observation (GUESS). |

## Unexplained failures: none renamed

Each `test:mutation` failure above has its observed cause. The cause of the 58 unrun files is the total limit; the added attachment mutation time is confirmed, and the slower `mutation-runner` is only a guess. No failure is called a limitation.

## New items

- [ ] N1. Run real-provider Q03 with synthetic files, after explicit owner authorization, and record semantic results separately for the page-image and native PDF routes.
- [ ] N2. Local `test:all` still depends on a hand-set `ZGW_OMO_BIN`; passing at this head required the candidate. Make the written dev-merge command work without it, or document the candidate.
- [ ] N3. Complete `test:mutation` at the final head within its limit. Then clear or decide the failures that exist on origin/dev, and add the two `agent-web` survivor IDs that bug 299 does not list.
- [ ] N4. Fix the cause of the fresh-install `/api/gc` socket failure (recorded as bug 297; cause linked only by estimate).
- [ ] N5. Fix bug 301, then prove the answered permission path for an attachment. F1 inferred from code that an owner Allow could release the original through generic read until the 294 protected-path rule exists; this was not run.

## Notes

- Other already-open web clients keep showing Revoke until reload. The server refuses reads, and a press then settles through status or shows a conflict message for a file with several grants.
- The Android several-grants case is proven by unit tests, not on the emulator; the owner has not seen the Android look.
- F1 and F2 ran before the merge commit. Every source hash they pinned still equals HEAD.
- Q17 was not re-probed from a tarball with the rebuilt helpers. The shipped binaries pass native launch and package tests, and the size changed by a few hundred bytes.

## Evidence gaps

- `remove-ai-slops` and `programming` could not be loaded here. The overfit pass was limited to the delta tests and diff cited above, and it found no blocker. F2 applied those criteria directly and recorded its review in `final/code-review.md`.
- `test:mutation` re-run result: not available at review time.
- Checked paths are under `.omo/evidence/attachments-293/takeover/` unless shown otherwise, as cited in the tables above.
