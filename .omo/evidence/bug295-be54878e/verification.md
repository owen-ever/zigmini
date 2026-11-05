# Bug 295 verification ledger

## Scope and historical acceptance

Baseline: `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`.
This repair closes the data-loss case named T18-B7 and F4-B1, and the related IS-6/IS-26 shortfall in todos 11/18. The old reviews and partial plan mark remain unchanged. This ledger is new evidence, not a rewrite of their conclusions.

## Reproduction and correction

CONFIRMED by `before.txt`: two deterministic cases displayed `Role\n` instead of `UNSAVED IMPORTANT TEXT\n`. One rejected the outstanding PUT during reopen; the other rejected it before reopen. Both used the production appFunctions seam, createDraftSaver and a real isolated AgentApi/AgentFileStore/Store/Hub. New text was present in the saver immediately before rejection.

Correction: saveDraft reports failure even after its editor closes. Each saver lane retains the last request's persistence outcome. Draining a lane does not imply successful persistence. Reopen uses the latest local state on failure and does not GET the old server draft. Its existing status line shows retry guidance, replaced by the ordinary saved status after the next successful edit. The navigation token is checked again after loading the editor.

No server API, data shape, file ownership rule, Store or Hub change.

## Executed checks

| Check | Result | Evidence |
| --- | --- | --- |
| Pre-fix real-store reproduction | 0 pass, 2 fail; expected latest text, observed old text; exit 1 | before.txt |
| First corrected targeted run | 129 pass, 0 fail; compiler found recursive test inference (3 diagnostics) | after.txt |
| Test type annotation correction | 129 pass, 0 fail; typecheck exit 0 | after-2.txt |
| Added delay and raw-rejection assertions | 131 pass, 0 fail; typecheck exit 0 | after-3.txt |
| First focused mutation sample | seed 389664468; 10/13 killed, 3 survivors; failed | mutation.txt and mutation JSON |
| Corrected focused surveillance | seed 2044971743; 13/13 killed; 0 exclusions; exit 0 | mutation-2.txt and mutation JSON |
| Existing web mutation regression | seed 686014485; 24/24 killed; 0 exclusions; exit 0 | mutation-agent-web.txt and mutation JSON |
| Actual desktop/mobile recovery | Both widths passed, 14 PNGs, independent stored source/files match; exit 0 | browser-4/report.json and persisted HTTP transcripts |
| Final browser fixture with independent cleanup | Both widths, 66 checks, 14 PNGs, no failed row; exit 0 | browser-final/report.json, browser-final-run.txt, outer-cleanup and cleanup receipts |
| Final independent review | APPROVE, PASS_WITH_NOTES, no blockers | final-review.md |
| First complete gate | Units: 3900 pass, 0 fail. Contracts: seven explicit-candidate precondition failures. Overall exit 1 | test-all.txt and test-all-exit.txt |
| Corrected complete gate | Units: 3900 pass; contracts: 216 pass, 1 existing skip; 0 failures; typecheck and all split groups pass; exit 0 | test-all-2.txt and test-all-2-exit.txt |
| Final proposed-files and Git-object security scan | 0 findings; canonical baseline revision 4 verified; exit 0 | security-scan.txt and security-exit.txt |

The first mutation failure is preserved. The redundant explicit success return was removed: void was already successful by the saver callback contract, so its deletion had no observable effect. A delay scenario now distinguishes a pending save from a rejected save. A direct saver rejection scenario checks that rejection marks failure and that later success clears it. No equivalent list or test exemption was added.

New ordinary behavioral cases: four, all registered from `agent-draft-reopen.guards.ts` and used by the mutation runner (100% surveillance). The mutation runner's own aggregate test is not counted as a product behavior case. Its scoped regions include the changed app recovery decision and saver outcome handling.

## Existing regression coverage

`after-3.txt` runs the unchanged `agent-web.test.ts` and `agent-api.test.ts` together with the new cases. Existing cases cover B1 creation/upload ownership, B2 per-draft pending-file ownership, B3 preview owner disposal, B4 pending/expired/flushed save ordering, B5 navigation away, and B6 bounded pending-save recovery. They also cover save-before-create, draft_closed, raw YAML preview and late preview failure. No existing assertion was deleted, skipped or weakened.

## Integration handoff

The product, browser, independent review, full-suite and proposed-files security gates have passed. The authorized next step is one dev integration of this verified repair. Its commit/merge/remote SHA and final cleanup are recorded in the work's final delivery receipt, because this file is part of the pre-merge commit. A final scan after committing also covers the new commit and final evidence files.

## Browser evidence and fixture review

