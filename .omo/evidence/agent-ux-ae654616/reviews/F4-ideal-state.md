# F4 - Ideal-state fidelity

Date: 2026-11-05
Reviewer: omo-native-gate-reviewer, st_01a1abd1
Candidate: d2c143631a0d3ec6a7e632320d535606ce01b727
recommendation: REJECT

## Decision

All 27 IS rows have been mapped to their delivering todos and inspected evidence. **24 are met; 3 are partially met (IS-6, IS-18, IS-26); none is wholly absent.** This is not approval of the plan or todo 18. The create-and-upload behavior in IS-7 works, but its delivering todo 18 remains partially complete because failed autosave during reopening loses newer draft text and file metadata (bug 293). That failure is reproduced below, not accepted from the earlier review's conclusion.

The second gap is evidentiary: the Success criteria table explicitly requires `test-all.txt` for IS-18 through todo 27. That artifact was absent from both owner and integration evidence directories when checked. The MEMORY behavior itself passes an independent focused test. Do not describe the missing full-suite artifact as a MEMORY implementation defect.

### blockers

| ID | violatedCriterion | Observation and required outcome | evidencePointer |
| --- | --- | --- | --- |
| F4-B1 | IS-6; IS-26; todo 11 failed-save preservation; todo 18 draft filename/size preservation | Rejecting an outstanding autosave while reopening substitutes the old server draft without a warning. A subsequent edit overwrites the last locally retained newer text and file metadata. Preserve the newest local state and show the failed-save condition instead of treating request settlement as successful persistence. Keep todo 18 [~] until this is fixed and verified. | Candidate `web/app.js:4801-4819,4848-4861`; `web/agents.js:832-889`; independent `F4_FAILED_AUTOSAVE_REOPEN` receipt below. Earlier owner report `reviews/agent-ux-ae654616-t18-attempt-5-gate-review.md`, T18-B7, supplies the larger real-API reproduction. |
| F4-B2 | IS-18 Success criteria evidence column; todo 27 acceptance | Required `test-all.txt` was missing. Supply the completed integration full-suite receipt, including the MEMORY regression, before closing this evidence row. A passing narrow test is not the promised full-suite receipt. | Missing `I/.omo/evidence/agent-ux-ae654616/test-all.txt` and `O/.omo/evidence/agent-ux-ae654616/test-all.txt` (both direct reads returned ENOENT). Owner ledger line 94 says the todo 27 final gate was started separately. |

## Original intent and desired result

originalIntent: Make agent creation, editing, file handling and conversation identity understandable and reliable on desktop and phone widths. Operators should recover unfinished work, upload material during creation, know when definition changes need a new session, and retrieve outputs without specifying every uploaded filename to the agent.

desiredOutcome: An operator can create an agent, select several files, resume a draft from another device, converse using the agent's own identity, apply a changed definition with one confirmed action, and download its outputs. Permission explanations, the first-use tour, and English/Korean documentation must agree with those behaviors. Source material stays read-only to the agent; file deletion is recoverable and later cleanup requires operator selection.

userOutcomeReview: The ordinary creation/upload/conversation/output sequence is delivered. Recorded native requests contain the file list, actual file tools read source and write outputs, and the UI shows/downloads the results. Definition application and identity changes have specific lifecycle and UI evidence. The failure-recovery promise is not yet delivered: reopening after a failed pending autosave can silently discard work. This matters directly to the operator, even though the normal desktop-to-mobile reopen and upload scenarios pass.

Intent was reconstructed from the supplied task, the full owner plan, its Success criteria table, and the common execution brief. The original end-user conversation was not supplied.

## Path conventions

