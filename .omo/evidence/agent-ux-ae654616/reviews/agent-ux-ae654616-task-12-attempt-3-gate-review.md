# Todo 12 independent gate review, attempt 3

Date: 2026-11-05
Reviewer task: st_01a1aa78
Verified commit: 4481083ae7fa6474c99e7541efc67a086287aaff
recommendation: REJECT

## Findings

All three blockers violate **IS-24 / todo 12: calculate the box from the current edited merged definition, update immediately, and never describe permissions differently from the server**. Each reproduction below compares the actual composed input with the real server parser/merge; successful API saves additionally establish that these are accepted inputs, not hypothetical invalid configurations.

### T12-C1 - High: edits in the raw YAML textarea do not affect the box

- violatedCriterion: IS-24 / todo-12 current edited values and immediate updates.
- evidencePointer: `web/agents.js:610-617`, `web/agents.js:738-739`, `web/agents.js:753-754`, `web/app.js:5510`; reproduction C1 below.
- Observation: adding valid tools, notification and skills settings in the existing editor's raw YAML textarea leaves the box saying web and skills are unavailable and omits notification. The identical composed source saves successfully and enables all three.
- Cause: `setUnknownRaw` changes `unknownRaw` and `unknownTouched`, but `effectiveFields` reads neither. Its new loop also restores every untouched registered key from the old server merge. `composeSource` does include that raw text in the source sent to the server.
- Required outcome: evaluate the current edited source, including raw YAML, with the same semantics as the server rather than treating the opening response as current truth.

### T12-C2 - High: clearing a switch override misses a retained YAML merge key

- violatedCriterion: IS-24 / todo-12 server-identical effective permissions, including cleared overrides.
- evidencePointer: `web/agents.js:610-617`, `web/agents.js:628-640`, `web/agents.js:722-731`; reproduction C2 below.
- Observation: open a valid definition containing `tools: {<<: {web: true}}`, turn web off, then clear that explicit override. The box says web is unavailable, but the remaining merge key enables it on the server. Saving returns 200 with `tools.web: true`.
- Cause: the browser's parsed `own.tools` retains `<<` as an ordinary object key. Once `tools` is touched, the cached server value is bypassed. The local layer merge leaves package `web: false` beside `<<`, while the server's YAML parser expands the merge key to `web: true`.
- Required outcome: the edited/cleared value must reflect YAML merge semantics, not just ordinary JavaScript key merging. The server does support these merge keys; this is not a request to add YAML support to the server.

### T12-C3 - Medium: reopened drafts still discard valid anchored own permissions

- violatedCriterion: IS-24 / todo-12 creation screen must describe its current effective definition.
- evidencePointer: `web/agents.js:503-512`, `web/agents.js:528-546`, `web/agents.js:610-617`, `web/app.js:4988`; reproduction C3 below.
- Observation: reopen a real saved draft with anchored skills/tools/notify. The box denies web and skills and omits notification, although the same source passes editor validation and POST creates an agent with all three enabled.
- Cause: parsed shared defaults are now authoritative, and existing agents can use cached merged fields, but a new/reopened draft has no merged fields. Its own source still goes through the partial entry reader that drops anchored entries from `own`.
- Required outcome: apply the same semantics to an agent's own current draft source as to shared defaults and saved definitions.

## Intent and user outcome

originalIntent: An operator creating or editing an agent should know what that agent can and cannot do from its current settings, before saving, without guessing inherited permissions.

desiredOutcome: The live can/cannot box agrees with the effective definition the server will apply to the same source, including shared defaults, explicit overrides, cleared overrides, preserved valid YAML, and currently edited text.

