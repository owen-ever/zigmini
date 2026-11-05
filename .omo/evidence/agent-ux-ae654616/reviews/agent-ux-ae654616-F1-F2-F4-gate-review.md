# Agent UX final gate: F1, F2 and F4

- recommendation: REJECT
- F1: REJECT (completion evidence and release-note work remain incomplete).
- F2: APPROVE (no additional demonstrated blocking code defect; maintenance notes below).
- F4: APPROVE within the assignment's explicit T18-B7 exception. This is not a claim that the accepted draft-loss gap is fixed.
- reviewedCommit: d2c143631a0d3ec6a7e632320d535606ce01b727
- baseCommit: 15cabaaa
- reviewerTask: st_01a1abcc
- date: 2026-11-05

## Blockers

### F1-B1: Todo 24's release-note changes are absent from the integration commit

- violatedCriterion: T24-RELEASE-NOTES, plan todo 24 requires the status of bugs 283, 284 and 285 to become fixed/pending deployment and an entry under CHANGELOG Unreleased.
- evidencePointer: `CHANGELOG.md:5-20`; `docs/patch-notes-next.md:186-247`; `.omo/plans/agent-ux-ae654616.md:450-458`; `git diff --name-only 15cabaaa d2c14363 -- CHANGELOG.md docs/patch-notes-next.md` returns no paths.
- Observation: the three bug entries still say unassigned/undecided/not started. Unreleased contains their earlier bug-report entries, not the delivered agent-UX changes. The design document is updated, but that is only part of todo 24.
- Required action: the orchestrator must finish its explicitly reserved release-note portion and include it in the final reviewed integration. Worker instructions reserving those files explain the omission; they do not make the whole-plan requirement complete.
- Related accepted gap: the plan and ledger honestly disclose T18-B7. The pinned patch notes do not yet record its promised bug 293 entry. This is documentation follow-through, not a demand to fix or reopen the accepted T18-B7 defect.

### F1-B2: Todo 27's required completed full-gate evidence is unavailable

- violatedCriterion: T27-GATES, plan todo 27 requires successful mutation/full-suite command results and retained evidence, including `test-all.txt`.
- evidencePointer: `.omo/plans/agent-ux-ae654616.md:479-487`; missing `.omo/evidence/agent-ux-ae654616/test-all.txt` in both the orchestration and integration worktrees at the final artifact check; `.omo/ulw-execute/ledger.jsonl` final-wave entry explicitly dispatches gate27 concurrently.
- Observation: the integration has mutation artifacts and a newly produced ratio file, but no completed `test-all.txt`. The parallel gate worker is not presumed to have passed. My focused tests and compiler result are not substitutes for the required full gate, including security checks.
- Required action: retain the parallel worker's complete command result, explain any pre-existing failures with actual evidence, and reconcile todo 27 before claiming all 27 todos complete. This is a current evidence blocker, not a finding that the pending run failed.

## Original intent and desired outcome

originalIntent: Make web agent creation and use understandable and reliable. An operator should choose source files while creating an agent, recover unfinished creation, understand available capabilities, identify the agent speaking, distinguish immediately available knowledge files from definitions requiring a fresh session, retrieve outputs, and recover archived material. Developers should have a documented future handoff extension point without implementing it now.

desiredOutcome: A coherent desktop/mobile flow from creation and upload through filename-free material discovery, native reading/writing, downloading results and confirmed immediate definition application. New APIs must preserve the existing trusted boundary and filesystem restrictions. English and Korean UI/documentation must describe the actual flow. All promised completion artifacts must be present.

userOutcomeReview: The integrated product implements the requested editor, file, identity, application and tour flows. The inspected real-native E2E artifacts support the main upload/read/output/download/apply journey; they are not merely screenshots or summary counts. The direct focused run reproduces the main API, lifecycle, editor-controller and tour regressions on the exact integration commit. The known failed-autosave/reopen case still limits the promise of lossless draft recovery and is explicitly excepted by this review assignment. Whole-plan completion cannot yet be approved because todo 24 is partially absent and todo 27 is still missing its completed gate evidence.

