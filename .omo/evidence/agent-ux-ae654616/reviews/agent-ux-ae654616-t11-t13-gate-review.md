# Todos 11-13 independent gate review

Date: 2026-11-05
Reviewer task: st_01a1aa35
Recommendation: REJECT

## Scope and original intent

originalIntent: The operator should retain unfinished agent definitions across closing and reopening the editor on another device, understand the agent's actual capabilities before saving, and receive accurate save outcomes and failures without losing input.

desiredOutcome: Creation-only gateway autosave with a 1.5-second debounce, a timed status line, reopen/discard controls, file re-selection notices, and draft retirement after successful creation; a live can/cannot box based on the effective definition; zero requests for identical source, SHA-based outcome messages, and bilingual save errors that retain input.

userOutcomeReview: Ordinary flows are implemented and have useful desktop/mobile evidence. However, delayed draft writes can overwrite newer input and resurrect a draft after successful creation. The capability box also disagrees with the definition the server actually merges when shared defaults apply or an existing override is cleared. These are observable failures of the requested outcomes, not alternative-design preferences. Todo 13 passes its scoped criteria.

Reviewed commits: f5037636, ad1f28cc, 50217ed6, a0ae1c2a. The orchestrator's addendum expanded review to f541c325 and 759fb3f0, plus the body-placeholder removal in 3caab90c. Initial execution used detached a0ae1c2a; final suite execution used detached 759fb3f0. The only differences between those two trees are test/unit/tooltip-web.test.ts and .omo/evidence/agent-ux-ae654616/unit-full-w2.txt. Production reproductions therefore apply unchanged to the final tree.

The worker worktree was read-only throughout. No browser tabs were opened. No implementation or test files were edited. The throwaway checkout was moved by absolute path to ~/.Trash/verify-t1113-st_01a1aa35-20261105, then its registration was pruned. This report is the only authored file.

## AdversarialVerify

```json
[
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "todoId": 11,
    "commit": "f5037636",
    "verifiedTree": "759fb3f0",
    "recommendation": "REJECT",
    "status": "needs-fix",
    "needsFix": ["B1", "B2"],
    "blockers": [
      {
        "id": "B1",
        "violatedCriterion": "IS-6 / todo-11 autosave preserves the latest creation input",
        "observation": "An older in-flight autosave can finish after a newer autosave and replace the newer draft source.",
        "evidencePointer": "web/app.js:4728-4732; web/agents.js:774-778; this report, reproduction R1"
      },
      {
        "id": "B2",
        "violatedCriterion": "todo-11 successful creation retires its draft",
        "observation": "Stopping the debounce after POST does not stop an already-dispatched PUT; the draft reappears after successful creation, including from a second editor tab.",
        "evidencePointer": "web/app.js:5713-5718; web/agents.js:792-796; src/agent/api.ts:287-293; this report, reproductions R2 and R3"
      }
    ]
  },
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "todoId": 12,
    "commit": "ad1f28cc",
    "verifiedTree": "759fb3f0",
    "recommendation": "REJECT",
    "status": "needs-fix",
    "needsFix": ["B3"],
    "blockers": [
      {
        "id": "B3",
        "violatedCriterion": "IS-24 / todo-12 effective merged capabilities must match server policy and update live",
        "observation": "Creation ignores shared defaults, and clearing an existing override reuses the previously merged agent value; the box can report the opposite web permission from the resulting server definition.",
        "evidencePointer": "web/app.js:4974; web/agents.js:523,566-567,584-590; this report, reproductions R4 and R5"
      }
    ]
  },
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "todoId": 13,
    "commit": "50217ed6",
    "verifiedTree": "759fb3f0",
    "recommendation": "APPROVE",
    "status": "pass",
    "needsFix": [],
    "blockers": [],
    "checkedCriteria": [
      "Identical source sends zero requests and displays the unchanged outcome",
      "The old and returned definitionSha determine semantic change",
      "Save-specific agent_busy leaves the existing deletion message unchanged",
      "Specified error codes map to sentences in English and Korean",
      "Network and HTTP failures preserve the edited state and re-enable Save",
      "No new server rule rejects saves while answering",
      "Apply now implementation belongs to todo 21; no placeholder hook is required by todo 13"
    ]
  }
]
```