- `O` = `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616` (owner).
- `I` = `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-int` (read-only integration).
- `E` = `I/.omo/evidence/agent-ux-ae654616`.
- `W3` = `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w3b/.omo/evidence/agent-ux-ae654616`.
- `T23` and `T25` = the corresponding `feat-agent-ux-ae654616-t23` and `feat-agent-ux-ae654616-t25` worktrees' `.omo/evidence/agent-ux-ae654616` directories.
- Production/test paths without a root are candidate paths under `I`, also present in the disposable pinned checkout during execution.
- `met` means the scoped behavior agrees with inspected production code and the specified proving artifacts. It does not mean every historical QA run was independently rerun. `partially met` names either a concrete behavior failure or explicitly missing required evidence.

## Per-IS fidelity table

| IS | Delivering todo(s) | Delivered behavior and proving test / QA artifact | Verdict |
| --- | --- | --- | --- |
| IS-1 | 1, 8 | `src/agent/files.ts` fills schema 1 on create/save; registry marks schema hidden and editor omits it. `test/unit/agent-files.test.ts`, `agent-definition.test.ts`; `E/task-1-schema.txt` records schema-less POST/PUT and schema 2 rejection. `E/task-8-qa.txt` records absent field in both languages and saved schema retained. | met |
| IS-2 | 9 | Four-part role guide and example placeholder are present; the agent-specific nickname instruction yields to the role instruction while main retains its rule. `src/profile-prompt.ts:43-53`, `host/omo-bridge/agent-control.ts:305-307`; `E/task-9-qa.txt`; `test/unit/profile-prompt.test.ts:190-213`. Viewed `W3/task-18-mobile-390-queued.png`, including the expanded four-part guide. This proves prompt construction, not a guarantee about arbitrary model compliance. | met |
| IS-3 | 8 | Both requested rule labels are in `web/i18n/agents.js:43,108`; `E/task-8-qa.txt` records the actual English and Korean switch labels. | met |
| IS-4 | 8 | `renderForbiddenRow` renders disabled switches with a visible shared explanation and `aria-describedby`; it does not write forbidden tool fields. `web/app.js:5492-5528`; `E/task-8-qa.txt` desktop/phone refusal and saved-source checks. | met |
| IS-5 | 10 | Installed-skill checklist, saved uninstalled values, unchecking and 503 retry are implemented. `renderSkillsControl` and `skillOptions`; `test/unit/agent-web.test.ts` todo 10 cases; `E/task-10-qa.txt` includes actual saved skill values and read-only preservation under 503. `E/e2e/desktop-01-create.png` visibly shows the checklist. | met |
| IS-6 | 6, 11; interacting todo 18 | Gateway draft API and successful desktop-close/mobile-reopen work: `E/task-6-drafts.txt`, `E/task-11-qa.txt`. But a rejected save during reopen discards newer local content and metadata, reproduced at d2c14363. The retained cache is overwritten on the next edit. See F4-B1. | partially met |
| IS-7 | 18, using 2/14 | Create screen accepts files; successful creation precedes upload, and failed creation retains the queue. `E/task-18-qa.txt`, `E/task-14-17-fix-qa.txt`; `test/unit/agent-web.test.ts` creation ownership and before-create upload guards; `E/e2e/report.json` three queued/three saved at both widths. Viewed W3 create/queued captures and `E/e2e/mobile-03-created.png`. **The literal IS-7 upload behavior is met; todo 18 as a whole is not closed.** Its failed-reopen filename/size gap belongs to F4-B1, not a claim that all upload paths fail. | met |
| IS-8 | 4, 15 | Source/output paths are visible code tags and match the extension's per-turn block. `web/app.js:5595-5614`; `E/task-4-files-prompt.txt`, `E/task-15-qa.txt`; viewed `W3/task-18-desktop-1440-created-done.png` and `E/e2e/mobile-03-created.png`. | met |
| IS-9 | 2, 14 | Multiple selection/drop, per-file progress/done/error and retry, sequential XHR uploads, and preflight oversize rejection are implemented. `uploadWithProgress`, `runAgentUploads`; `E/task-14-qa.txt` and `E/task-14-17-fix-qa.txt` include refusal/retry and other-file continuation. Viewed W3 task 14 desktop zone, mobile completed row and task 18 completed rows. | met |
| IS-10 | 13, 15 | Unchanged save avoids PUT or compares returned SHA; upload messages and file note explicitly say immediate use/no new session. `E/task-13-qa.txt`, `E/task-15-qa.txt`; `test/unit/agent-web.test.ts` saveOutcome/uploadedLine cases. Viewed immediate-use notice in `E/e2e/mobile-03-created.png`. | met |
| IS-11 | 2, 16 | File delete/archive/restore and collision naming work. Collector ages entries by deletion timestamp, excludes 29-day/exact-30-day entries, and uses operator-confirmed Trash action after 30 days. `src/agent/api.ts` fileAction; `src/housekeeping/collectors/agent-file-trash.ts`; `test/unit/housekeeping-collectors.guards.ts:208-245`; `E/task-16-qa.txt`, `E/task-2-fix-qa.txt`. | met |
| IS-12 | 14 | Styled picker, dashed drop zone, progress rows and phone-sized button match the existing text-button, muted text and background/color-token vocabulary. `web/DESIGN.md`, `web/style.css:764-793,821-826`; directly viewed `W3/task-14-desktop-1440-zone.png`, `task-14-mobile-390-drop-done.png`, `task-18-desktop-1440-created-done.png`, `task-18-mobile-390-queued.png`. No exposed native file input, clipping or overlap in the shown upload sections. | met |
| IS-13 | 20 | Non-button `role=status` text, visible non-hover explanation, and highlighted/new-label session button exist. `web/index.html:63-68`; `E/task-20-qa.txt` and `E/e2e/report.json`; directly viewed `E/e2e/mobile-06-stale.png`. The phone explanation and highlighted button are simultaneously readable. | met |
| IS-14 | 3 | Uses extension-reported SHA, post-rotation durable applied record, mixed/unknown state, and separate fresh/reattached/resumed decisions. Inspected `src/hub.ts` integration diff and `src/agent/api.ts:105-118`. `E/task-3-stale.txt` contains model/thinking races, gateway reattach and native cold-resume receipts; `test/contract/agent-session-resume.contract.test.ts` and session guards cover the distinctions. | met |
| IS-15 | 21 | Changed/stale editor offers Apply now with confirmation; `open:true` opens immediately and success requires the matching applied SHA. `src/main.ts:574-597`, `src/hub.ts:1386-1392`; `E/task-21-web-qa.txt` covers cancel, success, running turn, mismatch and failed open; `E/e2e/report.json` records one extra open, unchanged prompt count and matching SHA at both widths. | met |
| IS-16 | 19 | Agent bubble name/icon and sidebar profile follow the selected conversation; main retains its own identity and missing agent icon falls back to a letter. `E/task-19-qa.txt`, `task-19fix-qa.json`; `test/unit/agent-web.test.ts` identity cases. Viewed `E/e2e/mobile-06-stale.png` with agent-named bubble/avatar and header. | met |
| IS-17 | 4, 26 | Same-session turns get refreshed source/output lists. `E/task-4-files-prompt.txt`; `test/unit/agent-control.test.ts` turn-between-upload test. Inspected `E/e2e/model-requests.json`: unnamed material request and three source paths in `<agent-files>`. `native-events.json` records `read source/alpha.txt`; report and captures show the output/download. The fake model is scripted, as the plan requires; this is not evidence of unprompted reasoning by a live provider. | met |
| IS-18 | Existing memory regression, confirmed by 27 | Independent pinned run of `definition behavior and MEMORY remain snapshotted while identity refreshes each turn` and `an over-cap starting MEMORY emits a warning and omits the snapshot`: 2 pass, 0 fail, 9 assertions, exit 0. Production reads MEMORY at session start. **Required `E/test-all.txt` is missing**, so the specified success-evidence row is incomplete despite delivered behavior. See F4-B2. | partially met |
| IS-19 | 5, 15 | Missing successful daily write raises a next-turn reminder; successful tool result clears it, KST rollover is covered, API exposes latest daily filename and editor displays it. `host/omo-bridge/agent-control.ts:302-307,367-382`; `src/agent/api.ts:130-143`; `E/task-5-write-scope.txt`, `E/task-15-qa.txt`; agent-control/API tests. Gateway does not author the daily note. | met |
| IS-20 | 2, 17 | Outputs show filename, size, timestamp and download; turn completion refreshes the current editor. `web/app.js:5644-5687`; `E/task-17-qa.txt` includes actual 200/body/header and missing-file error, plus event-driven refresh. `E/e2e/report.json` independently ties the generated summary to downloaded bytes. | met |
| IS-21 | 5 | Canonical/lexical write checks restrict writes to outputs, notes and MEMORY; source, outside paths, sibling-name prefixes and dotdot are refused. Inspected `agent-control.ts` writable/pathDenial/tool_call. `E/task-5-write-scope.txt` admission matrix and native-write receipt; agent-control guards exercise aliases/boundaries. | met |
| IS-22 | 7, 22 | Conflict returns the live ID, explains it in Korean/English, and offers a non-overwriting new-ID restore. `src/agent/api.ts` restoreAs/restore routes; `web/app.js` restoreAgent/restore notice; `E/task-7-restore.txt`, `E/task-22-qa.txt` actual 409/new-ID and failed retry cases. | met |
| IS-23 | 23 | Seven ordered interactive steps, local first-use flag, replay from Settings, safe Next for new-session, skip/Esc and keyboard containment are delivered. Inspected `web/tour.js`, index replay control and `E/task-23-qa.txt` full desktop/mobile and keyboard matrices. Viewed `T23/task-23-desktop-1-input.png` and `task-23-mobile-6-agent-create.png`. | met |
| IS-24 | 12 plus integration preview fix | Can/cannot reflects server-evaluated current editor text, including defaults, raw YAML/anchors and cleared overrides; failed/stale previews are not reported as current permissions. `E/task-12-fix3-qa.txt`, `E/task-int-preview-qa.txt`; `test/unit/agent-web.test.ts:556-617` real server comparison. Viewed `E/task-int-preview-desktop.png` with empty identity fields and ready permissions. Older E2E create capture predates this fix and is not proof for this row. | met |
| IS-25 | 24 | Design section 7.3 explicitly describes future handoff through existing src/trust input, upload/list injection and outputs retrieval, with three compatibility reasons. `docs/agent-sessions-design.md:311-323`; `E/task-24.txt`. No handoff implementation is claimed. | met |
| IS-26 | 13; interacting 11/18 | Explicit save refusal/network errors retain input and have readable EN/KO messages (`E/task-13-qa.txt`, real gateway-off case). **Autosave rejection during reopen is an exception:** input is replaced and the warning is absent. Broad preservation promise therefore fails in the reproduced F4-B1 path. | partially met |
| IS-27 | 25 | Both manuals section 2.11 and paired README agent bullets describe new editor, drafts, uploads, outputs, apply controls, identity, notes, restore and tour. Inspected both manuals and README diff; `E/task-25.txt` contains doc checks and diagram parse. Directly viewed `T25/task-25-diagram-en.png` and `task-25-diagram-ko.png`: four-node flow renders in each language. | met |

