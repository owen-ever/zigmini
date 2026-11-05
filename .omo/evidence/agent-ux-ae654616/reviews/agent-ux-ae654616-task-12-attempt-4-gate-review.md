# Todo 12 independent gate review, attempt 4

Date: 2026-11-05
Reviewer task: st_01a1ab4c
Reviewed commit: c1ed9c3d0358913357bf2b5df928d29a7f2dfe3c
Reviewed branch: feat/agent-ux-ae654616-w3
recommendation: REJECT

## Findings

### T12-D2 - High: a failed preview presents obsolete permissions as current

- violatedCriterion: IS-24 / todo 12, the box describes the current edited merged definition and must not disagree with the server. The assignment explicitly requests network-error review and permits retaining the last valid answer while pending.
- evidencePointer: `web/agents.js:619-622`; `web/app.js:4756-4766`; `test/unit/agent-web.test.ts:643-650`; reproduction D2 below.
- Observation: open an agent with web enabled, turn web off, then fail that preview request. The box remains `data-state="ready"`, `aria-busy="false"`, with web in Can and no warning. Its request controller is idle. Saving exactly the current source returns 200 with `tools.web: false`.
- Cause: `requestPreview` converts every request error to null; `previewState` converts null back into a ready state with the previous fields. The caller clears pending. The retained fields are no longer identified as historical or unverified.
- Required outcome: after failure, do not present an older answer as a verified answer for the current text. Show unavailable, or explicitly distinguish retained historical values from a current verified preview. Retaining the last valid answer during a pending request can remain.
- Test implication: the assertion at `test/unit/agent-web.test.ts:650` explicitly expects the erroneous ready/idle state after failure. Replace that expectation with the user-facing uncertainty contract; exercise an actual changed permission and compare the same source with save.

### T12-D1 - Medium: an obsolete response clears pending before the latest edit is previewed

- violatedCriterion: IS-24 / todo 12, live current-setting accuracy; the assignment's stale-answer and rapid-typing checks, with the last valid answer retained while pending.
- evidencePointer: `web/app.js:4684-4690`, `web/app.js:4750-4766`; `web/agents.js:852-865`; `test/unit/agent-web.test.ts:631-641`; reproduction D1 below.
- Observation: start with web on, send a preview for web off, then turn web back on while that response is held. Release the off response before the latest edit's debounce fires. The box changes to web unavailable and `aria-busy="false"`, even though the editor is on and the real controller still has a pending latest state.
- Cause: the sequence advances only when a request starts, not when an edit supersedes its input. Since the real controller serializes requests, the response for an obsolete editor state still passes the sequence check. `pending: false` also ignores the controller's outstanding debounce.
- Required outcome: invalidate obsolete responses when the edited source changes, and retain the pending indication until the current source is evaluated or explicitly fails. Verify with the real controller and an injected scheduler, not two concurrent direct calls to `requestPreview`.

No server parse/merge mismatch was found. The prior R4-R7 and C1-C3 input classes now agree with real create/save answers. The two blockers concern how those answers are associated with current editor state, not an alternative architecture preference.

## Intent and outcome

originalIntent: An operator creating or editing an agent should know its abilities and restrictions from the current settings, without guessing how shared defaults, explicit overrides and valid preserved YAML combine.

desiredOutcome: The can/cannot box reflects the definition the server would apply to the same composed source. It updates after edits, handles asynchronous responses without presenting obsolete answers as current, and communicates when a current answer is unavailable.

userOutcomeReview: Moving evaluation to the server closes the demonstrated partial-browser-parser failures. Valid raw edits, merge-key clearing, anchored drafts and shared defaults now agree with save/create. The artifact is not ready because ordinary request timing and a network failure can still make the box assert the opposite permission from the current source without an uncertainty indicator. The scoped tests are green but do not establish the full intended outcome.

## Independent reproductions