## Verification performed by this reviewer

Execution used a detached checkout at `$TMPDIR/verify-f124`, created from d2c14363, with node_modules symlinked to the integration worktree. The integration worktree itself was not edited. No browser tabs were opened, attached, enumerated or closed.

1. Started the exact requested full unit command once:

   `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit`

   Bun reported 1.4.2. The tool returned background handle `bash_3` and initial passing output. The available tool set exposes neither a monitor nor a background-output reader, and no completion receipt was delivered. A later process inspection established that both the test process and its enclosing shell had exited. Its final exit code, aggregate counts and possible failures are therefore UNVERIFIED. I did not rerun the whole unit suite, respecting the request to run it once. Absence of a process is not treated as success.

2. Captured a focused run directly, using the same clean environment. Executed files were `test/unit/agent-definition.test.ts`, `profile-prompt.test.ts`, `agent-session.test.ts`, `agent-api.test.ts`, `agent-files.test.ts`, `agent-web.test.ts`, `agent-control.test.ts` and `tour-web.test.ts`: **312 pass, 0 fail, 1,768 assertions, 8 files, exit 0**. The command also named `test/unit/housekeeping-collectors.test.ts`, which does not exist and was not discovered by Bun; no collector execution is claimed from this focused run.

3. `bunx tsc --noEmit -p .`: captured **exit 0**, no compiler diagnostics. The initial background shell also scheduled this command after the full suite, but that unobserved result is not counted. The foreground compiler run recovered an observable result.

4. LSP initialization failed: workspace TypeScript 7.0.2 provides no `tsserver.js`. The compiler result above is the available type evidence.

5. Inspected integration diff, commit metadata and scoped private-path literals. All authors in `15cabaaa..d2c14363` are `owen-ever <215776236+owen-ever@users.noreply.github.com>`; inspected commit messages contain no Co-authored-by trailer. The changed agent implementation and its evidence scans found no actual home absolute path or workstation account literal. This is not a certification of the full private-baseline/Git-object gate.

6. `git diff --check 15cabaaa d2c14363` reports whitespace in retained raw evidence and the plan. No production-code whitespace problem was reported. This is a NOTE; raw HTTP CRLF and failing-test output are not a product defect or a reason to rewrite historical evidence.

7. Before cleanup, `git diff --exit-code d2c14363 -- src host web test docs README.md README.ko.md CHANGELOG.md` passed. The owned checkout was moved with `/usr/bin/trash`, registrations pruned, and its absence checked. Receipt: `F124_CHECKOUT_UNCHANGED_TRASHED_AND_PRUNED`. No source fix, test edit, commit or merge was made.

## F1: todo-by-todo delivery audit

Evidence root E below is `.omo/evidence/agent-ux-ae654616/`. Production paths refer to d2c14363, not a later worker tree. A passing scoped delivery assessment does not erase F1-B1/B2.