## Independent reproduction at d2c14363

The integration worktree's HEAD matched the requested full SHA. Its tracked files were clean; pre-existing untracked evidence and `node_modules` were left alone. For execution I created the requested detached `$TMPDIR/f4` checkout and linked `node_modules` to the main checkout's installed dependencies.

### F4-B1: failure is still present in the candidate

Executed the production `saveDraft`, `setDraftStatus` and `openDraft` via the repository's existing `appFunctions` seam, with the actual `createDraftSaver`, draft serialization and editor-state functions. The transport was a controlled in-memory draft store, not an actual HTTP server; the view adapter constructed the normal editor state from the returned draft. This isolates the client persistence/reopen decision. The older independent review additionally exercised the real AgentApi/Store path; it was corroboration, not the oracle for this reproduction.

1. Store `OLD BODY` with metadata `old.txt`, 3 bytes.
2. Open local state `NEW UNSAVED BODY` with `new.txt`, 8 bytes.
3. Flush autosave while holding its PUT; clear the open editor as navigation does.
4. Call production `openDraft` and reject that PUT with `network disconnected`.
5. Observe the reopened editor and status, then make an ordinary next edit and allow saving.

Observed receipt (exit 0 means the assertions reproduced the defect, not acceptance):

```json
{
  "scenario": "F4_FAILED_AUTOSAVE_REOPEN",
  "reopened": {
    "body": "OLD BODY\n",
    "files": [{"name":"old.txt","size":3}],
    "status": "",
    "cachedBody": "NEW UNSAVED BODY\n"
  },
  "afterEdit": {
    "source": "---\nname: Draft\ndescription: Demo\n---\nOLD BODY\nNEXT EDIT\n",
    "files": [{"name":"old.txt","size":3}]
  },
  "reproducedDataLoss": true
}
```