All probes ran in the reviewed worktree without editing it. They imported the existing `test/unit/agent-api.guards.ts` fixture, which creates a real AgentApi, AgentFileStore, Store and Hub in a unique temporary home and closes/removes its own fixture afterward. No operating gateway API or database was used.

The asynchronous reproduction used `appFunctions` and `load` from `test/unit/settings-i18n-web.guards.ts` to execute the actual `agentApi`, `commitEditor`, `requestPreview`, `renderCapabilities`, `refreshCapabilities` and `resetPreview` functions. It used the actual `createDraftAutosave` controller with its supported injected scheduler. A minimal DOM sink captured the real renderer's columns, state and attributes. Fetch responses came from the real AgentApi; their delivery was held with deferred promises. The network failure rejected only that transport seam. No sleeps, polling or browser tabs were used.

### Shared setup for D1 and D2

Create and GET an agent from this source:

```yaml
---
name: Race
description: Valid
tools: {web: true}
---
Role
```

Build the editor with `editorState(detail, "agent")`, initialize preview from `detail.fields`, and render it. Let `off = setField(initial, "tools.web", false)` and `on = setField(off, "tools.web", true)`.

### D1: latest edit versus a response still on the wire

1. Call actual `commitEditor(off)` and the real controller's `flush()`. Capture its `idle` promise. The request is now on the wire, with its real API answer held.
2. Call actual `commitEditor(on)`. Leave its newly scheduled debounce unexecuted. This is the normal interval before the 300 ms quiet period completes.
3. Resolve the first fetch with the real off response and await the captured controller promise.
4. Inspect the actual rendered box and controller.
5. Flush and resolve the latest request. It correctly recovers to on, establishing that the first result was obsolete rather than a different server policy.

Observed output:

```json
{"case":"latest-on-edit-while-off-response-held","currentWeb":true,"status":"ready","busy":"true","controllerPending":true,"can":["read","write","history","ask","web"],"line":null}
{"case":"D1-stale-off-response-applied-before-latest-debounce","currentWeb":true,"status":"ready","busy":"false","controllerPending":true,"can":["read","write","history","ask"],"line":null}
{"case":"latest-on-response-recovers","currentWeb":true,"status":"ready","busy":"false","controllerPending":false,"can":["read","write","history","ask","web"],"line":null}
```

This is not the impossible two-requests-in-flight arrangement used by the shipped app test. At most one request was on the wire throughout the reproduction.

### D2: failed current request versus the last valid answer

1. From the recovered on state, call actual `commitEditor(off)` and controller `flush()`.
2. Reject that fetch with `TypeError("network down")` and await the controller's captured `idle` promise.
3. Inspect the rendered box. It has no error or unavailable line.
4. Deliver `saveRequest(agentView.editor)` to the real AgentApi. This request contains the exact current composed source, not a reconstructed approximation.

Observed output:

```json
{"case":"D2-network-error-leaves-ready-enabled-for-current-off","currentWeb":false,"status":"ready","busy":"false","controllerPending":false,"can":["read","write","history","ask","web"],"line":null}
{"case":"D2-same-text-save-oracle","status":200,"web":false,"previewWeb":true}
```

There is no remaining timer/request that will correct this state. A subsequent successful preview, save or reopen can recover it; the failed request itself leaves a false current assertion.

### Closed-editor control

With another real answer held, advance `agentView.load` and mark the view closed, exactly the generation change performed by `closeAgents`. Releasing the answer leaves preview state unchanged. The independently executed probe printed `CLOSED_EDITOR_ANSWER_DROPPED_PASS`. Source inspection confirms `closeAgents` also stops the queued preview. This verifies the response-generation guard, not browser focus behavior.

## Parse/merge, protocol and security review

### Save/create equivalence

The paths use the same source transformation and parser, not a second browser interpretation:

