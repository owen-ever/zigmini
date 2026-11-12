# Todos 11 and 12 independent gate review, attempt 2

Date: 2026-11-05
Reviewer task: st_01a1aa5d
Verified tree: 690afe3836d49baae23cb690aa7d88173b7de620
recommendation: REJECT overall; APPROVE todo 11; REJECT todo 12.

## Finding

**T12-B1 - High: the capability preview still disagrees with server policy for valid definitions that the editor's entry reader cannot parse.**

- violatedCriterion: IS-24 / todo-12, calculate capabilities from the current effective merged definition and never describe permissions differently from the server.
- evidencePointer: `web/agents.js:508`, `web/agents.js:528-545`, `web/agents.js:606-609`, `web/app.js:4699`; independent reproductions R6 and R7 below.
- Observation: flow-style shared defaults accepted by the real API enable web research, notifications, and a skill, but both new and existing editor previews say web and skills are unavailable and omit notification. Anchored values in an existing agent definition produce the same mismatch. For the existing editor, the web switch correctly shows true while the new capability box says web is unavailable.
- Cause: `editorState` derives the defaults layer only from `parseEntries(...).own`. Flow-root entries have no recognized top-level key, and anchored known entries are retained as unparsed rather than included in `own`. `effectiveFields` then treats these incomplete objects as the effective definition, ignoring valid retained YAML and the existing agent's authoritative merged fields. The merge operation itself works for the ordinary block-style inputs tested by the fix.
- Required outcome: the preview must agree with `mergeAgentDefinition` for these accepted, preserved inputs as well as ordinary block-style fields, including after clearing an override. Preserve the editor's existing raw-source behavior; do not resolve this by silently dropping accepted values or merely weakening the assertions.

No blocker was reproduced for todo 11. R1-R5 from attempt 1 now pass on their original input classes.

## Intent and user outcome

originalIntent: Operators should retain unfinished agent definitions across closing/reopening and across devices, without delayed autosaves destroying newer text or reviving a completed draft. Before saving, they should see what the agent can actually do, including inherited settings and changes to overrides.

desiredOutcome: Creation-only, 1.5-second debounced gateway autosave; ordered writes; reopen and discard controls; a useful saved/error status that preserves text; successful creation retires the draft even against another editor. The live capability box should use the same effective settings as the server, not stale merged overrides or package defaults in place of shared defaults.

userOutcomeReview: The draft ordering and retirement fixes satisfy the requested adversarial cases. The capability fix repairs ordinary defaults and cleared overrides, but still presents false permissions for valid server-accepted YAML. Passing units, contract tests, and exhaustive mutation counts do not establish the missing input class.

## AdversarialVerify

```json
[
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "todoId": 11,
    "attempt": 2,
    "commit": "54b44be9",
    "verifiedTree": "690afe38",
    "recommendation": "APPROVE",
    "status": "pass",
    "needsFix": [],
    "blockers": [],
    "checkedCriteria": [
      "R1: rapid changes during a slow PUT coalesce to the latest state, with at most one PUT in flight",
      "R2: create waits for the pending draft PUT and leaves no active draft",
      "R3: a second editor's delayed PUT receives 409 draft_closed, preserves text, and shows the short warning",
      "An unknown, never-archived draft id still creates",
      "An existing draft reopens and continues saving under the same id",
      "The scheduler still uses 1500 ms and the creation request carries draftId"
    ]
  },
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "todoId": 12,
    "attempt": 2,
    "commit": "85a59d29",
    "verifiedTree": "690afe38",
    "recommendation": "REJECT",
    "status": "needs-fix",
    "needsFix": ["T12-B1"],
    "blockers": [
      {
        "id": "T12-B1",
        "violatedCriterion": "IS-24 / todo-12 effective capabilities must agree with server policy",
        "observation": "Valid flow-style shared defaults and anchored existing values enable web, notify, and skills on the server but are omitted from the capability preview.",
        "evidencePointer": "web/agents.js:508; web/agents.js:528-545; web/agents.js:606-609; this report R6 and R7"
      }
    ]
  }
]
```

## Independent execution and reproductions

All execution used the requested detached checkout at `$TMPDIR/verify-t1112b`, pinned to 690afe38, with `node_modules` symlinked from the main checkout. The worker worktree was read-only. No browser tab was opened. The report is the only authored file.

The probes executed actual functions from `web/app.js` through the repository's `appFunctions` helper in `test/unit/settings-i18n-web.guards.ts:29`. They used real `web/agents.js` exports and real `AgentApi`, `AgentFileStore`, `Store`, and `Hub` through `test/unit/agent-api.guards.ts:44`. Fixture storage was isolated. Deferred promises held requests before delivery to the real API; an injected scheduler fired callbacks explicitly and asserted the requested 1500 ms delay. No sleeps or polling were used in these probes. Minimal DOM/status sinks establish request/state behavior, not a fresh browser render.