userOutcomeReview: The original R4-R7 inputs now pass. Returning the server-parsed shared layer fixes flow-style and anchored defaults, and cached merged fields fix untouched existing anchored definitions. The result remains incomplete for live raw edits, YAML merge keys after interaction, and reopened drafts. The operator can still see the opposite web permission from a successful save. Passing test and mutation counts do not establish this missing behavior.

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "goalId": "agent-ux-ae654616",
  "todoId": 12,
  "attempt": 3,
  "commit": "4481083ae7fa6474c99e7541efc67a086287aaff",
  "recommendation": "REJECT",
  "status": "needs-fix",
  "needsFix": ["T12-C1", "T12-C2", "T12-C3"],
  "blockers": [
    {
      "id": "T12-C1",
      "violatedCriterion": "IS-24 / todo-12 current edited values and immediate updates",
      "observation": "Valid raw YAML edits are ignored by the box, while the identical source saves with web, notifications and skills enabled.",
      "evidencePointer": "web/agents.js:610-617; web/agents.js:738-739; web/app.js:5510; report reproduction C1"
    },
    {
      "id": "T12-C2",
      "violatedCriterion": "IS-24 / todo-12 server-identical effective permissions after clearing an override",
      "observation": "After toggling web off and clearing the override, a retained YAML merge key enables web on the server while the box says it is unavailable.",
      "evidencePointer": "web/agents.js:610-617; web/agents.js:628-640; web/agents.js:722-731; report reproduction C2"
    },
    {
      "id": "T12-C3",
      "violatedCriterion": "IS-24 / todo-12 creation screen reflects its current effective definition",
      "observation": "A reopened anchored draft denies web and skills in the box, but its unchanged source creates an agent with web, notifications and skills enabled.",
      "evidencePointer": "web/agents.js:503-512; web/agents.js:528-546; web/app.js:4988; report reproduction C3"
    }
  ]
}
```

## Independent execution method

Created the requested detached `$TMPDIR/verify-t12c` checkout at 4481083a and linked `node_modules` from the main checkout. The worker worktree was read-only. The report is the only authored artifact; no implementation or test files were edited.

Inline Bun probes imported actual `web/agents.js`, `parseAgentDefinition`, `mergeAgentDefinition`, and the existing `test/unit/agent-api.guards.ts` fixture. The fixture uses a real AgentApi, AgentFileStore, Store and Hub with an isolated temporary home. App-level probes used the existing `appFunctions`/`load` harness in `test/unit/settings-i18n-web.guards.ts`, executing actual `showAgentView`, `agentApi`, `commitEditor`, `refreshCapabilities` and `renderCapabilities`. Only DOM containers, the autosave scheduler and the final full-form renderer were replaced with minimal sinks. Requests were delivered to the real API. The capability renderer itself produced the inspected DOM-node tree.

These are actual app-function/API probes, not live browser interactions or screenshots of the failures. No browser tabs were opened. The probes used no sleeps or polling.

### C1: current raw text, before saving

1. POST and open this source through actual `showAgentView`:

```yaml
---
schema: 1
name: Probe
description: Valid
---
Role
```

2. Pass the raw textarea's following value through `setUnknownRaw` and actual `commitEditor`, the same path wired at `web/app.js:5510`:

```yaml
tools: {web: true}
notify: true
skills: [research]
```

3. Inspect actual rendered capability keys, validate the editor, merge its composed source on the server, and PUT that source:

```json
{"case":"B1-live-raw-through-actual-app","displayed":{"pe-cap can":["read","write","history","ask"],"pe-cap cannot":["shell","source","outside","works","others","web","skills"]},"validationErrors":[],"preview":{"web":false,"notify":false,"skills":[]},"server":{"web":true,"notify":true,"skills":["research"]}}
{"case":"B1-real-save","status":200,"fields":{"schema":1,"skills":["research"],"tools":{"web":true},"notify":true,"rules":{"gateway":true,"install":true},"memory":{"maxBytes":8192},"name":"Probe","description":"Valid"}}
```

The exact saved source is the first source above with those three raw entries inserted before the closing frontmatter delimiter. There are no duplicate keys. The editor reports no validation errors.

A separate flow-root probe also changed true/[research] to false/[] in `unknownRaw`; the box kept the old enabled capabilities while the server merge and PUT returned disabled values. The block-style C1 is the primary finding because it also passes current editor validation without the pre-existing flow-root required-field problem.

### C2: toggle then clear a merge-key definition

Create/open the same base source with:

```yaml
tools: {<<: {web: true}}
```

Call `setField(state, "tools.web", false)` through actual `commitEditor`. Assert the web row is now clearable. Then call `clearField(state, "tools.web")` through that same path. This models a reachable switch/clear interaction, not clearing an initially non-clearable inherited field.

The composed source contains:

```yaml
tools:
  <<:
    web: true