| Path | Relevant operations |
| --- | --- |
| Preview | `AgentFileStore.parse(source)` -> `parseAgentDefinition(withSchema(source))` -> `readDefaults()` -> `mergeAgentDefinition` |
| Create | `create(source)` -> `withSchema(source)` -> write exact transformed bytes -> `read(id)`/`parseAgentDefinition` -> detail -> `readDefaults()` -> `mergeAgentDefinition` |
| Existing save | `save(id, source)` -> `withSchema(source)` -> write exact transformed bytes -> detail/read/`parseAgentDefinition` -> `readDefaults()` -> `mergeAgentDefinition` |

Evidence: `src/agent/files.ts:56-66,120-134,166-177`; `src/agent/api.ts:122-127,147-155,369-390,450-458`; `src/agent/definition.ts:94-108,153-178`.

There is no name or description filled only by create. Both are required by the same parser. The generated id belongs to storage/conversation identity and is not a merged permission field. `draftId` controls draft archival, not policy. Missing schema is inserted by the same `withSchema` operation. Preview validation is not a guarantee that an existing agent can be saved despite a concurrent deletion or an invalid draft id; those lifecycle checks are outside the box's policy computation.

### Independently rerun input matrix

For each accepted case, send actual `previewRequest(state)`, then actual `saveRequest(state)`, and assert full returned `fields` equality. The real API unit tests additionally check origins equality.

| Class | Result |
| --- | --- |
| R4 block defaults with web/notify/skills, new and existing editor | PASS; web true, notify true, shared skill; create 201/save 200 |
| R5 clearing explicit web override with shared true | PASS; falls back to true |
| R5 clearing explicit web override with package fallback | PASS; false, notify false, skills empty |
| R6 flow-root defaults, new and existing editor | PASS; same fields as create/save |
| R7 existing anchored own tools/notify/skills | PASS; same fields as save |
| C1 current raw YAML adding tools/notify/skills | PASS; same fields as save |
| C2 off then clear with retained YAML merge key | PASS; web true, same fields as save |
| C3 PUT/GET real anchored draft, reopen and create | PASS; same fields as create |
| Missing name / missing description | 200 with `valid:false`, field name / description |
| Unsupported schema / quoted string boolean | 200 with `valid:false`, field schema / tools.web |
| Recursive alias | 200 with `valid:false`, field frontmatter |
| Invalid YAML | Shipped real-API tests and inspected UI QA show unavailable, no columns |
| Latest edit while previous response is held | FAIL T12-D1 |
| Transport failure after changed permission | FAIL T12-D2 |
| Last valid answer while request is actually pending | PASS before settlement; busy true |
| Closed editor generation | PASS; held response ignored |

### Read-only behavior and access boundaries

- Preview reaches no create/save/archive/conversation/event method. Its only filesystem read is the fixed, checked `defaults.md` through `readDefaults`; the source itself is an in-memory string. Current source/defaults fields are echoed as data, not interpreted as file locations.
- An independent batch of successful and failed previews preserved the full agent-definition list, conversation list and emitted-event count. The bounded alias preview also left zero agents and zero events before its comparison create. The reproduced unit guard verifies a fresh preview does not create `.drafts`.
- Injected request keys `path`, `defaults` and `id`, and source fields containing `/etc/passwd` and traversal strings, did not select files. The returned unknown fields were exactly the submitted data. No arbitrary-file-read/probe path was found.
- `src/main.ts:643-645` routes preview through the same AgentApi as all agent endpoints. `src/agent/api.ts:371` rejects untrusted access before parsing. Independent GET/POST/PUT/DELETE preview probes all returned 403 `{error:"forbidden"}` for untrusted callers. The HTTP contract also passed its app-port restriction check.
- The definition parser rejects source above 32768 UTF-8 bytes before YAML parsing. Preview accepts request source up to 65536 bytes so it can return a definition-level invalid result; beyond that it returns 413. Independent 65536/65537-byte and multibyte probes agreed. The announced JSON-body precheck rejects content-length above 327680; required unit guards passed both sides of that boundary.
- Malformed JSON returned 400 `{error:"invalid_request"}`. Missing/non-string source and wrong methods are covered by the reproduced API tests. Definition refusals use 200 `{valid:false,error:"invalid_agent_definition",field}` intentionally; transport/request refusals use the existing API error envelope. T12-D2 concerns the client's handling of the latter, not the server error shape.
- The content-length check is an announced-length check, not a streaming body cap. Save already reads JSON before validating source; no new arbitrary request-body capability was found here. No stronger streaming-limit claim is made.