| Todo | Delivery inspected | Assessment |
| --- | --- | --- |
| 1 | Schema insertion in AgentFileStore, hidden registry metadata; file/definition tests and E/task-1-schema.txt. | Delivered. Unsupported schema still rejected; defaults are not rewritten. |
| 2 | File area/download/archive/restore routes, numbered collision names, strict archive decoder, outputs creation and file-trash collector. API/file tests and E/task-2-files-api.txt, task-2-fix-qa.txt. | Delivered. Selective percent encoding replaces base64url for the documented filename-length reason. |
| 3 | Extension appliedSha snapshot, fresh/attached/resumed branches, late-report owner check, API unknown-stale projection. Session guards and real-resume artifact. | Delivered. Original reattach/open-race defects are covered by the passing focused run. |
| 4 | Per-turn source/output inventory, bounded displayed entries/depth, escaping and linked-area failure warning. Control tests and E/task-4-files-prompt.txt. | Delivered. Contents are not injected. The original artifact's claim that a path cannot form a closing tag is obsolete; repaired code and regression cover composed paths. |
| 5 | Canonical write-area policy, successful-result daily tracking, outputs initialization and lastDaily. Control tests and E/task-5-write-scope.txt. | Delivered. Gateway does not author the daily note. Compaction contract now writes its permitted probe under notes/. |
| 6 | Validated draft ID/body, 64 KiB source limit, gateway storage and archive collectors. API tests and E/task-6-drafts.txt. | Delivered. Late PUTs to an archived existing draft are refused. |
| 7 | Fresh-ID restoration without replacing a live folder, hidden-conversation reuse or separate conversation. API tests and E/task-7-restore.txt. | Delivered. Boolean body validation remains. |
| 8 | Hidden schema row, renamed rule switches, prohibited tool rows and accessible explanation. Editor tests, dictionaries and task-8 QA. | Delivered. Toggle controls use role=switch; skills intentionally use checkboxes. |
| 9 | Four-part role guide, empty-body placeholder, agent-only nickname precedence sentence. Profile/control tests and task-9 QA. | Delivered. Main keeps its existing wording. |
| 10 | Installed-skill checklist, unavailable saved values, retry/read-only failure state and search. Editor tests and task-10 QA. | Delivered. Existing saved names survive failed lookup. |
| 11 | Debounced gateway drafts, reopened metadata and discard/create retirement. Real controller tests and task-11 desktop/mobile QA. | Delivered subject to the expressly accepted T18-B7 recovery gap. |
| 12 | Current-source server preview using the actual YAML parser/merge, ownership and sequence checks, failed state, nameless-create preview. API/editor tests and task-12 fix QA, task-int-preview-qa.txt. | Delivered. Raw YAML, anchors, defaults and clear-override cases are behavioral tests, not only source pins. |
| 13 | No-op save avoidance, SHA-based outcome and translated failure reasons without clearing editor on rejection. Editor tests and task-13 QA. | Delivered subject to the accepted draft-reopen exception, which is a different path. |
| 14 | Styled picker/drop zone, per-file progress/status/retry and independent sequential queues by agent. Editor/controller tests and task-14 QA. | Delivered. Late responses do not repaint another agent's queue. |
| 15 | Source/output/note areas, visible paths, immediate-upload wording and lastDaily. Editor tests and task-15 QA. | Delivered. Uploads do not enter the definition hash. |
| 16 | In-row file deletion confirmation, archive listing and restore. API/editor tests and task-16 QA. | Delivered. No replacement control. |
| 17 | Output timestamps, download responses and turn-end refresh. API/editor tests, corrected HTTP contract and task-17 QA. | Delivered. The old modifiedAt contract mismatch is repaired without dropping its path/type/size/area assertions. |
| 18 | Create-owned queued files, post-create uploads, preserved file metadata and bounded navigation-safe reopen. Editor tests and task-18 QA. | [~], honestly recorded. T18-B7 remains accepted, not approved as fixed. |
| 19 | Conversation-specific bubble/profile identity and repaint after metadata refresh. Speaker/profile code, editor tests and task-19 QA. | Delivered; main identity remains separate. |
| 20 | Noninteractive status text, visible explanation and highlighted confirmed new-session action. HTML/CSS/controller/tests and task-20 QA. | Delivered. |
| 21 | open:true validation, immediate agent opening, subscribe-before-send application watcher, SHA confirmation and authoritative list reconciliation. Session/editor tests and task-21/native E2E evidence. | Delivered. Invalid mutation equivalence exclusions are gone. |
| 22 | 409 conflict explanation, new-ID action, per-entry in-flight ownership and retry error. API/editor tests and task-22 QA. | Delivered. |
| 23 | Seven-step interactive tour in the operator's order, real targets, safe Next fallback, keyboard handling, mobile drawer, completion flag and replay. Tour tests and task-23 QA. | Delivered. Both earlier keyboard and fallback-mode defects have current regressions. |
| 24 | Updated design behavior and explicitly unimplemented handoff extension point. | Partial: design delivered; release-note portion missing, F1-B1. |
| 25 | Paired English/Korean manual and README changes, corrected Next/Skip wording, real rendered diagrams. | Delivered. Both required manual captures exist in the t25 worktree and were opened directly. |
| 26 | Isolated native gateway/engine E2E with HTTP model double, three uploads, injected inventory, actual read/write, download and application. | Delivered in the corrected t26fix artifacts. The integration e2e/ directory still contains the older report; use the corrected location identified below. |
| 27 | Mutation artifacts and current ratio file; parallel full gate. | Incomplete evidence: F1-B2. Ratio-count accuracy note below also needs reconciliation. |

