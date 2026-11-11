# F1 plan compliance: attachments 293 (second re-audit)

- Verdict: **confirmed** (recommendation: APPROVE), for the source hashes in `verification/f1.json`. Plan task 12 still needs one full gate run on the committed tree before merge.
- Tree: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`, HEAD `9975f987463f22419c863fde89b8de4274734f24` plus uncommitted fixes; hashes in `verification/f1.json`.
- Plan: `~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/plans/local-file-attachment-57e12875.md`
- Method: read the two fix claims, joint-cases, product-defects, the uncommitted diff, the store and service revoke path, and three captures. I ran no gate, test, model or service. Nothing under `~/.zigmini/data` was opened.

## Second re-audit result

Both remaining blockers are resolved. I read the three new claims, the server, web and Android code, the rewritten J01 record and two captures. I ran no gate, test, model or service, and nothing under `~/.zigmini/data` was opened.

### B1-R: resolved (C5, C9-1, C9-4, Q16)

| Point | Ruling | Evidence |
| --- | --- | --- |
| Web after reload | **Meets C5.** A revoked grant renders Unavailable with the caveat, no link and no Revoke | `web/attachments.js:168`; `aside/r1-b1r-1440-dark-reload.png` shows both messages after a real reload |
| Same file, several grants, web | **Meets C5.** Each chip follows its own grant | Same capture: first message Unavailable, second still has a link and Revoke |
| Android after restart | **Meets C5.** Unavailable, caveat, Save original disabled, no Revoke | Real revoke and force-stop on the emulator; `44-grant-unavailable-after-restart.png` |
| Server contract | **Sound.** `grantRevoked` is computed per grant on history, live and retry frames, and the stored message is unchanged | `src/attachments/store.ts:299-307`; `src/hub.ts:811,1136,3274` |
| C9-1 | **Met.** Both clients still revoke through the 293 grant route | Code and earlier emulator proof |
| C9-4, Q16 | **Met.** The caveat names collaboration copies and persists after reload and restart | Both captures |

### Rulings on the recorded limits

- **Android several-grants unit-tested only: accepted.** C5 and Q16 do not require an emulator for this path. `HostGrantRevokedTest` renders two grants of one file and asserts one Revoke. The per-grant server field is also exercised end to end by the web run.
- **`references[].attachments[]` without a dedicated Android test: not applicable to C5.** Android renders reference rows as `ReferenceTag` (`Screens.kt:1129`), and `messageDocuments` reads only `data.attachments`, so no reference path shows a revoke chip. The web has none either. The server side of that field is tested (`read-ocr-guards.ts:251-258`).
- **Other open web clients show Revoke until reload: does not break an approved condition (note).** C5 requires the message to be preserved with an unavailable chip, and it is on the next render. The server refuses reads regardless. For a single-grant file a press there settles as Unavailable. For a multi-grant file it shows the conflict message and keeps Revoke until reload. The server already emits `revokedGrantIds` on `attachment.updated`, so the recorded follow-up is small. Android has the same gap for a multi-grant file on another open device.

### B2-R: resolved (C9-5)

The rewritten J01 summary says two clauses are proven and one is proven only in part, names the D3 block with its file and line, and states the second-conversation premise gap. It now matches its clauses.

**I withdraw part of my earlier fix request.** I asked the summary to state a 294 dependency after D3 is fixed. J01's definition has no 294 term, and generic-read bypass is J02's clause, which is already recorded as unmet on 294. "No 292 or 294 dependency" is accurate for this row. The future risk stays below as a note.

### Notes for the owner, none blocking

- **D3 follow-up:** inferred from code, not run. Once D3 is fixed, an owner Allow on an attachment path could release the original through generic `read` until 294's protected-path rule exists. D3 still has no entry in `docs/patch-notes-next.md` or `CHANGELOG.md`, and it affects every agent permission prompt.
- **Gates:** `final/gates.json` is for 9975f987, and no full `test:all`, mutation or runtime run covers these uncommitted fixes. Only the targeted runs in the claims exist. Plan task 12 requires one full run on the final tree. Fixes since then touch `src/hub.ts`, `src/attachments/*` and both clients.
- **Earlier exits still need a ruling before a dev merge:** `test:all` exits 1 on 7 contract tests without an explicit `ZGW_OMO_BIN`, and `test:mutation` exits 1 on files reproduced on origin/dev.
- **Still not done:** Q03 real provider has not run, web touch is emulation only, and the owner has not seen the Android look.

The sections below are the previous re-audit and first audit, kept for history; the row table is current.

## Previous re-audit (blockers below are now resolved)

The first audit's B1 is mostly fixed: both clients now have an owner revoke action with the caveat. One condition is still broken, because the chip state after a reload or restart is wrong. The first audit's B2 is mostly fixed: J07 is correct and J01's blocked clause is precisely recorded, but the J01 summary line overclaims.

### Blocker B1-R: a revoked file does not stay an unavailable chip (C5)

- **violatedCriterion:** C5 "preserve the user message with an unavailable chip".
- **Web, every reload:** `web/attachments.js` `sentDocumentRow` reads status only inside the press handler, and `web/app.js:1100` renders history from message data, which has no revoke state. After any reload a revoked file shows a live download link and **Revoke**. The server still refuses reads (410), so this is a wrong display and not an access leak. This is the normal path, so the limit breaks the condition.
- **Android, file granted in several messages:** breaks the same condition on a narrower path. `store.ts:545-548` sets the attachment to `revoked` only when its last grant is retired, and status has no per-grant field, so a revoked grant shows active after a restart. Distinct grants for one file are a supported flow (`attachment-store.guards.ts:339`). Tapping Revoke settles it, and no authority is exposed.
- **Web has the same multi-grant gap, and it does not self-correct:** the 409 re-read sees `bound`, so the row shows the conflict message and re-enables Revoke (`sentDocumentRow` catch branch). The done-claim does not list this.
- **Smallest fix:** add `revokedGrantIds: string[]` to `GET /api/attachments/:id`. Web reads status once when a sent row is created, as Android's `loadSentDocument` already does, and settles when the row's grant is listed. Android checks the same field in `sentDocumentStatus`. If the owner accepts the multi-grant gap, the web reload alone can be fixed client-side with no server change: read status at row creation and settle on `state === "revoked"`. The done-claim is wrong that this needs a message-data change.

### Blocker B2-R: J01 summary contradicts its own clause (C9-5)

- **violatedCriterion:** C9-5 J01; rule "each J row is either proven or a precise unmet dependency".
- **Observation:** `joint-cases.json` J01 `summary` says "All three clauses are proven" and "no 292 or 294 dependency", while its isolation clause is `proven-with-stated-limits` with `answeredPath: blocked-product-defect`.
- **Fix needed:** change only the summary: two clauses proven; isolation proven up to the owner prompt; answered path blocked by D3; once D3 is fixed, an Allow on the attachment path needs the protected-path rule that C9-1 assigns to 294.

### Rulings on the recorded limits

| Limit | Breaks an approved condition? | Ruling |
| --- | --- | --- |
| Web: revoked chip shows Revoke after reload | **Yes**, C5 unavailable chip | Blocker B1-R |
| Android: multi-grant file shows active after restart | **Yes**, C5, narrow path, self-corrects on tap, no authority exposed | Part of B1-R; same field fixes it |
| Android: no explicit cleanup | **No** | C5 places cleanup in existing housekeeping, which is a web Settings surface; Android has no housekeeping UI and C6 excludes a file manager. Q16 names no channel |
| Delivery line only in the revoking session | No | The state and caveat persist (`43-revoked-after-restart.png`) |

### Conditions now met

- **C5 separate action, C9-1:** Revoke sits on sent-file rows, separate from discard, and posts to the 293 grant route on both clients. Emulator run: Keep sent nothing, Revoke access sent one POST (200), download then 410, revoked state survived a force-stop.
- **C9-4:** both post-revoke captions name collaboration copies as not taken back, and neither claims they were erased. The web confirm dialog omits collaboration copies, but the post-revoke caveat includes them (note only).
- **Q16 caveat:** shown before and after on Android, and in the confirm dialog and result on web. Captures checked: `390-dark-sent-revoked.png`, `41-confirm-with-caveat.png`, `43-revoked-after-restart.png`.
- **Fixed `expectedRevision: 1`:** accepted. A grant's revision changes only in `retireGrant` (`store.ts:546`).

### Ruling on J01 and D3

**The answered-path clause is a precise blocked clause, not a renamed limitation.** Reasons:

- The cause is verified: `task-control.ts:137-139` returns before the listeners for role `agent`, set at `src/hub.ts:3074`, and `src/decisions.ts:347-348` stores `unknown`. `j01-probe/coverage.json` shows `needs_review`, `binding_unknown` and no answer sent to the engine.
- `task-control.ts` is byte-identical to origin/dev (checked with `git diff --quiet`). It affects every agent permission prompt and has no attachment code, so it is outside 293's scope.
- The property J01 needs is tested at the point it can be tested. `J01-isolation` and `J01-traversal` assert the prompt stops the read, no attachment sentinel reaches the model, the list and clone list omit the file, and the files API refuses it.

Limits the owner should know:

- **Isolation currently holds partly because of D3.** Inferred from code, not run: once D3 is fixed, an owner Allow on the exact attachment path could release the original through generic `read`. C9-1 assigns that protected-path rule to 294, so the fix for D3 should not ship without it.
- The isolation clause has no killed mutant; the two J01 mutants cover the UX and revoke clauses.
- "Another conversation of the same agent" cannot be created (`src/store.ts:1257`). The record states this, and the clone stands in.
- D3 appears in neither `docs/patch-notes-next.md` nor `CHANGELOG.md`. It affects all agent prompts, so it needs a bug entry.

### Evidence limits of this re-audit

- `final/gates.json` is for 9975f987. Full `test:all`, mutation and runtime gates have not rerun over these uncommitted fixes; only the targeted runs named in the claims exist. Plan task 12 requires one full run on the final tree.
- `j01-final.log` (17:16:13) predates the last edit to `scenarios.ts` (17:19:48), which is the time of the probe run. I did not establish what changed.
- F3 (`verification/f3.json`) still says needs-fix for D1 to D3 from before the web fix. F3 owns that re-check.

The sections below are the first audit, with rows updated where this re-audit changed them.

## originalIntent

Pick a file on the gateway Mac with `@` from the existing web UI or an already enrolled phone, with no extra setup. The receiving agent reads only that sealed copy, including scanned PDFs. Cancel, resend, conversation switch, restart and revoke act only on that exact file and conversation.

## desiredOutcome

The owner can select, send, read, download, **revoke** and clean up an attachment through the product, with no wider agent access.

## userOutcomeReview

Selection, sealing, sending, reading, scoping and download are delivered and well evidenced. The owner cannot revoke a sent file: the route exists, but neither client calls it, and the manuals describe revoking without giving any way to do it. That is the one product gap. J01 and J07 are record gaps against the rule that each J row is proven or a precise 292/294 dependency.

## First-audit blockers (superseded by the re-audit above)

### B1: no owner revoke control (C5, C9-1, Q16 display clause)

- **violatedCriterion:** C5 "Owner file UI offers revoke separately from discard/delete"; C9-1 "선택 첨부를 끄려는 UI 동작은 293 grant revoke로 연결"; Q16 "downloaded copy caveat shown".
- **Observation:** `POST /api/attachments/:id/revoke` exists (`src/attachments/api.ts`, action regex and final dispatch). No file under `web/`, `android/app/src/main` or `android/core/src/main` calls it. The only callers are test fixtures (`test/fixtures/attachments/runtime/scenarios.ts:465,487,592`). The web sent-file row has only a download link and a label (`web/attachments.js` `sentDocumentBlock`), and Android has only "Save original" (`HostDocuments.kt:218`). Client "revoked" hits are status labels only. `docs/manual.md:184,522` and `README.md:206` describe revoking but give no way to do it. The caveat appears in the manuals, not in any client string.
- **Why the evidence misses it:** Q10 and Q16 pass by posting straight to the API, which proves server behavior and not an owner surface.
- **Fix needed:** add a revoke action on sent-file rows in web and Android, separate from discard and cleanup, with the caveat shown, then rerun the affected evidence.

### B2: J01 and J07 records do not meet the J-row rule (C9-5, F1 instruction)

- **violatedCriterion:** C9-5 J01/J07; task rule "each J row is either proven or a precise unmet dependency on 292 or 294".
- **J01:** `t11-channels/joint-cases.json` says "exercised in part" through Q04/Q15, with "the full 295 UX join outside this item". The definition (`interoperability-command3.md:53`) requires three things: UX source/outputs list, download and Trash retained; another conversation of the same agent cannot get a 293 attachment through the list or knowledge.read; and a 293 revoke does not delete UX source. Q04/Q15 test none of these, and no attachment test touches the agent files API. UX is already on origin/dev (`src/agent/api.ts`), so this is neither proven nor blocked by 292/294.
- **J07:** the record names only "292 lifecycle provider pending". The definition (`interoperability-command3.md:59`) also needs the 294 single-authorizer in the same engine patch, which is absent from HEAD. The row is really unmet, but its dependency is stated incompletely.
- **Fix needed:** add a J01 fixture for the three clauses, and correct the J07 dependency to 292 and 294.

## Row table

Status: PASS = matched to diff and evidence. PASS* = accepted with the limit stated. FAIL = blocker. UNMET = precise dependency, no invented behavior.

| Row | Status | Basis |
| --- | --- | --- |
| C1 selection, identity | PASS | `api.ts` Origin/Referer/cookie/header gates; route sits after `appPortGate` (`src/main.ts`); no allowlist or onboarding code in `src/attachments` or the clients; Q02 401/403/200 |
| C2 sealing, API, state | PASS | Native selector with `openat`; store with quota 16/64MiB (`store.ts:196`); prepare/discard/download routes; Q07, Q08, Q11 |
| C3 content, transport | PASS* | Four route classes in `attachment-engine.contract.test.ts:73-77`; Q03 payload proof for ocr/pages/native-document; `documents_native` 47 pass. Real-provider semantic proof not run (see rulings) |
| C4 admission, grant | PASS | Single added tool, bound only (`agent-control.ts:187`), BASE_TOOLS unchanged; hold path in `hub.ts` with test; Q06, Q10, Q12 |
| C5 lifecycle | PASS | Revoke action and persisted per-grant unavailable chip on both clients; other open clients update on next render (note) |
| C6 compose, Android | PASS* | Combobox and IME guards in `web/attachments.js`; `[Attached:]` fallback (`service.ts:436`); owner real-IME retest; touch is emulation only |
| C7 package, order | PASS | Two helpers plus manifest in `assets/document-reader`; tarball 16.6MB against the 60MiB cap (recorded at T10, older head); managed-call blob `65d31d41` identical to 292's, so one implementation |
| C8 adviser items | PASS | Quota, native helper transport, TCC paragraph in the operator docs |
| C9 joint contract | PASS* | C9-1 and C9-4 UI clauses met; J rows are proven, precisely blocked or unmet on 292/294 |
| Q01 | PASS | coverage.json at 9975f987: digests, 3 tool results, 0 network calls |
| Q02 | PASS | Coverage 403/401/200; Android emulator evidence in `t8-android-ui` |
| Q03 | PASS* | Fixture provider payload proof only; real provider not run |
| Q04 | PASS* | Owner real macOS IME retest; keyboard and CDP touch automated |
| Q05 | PASS | Coverage; unit lifecycle tests |
| Q06 | PASS | Coverage: `attachment_revoked`, `attachment_scope_mismatch` |
| Q07 | PASS | Coverage; idempotency mutant killed (reverify-t11) |
| Q08 | PASS | Coverage: leaf, ancestor, swap, hardlink, FIFO, Unicode pairs |
| Q09 | PASS | `t4-finish` final logs; `documents_native` gate at HEAD |
| Q10 | PASS | Coverage; barrier mutant discriminates (reverify-t11). API-level only |
| Q11 | PASS | Coverage. Reverify note N4: timing of the sealed crash was not excluded by logs |
| Q12 | PASS | Coverage: cross, cap, combined 4, unavailable |
| Q13 | PASS | `t4-finish` native bounds; `documents_native` gate at HEAD |
| Q14 | PASS | `t4-finish` sandbox and worker reaping; `documents_native` gate at HEAD |
| Q15 | PASS | `t8-ui-match/q15-result.json`; slash and reference unit tests in `test:all` unit stage |
| Q16 | PASS | Busy 409, Trash and tombstone in `t9-lifecycle`; caveat now shown on both clients; cleanup is web housekeeping |
| Q17 | PASS* | `t10a-package` and reverify-t10, on an older head; helper binaries date from 11-08 and the native gate passed at HEAD |
| Q18 | PASS | Coverage: cold seed, compact, provider change |
| J01 | PASS* | UX and revoke clauses proven; isolation proven to the owner prompt; answered path is a precise blocked clause (D3, identical on origin/dev) |
| J02 | UNMET | 294 access fence and authorizer; `AgentAccessView` absent from HEAD |
| J03 | UNMET | 292 stage and admission consumer; 293 provider exists |
| J04 | UNMET | 292 artifact read; typed 501 at `service.ts:469` per reverify-t11 |
| J05 | UNMET | 294 fence and 292 artifact read |
| J06 | UNMET | 292 `agent_lifecycle.epoch` and 294 fence; absent from HEAD |
| J07 | UNMET | Record now names 292 and 294; `singleAuthorizer` absent from HEAD. Document-input clause proven for 293 alone |
| Owner: gateway Mac files, no setup | PASS | No folder, device or onboarding setting added |
| Owner: enrolled phone browses the Mac, not the phone | PASS | Android host picker is separate; phone image button unchanged |
| Owner: PDF actually read, not transfer-only | PASS* | Q03 and native tests prove representations and sentinels; model comprehension not exercised |
| Owner: no broader agent access | PASS | One narrow tool; `read` confinement unchanged; attachments stored outside knowledge |
| Owner: file UI matches skill menu | PASS* | Web retested by owner; Android reviewed from captures only |

## Rulings on deliberate items

- **IME commit-Enter guard limited to the @ flow: accepted.** C6 requires that composing Enter/229 never selects or sends, and `web/app.js` keeps that check for all input. The commit-Enter guard is an extra. Owner retest confirmed plain `안녕` sends with one Enter. Bug 298 records the slash variant, which predates this work.
- **Web touch by CDP emulation only: accepted.** The plan is agent-executed and allows owned headless Chrome after other browser tools fail; Aside gave a mouse pointer. Real-device touch remains unproven and should stay labelled so.
- **Android file rows 48dp, skill rows 38dp: accepted.** C6 sets no height. It is a deliberate touch-target choice with a test that asserts it. The owner's look retest covered web only, so the owner has not seen Android.
- **Q03 real provider not run: accepted, not a pass.** The plan makes this a separately authorized run. Do not describe any provider route as live-verified until it runs.
- **Bugs 297, 298, 299: recorded** in `docs/patch-notes-next.md`. Bug 299 still lists 7 files and omits `release-pack.test.ts`, which the ledger says is to be added.

## Gates

- **test:mutation exit 1: confirmed unrelated to this diff.** 6 of 170 files failed. All 9 survivors in 4 files reproduced on origin/dev with the same seed. `release-publish` and `security-web` fail in the control run on a missing module, also seen on origin/dev with a different seed; that failure does not depend on the seed. All 13 feature mutation files passed with 0 survivors, and 47.9% of new cases are surveillance.
- **test:all also exits 1, which the brief did not mention.** The unit stage passes. 7 contract tests throw when no explicit `ZGW_OMO_BIN` is given; those guards exist unchanged on origin/dev and this diff does not touch those files. The contract stage passed (66 shared, 3 alone) with the explicit candidate. Plan task 12 allows "explicitly unresolved", so this is not a blocker, but `AGENTS.md` requires `test:all` to pass before a dev merge, so the owner or root must rule on it.
- Passing at HEAD: documents-native, android, runtime, attachment contract, both scans.

## Slop and overfit pass

The `remove-ai-slops` and `programming` skills were not available as files, so I applied the criteria from the brief directly. No blocker found. Notes:

- The new assertion in `test/unit/security-check.test.ts` matches a source string from `hub.ts`, which mirrors the implementation. Behavior is covered separately in the admission guards.
- `refuseSend` has no direct test (reverify-t12).

## Evidence gaps

- No F2 code-review report was supplied, so its skill coverage could not be cross-checked.
- Q09, Q13, Q14 and Q17 task records come from earlier heads. Only the native and unit gates reran at HEAD.
- `web/attachments.js` changed after the owner retest (hash `7b6c554d` then `784cc065`). Reverify-t12 found this limited to `refuseSend`; I did not diff it myself.
- Not captured: web long-list scrolling, the disabled-row explanation and error status (reverify-t7-ui UI-NOTE-2); Android "Save original" was never pressed.
- C rows were checked at the deciding points, not clause by clause through every implementation line.

## Checked artifacts

Plan and ledger above; `~/Developer/zigmini-gateway-wt/plan-local-file-57e12875/.omo/evidence/attachments-293/interoperability-command3.md`; `~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/evidence/attachments-293/preparation/interface-matrix.md`; under `.omo/evidence/attachments-293/takeover/`: `final/gates.json`, `final/run-9975f987/{mutation,test-all,documents-native}.log`, `final/run-9975f987/runtime/{coverage,resources}.json`, `verification/reverify-{t10,t11,t7,t7-ui,t8-ui,t12-repair}.json`, `t11-channels/{joint-cases,done-claim}.json`, `t7-ui/owner-retest.json`, `t4-finish/task-4-documents.json`, `t9-lifecycle/task-9-lifecycle.json`, `t10a-package/task-10-package.json`; product files named in the rows.