### YAML CPU class

`canonical` rejects cycles but recursively visits repeated acyclic aliases. Preview uses the same parser, validation and merge as save/create; it does not introduce another expansion mechanism. A bounded six-way, five-level alias DAG (276 source bytes) returned equal fields through preview and create: preview 28 ms, create 38 ms on this run. Those measurements are observations, not a performance guarantee. Large acyclic alias expansion remains an existing parser concern shared with save; no preview-only acceptance or amplification beyond the compared save path was demonstrated. No destructive resource-exhaustion payload was run.

## User-visible surface and evidence audit

- The only production `capabilities(...)` caller is `web/app.js:4716`, using `preview.fields`. Text search found no `effectiveFields` or `mergedFields` production reference. `inheritedFields`/`applyLayer` still serve editor rows, not this box. Existing detail/save answers initialize the box directly from server fields.
- Inspected the actual new English/Korean loading and unavailable dictionary entries. Both are natural; Korean uses polite sentences. Rendering the unavailable state removes columns. The network-error case does not reach that message when a prior ready answer exists.
- Viewed all four final box-state desktop captures: C1 raw YAML, invalid/unavailable, C2 cleared merge key, C3 reopened draft. Their displayed capabilities agree with their recorded accepted inputs and there is no visible overlap. The two input-only captures were listed but not separately viewed.
- Viewed the historical wave-2 390 px mobile after-toggle capture: the box is one column and legible. It predates this asynchronous implementation and is not evidence for its new pending/error behavior.
- Read `task-12-fix3-qa.txt`, the complete QA JSON, and the scratch driver's `fix3` step. The driver uses actual detail fields after save/create, fixing the older summary-only oracle. Its waits are MutationObserver-based and bounded. It does not exercise held responses or network failure; its stale-answer claim delegates to the too-narrow unit test. The JSON's top-level task label still says todo 11, although its step and content are task 12. This is a labeling NOTE, not a blocker.
- Read the before/after evidence. Before failures show the route and functions missing and a later busy-marker regression; they do not demonstrate that the final sequencing behavior handles queued edits correctly.
- Read the mutation note, final fresh transcript, and final JSON summary; searched prior run/replay outcomes. The final recorded sample kills 16/16 API and 24/24 web mutants, with no exclusions. This is sampled coverage, not all 94/345 candidates. The final transcript exposes every selected mutation; the JSON reader elided repetitive result bodies. No fresh mutation campaign was run by this reviewer. The new app sequencing functions are not exercised by the added `web/agents.js` mutation regions, so those counts do not settle D1/D2.

## Direct remove-ai-slops and programming pass

Loaded and consulted the installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md` and `programming/references/typescript/README.md` under `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied them directly to the complete code/test diff and relevant production paths. This report-only assignment overrides their implementation/refactoring procedures.