CONFIRMED: `browser-4/desktop-persisted.http.txt` and `mobile-persisted.http.txt` return HTTP 200, source containing `NEW UNSAVED BODY\nNEXT EDIT`, and exactly `new.txt` with size 8. Each screen recorded the held PUT before delivery, old real server data, no extra stale draft GET during reopen, local recovery, and the next actual successful PUT. The saved status replaced the warning.

The parent directly opened both widths' warning, recovered-body and saved PNGs. The Korean failure/action text is fully visible, wraps without clipping, and uses the existing warning status style. The recovered textarea shows the new body. The saved screenshot shows the success status and new.txt. Filename display is visual; size preservation is proved by the actual PUT and independent GET, not invented screenshot content.

Earlier unsuccessful runs remain: browser/ had a 13-character test draft id rejected by the real API; browser-2/ omitted top-level await in the Aside program and produced no checks; browser-3/ reached the real UI but its test-only direct fetch call lacked Window binding. The parent fixed only the fixture and preserved each failure artifact. All three runs stopped their isolated servers and moved roots to Trash. The first run's Finder account-name wording was redacted; its exit and cleanup result remain.

The fixture reviewer identified H1 (evidence-write error could skip server.stop), H2 (REPL interruption lacked external tab cleanup), and M1 (prose-dependent wait trigger). The parent added a nested finally around server.stop, recorded unique owned-tab URL selectors before REPL launch, and added independent post-REPL cleanup restricted to those selectors. The pending-reopen trigger now observes a nonempty status region with no editor, not Korean wording; guidance meaning is checked from actual captures.

`cleanup-probe/` deliberately opens/emulates an owned tab without the inner finally. Its scenario correctly fails rather than claiming product acceptance. The independent cleanup reports zero remaining owned tabs, server.stop completes, and both roots move to Trash. A separate exact-id Aside attachment check returned `No open browser tab found` for the probe's recorded target, confirming that the CLI had already released that tab. This is cleanup evidence, not a passing product scenario.

The final browser run repeats the product sequence with that cleanup revision and passes. Both independent cleanup invocations exit 0 with no remaining owned targets. The reviewer correctly notes that the probe did not dynamically exercise the outer loop with a surviving tab; that branch is inspected code, not a claimed dynamic pass.

The parent received actual execution exit 0 for after-3, browser-4 and browser-final from the tool completion events. Their tee transcripts omit the subsequent shell exit marker; the tool receipts, not an invented marker in those files, establish those exit codes. The exact final browser invocation uses `.omo/evidence/bug295-be54878e/browser-final`, as the first line of browser-final-run.txt records. The fixture's generated exactInvocation field still names its default browser directory; it is non-authoritative for this run.

Source Git blob fingerprints after the final code review:

- `web/app.js`: `aa5d914b3e986eb62d5dfbc43a749d0ece1c3552`
- `web/agents.js`: `f3cbb7d79760dde150a7fa7efeacb87de7cefeb8`
- `web/agents.d.ts`: `521caf577402c4c8d2f73017d12ce23e5a71a9d5`
- `web/i18n/agents.js`: `82869ae2c05c8d975b3e290a33a1c983323a9d08`

The scoped source/test/docs whitespace check exits 0. The whole evidence check reports original HTTP CRLF and transcript trailing whitespace; those generated source receipts are preserved rather than presented as a clean whole-diff check.

The corrected complete gate supplied the immutable existing test OMO candidate through `ZGW_OMO_BIN`. All seven prior failures were absent. The existing skipped case is `packaged beta7 live-old/schema10 update preserves real registered state and completes`; this repair did not add or change a skip. Total completed checks were 3900 unit cases and 216 contract cases. Source tree still contains origin/dev `1bffaf35`; no engine pin or installation changed.

## Contact matrix

| Reference | Provider / consumer | Contract | Compatibility / owner | Verification |
| --- | --- | --- | --- | --- |
| Baseline 1bffaf35, this work plan.md | createDraftSaver / openDraft | settle(id): Promise<boolean>; false is failed persistence, null is the reopen wait deadline only | Internal web contract; parent owns web/app.js, web/agents.js and declaration; no server consumer | Four new guards, existing B1-B6, focused mutation |
| Baseline 1bffaf35, collaboration work 5b22e7fc context supplied in command 1 | AgentApi / web editor | PUT/GET draft source and file name/size shape | Unchanged; no Store/Hub/collaboration edits | Real API storage assertions |
| Prior attempt-5 f71588b5 / final F4 d2c14363 | Historical review / new acceptance | Failed pending save must preserve newest local data and next-edit persistence | Earlier evidence remains read-only; implementation blob fingerprints above, final commit SHA in delivery receipt | before.txt, after-3.txt, browser-final/report.json and final-review.md |