The mechanism matches the receipt: `saveDraft` catches the failure, and when the originating editor is gone it returns without showing a warning. The saver also converts rejection to settlement. `openDraft` treats any settlement as success, uses local state only for the timeout branch, fetches the stale server copy and clears the status. A following edit replaces the lane's `last` state. No fixed sleep or browser was used; one explicitly rejected promise controlled the failure.

IS-7 is intentionally not declared broken merely because its todo is [~]. Picking files and uploading after successful creation have direct success and refusal evidence. The lost filename/size list is nevertheless a concrete todo 18 shortfall and must remain attached to F4-B1.

### Executed checks and limits

- The defect probe above ran once in the pinned checkout and exited 0 with the reproduced bad state.
- Directly observed MEMORY check: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-control.test.ts --test-name-pattern 'definition behavior and MEMORY remain snapshotted|over-cap starting MEMORY'`. Result: **2 pass, 0 fail, 37 filtered, 9 assertions, exit 0**, 150 ms.
- A broader focused suite was started once in background as `bash_3`, targeting agent-api, agent-files, agent-definition, agent-control, agent-session, agent-web, tour-web, profile-prompt and housekeeping-collectors unit tests. Only its initial passing output was returned. This tool surface exposes neither monitor nor bash_output, and no final receipt arrived. A subsequent exact process lookup found no running command. **Its final count/exit status is unavailable; no pass claim in this report relies on it.** The narrow MEMORY command supplied an observable result for that criterion; it was not a retry to turn a known failure green.
- No browser tabs, live provider calls, full test:all, fresh mutation campaign or new native-engine run were performed by this reviewer. Recorded QA/native artifacts were inspected instead.
- Cleanup succeeded: `trash "$TMPDIR/f4"`, then `git worktree prune --verbose` reported only removal of `worktrees/f4`; receipt `F4_CHECKOUT_TRASHED_AND_PRUNED`. No implementation files were edited.

## Visual fidelity and artifact provenance

IS-12 was judged visually, not by CSS class counts alone. Desktop task-14 shows a styled button in a dashed upload area using the same panel typography/colors as nearby controls. Phone task-14 shows a full-width picker and a named completed row with a bar. Task-18 confirms the same component in creation and after creation, with queued/done state text and area headings. These match the `text-btn`/token contract in `web/DESIGN.md`; the viewed mobile sections are contained in the viewport. Historical task-14 captures still have the pre-todo-15 ungrouped file tree. They prove the component, not the final area layout; task-18 and E2E captures prove the latter.

The E2E report has concrete upload, read, download and applied-SHA measurements. I inspected its actual model request and native read event rather than accepting `pass:true` alone. The user request contains no filename. The request block lists alpha, beta and gamma; the scripted model calls read on alpha. The scenario tests file discovery plumbing, not semantic summarization of all three files by a live model.

The existing `E/e2e/report.json` is older than the final fixture safety update: it lacks the new `production agent changes have verified provenance` check, and the corresponding `production-agent-changes.json` is absent from its directory listing. Its create capture also shows the old unavailable capability preview, whereas the later integration preview capture shows the fix. This is an exact freshness limitation, not evidence that the upload/read/output behavior regressed. A final E2E receipt should identify the reviewed revision; this F4 report does not certify the final fixture's production-provenance check.

## Direct remove-ai-slops and programming pass

Loaded `remove-ai-slops/SKILL.md`, `programming/SKILL.md` and `programming/references/typescript/README.md` from `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied their review criteria directly to the inspected integration diff, test assertions and production paths. The assignment permits only this report, so their cleanup/refactoring workflows were not executed. In particular, style/module-size preferences cannot create blockers unrelated to a stated success criterion.