| Perspective | Direct assessment |
| --- | --- |
| Excessive/useless tests | API and web additions bundle many scenarios into long tests and repeat substantial guard assertions. Real API comparisons are valuable; grouping makes later failures harder to diagnose. NOTE, not a product blocker. |
| Deletion-only/removal tests | `test/unit/agent-web.test.ts:467` checks absence of `effectiveFields`/`mergedFields`; lines 541-543 retain `defaultsSource` absence checks. These certify removals, not accurate current permissions. They do not justify approval. |
| Tautological tests | Full comparisons with a real independent create/save path are meaningful. Request-body equality against the same `composeSource` helper only proves transport wiring, not source semantics. The real-API scenarios supply the stronger evidence. |
| Implementation-mirroring tests | Source-fragment pins around lines 460-470 lock exact controller/render wiring. The async test bypasses the controller and starts two requests together, explicitly admitting production never does that. It misses the actual edit-before-debounce race D1. |
| Wrong behavior encoded as success | `test/unit/agent-web.test.ts:650` and preview-state guard expectations preserve a ready state after a failed current request. This supplies false confidence for D2; a passing test is not the stated user contract. |
| Prose pins | The new unavailable-message literal at line 457 and renderer assertions duplicate dictionary text rather than asserting shipped-copy equality. No model-prompt test was introduced. Treat copy-maintenance concerns as NOTE. |
| Production extraction/parsing/normalization | No dependency, new YAML parser or normalization framework was added. `AgentFileStore.parse` exposes the existing private schema transformation for a real read-only evaluation seam. Server evaluation removes the former duplicate permission computation. No architecture-taste rejection. |
| Async and error discipline | Reusing the existing serialized debounce avoids overlapping requests but does not tie answers to the latest edited input. The broad preview catch erases failure information and marks historical fields ready. These have the concrete D1/D2 effects above. |
| Types and boundaries | Typecheck passes. The preview declaration is readonly but does not encode status/fields relationships as a discriminated union. Existing and new tests use assertion casts/non-null assertions. These are maintenance notes, not independent failed success criteria. |
| Size/scope | Existing large app/editor/test modules remain large. No unrelated refactor, Android change, deployment change or permission expansion was introduced. No size-driven rewrite is demanded by this gate. |

Peer-report comparison: the prior attempt-2 and attempt-3 reports explicitly cover both skill perspectives and every requested overfit/slop category. No separate current attempt-4 code-review report or notepad path was supplied or found in the scoped worker/parent searches. Therefore current peer coverage cannot be confirmed. This is an evidence-input gap, not a separate success-criterion blocker; it does not replace this direct review.

## Required checks and commit hygiene

Independently executed in the reviewed worktree:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts test/unit/agent-files.test.ts test/unit/agent-definition.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-api.contract.test.ts
```

- Units: 558 pass, 0 fail, 3731 expectations, 33 files, exit 0.
- TypeScript: exit 0.
- HTTP contracts: 12 pass, 0 fail, 103 expectations, exit 0.
- Initial asynchronous calls returned handles but no accessible completion output. No monitor/session-output tool was exposed. One process listing established they had exited; each command was repeated once in foreground to recover exact output/exit evidence. This was not a retry of a known failing test.
- LSP diagnostics could not initialize: installed TypeScript 7.0.2 provides no `tsserver.js`. The requested compiler check passed; no claim of clean LSP diagnostics is made.
- Full commit metadata/diff scan: author and committer are `owen-ever`; no `Co-authored-by` trailer; zero home absolute-path matches. This is scoped commit hygiene, not the full private-baseline scan.
- Worker `git status --short` before and after inspection showed only its pre-existing untracked `node_modules` entry. No worker implementation, test or evidence file was edited.

## Checked paths

Unless qualified below, paths are relative to `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w3` at c1ed9c3d.

- Complete commit metadata and code/test diff.
- Production/declarations: `src/agent/api.ts`, `src/agent/files.ts`, `src/agent/definition.ts`, `web/agents.js`, `web/agents.d.ts`, relevant `web/app.js` editor/request/render/save/lifecycle functions, changed `web/i18n/main.js` and `web/style.css` entries.
- Routing/policy support: relevant `src/main.ts` routing and `host/omo-bridge/agent-control.ts` tool/path-policy sections.
- Tests/fixtures: changed portions of `test/unit/agent-api.test.ts`, `test/unit/agent-api.guards.ts`, `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`, `test/contract/agent-api.contract.test.ts`; `test/unit/settings-i18n-web.guards.ts` function loader and module loader.
- Evidence root `.omo/evidence/agent-ux-ae654616/`: `task-12-fix3-before.txt`, `task-12-fix3-after.txt`, `task-12-fix3-qa.txt`, `task-12-fix3-qa.json`, `mutation-w3-fix3.md`, `mutation-w3-fix3-run4-fresh.txt`, final `2026-11-05T103020.687Z-agent-web-seed1363964074.json` summary; prior run 1/2/replay outcome lines.
- Viewed images in that root: `task-12-fix3-desktop-1440-c1-raw-yaml.png`, `task-12-fix3-desktop-1440-unavailable.png`, `task-12-fix3-desktop-1440-c2-merge-key-cleared.png`, `task-12-fix3-desktop-1440-c3-reopened-draft.png`.
- Scratch driver `/tmp/zgw-agent-ux-w3-qa/qa.ts`: harness/reporting and `fix3` step, read but not run or changed.
- Parent worktree `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`: `.omo/plans/agent-ux-ae654616.md` intent/guardrails/verification/todo 12; review `agent-ux-ae654616-task-12-attempt-3-gate-review.md`; relevant R4-R7 and skill-review sections of `agent-ux-ae654616-t11-t13-gate-review.md` and `agent-ux-ae654616-t11-t12-attempt-2-gate-review.md` under the same evidence reviews directory.
- Historical image: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w2/.omo/evidence/agent-ux-ae654616/task-12-mobile-390-new-editor-after-toggle.png`.