## Blockers and independent reproductions

Probes executed the actual named functions from web/app.js through the repository's appFunctions helper in test/unit/settings-i18n-web.guards.ts:29. They used the real web/agents.js functions and real AgentApi, AgentFileStore, Store, and Hub through test/unit/agent-api.guards.ts:44. All storage belonged to isolated fixture homes. Deferred promises controlled request arrival order; there were no sleeps or polling loops. DOM/status sinks were minimal injected objects, so these probes establish request ordering and state behavior, not a fresh browser-rendering run.

### B1 - High: an older draft request can destroy newer input

Evidence: web/app.js:4728-4732; web/agents.js:774-778.

R1: Start saveDraft for a valid creation state with body `Role\n` and draft ID `raceorder001`. Hold its PUT before delivery to the real API. Change the body to `LATEST USER INPUT\n` and complete that saveDraft PUT. Release the first PUT and read the stored draft.

```json
{"case":"typing-during-in-flight-autosave","calls":2,"expectedBody":"LATEST USER INPUT\n","actualBody":"Role\n","status":"agents.draft.saved"}
```

The first probe did not register the main dictionary, so `status` above is the emitted translation key, not evidence of rendered English copy. The stored old body and two actual API writes establish the defect independently.

The debounce tracks only the scheduled callback, not the asynchronous save's lifetime or ordering. Its scheduler tests prove that a quiet period selects the latest state, but cannot detect overlapping network writes. Fix the write-ordering seam and add a deterministic delayed-request regression proving the newest source survives.

### B2 - High: creation does not retire an in-flight draft

Evidence: web/app.js:5713-5718; web/agents.js:792-796; src/agent/api.ts:287-293.

R2 executed actual createDraftAutosave, saveDraft, agentApi, and saveAgentEditor. Fire the injected debounce callback for `racecreate01` and hold its PUT. Execute saveAgentEditor: the POST creates one real agent and the draft list is empty. Release the delayed PUT after creation succeeds.

```json
{"case":"create-while-draft-PUT-in-flight","pendingTimer":false,"draftsAfterCreate":[],"draftsAfterDelayedPut":["racecreate01"],"agents":1}
```

`draftAutosave.stop()` clears a future timer, not a PUT already dispatched. The server accepts that delayed PUT and recreates the active draft. The comment claiming that a pending autosave cannot bring it back is contradicted by execution.

R3 exercised the requested two-tab class with two independent editor states loaded from the same saved draft and real API requests. After state A creates the agent, state B autosaves:

```json
{"case":"second-tab-autosaves-after-first-tab-creates","createStatus":201,"stalePutStatus":200,"drafts":["twotabdraft1"]}
```

This does not demand a particular general conflict-resolution design. It demonstrates that the required create/archive lifecycle is violated. Retire the draft so a pending or stale editor cannot resurrect it, and cover both same-editor and second-editor cases.

### B3 - High: the capability preview is not the effective server definition

Evidence: web/app.js:4974; web/agents.js:523,566-567,584-590; src/agent/definition.ts:153-178.

R4: Save real shared defaults containing `tools.web: true`, `notify: true`, and `skills: [research]`. Build a new editor with exactly the data showAgentView supplies: registry, new/draft source, and draft ID. Leave those fields unoverridden. Compare capabilities(mergedFields(editor)) with the real creation response.

```json
{"case":"create-capabilities-with-shared-defaults","previewCan":["read","write","history","ask"],"previewCannot":["shell","source","outside","works","others","web","skills"],"serverTools":{"web":true},"serverNotify":true,"serverSkills":["research"]}
```

The defaults response includes its source, but creation discards that source when calculating inherited settings. editorRows also reads package defaults for `kind: new`. The box says web research and skills are unavailable even though the created agent has them, and omits its enabled notification capability.