| Criterion | Direct assessment |
| --- | --- |
| Excessive/useless tests | Many new `agent-web.test.ts` cases combine several outcomes and repeatedly pin source snippets. Counts therefore overstate independent behavioral assurance. The async reopen test at 1581-1653 exercises moved-on and timeout, but omits the failed-save case that this review reproduced. This omission matters through F4-B1, not an arbitrary coverage percentage. |
| Deletion-only / requested-removal tests | `agent-web.test.ts:552-553` checks only absence of `defaultsSource`; several nearby source-absence assertions prove a removed spelling rather than the replacement behavior. NOTE: retain the real raw-YAML/server-field comparisons as the evidence of correctness instead. |
| Tautological / implementation-mirroring tests | Source strings such as `agent-web.test.ts:278-289` certify exact wiring text. `profile-prompt.test.ts:198` compares the assembled suffix to the same production builder, which alone cannot prove correct override semantics. The real API persistence and controlled promise tests are stronger evidence. |
| Prose pins | `profile-prompt.test.ts:190-213` hardcodes full natural-language prompt sentences; role-guide tests also pin prose fragments. These are maintenance/false-confidence findings under programming. The plan itself requests a prompt-fragment check, so they are recorded here as NOTE rather than inventing a new IS failure. Inspect the actual precedence instruction instead of treating phrase equality as model behavior. |
| Unnecessary extraction/parsing/normalization | The server preview uses the existing authoritative definition parser, resolving real YAML/defaults mismatches rather than inventing another browser YAML parser. Archive filename encoding has a demonstrated filename-length/control-character requirement. File-list escaping addresses actual tag/line injection. No speculative replacement is requested. |
| Async correctness and error types | Save completion is represented as void/settled instead of a persistence outcome, losing the distinction needed by reopen. This is the concrete F4-B1 root cause. Ownership checks for other editors/uploads and late definition reports are present; no demand for unrelated architectural changes. |
| Hidden cost / maintainability | `createDraftSaver` retains whole last editor states, including File objects, after settlement; its comment calls them small lane objects. That is a resource-cost NOTE, not an observed budget failure. Existing large app/agent modules and extensive chronological comments increase maintenance burden but do not independently violate an IS row. |
| Scope and boundary discipline | New HTTP inputs and filesystem paths are checked at their boundaries; code uses existing project patterns rather than adding dependencies. Read-only source and operator-confirmed Trash behavior are preserved. No Android or future handoff implementation is part of the reviewed diff. |