### Guardrails and operator decisions

- No Android diff, schema bump, file-replacement API/button or main-to-agent handoff implementation was introduced.
- Source-field order and origin presentation remain; corrected inherited values serve accurate previews/rows rather than redesigning those controls.
- Rule switches change names without adding descriptions of rule contents.
- User-facing deletion moves files/drafts/agents into archives; the new collectors use operator-confirmed Trash behavior. Existing test-fixture cleanup is not a newly introduced product permanent-delete path.
- Definition hashing still depends on parsed/merged definition data, not knowledge files or rules.md contents.
- The selected decisions remain outputs under knowledge/outputs/, drafts on the gateway, the seven-step app-wide tour and agent-authored daily notes with reminders.
- The ledger's later explicit operator instruction supersedes the old plan's push-only merge sentence. This review itself performed no merge or push.
- Historical procedure deviations are honestly logged: the earlier lane touched a production browser tab, reviewers initially wrote into the main checkout, and one full unit launch bypassed the heavy slot. They are not silently converted to compliance. No production-home write is demonstrated by those incidents. Corrected E2E inventories report no existing-agent changes or test-agent additions; their scope is one run, not a proof about every earlier run.

## F4: IS-1 through IS-27

The table maps each outcome to implementation, behavioral tests and inspected QA artifacts. Tests marked focused ran in this review. Historical QA is not described as newly executed. The assignment explicitly accepts T18-B7; otherwise IS-6 and IS-26 would not be fully satisfied.