R5: Create an agent with `tools.web: true`, leave shared defaults unset, clear its web override in the editor, then save.

```json
{"case":"capability-after-clearing-override","previewWeb":true,"serverWeb":false}
```

The inherited object is the previous fully merged definition, including the removed override. The new box reuses it after clearing, so it advertises web access until the server response replaces the state. Some inheritance plumbing predates todo 12, but the new required box must not present it as actual policy. Calculate the edited definition from the correct layers without changing out-of-scope field order or origin-label design.

## Criteria and manual evidence matrix

| Area | Direct checks and inspected artifacts | Result |
| --- | --- | --- |
| Todo 11 debounce | Injected scheduler tests assert 1500 ms, canceled callbacks, exact saved states, flush, and stop; commitEditor gates touch on creation | Ordinary debounce passes; request lifetime fails B1/B2 |
| Todo 11 reopen | Draft API round-trip tests; task-11 QA transcript/driver; mobile reopened-draft image | Saved text and same draft ID restored |
| Todo 11 status/files | Status-time formatting; reopen files notice; desktop 413 capture and QA driver | Code/transcript support time, warning, and retained input; screenshot limitation below |
| Todo 11 discard | Confirmation/cancel handlers; mobile discard-confirm image | Explicit confirmation and recognizable buttons |
| Todo 11 retirement | Successful POST with draftId followed by delayed PUT; independent two-editor states | Fails B2 |
| Todo 12 policy vocabulary | BASE_TOOLS at agent-control.ts:43, web toggle at :242, pathDenial at :196-204; reply-notifications.ts:66-76 | Base tools and write-scope descriptions match policy |
| Todo 12 four combinations | Existing tests cover web on/off x notify on/off and zero skills | Pure helper passes; supplied effective values fail B3 |
| Todo 12 layout/live update | Desktop English/mobile post-toggle PNGs; task-12 QA; commitEditor refresh | Two columns desktop, one mobile; explicit toggle changes work |
| Todo 13 no-op | Actual saveAgentEditor for untouched real API detail in both languages; fetch count exactly 0 | Pass |
| Todo 13 SHA | saveOutcome tests/guards; save path; QA comment-only and open-session cases | Pass |
| Todo 13 errors | Actual saveAgentEditor/agentApi with every specified code and network failure in both languages | Pass: same state/body retained; Save re-enabled |
| Todo 13 busy semantics | No server changes in these implementation commits; API PUT rejects deletion, not active answering | Pass |
| Apply now | Todo 21 owns button, rotation/open behavior, and success detection | No missing stub/hook finding for todo 13 |

The bilingual probe covered agent_busy, exists, file_exists, too_large, invalid_filename, file_not_deletable, invalid_agent_definition with field tools.bash, and a thrown network error. Each refusal retained `KEPT INPUT\n`, retained the editor object, emitted an error sentence, and left Save enabled. The existing deletion agent_busy key is unchanged.

Viewed PNGs show readable English/Korean copy, recognizable buttons, and no visible overlap on those surfaces. Switch construction remains role=switch with aria-checked; skills remain checkboxes. The task-11 413 PNG is scrolled to the instruction textarea and does not show the top warning line. Its transcript/driver inspect that line, but the image alone is not proof of the warning's visibility. No browser was opened to replace the capture.

## Orchestrator addendum

### f541c325: legitimate tooltip assertion update

APPROVE this test update. Todo 12 deliberately added three tooltip sites: one in renderCapabilities and two in renderSkillsControl. The updated test requires exactly four total textual uses and independently requires one in infoTipButton, one in renderCapabilities, and two in renderSkillsControl. GC-specific assertions remain intact.

I executed the updated assertion body with actual app source, then with an unexpected fifth setAttribute call appended in memory. Baseline passed; the fifth-use mutant failed. No files were mutated. For this standalone check, TypeScript's `as const` was erased and the three matcher operations were supplied by equivalent node:assert checks. The unmodified real Bun test also passed in the final suite.