Peer-review coverage check: the fully inspected owner `reviews/agent-ux-ae654616-t18-attempt-5-gate-review.md` explicitly covers both skills, excessive/deletion-only/tautological tests, prose pins, extraction/parsing, async correctness and maintenance cost. It also identifies the missing failed-save case. No current standalone F2/code-review report was supplied or present in the inspected owner/integration review listings, so equivalent **whole-integration** coverage cannot be confirmed. That is an input gap/NOTE, not a substitute for the direct pass above and not an additional IS blocker.

## Adversarial coverage assessment

- Malformed input: inspected schema 2 rejection, invalid drafts/IDs, file path/link denial, invalid archive times, download errors, and preview invalid-YAML cases in actual API/QA artifacts and production checks.
- Prompt injection: inspected file-list escaping and the test for closing tags built across directory names; listing contains names/sizes, not file contents. No new claim about model resistance to arbitrary document instructions.
- Cancel/resume and stale state: native cold-resume/reattach receipts distinguish retained controls from newly read definitions. Draft close/reopen under rejected persistence was reproduced and fails. Upload/create ownership and late preview tests cover separate UI navigation races.
- Repeated interruptions: reviewed earlier draft/preview ownership regressions and tour replay/skip matrices; no new extended stress campaign was run.
- Hung operations: draft reopen has a bounded timeout/local fallback, but that path is not failed-persistence handling. The defect probe used explicit completion rather than time luck.
- Misleading success: did not equate `pass:true`, capture counts, a source-text pin, or a defect-probe exit 0 with complete user-outcome approval. Historical failing contract output in task-3-stale is followed by its corrected API receipt, not silently ignored.
- Dirty worktree: candidate execution used a detached throwaway checkout; unrelated untracked integration artifacts were not changed.