| IS | Code | Test evidence | QA evidence and fidelity |
| --- | --- | --- | --- |
| IS-1 | src/agent/files.ts withSchema/create/save; fields.ts schema.hidden; web/agents.js editorRows | agent-files and agent-definition focused checks; agent-web todo 8 | task-1-schema.txt shows disk schema 1 and schema 2 refusal; task-8 QA and viewed phone tool/editor capture show hidden schema and retained controls. Pass. |
| IS-2 | src/profile-prompt.ts agentNicknamePrompt; agent-control before_agent_start; app renderRoleGuide | profile-prompt/control focused precedence routing; agent-web todo 9 | task-9-qa.txt and its guide capture inventory. Main variant remains unchanged. Pass; model compliance is guidance, not deterministic model proof. |
| IS-3 | web/i18n/agents.js rule labels | agent-web todo 8, dictionary pairs | task-8 bilingual QA; directly viewed renamed Korean switches. Pass. |
| IS-4 | app renderForbiddenRow; shared prohibited-tool help | agent-web todo 8 | task-8 phone capture displays disabled shell/code switches and the full reason. Pass. |
| IS-5 | agents skillOptions; app renderSkillsControl/loadSkillCommands | agent-web todo 10 and missing-skill guard | task-10 QA records checked saved values, unavailable names and 503/retry. Fresh preview screenshot also shows the real installed checklist. Pass. |
| IS-6 | API draft/archive paths; agents createDraftSaver; app saveDraft/openDraft | API draft tests; editor todo 11 and 18 controller interleavings, focused | task-6-drafts.txt; task-11-qa.txt and directly viewed mobile reopened draft. Accepted exception: T18-B7 can replace newer local content after failed pending saving. |
| IS-7 | app queueNewAgentFiles/saveAgentEditor/runAgentUploads | agent-web todo 18 success/refusal/ownership checks, focused | task-18 QA and corrected E2E desktop/mobile create/drop/upload path. Pass for selected-file creation; accepted draft gap remains separately recorded. |
| IS-8 | control filesBlock; app renderAgentFiles/renderFileArea | control inventory tests and agent-web area tests, focused | task-4-files-prompt.txt; task-15 QA; viewed mobile output screenshot shows source/output paths. Pass. |
| IS-9 | API freePath/upload; app XHR upload runner | API numbered-collision checks and editor queue/progress/oversize checks, focused | task-14 QA plus corrected three-file E2E. Pass. |
| IS-10 | app saveAgentEditor; agents unchangedSource/saveOutcome/uploadedLine | agent-web todo 13/15, focused | task-13 unchanged-save/offline QA and task-15 renamed-upload QA; mobile output capture shows immediate availability note. Pass. |
| IS-11 | API fileAction; agent-file-trash collector; app delete/restore | API delete/restore/path guards, focused; collector guard inspected | task-2-files-api.txt, task-2-fix-qa.txt and task-16 QA. Corrected archive naming handles control characters; retained files become operator-selected cleanup candidates. Pass. |
| IS-12 | app renderUploadZone; web/style.css upload/mobile rules | agent-web todo 14 and queue tests, focused | task-14 QA and viewed mobile file section: styled picker, no exposed native file input, file status/progress rows. Pass. |
| IS-13 | web/index.html:63; app renderAgentHeader/rotateCurrentSession; attention CSS | agent-web todo 20 and 21 reconciliation, focused | task-20 QA and directly viewed E2E desktop stale header with visible explanation and highlighted action. Pass. |
| IS-14 | hub ensureSession/openSession; extension appliedSha; API summary | session race/reattach/resume guards, focused | task-3-stale.txt includes actual native restart with stored model/thinking and mixed/unknown; task-3 fix review and fresh late-report tests. Pass. |
| IS-15 | protocol open:true; main rotation handler; hub openAgentSession; app watchApply | session and agent-web todo 21 guards, focused | task-21-web-qa.txt; corrected E2E native commands show replacement open without another prompt, with saved/applied SHA comparison. Pass. |
| IS-16 | app speaker/botRow/repaintSpeaker; web/profile.js avatar painters | agent-web identity and delayed-metadata tests, focused; profile painter tests inspected | task-19 QA; viewed E2E agent bubbles/profile use the agent's name and initial. Pass. |
| IS-17 | control per-turn inventory and restricted native tools | inventory and between-turn upload tests, focused | Corrected E2E native-events.json:2068 and :3525 show successful real read and output write; filename-free prompt is in native-commands.json. Injection-off report reaches QA_NO_FILES after successful creation/upload. Pass. |
| IS-18 | agent-control session_start MEMORY snapshot | focused 'definition behavior and MEMORY remain snapshotted while identity refreshes each turn' and over-cap test | Direct focused execution establishes the existing injection regression. Planned aggregate test-all.txt is still absent and is covered by F1-B2, not claimed green here. Behavior pass. |
| IS-19 | control successful tool-result daily tracking; API lastDaily; app note area | control fixed-clock reminder/KST/late-result tests and API lastDaily test, focused | task-5-write-scope.txt; task-15 date/empty QA; viewed mobile no-daily-note line. Pass. |
| IS-20 | API download/tree modifiedAt; app output links/turn refresh | API regular-file download and editor todo 17 checks, focused | task-17 QA; viewed mobile output; corrected E2E transcript/report records download 200, attachment disposition and exact output body. Pass. |
| IS-21 | control writable/pathDenial/tool_call | control allow/refuse/canonical/.. guards, focused | task-5-write-scope.txt plus native output write. Compaction contract changes retain denial of root write and prove a permitted notes write after rotation. Pass. |
| IS-22 | API restoreAs; Store.setConversationAgent; app restore conflict ownership | API conflict/new-ID and editor restore-race tests, focused | task-7-restore.txt and task-22 QA; directly viewed phone conflict notice/actions. Pass. |
| IS-23 | web/tour.js; app installation/replay; tour CSS/i18n | focused tour transition, real-controller fake-DOM keyboard/fallback tests | task-23 QA lists all seven desktop/mobile stages; directly viewed protected New session stage. No live browser re-execution by this reviewer. Pass. |
| IS-24 | API preview/parseNew; app preview sequence/owner state; agents capabilities | focused real preview/save comparisons for defaults/anchors/raw YAML; failure and fresh-create checks | task-12 fix QA and task-int-preview-qa.txt; directly viewed fresh nameless ready-capabilities screen. Pass. |
| IS-25 | docs/agent-sessions-design.md:311-324 | No prose test added; compare documented input/upload/output seams against current APIs | task-24.txt and inspected section 7.3 explicitly mark handoff unimplemented and identify the reuse points. Pass. |
| IS-26 | app save rejection path; agents saveErrorLine | agent-web todo 13, focused; rejection retains editor | task-13 QA includes actual isolated-gateway stop and recovered save. Accepted exception: failed pending draft reopen T18-B7. |
| IS-27 | docs/manual.md/.ko.md; README pair | Existing document/diagram checks in task-25.txt; no new prose pin required | Both task-25-diagram-en.png and -ko.png were directly opened from t25; four-node diagrams are visible. Corrected English Engine label and Next/Skip explanation agree with dictionaries/controller. Pass. |