This updates a stale allowed-site policy without weakening detection of an unexpected use. The global source-text count remains sensitive to harmless comments/formatting, but that existing test-style limitation is a NOTE, not a blocker.

### Todo 9: placeholder, not prefilled value

APPROVE the requested removal check, not a fresh full review of todo 9. The plan explicitly says the four-heading example is a placeholder rather than a value. Commit 3caab90c removes NEW_AGENT_BODY and agents.new.body, assigns editor body from split.body, and assigns the localized example only to bodyArea.placeholder. Direct execution showed both a fresh editor body and its saved body are empty without user-supplied instructions.

The removal diff shows the old key fed NEW_AGENT_BODY and its language-refresh assignment; editorState consumed it. A current web/ search found no references to either removed name. Broader source/test search found only two removal assertions at test/unit/agent-web.test.ts:136-137. TypeScript passes. Existing/reopened bodies still flow through split.body rather than being replaced with placeholder prose.

## Independent execution

The isolated checkout used node_modules linked from the main checkout:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts
bunx tsc --noEmit -p .
```

- a0ae1c2a: 501 pass, 2 fail, 503 tests across 31 files; unit exit 1. Failures: excluded decisions-web `botRow is not defined` harness gap and tooltip count 1 versus 4. TypeScript exit 0.
- Final 759fb3f0: 502 pass, 1 fail, 503 tests across 31 files; unit exit 1. Only the explicitly excluded decisions-web `botRow is not defined` remains. TypeScript exit 0. The tooltip update passes.
- The first background run's complete output was unavailable through exposed session tools. After confirming it was no longer running, results were recovered with a foreground invocation capturing child output. The final repeat followed the new test commit. Two standalone tooltip-probe attempts failed before suite execution because of TS syntax and unavailable bun:test expect outside a test run; the final node-assert probe succeeded. None modified files.
- The executor's unit-full-w2.txt describes an earlier full run with 3802 pass and 2 fail. It is historical evidence, not a claim that this reviewer reran all 224 files.
- Mutation evidence inspected: mutation-w2.md, recorded run/replay totals, and final agent-web seed1607758810 JSON entries. It supports reported guard work but does not cover the request-ordering or inherited-value failures. No fresh randomized mutation campaign was run.
- All seven inspected commits identify author owen-ever, contain no Co-authored-by trailer, and yielded no home absolute-path literal in their full git-show output. This is a scoped diff/metadata check, not the full private-baseline security scan.

## Direct remove-ai-slops and programming review

Loaded ~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md and programming/SKILL.md, plus programming/references/typescript/README.md. Applied their perspectives directly to diffs, tests, guards, and production paths. Cleanup/refactoring procedures do not authorize edits in this report-only review.

- Excessive/useless tests: large multi-purpose unit tests substantially overlap their guards. Behavioral scheduler/request assertions are useful, but first-failure diagnosis and duplicated expected data create maintenance cost. NOTE, not an independent failed product criterion.
- Deletion-only/removal tests: todo 9's missing-key/export assertions prove removal rather than placeholder behavior. The direct empty-body/save check proves the intended outcome. The removal assertions are redundant notes, not grounds to reject the valid removal.
- Tautological/implementation-mirroring tests: todo 11 checks that stop() appears in saveAgentEditor without observing an in-flight PUT. Todo 13 checks source fragments and absence of state assignment in a catch block rather than executing failures. Direct probes covered the behavior. Request expectations derived from composeSource test transport wrapping, not independently composition correctness.
- Prose pins: tests pin complete capability, error, and prompt sentences. Bilingual shipped-copy coverage is required, but wholesale prompt/source-text pins can fail on harmless rewrites while missing behavior. The added agent-control prompt assertion has this maintenance risk. These are notes; functional blockers remain B1-B3.
- Production extraction/parsing/normalization: the injected scheduler is a justified seam, and capabilities is explicitly required. No new parser/dependency was added. mergedFields derives policy input from presentation rows, exposing B3. Skills filtering/trimming repeats assumptions about an internal merged shape; no separate criterion failure was established from that alone.
- Async correctness: void saveDraft drops request lifetime from the controller; stop only clears its timer. B1/B2 demonstrate the consequence, rather than requesting hypothetical hardening.
- Boundary/type discipline: fetch failures retain error metadata and edited state. Existing broad JavaScript shapes and large modules remain; these do not authorize an unrequested architecture rewrite. No errors or tests were suppressed by this reviewer.
- Scope: tooltip changes provide actual visible descriptions through the existing tooltip system. The missing-folder agent-control mutation guard protects prior-wave behavior without changing policy. No Android changes, delegation implementation, permanent-deletion behavior, or new answering-time save rejection were introduced.

Peer-report comparison: no separate current todo-11/12/13 code-review report or notepad path was supplied or located in scoped plan/evidence/reviews searches. Another report's explicit coverage of both skill perspectives and all overfit categories therefore cannot be confirmed. This direct pass does not pretend such a peer artifact exists. The later plan-wide F2 review is not an additional blocker for these three todos.

## Checked artifacts

Paths are relative to the relevant worktree unless prefixed otherwise. Production line references are for 759fb3f0 and match a0ae1c2a.

- .omo/plans/agent-ux-ae654616.md: scope, IS-6/10/24/26, Must have/Must NOT, verification strategy, todos 9 and 11-13, and todo 21 ownership.
- git show for f5037636, ad1f28cc, 50217ed6, a0ae1c2a, f541c325, 759fb3f0, and relevant web paths of 3caab90c.
- web/agents.js, web/agents.d.ts, web/app.js, web/i18n/agents.js, web/i18n/main.js, web/style.css.
- host/omo-bridge/agent-control.ts; src/agent/api.ts; src/agent/definition.ts; src/reply-notifications.ts; relevant src/hub.ts notify sites.
- test/unit/agent-web.test.ts, agent-web.guards.ts, agent-control.guards.ts, agent-api.test.ts, agent-api.guards.ts, settings-i18n-web.guards.ts, tooltip-web.test.ts.
- .omo/evidence/agent-ux-ae654616/task-{11,12,13}-{before,after,qa}.txt; task-11-qa.json excerpt; mutation-w2.md and run/replay totals; final agent-web mutation JSON excerpt; unit-full-w2.txt. JSON not fully inspected is not represented as independent proof beyond checked transcript counterparts.
- /tmp/zgw-agent-ux-w2-qa/qa.ts: shared harness, todo-11 flow, and synchronization search. Read, not executed or changed.
- Viewed PNGs: task-11-mobile-390-discard-confirm.png; task-11-mobile-390-reopened-draft.png; task-11-desktop-1440-new-editor-draft-413.png; task-12-desktop-1440-new-editor-en.png; task-12-mobile-390-new-editor-after-toggle.png; task-13-mobile-390-save-network-error.png; task-13-desktop-1440-unchanged-save.png.

## Exact evidence gaps and limits

1. No original full user transcript, separate current peer report, or task notepad path was supplied. Intent comes from the supplied task/addendum and concrete plan criteria.
2. No new browser run was allowed. Images were viewed from disk; request/state behavior was independently executed outside a browser. Layout beyond captures, tab unload during debounce, and two live browser tabs were not driven. The two-editor-state reproduction is labeled accordingly.
3. Executor QA waits for completed autosave before close/reopen or creation, so it does not cover B1/B2. The scratch gateway-off step also has a 250 ms polling sleep at qa.ts:549, contrary to event-driven test discipline. This is a QA-maintenance note, not proof its reported failure handling is wrong.
4. The 413 image omits the warning line. Driver/transcript checks and code support it, but that capture should not be described as showing the warning.
5. No fresh mutation run, full test:all, complete private-baseline scan, or later-wave E2E was performed. No plan-wide, merge, or deployment approval is implied.

Final disposition: fix B1/B2 for todo 11 and B3 for todo 12, then verify those exact cases. Todo 13, f541c325's allowlist update, and the requested todo-9 placeholder-removal check are approved within the stated scope.