## Exact evidence gaps and scope limits

1. No original full conversation, current separate code-review artifact or notepad was supplied. Intent is grounded in this assignment and the explicit IS-24/todo-12 plan criteria.
2. No new browser interaction was permitted. The new failures are reproduced through actual app functions, renderer, controller and API with a minimal DOM sink and controlled transport. No failure screenshot, browser focus/scroll proof or fresh mobile run is claimed.
3. No fresh full `test:all`, lint, private-baseline security scan, mutation campaign or plan-wide E2E was run. This is task-12 acceptance review, not merge/deployment approval. No known pre-existing test failure was encountered in the required commands.
4. No exhaustive alias-exhaustion attack or streaming-body stress test was run. The bounded probe and code-path comparison establish shared behavior, not a universal resource bound.
5. No JS eval/status tool was exposed to query `currentAttemptDir`; no todo/monitor tool was exposed either. The task's exact explicit report destination was used.
6. This report is the only authored artifact. Tests/probes used their isolated fixture storage and cleanup. No browser tabs, production database, production API, commits, merges or deployment actions were used.

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "goalId": "agent-ux-ae654616",
  "todoId": 12,
  "attempt": 4,
  "commit": "c1ed9c3d0358913357bf2b5df928d29a7f2dfe3c",
  "recommendation": "REJECT",
  "status": "needs-fix",
  "blockers": [
    {
      "id": "T12-D2",
      "severity": "high",
      "violatedCriterion": "IS-24 / todo-12 current edited permissions must match server application",
      "observation": "A failed preview leaves old enabled permissions ready and idle with no warning; the identical current source saves with web disabled.",
      "evidencePointer": "web/agents.js:619-622; web/app.js:4756-4766; report reproduction D2"
    },
    {
      "id": "T12-D1",
      "severity": "medium",
      "violatedCriterion": "IS-24 / todo-12 live current settings; stale-answer and pending-state handling",
      "observation": "An obsolete response applies and clears busy while a newer edit is still queued in the real debounce controller.",
      "evidencePointer": "web/app.js:4684-4690; web/app.js:4750-4766; web/agents.js:852-865; report reproduction D1"
    }
  ],
  "checks": {
    "unit": "558 pass, 0 fail, exit 0",
    "typecheck": "exit 0",
    "contract": "12 pass, 0 fail, exit 0",
    "priorCases": "R4-R7 and C1-C3 pass against real create/save"
  }
}
```

Final disposition: REJECT task 12 for T12-D2 and T12-D1. Preserve the passing server-evaluation cases; correct answer freshness and failure presentation, then verify those scenarios with the actual serialized controller.