## F2: direct programming and remove-ai-slops pass

Loaded both actual skills from `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`, plus programming's TypeScript/JavaScript reference. Their refactoring workflows do not override this report-only task. Architectural taste, generic module-size limits and unrequested hardening are not promoted to blockers.

| Perspective | Direct finding |
| --- | --- |
| API authorization | AgentApi.handle rejects untrusted requests before dispatch, including drafts, preview and file endpoints. Main routes preserve that boundary. No new bypass was found. |
| Filesystem boundary | path checks reject invalid components and links; deletion accepts regular source/output files; download restricts knowledge areas and regular files; archive restore revalidates encoded paths. Upload uses exclusive creation and numbered names. |
| Size/shape limits | Definitions retain 32 KiB validation, drafts/preview enforce 64 KiB source caps, uploads retain MEDIA_MAX_BYTES and request-length checks. IDs, body shapes and open:true are validated. This is not a claim of an unlimited adversarial HTTP-body audit. |
| Race ownership | Freshness is checked at the list-write seam, preview has editor ownership plus edit sequence, draft saves serialize per ID, upload runners are per agent, and old session reports verify generation/session/rotation. Focused behavioral interleavings pass. T18-B7 remains the explicitly accepted exception. |
| Excessive/useless tests | Many new long tests combine several assertion classes, but the meaningful controller/API regressions distinguish actual stale or wrongly routed state. The 312 count alone is not approval. |
| Implementation-mirroring | NOTE: test/unit/agent-web.test.ts:105-114,277-290,469-479,762,807-817 and multiple renderer sections pin literal source snippets or CSS. Legitimate refactoring can fail them without changing behavior. Actual API/controller tests and real QA, not these pins, support this review. |
| Deletion-only/requested-removal assertions | NOTE: agent-web.test.ts:477,552-553 only assert old helper names are absent. They do not establish correct capabilities. The real preview/save tests supply the missing behavioral evidence. |
| Tautologies | NOTE: agent-control.test.ts:104 decodes a hard-coded expected JSON string instead of the emitted path. The preceding actual generated block assertions and restored-path API tests are stronger evidence. The E2E summary is intentionally scripted and proves I/O, not semantic model summarization. |
| Prose pins | NOTE: control.test.ts:111,117-122 and profile-prompt tests freeze natural-language fragments. Some are explicitly requested by the plan; they remain maintenance debt, not evidence of model obedience. No new prose tests were authored by this reviewer. |
| Unnecessary extraction/parsing/normalization | NOTE: freshListAnswer in web/agents.js is an exported equality wrapper with corresponding declaration/guards. It adds little beyond inline comparison. The server preview and frontmatter extraction have real production callers and remove the earlier incorrect browser-permission parser; they are not speculative normalization. |
| Mutation truthfulness | Current agent-web EQUIVALENT is empty. Inspected final exhaustive JSON seed 1480007016 reports 521 candidates, no exclusions and no survivors. The earlier five invalid prune exclusions no longer apply to current production. This review did not rerun that campaign. |
| Test weakening | ModifiedAt contract reconciliation retains the four original file fields and tests the new timestamp/directory shape. Compaction now tests denied root writes and successful notes writes rather than weakening the lock check. Dictionary/tooltip/approval harness updates match intended rendering changes. No skipped/deleted failure was found in these repairs. |
| Async test discipline | New lifecycle/controller tests use deferred requests, explicit signals, injected timers or state events. No new fixed sleep was found in the inspected changes. Existing repository timing failures are not reclassified as fixed. |
| Dead code and scope | No demonstrated unreachable feature stub or no-op implementation found. Repeated explanatory comments and large existing modules are maintenance notes; broad restructuring is outside this gate. |
| i18n/accessibility | Paired dictionaries use natural Korean and understandable English. Rule names match the operator decision; visible help and role=switch/aria-checked are present. English 'Apply with new session' is less idiomatic than 'Apply in a new session' but is consistent across dictionary/manual; this is a copy note, not a functional blocker. |

