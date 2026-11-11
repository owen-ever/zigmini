# f-fix-web brief (verbatim scope from main, 2026-11-09)

Tree: ~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3. Same rules/browser order as the t7-ui restyle task
(takeover-worker-rules: route check first = eval printing only PI_PROVIDER/PI_MODEL, must be anthropic-subscription;
heavy commands via `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <bound> <cmd>`;
browser order Aside repl (own background tabs, reset overrides, close) -> BrowserSkill -> owned headless Chrome --mute-audio; no WebView/WebKit;
never open ~/.zigmini/data; temp folders -> macOS Trash by exact path; no commit; polite Korean evidence, ~ for home, CONFIRMED/GUESS).

Read first: .omo/evidence/attachments-293/takeover/final/qa.md, verification/f3.json, final/compliance.md, verification/f1.json.

Fix, each with a failing test first:
1. D1: refused-type rows show "This gateway does not support Mac file attachments." Show the correct refused-type reason from the existing dictionaries; add both languages if a key is missing.
2. D2: @folder then Enter enters the folder but keeps the query, so the list is empty. Clear the query correctly on entering a folder.
3. D3: the open menu covers the lower tray chips and the 4-file limit notice. Fix the layout so both stay visible, keeping the skill-menu look.
4. F1 blocker B1 (plan C5, C9-1, C9-4, Q16): POST /api/attachments/:id/revoke exists but no web client calls it; caveat only in manuals. Build the owner-visible revoke action and the caveat on the sent document block where the plan says. Match the chat's existing action/confirmation style. Use revision, handle every API error, show state after revoke. Add EN+KO strings. Plan vs API conflict -> BLOCKED with the conflict.
5. F3's GUESS: a late select receipt stripping a freshly typed @. Confirm or rule out with a test; fix if real.