### R1 - latest state after a slow PUT: PASS

Hold the first PUT for draft `rapidtype001`. Make 25 body edits and fire each quiet-period callback while the first PUT remains pending. Only the first request has been dispatched. Release it and await both request completions. Exactly one additional PUT carries the last edit.

```json
{"case":"R1-rapid-typing","puts":2,"maxInflight":1,"body":"LATEST 25\n"}
```

The real stored source contains `LATEST 25`, not the first or an intermediate body. This checks serialization plus coalescing, not merely debounce call counts.

### R2 - create during a pending PUT: PASS

Hold the initial PUT for `createpend01`; edit the body again and queue autosave. Invoke actual `saveAgentEditor`. Before releasing the PUT there is no POST. Release it, await creation, and read the real agent and draft list.

```json
{"case":"R2-create-pending","methods":["PUT","POST"],"drafts":[],"agentBody":"LATEST BEFORE CREATE\n"}
```

Creation uses the editor's current source, waits for the in-flight PUT, drops its queued draft save, and leaves the draft list empty.

### R3 - second editor after creation: PASS

Save `secondtab001`, open an independent editor state, type `SECOND EDITOR TEXT`, and hold its PUT. Create an agent from that draft through another API caller. Release the stale editor's PUT. The real server returns `draft_closed`; actual `agentApi` and `saveDraft` convert it into the warning while preserving the body.

```json
{"case":"R3-second-editor","lateStatus":409,"text":"SECOND EDITOR TEXT\n","status":"This draft was already created or discarded, so it is no longer saved. Your text stays here.","drafts":[]}
```

The editor's draft id becomes null, preventing later edits from scheduling another save for that id. A separate later PUT of the retired id also returns 409 with `{ "error": "draft_closed" }`. This is two independent editor/API callers, not two live browser tabs.

### Unknown id and reopening: PASS

After creating the archive above, PUT of the never-archived `freshdraft01` returns 200. GET its saved source, reconstruct an editor using its original id, edit, and autosave again. The stored body becomes `REOPENED TEXT\n`. The new server rule does not turn every missing draft into a conflict and does not block live-draft updates.

### R4/R5 and ordinary precedence matrix: PASS

Every row saved shared defaults through the real API, used its returned registry/source, and compared `effectiveFields(state)` with `mergeAgentDefinition(parseAgentDefinition(composeSource(state)), parseAgentDefinition(defaults.source, "defaults")).fields`.

| Input | Server and preview result |
| --- | --- |
| Default web on, notify on, skills `[research]`; agent unset | web true, notify true, skills `[research]` |
| Default web/notify off, skills `[shared]`; agent web/notify on, skills `[own]` | agent values win; skills replace the list |
| Existing web override true, then cleared; shared defaults silent on web | web false from package default |
| Existing web override false, then cleared; shared defaults web on | web true from shared default |

The comparison asserted full field-object equality, not only capability counts.

### R6 - valid flow-style defaults: FAIL, T12-B1

Use this exact source in `PUT /api/agents/defaults`:

```yaml
---
{tools: {web: true}, notify: true, skills: [research]}
---
```

The real API returns 200 and GET returns the same source. Build a new editor with that defaults response, a normal named agent source, and no overrides. Create the agent through the real API (201), then build the existing editor from its detail plus the same defaults source. Compare both with the server merge on their composed source.

```json
{
  "cases": ["flow-shared-defaults-new", "flow-shared-defaults-existing"],
  "preview": {
    "can": ["read", "write", "history", "ask"],
    "cannot": ["shell", "source", "outside", "works", "others", "web", "skills"]
  },
  "server": {"web": true, "notify": true, "skills": ["research"]},
  "newEditorWebRow": false,
  "existingEditorWebRow": true,
  "equal": false
}
```

This is an accepted shared-default input, not a malformed-input or future-requirements request. The existing editor even shows contradictory information on the same screen: its authoritative web row is on while the capability box denies web research.

### R7 - valid anchored existing values: FAIL, same T12-B1

POST an agent with the following source. The API accepts it with 201 and supplies effective fields enabling all three capabilities.

```yaml
---
name: Anchored
description: Valid definition
skills: &skills [research]
tools: &tools {web: true}
notify: &notify true
---
Role
```

Open the editor using its detail and the real defaults response. The preview drops all three unparsed keys, while the composed source still gives the same server-merged fields as the detail:

```json
{"case":"anchored-existing-definition","createStatus":201,"unparsed":["skills","tools","notify"],"serverFieldsMatchAfterComposition":true,"preview":{"web":false,"notify":false,"skills":[]},"server":{"web":true,"notify":true,"skills":["research"]},"rowWeb":true}
```