### Ratio evidence note

The concurrently written `-int/E/mutation-ratio.txt` claims 63 new ordinary declarations and 71 new guards (52.99%). Its per-file totals are demonstrably not a complete declaration census: it says agent-web.test.ts has 10 declarations after integration, whereas direct line inspection finds 48 top-level test calls in that file. This likely reflects the name-matching parser, not deleted tests. Recount with a method that handles quoted names and template names before treating the exact ratio as verified. No claim is made that the true ratio is below 20%; that has not been established. This note accompanies the incomplete todo-27 evidence rather than inventing a threshold failure.

### Prior review coverage

Indexed all 35 supplied review reports by recommendation, criterion, evidence and skill-review sections. Inspected the latest relevant draft, preview, session, apply, tour and documentation findings against the current source and referenced artifacts. The reports explicitly discuss excessive/useless tests, deletion-only checks, tautology, implementation mirroring, unnecessary production extraction/parsing and async/provenance limits. In particular, task-12-attempt-5, task-21-web-attempt-3, task-23-attempt-3, task-24-attempt-2 and t25-t26 contain that coverage. Their conclusions were not used as a replacement for this direct pass. No separate whole-integration code-review report or notepad was supplied; the orchestration `.omo/notepads` path was absent. That is an input NOTE, not an additional product blocker.

## Checked artifact paths and provenance

Root aliases in this section are relative to `~/Developer/zigmini-gateway-wt/`:

- P = `feat-agent-ux-ae654616` (plan, ledger and report owner).
- I = `feat-agent-ux-ae654616-int` (read-only integration/evidence source).
- Q = `feat-agent-ux-ae654616-t26fix` (corrected native E2E evidence).
- D = `feat-agent-ux-ae654616-t25` (manual render captures).
- W2 = `feat-agent-ux-ae654616-w2`; W = `feat-agent-ux-ae654616-web`; T22/T23 = their corresponding task worktrees.