Write scope: web/attachments.js, web/style.css, web/i18n/attachments.js, web/app.js only if required, test/unit/attachment-compose*,
test/mutation/attachment-compose.test.ts, .omo/evidence/attachments-293/takeover/f-fix-web/**. Others edit src/attachments/ and android/.
Keep the owner-verified IME guard and the restyled look unchanged; name any step that needs a re-check.
>=20% of new cases = mutation surveillance with a fresh seed (existing runner, record seed/mutants/survivors; scratch full enumeration pattern in t7-ui/scratch).
Run the compose command (bun test test/unit/attachment-compose.test.ts test/unit/slash.test.ts test/unit/reference-upload-web.test.ts) and `bun run typecheck` through the test heavy slot.
Capture fixed states at desktop(1440x1000) and mobile(390x844), dark and light, on the isolated gateway
(`bun test/fixtures/attachments/runtime/browser-world.ts <stop> <state.json>` through the heavy test slot, clean env; stop via stop file; captureMenus pattern in t7-ui/aside-repl.log). Look at them.
Update docs (EN+KO same change) if the revoke action is user-visible. DoneClaim at .omo/evidence/attachments-293/takeover/f-fix-web/done-claim.json.
Return one line: DONE path or BLOCKED exact reason.

## Progress log (append as work proceeds)
- [x] route check (anthropic-subscription / claude-fable-5-1, CONFIRMED)
- [x] review files read. Key facts:
  - D1: web/attachments.js reason(code) resolves native refused reason `unsupported` (host/document-reader/HostSelector.swift:119) to `documents.unsupported` = gateway-wide message. Fix: row reasons must not collide with documents.unsupported; map entry reasons via a row-specific key (e.g. documents.reason.unsupported / documents.reason.<code>) with EN+KO text ('Not a supported file type' etc.), fallback documents.disabled.
  - D2: choose() on a directory calls list(row.entryToken) only (attachments.js ~183); list uses query: p.query ?? p.span?.query (~194) so the typed @folder query stays. Fix: on entering a folder set p.query = "" (and span query no longer applies); also clear the typed @query span from the textarea? QA expects the list to show files; the textarea `@many` remaining was also noted - decide: replace the span like a selection? (plan: only successful selection removes the span). Minimal: clear p.query to "" so listing ignores the span query; keep text.
  - D3: .host-file-menu absolute bottom: calc(100% + 6px) covers #document-tray lower chips and #document-note. Fix within skill-menu look: reserve space (e.g. menu bottom offset above tray) or move tray/note above the menu; measure with elementFromPoint in captures.
  - B1: POST /api/attachments/:id/revoke exists (src/attachments/api.ts); no web caller. Need revoke action on sent document block (sentDocumentBlock in attachments.js) separate from discard, confirmation in chat style, revision (expectedRevision), handle every API error, show revoked state + Q16 caveat (downloaded copies are not recalled). Docs EN+KO if user-visible.
  - F3 GUESS (D4): fast re-typing race: late select receipt -> context.selected(draft, item.span) -> replaceAttachmentQuery(text, span) only replaces if text.slice(span) === span.raw, so a freshly typed different @ is not stripped unless identical raw at same offsets -> write a test to confirm.
- [x] plan/API facts: plan C5 (lines 200-207): revoke denies future read releases, cancels not-yet-consumed delivery, PRESERVES the user message with an unavailable chip; cannot recall bytes already supplied/downloaded (caveat). C9-1 (249-252): UI action that turns off a selected attachment connects to 293 grant revoke. C9-4 (280-283): revoke blocks original reads/export before commit; do not display that past delivered copies were erased. Q16 (332): downloaded copy caveat shown. API: src/attachments/api.ts:116,134 POST /api/attachments/:id/revoke -> service.revoke(principal, id, body) (body like discard: { expectedRevision }); store errors: attachment_revoked 410, attachment_not_found 404, attachment_cas_conflict (revision), attachment_not_ready; existing i18n documents.revoked = Unavailable/사용 불가. Web sent block = sentDocumentBlock(documents) in web/attachments.js (~line 112) rendered by app.js for message attachments (grep sentDocumentBlock in app.js). NEXT: read src/attachments/service.ts revoke() for exact error set + response shape; read app.js sentDocumentBlock call site and an existing confirm pattern (grep 'confirm(' / 'text-btn' delete flows in app.js); then implement revoke button + caveat in sentDocumentBlock with GET status -> POST revoke {expectedRevision} -> re-render state 'revoked' + caveat text; EN+KO strings documents.revoke / documents.revokeConfirm / documents.revokeCaveat / documents.revokedNote.
- [x] service.revoke(principal, id, body) at src/attachments/service.ts:336-339 calls attachments.revoke(scope, body.grantId, body.expectedRevision, gate) -> body needs { grantId, expectedRevision } (grantId comes from the sent document d.grantId; revision from GET /api/attachments/:id status). Read lines 336-350 + store.revoke for the exact error codes before coding. app.js:1100 renders sentDocumentBlock(e.data.attachments) inside the message body; chat confirm style = window confirm(t(key)) (app.js:2532, 5256) -> use confirm(t("documents.revokeConfirm", { name })). sentDocumentBlock needs a request port: pass hostFileRequest via a module-level setter or import hostFileRequest directly inside attachments.js (same module) - it is defined there, so call it directly; keep the fake-DOM tests able to stub it (export a small injectable `documentActions` or accept an optional request arg).
- [x] D1/D2/D3/D4(F3)/B1 implemented red-first: 01-red-before-change.log (59 pass / 8 fail), 02-green-after-change.log (67 pass). Files: web/attachments.js (entryReason, enter(), lift(), choose-time context.selected, sentDocumentRow + documentActions), web/i18n/attachments.js (EN+KO: documents.entry.*, revoke*, delivery.*, attachment_* codes), web/attachments.d.ts (DocumentActions, documentActions, sentDocumentBlock 2nd param), web/style.css (--menu-lift in the shared menu rule; .document-chip.revoked strong), test/unit/attachment-compose.machine.ts (FakeElement layout stand-ins, sentBlock harness, 7 new watchers, 3 timing assertions -> ["A"], 8 regions), docs/manual(.ko).md, README(.ko).md, docs/operator(.ko).md (how to revoke).
  - F3 GUESS D4 CONFIRMED real: receipt-time replaceAttachmentQuery strips any fresh text whose first char at the old offsets equals raw "@"; fix = consume the selector at choose() (no late rewrite). Behavior change to name for re-check: Q04 t11 replacement timing (now immediate) and the t7 F-cases where a chip is removed before its receipt (text no longer kept).
- [ ] NEXT: gates (scratch enumeration, runner fresh seed, typecheck, compose final) -> browser-world captures (4 combos: menu over 4 chips + limit notice, refused row reason, folder enter, sent block revoke) -> stop gateway, trash temp -> DoneClaim in ~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/plans/local-file-attachment-57e12875.md, sentDocumentBlock + app.js message rendering of attachments
- [ ] D1 red/green, D2 red/green, D3 red/green (+CSS), F1-B1 red/green (+docs), F3 test
- [ ] enumeration + runner (fresh seed) + typecheck + compose command
- [ ] gateway captures 4 combos, looked at, gateway stopped, temp trashed
- [ ] DoneClaim
- [x] gates: 03-machine-mutants-all (60/60 killed), 04-mutation-runner seed 722017392 (0 survivors), 05-typecheck exit 0, 06-unit-final 67 pass
- [x] captures: aside/{1440,390}-{dark,light}-{refused-row,folder-enter,menu-over-tray,sent-block,sent-revoked}.png looked at; gateway stopped (STOPPED), /tmp/f-fix-web-world-1794212697281 -> ~/.Trash
- [x] done-claim.json written and validated (2026-11-09T08:38:26.375Z)

## r1-b1r (B1-R web)
- [x] grantRevoked rendering: red r1-b1r-01 (67/2) -> green r1-b1r-02 (69 pass); enumeration 62/62; runner seed 1075965694; typecheck 0; final 69 pass
- [x] reload proof aside/r1-b1r-1440-dark-reload.png (facts in steps.jsonl); gateway stopped; /tmp/f-fix-web-world-1794215117925 -> ~/.Trash
- [x] done-claim-r1-b1r.json written (2026-11-09T09:07:11.916Z)

## r2-d5 (menu room)
- [x] --menu-room + max-height bound: red r2-d5-01 (69/1) -> green r2-d5-02 (70 pass); enumeration 62/62; runner seed 99128439; typecheck 0; final 70 pass
- [x] captures aside/r2-d5-{390-dark,390-light,1440-dark}-{files-4chips-50rows,slash-4chips}.png looked at; gateway stopped; /tmp/f-fix-web-world-1794221197395 -> ~/.Trash
- [x] done-claim-r2-d5.json written (2026-11-09T10:49:19.352Z)

## r3-d7 (limit notice)
- [x] forget() ends the limit notice below MAX_DOCUMENTS: red r3-d7-01 (70/2) -> green r3-d7-02 (72 pass, final sources); enumeration 64/64; runner seed 746272385; typecheck 0; boundary mutants 6/6 killed
- [x] no browser (tests show the note value); done-claim-r3-d7.json written (2026-11-09T11:32:07.179Z)