Preserving unparsed known entries is already an explicit existing behavior test at `test/unit/agent-web.test.ts:614-624`. The new capability box cannot assume such retained entries mean the values are absent.

An initial version of this reviewer probe also asserted byte-for-byte source ordering and failed because composition orders known fields by registry. That unrelated assumption was removed; the final probe compares parsed effective values, the actual criterion. No repository test was edited or weakened.

## Required checks

Commands executed from the detached checkout:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-api.contract.test.ts
```

- Units: 510 pass, 0 fail, 3549 expect calls, 31 files, exit 0.
- TypeScript: exit 0.
- HTTP contracts: 12 pass, 0 fail, 97 expect calls, exit 0, including the archived-draft late-autosave contract.
- The initial background invocations exposed handles but not their completion output through the tools available to this child. A single process check established they had exited. The commands were repeated once with captured terminal output and explicit exit-code reporting to recover independent evidence. No failing suite was retried to obtain green.
- All four reviewed commits have author `owen-ever`, no `Co-authored-by` trailer, and no home absolute-path literal in their complete `git show --format=fuller` output. This is a scoped commit/diff check, not the complete private-baseline security scan.

## Manual QA and artifact assessment

| Surface or criterion | Inspected evidence | Assessment |
| --- | --- | --- |
| Draft warning and retained input | `task-11-fix-qa.txt`, scratch driver, `task-11-fix-desktop-1440-draft-closed.png` | Desktop image visibly shows the warning and retained form values; direct R3 proves real server refusal and state preservation |
| Shared defaults and live toggles | `task-12-fix-qa.txt`, scratch driver, `task-12-fix-desktop-1440-new-shared-defaults.png` | Desktop image shows web, skill, and notification; ordinary block-style inputs independently pass |
| Reopen across desktop/mobile | `task-11-qa.txt`, original wave-2 mobile reopened-draft PNG | Transcript records close/reopen and same-id updates; image shows restored values and status; independent reopen probe passes |
| Mobile capability layout | `task-12-qa.txt`, original wave-2 mobile after-toggle PNG | Inspected image shows one column without visible overlap; no new browser run |
| Mutation evidence | `mutation-w3-fix.md`, run-3 transcript and final JSON excerpt | Reported exhaustive 333/333 web and 76/76 API; not a fresh reviewer mutation run, and it does not cover R6/R7 |

The scratch todo-12 QA's final check is mislabeled as proving the server's web/notify/skills values. At `/tmp/zgw-agent-ux-w3-qa/qa.ts:143-145`, it only checks status 200 and one `/api/agents` summary row. That summary contains no such fields. This is a false-confidence NOTE; this review's real merge comparisons supply the ordinary-case evidence and expose the remaining defect.

The scratch todo-11 QA measures absence of later requests with a 2500 ms window. The draft debounce is time behavior, but this window does not independently prove all request ordering. The deterministic deferred-request probes above provide that evidence.

## Direct remove-ai-slops and programming review

Loaded and consulted the installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` under `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Their cleanup/refactoring procedures do not authorize implementation edits in this report-only review.

- Excessive/useless tests: `test/unit/agent-web.test.ts:287-420` combines many scheduler states, UI status cases, and creation ordering in one large test, with substantial duplication in the guard. The scenarios are useful, but a first failure masks later cases and duplicate fixtures cost maintenance. NOTE, not a separate failed acceptance criterion.
- Deletion-only/removal assertions: `test/unit/agent-web.test.ts:521` checks that `mergedFields` no longer appears in app source. That tests a rename/removal, not effective permissions. No product approval is based on it.
- Tautological tests: full equality against the independent server merge is meaningful and is not a comparison with the preview itself. Some older transport assertions derive expected serialized source from the same composer; they prove request shape, not independent composition correctness.
- Implementation-mirroring tests: multiple added/updated assertions pin exact `editorState(...)`, `createDraftAutosave(saveDraft)`, and `effectiveFields(...)` source strings. Those checks can pass while accepted YAML is ignored, as R6/R7 demonstrate. They are not substitutes for integration behavior.
- Prose pins: the fix adds an exact full Korean error-sentence assertion at `test/unit/agent-web.test.ts:397`. Error routing and comparison with the shipped dictionary are sufficient behavioral seams; pinning a second literal sentence adds copy-maintenance cost. No new prompt implementation is involved in these fix commits.
- Production extraction/parsing/normalization: extracting `parseEntries` is reused for agent and defaults source, rather than a gratuitous single-use layer. However, elevating its partial `own` output into authoritative policy is the concrete root cause of T12-B1. `applyLayer` mirrors the server's key/replace semantics and passed the ordinary full-object comparisons; the lost input precedes that merge. No dependency or broad normalization framework was introduced.
- Async correctness: returning the save promise to the controller, serializing PUTs, and awaiting `stop()` at creation repair the demonstrated request-lifetime defects. Deferred-request tests can fail for the original bug. Server `draft_closed` checking after body parsing and immediately before the synchronous write protects the archived-draft lifecycle.
- Type/error discipline: declaration updates describe the async controller and shared layer. New test code still uses non-null assertions and casts such as `as never` to manufacture invalid shapes; the promise controller intentionally settles rejected saves because the UI owns reporting. These are maintenance/type-design notes under the skill, not evidence of another requested product failure.
- Scope and size: the existing large app/editor modules remain large. No speculative module rewrite, Android work, delegation feature, or new answering-time save rejection was added by these four commits. No refactoring demand is made on architectural taste alone.

Peer-report comparison: the attempt-1 gate report explicitly contains both skill perspectives and all requested overfit/slop classes; I inspected that section. No separate current attempt-2 code-review report or notepad path was supplied or located in the scoped evidence/review directories. Its current coverage therefore cannot be confirmed. This is an input gap, not another product blocker; this direct pass is independent of the prior report.

## Checked artifact paths

Unless specified otherwise, code and committed evidence paths below refer to tree 690afe38. The preserved detached checkout is now `~/.Trash/verify-t1112b-st_01a1aa5d-20261105/`.

- Parent worktree `.omo/plans/agent-ux-ae654616.md`: IS-6, IS-24, guardrails, verification strategy, todos 11/12, and success table.
- Parent worktree `.omo/ulw-execute/brief-common.md`.
- Parent worktree `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t11-t13-gate-review.md`.
- Full fix diffs and metadata for 54b44be9, 85a59d29, 13ad03c8, and 690afe38.
- `web/agents.js`, `web/agents.d.ts`, `web/app.js`, `web/i18n/agents.js` (changed and relevant surrounding paths).
- `src/agent/api.ts`, `src/agent/fields.ts`, `src/agent/definition.ts`, `src/agent/files.ts` (draft lifecycle, defaults persistence, registry, and merge paths).
- `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`, `test/unit/agent-api.test.ts`, `test/unit/agent-api.guards.ts`, `test/unit/settings-i18n-web.guards.ts`, `test/contract/agent-api.contract.test.ts` (changed or relevant sections).
- `.omo/evidence/agent-ux-ae654616/task-11-fix-{before,after,qa}.txt`; `task-12-fix-{before,after,qa}.txt` (before-output excerpts where tool truncation applied); `task-11-qa.txt`; `task-12-qa.txt`; `unit-web-w3-fix.txt`.
- `.omo/evidence/agent-ux-ae654616/mutation-w3-fix.md`, `mutation-w3-fix-run3-closed.txt`, and the first 60 lines of `2026-11-05T061832.103Z-agent-web-seed303755061.json`. Unread JSON entries are not independent reviewer proof.
- `/tmp/zgw-agent-ux-w3-qa/qa.ts`: read, not executed or modified.
- Worker `feat-agent-ux-ae654616-w3/.omo/evidence/agent-ux-ae654616/task-11-fix-desktop-1440-draft-closed.png` and `task-12-fix-desktop-1440-new-shared-defaults.png`: viewed.
- Original `feat-agent-ux-ae654616-w2/.omo/evidence/agent-ux-ae654616/task-11-mobile-390-reopened-draft.png` and `task-12-mobile-390-new-editor-after-toggle.png`: viewed. These ignored images were absent in the parent worktree but present in their originating wave-2 worktree.

## Exact evidence gaps and cleanup

1. No original full user transcript, separate current code-review report, or notepad was supplied. Intent is grounded in this review request and the plan's concrete criteria.
2. No fresh browser run was allowed. The new failure is independently established through real server APIs and actual preview code; no screenshot of R6/R7 is claimed. Desktop fix images and historical mobile images were inspected from disk.
3. No fresh mutation campaign, full `test:all`, complete private-baseline scan, or plan-wide E2E was run. The required scoped unit, type, and HTTP contract checks all passed. No merge or deployment approval is implied.
4. Executor QA success prose about server capability agreement is stronger than its referenced final check; see the exact driver gap above.
5. There was no JS eval/status tool exposed to this child. The review used the user's explicit report destination rather than guessing an attempt directory.
6. Before cleanup, `git status --short` in the isolated checkout showed only the requested untracked `node_modules` symlink. The checkout was moved by absolute path to `~/.Trash/verify-t1112b-st_01a1aa5d-20261105`, and `git worktree prune` exited 0. No worker implementation/test files were changed, no production DB or production API was accessed, and no browser tabs were opened.

Final disposition: todo 11 APPROVE. Todo 12 REJECT for T12-B1 only; fix the loss of valid parsed policy input and verify R6/R7 alongside the passing R4/R5 matrix.