Checked inputs: P/.omo/plans/agent-ux-ae654616.md and review-notes.md in full; P/.omo/ulw-execute/ledger.jsonl; brief-common.md; the complete supplied reviews directory index and its findings/skill sections, with latest material reports read in detail. Original request/constraints are the current assignment and plan; no additional original conversation transcript was supplied.

Checked implementation includes the server/storage/collector/session/protocol diff; full agent-control implementation; agent editor/state/save/preview/upload/file/restore/apply and speaker paths; full tour controller; changed HTML/CSS/dictionaries; profile painters; bilingual manual/README/design changes; current relevant tests/guards; native E2E fixture/model; shared harness deltas; compaction and file-shape contract repairs.

Checked E artifacts from I/P include task-1-schema.txt, task-2-files-api.txt, task-2-fix-qa.txt, task-3-stale.txt, task-4-files-prompt.txt, task-5-write-scope.txt, task-6-drafts.txt, task-7-restore.txt; task-8 through task-23 QA records and their relevant fix records; task-24.txt, task-25.txt, task-26.txt, task-26-fix-after.txt; task-int-preview-qa.txt; task-compaction-fix.txt; task-17-contract-modifiedAt.txt; mutation-exhaustive-agent-web.txt; final mutation JSON metadata/survivor state; and the concurrent mutation-ratio.txt.

Directly inspected real native artifacts: Q/E/e2e/report.json, native-commands.json, native-events.json read/write sections and production-agent-changes.json. I/E/e2e/report.json is the older report without the repaired provenance CHECK; it must not be mislabeled as the corrected 75-CHECK run. I/E/e2e-mutation/report.json records the intended post-upload missing-inventory failure, not a passing scenario.

Directly opened images:

- D/E/task-25-diagram-en.png and task-25-diagram-ko.png.
- I/E/e2e/mobile-05-outputs.png and desktop-06-stale.png (earlier normal run, not a fresh d2c14363 browser run).
- I/E/task-int-preview-desktop.png.
- W/E/task-8-mobile-390-new-editor-tools.png.
- W2/E/task-11-mobile-390-reopened-draft.png.
- T22/E/task-22-mobile-390-conflict-notice.png.
- T23/E/task-23-desktop-3-new-session.png.

The first guessed task-8 filename and first guessed task-11 worktree were absent; the correctly named/source-worktree files above were then located and opened. Those lookup errors are not missing-artifact findings. PNGs are ignored by Git and remain spread across lane worktrees; preserve or consolidate them before removing those worktrees.

## Exact evidence limits

- Full requested unit execution was launched once but its final result could not be recovered from the exposed tools. It is not counted green. Focused tests and TypeScript were independently observed passing.
- No new browser session, native E2E run, full security baseline scan or full mutation campaign was executed by this reviewer. Existing artifacts were inspected, not relabeled as fresh execution. F3 and gate27 are separate concurrent tasks.
- Corrected E2E inventory coverage was checked in Q, including its empty existing-agent/test-agent change lists. This is not a forensic proof about all prior sessions or content writes not represented by the inventory.
- Historical task QA is at its recorded commit. Current unchanged behavior was cross-checked through integrated source and focused regressions; screenshots alone do not prove current asynchronous behavior.
- T18-B7 is accepted by the explicit assignment and honestly recorded in plan/ledger. It still means draft recovery is not lossless in the named failed-save/reopen case.
- Release-note work and completed test-all evidence remain open. No merge/deployment approval follows from F2/F4 approval.

## Final disposition

REJECT overall for F1-B1 and F1-B2 only. Complete the orchestrator-owned release notes and provide the completed gate evidence, correcting the ratio census before closing todo 27. No additional product fix is demanded by this review beyond the already accepted T18-B7 gap. The report is the only authored artifact; the throwaway checkout has been trashed and pruned.