## Checked artifacts and exact evidence gaps

Checked directly:

- Full owner plan and Success criteria; full owner common brief; ledger final-wave entry; integration revision/status and base-to-candidate change inventory.
- Production source portions and diff named in the table, complete `src/agent/api.ts` and `host/omo-bridge/agent-control.ts`, relevant saver/reopen, editor, upload, file, restore and tour code, both manual agent sections, paired README diff and handoff design section.
- `E/task-1-schema.txt`, `task-2-fix-qa.txt`, `task-3-stale.txt`, `task-4-files-prompt.txt`, `task-5-write-scope.txt`, `task-6-drafts.txt`, `task-7-restore.txt`; task 8/9/10/11/13/15/16/17/19/21/22/23 QA passages and task 12 fix/integration-preview evidence cited above; task 14/18 QA check passages; task 24/25 document evidence.
- `E/e2e/report.json` in full, the first recorded request in `model-requests.json`, read-event records in `native-events.json`, fixture assertion/cleanup code, and the actual screenshots explicitly named in this report. Other captures named by historical transcripts were not all opened.
- Existing MEMORY test, representative agent-web async/preview/source-pin tests, profile-prompt tests, housekeeping file-trash guards, and the prior todo 18 attempt-5 gate report.

Exact gaps:

1. Required full-suite `test-all.txt` is missing in owner and integration evidence: F4-B2. The separate todo 27 gate may still provide it; this report does not predict its result.
2. Current standalone integration code-review report and a dedicated notepad path were not supplied. Owner `.omo/notepads` lookup returned ENOENT. Ledger and common brief were available instead.
3. Existing E2E report does not contain the final production-agent provenance check/artifact. Older create capture predates the preview fix; later dedicated preview evidence was used for IS-24.
4. No fresh browser/native/manual test was run here because this assignment prohibited browser tabs and primarily requested an artifact fidelity audit. Viewed images are historical evidence, not new captures.
5. The broader background unit run's final receipt could not be collected with the exposed tools. It is explicitly not counted as passing. The independently observed two-test MEMORY result and failed-reopen reproduction are recorded above.
6. No JS eval/toolkit-status, todo, monitor or bash_output tool is exposed in this child. The user's explicit F4 report destination supersedes the generic attempt-directory fallback. This is the only authored report artifact.

Follow-up required before all ideal-state rows can close: resolve bug 293 with rejection-during-reopen persistence evidence, preserve todo 18's partial status until then, and attach the completed integration full-suite evidence for IS-18/todo 27. Do not weaken the IS wording to mark the existing data-loss behavior complete.