```

Observed output:

```json
{"case":"B2-toggle-then-clear-merge-key","displayed":{"pe-cap can":["read","write","history","ask"],"pe-cap cannot":["shell","source","outside","works","others","web","skills"]},"previewTools":{"web":false,"<<":{"web":true}},"serverTools":{"web":true},"validationErrors":[]}
{"case":"B2-real-save","status":200,"tools":{"web":true}}
```

### C3: reopen an anchored draft

PUT `/api/agents/drafts/anchorcase01` with `kind: "new"`, `files: []` and this source, GET it, and feed the real answer into actual `showAgentView("editor", null, draft)`:

```yaml
---
schema: 1
name: Probe
description: Valid
skills: &s [research]
tools: &t {web: true}
notify: &n true
---
Role
```

Observed output:

```json
{"case":"B3-real-draft-showAgentView","displayed":{"pe-cap can":["read","write","history","ask"],"pe-cap cannot":["shell","source","outside","works","others","web","skills"]},"validationErrors":[],"server":{"schema":1,"skills":["research"],"tools":{"web":true},"notify":true,"rules":{"gateway":true,"install":true},"memory":{"maxBytes":8192},"name":"Probe","description":"Valid"}}
{"case":"B3-real-create","status":201,"tools":{"web":true},"notify":true,"skills":["research"]}
```

The original inline driver used a 13-character draft id and stopped at `name: required` after that invalid fixture request. It was corrected to the required 12-character `anchorcase01`; PUT and GET statuses were explicitly asserted before continuing. This harness mistake is not a product finding. The earlier C1/C2 outputs were already complete and successful.

## Requested input-class matrix

Each accepted case was compared with `mergeAgentDefinition(parseAgentDefinition(composeSource(state)), parsedDefaults)` on identical source. Full-object differences were distinguished from capability differences; omitted unknown fields alone are not blockers.

| Class | Independent result |
| --- | --- |
| R4: block defaults enable web, notify and skills; agent unset | PASS for new and existing editors |
| R5: clear ordinary own override, package/defaults fallback | PASS both package false and shared true; list replacement also matches |
| R6: one flow-root defaults map | PASS for new and existing editors |
| R7: untouched existing anchored own skills/tools/notify | PASS; an explicit web-off or notify-off edit also agrees |
| Flow maps/lists as ordinary field values | PASS for shared defaults, existing agents and new drafts |
| Anchors and aliases in shared defaults | PASS; API returns the fully parsed shared layer |
| Aliases in existing agent source | Capability values match while untouched; full object equality differs only for retained unknown alias data |
| Agent-level anchors, aliases and flow-root source in new/reopened drafts | FAIL: own policy is dropped from preview; anchored case reproduced through real draft API and app path (C3) |
| YAML merge keys in defaults | PASS; server supports and expands `<<` |
| YAML merge keys in untouched existing agent | PASS from cached merge |
| YAML merge keys after web-off then clear | FAIL C2; successful save enables web despite unavailable preview |
| YAML merge keys in new draft source | FAIL for web; same partial-own-parser problem as C3 |
| Comments and unknown keys | Capability values match; unknown own keys can be absent from the helper's full object but do not change this box |
| Quoted boolean strings in registered fields | Server rejects with 400 `invalid_agent_definition`, field `tools.web`; no accepted string-true case. Direct `capabilities` input with string `"true"` does not enable web/notify |
| Invalid defaults PUT | 400; previous valid defaults remain. Reopened creation screen shows that retained valid policy, not rejected values |
| Invalid defaults already on disk | GET defaults returns 400; actual `showAgentView` clears the form, renders no capability box and shows `Invalid definition: tools.web` |
| Current unsaved widget edits | Ordinary explicit switches agree; merge-key clear fails C2 |
| Current unsaved raw-text edits | FAIL C1; both false-negative and stale-enabled directions reproduced |

For the invalid-on-disk case only, the existing fixture store's internal save routine was invoked to place invalid bytes in its temporary `defaults.md`, bypassing write-time validation deliberately. Read-time parsing and API/UI error handling remained real. No production file was touched.

Editing away an anchor that an unchanged alias still references makes composition invalid (`frontmatter: YAML Parse error: Unresolved alias`). This is a separate existing raw-preservation limitation, not an additional acceptance blocker here. The three blockers above use successfully accepted final source.

## Required checks and metadata

Executed from the detached checkout:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts test/unit/agent-definition.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-api.contract.test.ts
```

- Units: **538 pass, 0 fail, 3652 expectations, 32 files, exit 0**.
- TypeScript: **exit 0**.
- HTTP contracts: **12 pass, 0 fail, 99 expectations, exit 0**.
- Initial background calls returned session handles without accessible completion output. No session-output/monitor tool was exposed. A single process check established they had exited; the commands were repeated once to recover visible output and exact exit codes. This was evidence recovery, not retrying a known failing test to get green.
- Complete `git show --format=fuller HEAD` was scanned: author and committer `owen-ever`, no `Co-authored-by` trailer, no home absolute-path literal. This is scoped commit/diff verification, not the full private-baseline scan.
- No fresh full `test:all`, lint, security scan or mutation campaign was run. The required scoped checks above were reproduced independently.

## Manual QA and executor-evidence review

| Artifact/surface | Assessment |
| --- | --- |
| `task-12-fix2-qa.txt`, scratch driver step `12b` | Driver really reads returned fields/defaultsFields, correcting the previous attempt's summary-only oracle. It covers R6/R7 and an explicit off toggle, not C1-C3 |
| `task-12-fix2-desktop-1440-flow-defaults-new.png` | Viewed: two-column box visibly enables web, one skill and notification |
| `task-12-fix2-desktop-1440-anchored-agent.png` | Viewed: enabled capabilities agree with the untouched anchored definition; tooltip partly covers cannot entries, not a layout defect |
| Wave-2 `task-12-mobile-390-new-editor-after-toggle.png` | Viewed historical capture: single column, readable items, no visible overlap; not a fresh attempt-3 mobile run |
| `task-12-fix2-before.txt` | Inspected opening failure and failure entries: API layer fields and migrated client expectations fail before implementation. Some failures are wiring-string checks rather than independently proving policy behavior |
| `task-12-fix2-after.txt`, `task-12-fix2-contract.txt` | Executor success counts agree with scoped independent checks; reviewer additionally ran definition tests |
| `mutation-w3-fix2.md`, `mutation-w3-fix2-run3-closed.txt`, final agent-web JSON opening | Reports 335/335 web and 77/77 API; no fresh mutation run or independent recount of the complete JSON. Exhaustive mutation of chosen regions does not supply the missing YAML/edit input classes |

## Direct remove-ai-slops and programming pass

Loaded and consulted `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` under `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied their perspectives directly to the fix diff, production paths, tests and guards. Their cleanup procedures do not authorize implementation edits in this report-only assignment.

- **Excessive/useless tests:** `test/unit/agent-web.test.ts:532-600` bundles flow defaults, existing agents, anchors, field edits, malformed internal shapes and source-wiring checks into one long test. The guard repeats much of that scenario logic. Core behavioral cases are useful, but a first failure hides later cases and duplicate setup adds maintenance cost. NOTE, not a separate product blocker.
- **Deletion-only/removal tests:** lines 591, 598-599 assert that the old `defaultsSource` property/name is absent; line 529 retains the `mergedFields` absence assertion. These certify an implementation removal, not accurate permissions. They remain green for C1-C3.
- **Tautological tests:** comparisons with the independent server merge on composed source are meaningful. However, untouched existing states receive a server merge as input and the new function copies those exact keys back; equality on that narrow path says little about edited-source semantics. This is limited coverage, not grounds to delete the useful regression.
- **Implementation-mirroring tests:** exact `editorState(...)` call strings at lines 595-597 and raw-storage-shape assertions lock wiring/representation. They cannot replace an edit-and-save oracle comparison. Invalid internal inputs manufactured with `as never` add coverage for impossible declared shapes rather than the missing real-source cases.
- **Production extraction/parsing/normalization:** returning the already parsed shared layer is a small, useful boundary change; no new parser, dependency or gratuitous production module was added. The cached-key loop is not a complete root-cause fix: it masks partial parsing for untouched saved agents while current raw text and new draft source still use a different interpretation. C1-C3 are the concrete consequences, not an architecture preference.
- **Prose pins and comments:** this commit adds no prompt implementation. Existing full capability-copy literals and source-fragment pins are maintenance notes; no approval depends on them. Long fix-history comments explain the intended workaround, but their claim that touched layers match what the gateway merges is disproved by C2.
- **Type/boundary discipline:** declarations expose readonly parsed-layer fields, and TypeScript passes. Broad `Record<string, unknown>`/partial inputs and assertion casts remain, largely matching existing code. No new error suppression or weakened failure test was found. Updating fixtures to use actual merged fields corrects inconsistent fixture inputs rather than weakening the criterion.
- **Size/scope/async:** large existing app/editor modules remain large; no taste-driven refactor is required by this gate. The implementation changes synchronous policy assembly and API response fields, not autosave scheduling. No Android, deployment or unrelated policy expansion appears in this fix.

Peer-report comparison: the inspected attempt-1 and attempt-2 gate reports explicitly cover both skill perspectives and all requested overfit/slop classes. No separate current attempt-3 code-review report or notepad was supplied or located in the scoped evidence/review directories and notepad filename search. Current peer coverage therefore cannot be confirmed; earlier reports do not substitute for this direct pass. This is an input gap, not another product blocker.

## Checked paths and changed-file scope

Code paths refer to 4481083a unless otherwise stated. The preserved verification checkout is now `~/.Trash/verify-t12c-st_01a1aa78-20261105/`.

- Parent worktree `.omo/plans/agent-ux-ae654616.md`: intent, IS-24, guardrails, verification strategy, todo 12 and adjacent draft criteria; `.omo/ulw-execute/brief-common.md`.
- Parent review paths `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t11-t13-gate-review.md` and `agent-ux-ae654616-t11-t12-attempt-2-gate-review.md`.
- Complete commit metadata and diff. Changed production/declaration files: `src/agent/api.ts`, `web/agents.js`, `web/agents.d.ts`, `web/app.js`.
- Changed tests: `test/unit/agent-api.test.ts`, `test/unit/agent-api.guards.ts`, `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`, `test/contract/agent-api.contract.test.ts`.
- Supporting code read/executed: `src/agent/definition.ts`, `src/agent/files.ts`, `test/unit/settings-i18n-web.guards.ts`; registry metadata imported by the real API.
- Evidence read: `.omo/evidence/agent-ux-ae654616/task-12-fix2-before.txt` opening/failure entries, `task-12-fix2-after.txt`, `task-12-fix2-contract.txt`, `task-12-fix2-qa.txt`, `mutation-w3-fix2.md`, `mutation-w3-fix2-run3-closed.txt`, and first 36 lines of `2026-11-05T064511.650Z-agent-web-seed1503188383.json`. Remaining mutation entries and other committed JSON files were not independently reviewed as proof.
- Worker images viewed: `feat-agent-ux-ae654616-w3/.omo/evidence/agent-ux-ae654616/task-12-fix2-desktop-1440-flow-defaults-new.png` and `task-12-fix2-desktop-1440-anchored-agent.png`.
- Historical image viewed: `feat-agent-ux-ae654616-w2/.omo/evidence/agent-ux-ae654616/task-12-mobile-390-new-editor-after-toggle.png`.
- Scratch QA driver `/tmp/zgw-agent-ux-w3-qa/qa.ts`: current step and reporting/cleanup read, not executed or changed.

## Exact evidence gaps, adversarial scope and cleanup

1. No original full user transcript, current peer code-review report or notepad was supplied. Intent is grounded in this assignment, the common brief and explicit plan criteria.
2. No fresh browser run was permitted. Failure behavior was driven through actual app functions and real API/storage with minimal DOM sinks. No failure screenshot or browser-level focus/scroll result is claimed.
3. No complete mutation JSON recount, fresh mutation campaign, full repository test/lint/security gate or plan-wide E2E was performed. This is a task-12 gate, not merge/deployment approval.
4. Malformed inputs and rejected defaults were exercised; stale state was exercised through unsaved raw edits; resume was exercised through draft reload. Unknown keys/comments remained data. Prompt-execution injection, user cancellation of a running operation and repeated session interruptions are not applicable to this synchronous preview fix. No sleep-based success check was used.
5. No JS eval/status tool was exposed, so `currentAttemptDir` could not be queried. The explicit report destination in the task was used. No todo or monitor tool was exposed either.
6. Before cleanup, `git status --short` showed only the requested untracked `node_modules` symlink. The throwaway checkout was moved by absolute path to `~/.Trash/verify-t12c-st_01a1aa78-20261105`; `git worktree prune` exited 0. Fixture cleanup closed isolated databases and removed their own temporary test homes. No production DB/API was accessed, no browser tabs were opened, and no worker files were modified.

Final disposition: **REJECT todo 12 for T12-C1, T12-C2 and T12-C3.** Retain the now-passing R4-R7 cases and verify the current edited source, merge-key clear interaction and reopened anchored draft against the server on identical inputs.
