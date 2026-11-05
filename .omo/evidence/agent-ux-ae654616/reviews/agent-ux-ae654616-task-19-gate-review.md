# Gate review: agent-ux-ae654616 todo 19

recommendation: REJECT

Reviewed commits: `c0b19ce4270e332ab98e9502af28703eb609da11` and `ebf4ce97d70c22f68bec52423b051ff0d4f9235b`.

Reviewed worktree: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-web`, branch `feat/agent-ux-ae654616-web`. Relative production and test paths resolve there at `ebf4ce97`, unless stated otherwise. No executor files were edited.

## Blockers

### F1 - P2: Loading refreshed agent metadata leaves existing bubbles and reference labels stale

- violatedCriterion: **IS-16 / T19-NAME-AVATAR**. Bubbles must show the agent's definition name and icon, with name taking priority. Todo 19 also requires repainting that conversation when its name changes. The review request explicitly includes stale_state and history reload.
- evidencePointer: `web/app.js:4684-4693` (`loadAgents`); `web/app.js:1422-1423` (snapshot starts loading without awaiting it); `web/app.js:188-196` (speaker selection and row creation); `web/app.js:4791-4798` (repainting for updates, but not list refreshes). Independent reproduction and outputs are below.
- Observation: `loadAgents()` replaces `agentState.list` and redraws the group, header, and sidebar profile, but never repaints existing bot rows or assistant reference labels. History rendered before metadata arrives retains its fallback first-letter avatar after the actual emoji becomes available. Following a rename while disconnected, reconnect refreshes the profile to the new name/icon while retained or replayed bubbles and references still show the old name/icon. The mismatch persists after the request completes.
- User impact: One conversation simultaneously displays different identities in its profile and transcript. In the offline-rename case, the highest-priority requirement, the bubble name, fails.
- Required correction: Reconcile the visible conversation's rows and reference labels when an accepted agent-list refresh changes its speaker, including reconnect/history ordering. Preserve main and other-conversation isolation. Add a deterministic deferred-response regression test rather than another source-substring assertion.

```json
{
  "blockers": [{
    "id": "F1",
    "severity": "P2",
    "violatedCriterion": "IS-16 / T19-NAME-AVATAR",
    "observation": "Delayed metadata or an offline rename refreshes the profile but leaves existing bubble names/icons and assistant reference labels stale.",
    "evidencePointer": "web/app.js:4684-4693; this report, Independent stale-state reproduction"
  }]
}
```

## Original intent and user outcome

originalIntent: Fix bug 284 so users distinguish their custom agent's answers from main's answers. Apply the definition name to bubbles first, then the text icon and sidebar profile, without changing main's stored name or picture.

desiredOutcome: Live messages, history, conversation switches, and renames use the correct speaker. Emoji icons, name initials, and the fallback symbol render as text. The sidebar has the agent subtitle. Double-clicking its name or avatar opens that agent's editor. Main retains its profile; Android is untouched.

userOutcomeReview: The steady-state implementation delivers the requested visual result. Realtime updates repaint the correct conversation, and late frames from another conversation are rejected. However, reconnect can leave the transcript identifying the old agent while the sidebar identifies the renamed agent. The green unit suite and historical QA do not cover this ordering. The artifact therefore does not yet satisfy IS-16.

## Criteria and results

T19 criterion IDs are review-local labels for existing requirements, not additional requirements.

| Criterion | Result and evidence |
| --- | --- |
| IS-16 / T19-NAME-AVATAR | FAIL in delayed-load/reconnect cases, F1. Steady-state selection works through `speakerView`, `speaker`, and `botRow`. |
| T19-TEXT-ICON | Emoji, first letter, and fallback text are supported by `web/agents.js:766-810` and `web/profile.js:90-105`. Avatar guards passed. The no-icon capture visibly uses the initial. Delayed metadata has the F1 defect. |
| T19-PROFILE | `web/app.js:282-297` derives sidebar name, avatar, subtitle, and tips from the current speaker. Desktop agent/back-to-main captures show the corresponding profile. |
| T19-EDITOR | Both double-click handlers at `web/app.js:308-327` open `openAgents("editor", view.agentId)` and return before main editing. Historical QA inspects the selected editor's name. |
| T19-MAIN | Main name/icon branches remain intact. Independent realtime-update and late-event probes preserve Zig. Back-to-main capture shows the original picture and default-agent subtitle. |
| T19-RENAME-ISOLATION | Realtime own rows/references change; another agent's update leaves them alone; main remains main. Refresh after an offline rename fails as F1. |
| T19-HISTORY-SWITCH | Actual-handler probe rejects late inactive-conversation history/live frames. Ordinary mobile history QA is consistent. Delayed metadata is the uncovered ordering. |
| T19-UNIT | Requested four-file command reproduced: 69 pass, 0 fail, 246 expect calls. |
| T19-GUARD | Added speaker and avatar guards execute in the requested suites. Two guards among three new todo-19 test cases exceed the plan's 20% threshold. |
| T19-TDD | `task-19-before.txt`: 46 pass / 4 fail, exit 1; missing speaker function and unchanged picture avatar fail. `task-19-after.txt`: 50 pass / 0 fail. Before-run history inspected, not independently rerun. |
| T19-QA | Desktop/mobile captures exist. Five relevant PNGs were visually inspected, including no-icon and renamed agent. No blank, overlapping, or horizontally clipped changed UI observed. |
| FOLLOWUP-OLD-SERVER | PASS: the explicit fixture strips `hidden`, including from actual lane A metadata whose schema has `hidden: true`. |
| FOLLOWUP-EVIDENCE | `task-8-before.txt:4` now records exit 1, correcting the earlier inconsistent annotation. |
| MUST-NOT | No Android, server, extension, permission, security allowlist, knowledge hash, deletion, delegation, field-position, or rule-description change in the scoped diff. |
| COMMIT-METADATA | Both author and committer are `owen-ever` with the specified noreply email. No Co-authored-by trailer. |
| PRIVACY | All 19 changed text files searched for home absolute paths and the local account name: no matches. Commit messages inspected. Not a full private-baseline scan. |
| TYPECHECK | Clean-environment TypeScript check completed with `TSC_EXIT_CODE=0`. |

## Reproduced commands

Executed from the target worktree:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-web.test.ts test/unit/profile-web.test.ts test/unit/chat-labels-web.test.ts test/unit/turn-stats-web.test.ts
```

Observed: Bun 1.4.2 (744846f84), 69 pass, 0 fail, 246 expect calls, four files, 104 ms. The background call exposed complete passing output, but no separate completion notification; no hidden exit code is inferred.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bunx tsc --noEmit -p .
```

The initial background typecheck exposed no completion output. A visible invocation then printed `TSC_EXIT_CODE=0`; that is the typecheck evidence used here.

### Independent stale-state reproduction

A read-only inline Bun harness executed the actual function bodies from `web/app.js` in `node:vm`: `currentConversation`, `speaker`, `botRow`, `messageRow`, `roleLabels`, `renderAgentProfile`, `loadAgents`, `repaintSpeaker`, and `receiveAgentUpdate`. It imported real `web/agents.js`, `web/profile.js`, and `web/i18n.js`. The DOM double extended existing `FakeEl` from `test/unit/profile-web.guards.ts` with append and class-selector traversal. Production row construction, speaker selection, profile rendering, and avatar rendering executed; their transformations were not reimplemented.

Unrelated surfaces, timestamp formatting, and network transport were stubbed. `agentApi` returned an explicitly controlled promise. No sleeps, retries, polling, or timing-dependent assertions were used.

Reproduction:

1. Select `c1`, agent ID `a1`. Register a deferred `/api/agents` response and call actual `loadAgents()`.
2. Render a bot row through actual `botRow`/`messageRow` while pending. Capture an assistant reference label from actual `roleLabels()`.
3. Resolve with `a1`, name `New Agent`, icon U+1F3AF. Await `loadAgents()`.
4. Inspect row/profile/reference. Profile is current; existing row is unchanged.
5. Repeat with cached metadata `Old Agent` / `O`, representing a reconnect after a rename elsewhere. Bubble name and reference remain old.

Observed outputs, with the icon JSON-escaped:

```json
[
  {
    "scenario": "initial_history_before_agent_metadata",
    "before": {"rows": [{"name": "New Agent", "icon": "N", "image": null}], "reference": "New Agent"},
    "after": {
      "rows": [{"name": "New Agent", "icon": "N", "image": null}],
      "profile": {"name": "New Agent", "icon": "\ud83c\udfaf"},
      "reference": "New Agent"
    },
    "defect": true
  },
  {
    "scenario": "reconnect_after_offline_rename",
    "before": {"rows": [{"name": "Old Agent", "icon": "O", "image": null}], "reference": "Old Agent"},
    "after": {
      "rows": [{"name": "Old Agent", "icon": "O", "image": null}],
      "profile": {"name": "New Agent", "icon": "\ud83c\udfaf"},
      "reference": "Old Agent"
    },
    "defect": true
  }
]
```

This production ordering is reachable: `onServerEvent` starts `loadAgents()` without awaiting it at `web/app.js:1422`, immediately selects/resumes the conversation, and can retain its rows. History can also arrive before the HTTP response. No row reconciliation follows completion of that request.

The same harness confirmed:

```text
PASS realtime rename updates own conversation and reference; other-agent update leaves current rows alone; main remains Zig
```

### Rapid-switch probe

A separate read-only VM probe executed actual `onServerEvent`. With main/agent history requests outstanding, it switched to the agent, delivered late main history/live frames and current agent frames, then reversed the sequence. Unrelated services and the rendering sink were stubbed; real `speakerView` supplied names.

```json
{
  "probe": "rapid_switch_late_history_and_live_frames",
  "result": "PASS",
  "shown": [
    {"kind": "history", "conv": "c1", "speaker": "Agent"},
    {"kind": "live", "conv": "c1", "speaker": "Agent"},
    {"kind": "history", "conv": "main", "speaker": "Zig"},
    {"kind": "live", "conv": "main", "speaker": "Zig"}
  ]
}
```

This confirms the filters at `web/app.js:1442` and `web/app.js:1581-1583`, separately from F1.

### Old-server follow-up verification

Read `test/unit/agent-web.test.ts:62-79` and lane A `src/agent/fields.ts:10-16,43-46`. The follow-up explicitly strips `hidden` rather than assuming the current registry lacks it. A clean-environment inline probe imported actual lane A metadata and the reviewed web module, asserted `schema.hidden === true`, applied the same stripping expression, and rendered editor rows using both old/current metadata.

```text
PASS explicit old server from hidden=true metadata: schema not drawn
PASS actual hidden=true server: schema not drawn
PASS ebf4ce97 old-server mapping removes hidden without mutating the current registry
```

`git diff --quiet 244e59e0 -- src/agent/fields.ts` in lane A returned 0. The imported metadata file therefore matches the named commit. The optional detached cherry-pick simulation was not performed; the entire combined tree is not claimed tested.

## Adversarial classes and evidence integrity

- **stale_state:** F1 reproduced by controlled response order. Realtime own/other/main rename paths passed.
- **dirty_worktree:** Initial/final HEAD exactly `ebf4ce97d70c22f68bec52423b051ff0d4f9235b`; final tracked diff against it returned 0. Sole untracked entry before/after was existing `node_modules`, linked to the main checkout's dependencies. No worker/dependency files changed.
- **misleading_success_output:** Tests observed directly. Historical QA compared with driver, detailed records, and images. The driver waits for creation and ordinary history; it neither delays metadata nor renames while disconnected. Its PASS cannot establish F1 coverage. The profile mutation report requests count 12 but has four candidates/results, all killed; the agent report has 24 killed results, including removal of the new main-speaker branch. These are historical results, not fresh mutation runs.
- **cancel/resume and switching:** Actual-handler probe rejects inactive-conversation frames. Reconnect metadata reconciliation fails.
- **malformed input / prompt injection:** No new parser, HTML construction, model-text injection, or input trust boundary. Names/icons use textContent; server validation is unchanged. No unrequested hardening demanded.
- **hung/flaky commands / interruptions:** Unit checks are synchronous; independent async probes control exact promise completion. Inspected QA uses bounded MutationObserver waits, not fixed sleeps. Historical cleanup/interruption claims were not reconstructed.

## Direct remove-ai-slops and programming review

Neither skill was advertised or found as a loadable file in the declared skill root or searched local skill directories. Applied the prompt's criteria directly to diff, production paths, tests, guards, and QA driver.

- **Excessive/useless tests:** The ordinary speaker test repeats several speaker-guard expectations. Its remaining source-spelling assertions add maintenance cost without exercising the refresh boundary.
- **Deletion/removal-only tests:** Absence assertions for `who: agentName` are paired with positive speaker/avatar checks, not standalone removal tests. Updating obsolete profile/turn-statistics callers is appropriate.
- **Tautologies / implementation mirroring:** `test/unit/agent-web.test.ts:300-317` pins four botRow calls, exact statements/formatting, and double-click branches. `test/unit/profile-web.test.ts:53-65` repeats some pins. These pass despite F1. Real module/avatar guards are useful, not tautological.
- **Prose pinning:** `test/unit/agent-web.test.ts:315-316` pins labels/tips, including a full tooltip sentence. The subtitle is explicit; tooltip wording is not a machine-consumed contract. This is a maintenance note, not a separate blocker.
- **Production extraction / parsing / normalization:** `speakerView` reuses header identity; `botRow` has four callers; profile/repaint helpers serve actual update paths. No unnecessary parser, normalization layer, dependency, framework, or unrelated extraction found. F1 is missing integration, not an architecture objection.
- **Programming:** Inspected state ownership and inactive-conversation filters. Main updates remain guarded. TextContent avoids interpreting names/icons as HTML. No new suppression, skipped test, weakened security rule, fixed-delay test, or scope drift found.
- **Peer-report comparison:** No todo-19 code-review report or notepad supplied/found in relevant evidence. Earlier `.omo/evidence/agent-ux-ae654616-t1-t8-gate-review.md` explicitly covers both perspectives but reviews other commits/todos. It is not substitute coverage for this change. Plan-wide F2 is later work; this input gap is not a scoped blocker.

## Nonblocking notes

- **N1:** Source-text assertions provide false confidence about event ordering. When fixing F1, prefer the behavioral deferred-metadata regression; no production extraction solely for testing is requested.
- **N2:** `git diff --check 2c9df490 ebf4ce97` exits 2 for trailing whitespace in `task-19-before.txt:33`, an embedded failure-output gutter. Evidence-format note, not a product/acceptance failure.
- **N3:** Scratch driver `/tmp/zgw-agent-ux-qa/qa.ts` was inspected but is uncommitted. PNGs are git-ignored and lack immutable source hashes. Contents support appearance, not exact-commit provenance or adversarial ordering.

## Checked artifact paths

Requirements: `.omo/plans/agent-ux-ae654616.md` (IS-16, Must have/NOT, verification, todo 19, final wave, commit strategy, success table); `docs/patch-notes-next.md:202-221`; both commit metadata records and the `2c9df490..ebf4ce97` diff.

Production/tests: `web/agents.js`, `web/agents.d.ts`, changed and surrounding identity/history/event portions of `web/app.js`, `web/profile.js`, `web/profile.d.ts`, `web/i18n/main.js`, `web/style.css`; `test/unit/agent-web.test.ts`, `agent-web.guards.ts`, `profile-web.test.ts`, `profile-web.guards.ts`, `turn-stats-web.test.ts`; `chat-labels-web.test.ts` executed. Lane A `src/agent/fields.ts` inspected and compared with `244e59e0`.

Executor evidence:

- `.omo/evidence/agent-ux-ae654616/task-19-before.txt`, `task-19-after.txt`, `task-19-qa.txt`, `task-19-qa.json`.
- `.omo/evidence/agent-ux-ae654616/task-8-before.txt`: corrected exit header and changed-file privacy scan.
- `.omo/evidence/mutation/2026-11-05T040230.914Z-agent-web-seed557645118.json`.
- `.omo/evidence/mutation/2026-11-05T040231.204Z-profile-web-seed1390764346.json`.
- `/tmp/zgw-agent-ux-qa/qa.ts`: inspected, not executed.
- Parent checkout `.omo/evidence/agent-ux-ae654616-t1-t8-gate-review.md`: prior integration/evidence context, not todo-19 approval.

Images opened under the target worktree's `.omo/evidence/agent-ux-ae654616/`:

- `task-19-desktop-1440-agent-chat.png`.
- `task-19-mobile-390-agent-chat.png`.
- `task-19-desktop-1440-back-to-main.png`.
- `task-19-desktop-1440-agent-no-icon.png`.
- `task-19-desktop-1440-agent-renamed.png`.

The other two main captures were listed but not separately opened.

## Exact evidence gaps and limits

1. No todo-19 peer review/notepad supplied; matching peer skill coverage cannot be attested.
2. Browser QA not rerun. Five historical PNGs and driver inspected; F1 reproduced in a deterministic production-function DOM/VM harness, not a new browser capture.
3. Historical before/mutation runs not rerun. Their records do not replace the independently executed acceptance command.
4. No combined-tree cherry-pick run. Old-server behavior verified using actual lane A metadata, whose file matches `244e59e0`.
5. Full test:all, private-baseline security scanning, and plan-wide E2E not run for this todo gate. Literal changed-file scanning does not replace those gates.
6. No operating-home before/after marker for historical cleanup. Reviewer invoked no operating gateway API, DB, restart, or deployment.
7. No JS eval or monitor/session-output tool exposed. SDK status executed in a Bun JS process returned `ULW_LOOP_PLAN_MISSING`; this is the prescribed fallback report path. No loop plan changed.
8. Inline probes wrote no files. Their methods, outputs, and source pointers are recorded here; no standalone harness artifact claimed.
9. Markdown LSP diagnostics could not run: no `.md` language server is configured. Report content was read back; production TypeScript check exited 0.

## AdversarialVerify JSON

```json
{
  "todo": 19,
  "commits": ["c0b19ce4270e332ab98e9502af28703eb609da11", "ebf4ce97d70c22f68bec52423b051ff0d4f9235b"],
  "recommendation": "REJECT",
  "verdict": "needs-fix",
  "failure_class": "stale_state",
  "findings": [{
    "id": "F1",
    "severity": "P2",
    "violatedCriterion": "IS-16 / T19-NAME-AVATAR",
    "file": "web/app.js",
    "line": 4692,
    "observation": "loadAgents refreshes the profile but not existing bubbles/references. Delayed metadata leaves fallback icons; reconnect after an offline rename leaves old names/icons and reference labels.",
    "evidencePointer": "web/app.js:4684-4693; .omo/evidence/agent-ux-ae654616-task-19-gate-review.md, Independent stale-state reproduction",
    "requiredAction": "Reconcile the visible transcript on accepted metadata refresh and add a deterministic deferred-load/reconnect test, preserving main and other-conversation isolation."
  }],
  "checks": {
    "requestedUnitTests": "69 pass, 0 fail",
    "typecheck": "exit 0",
    "rapidSwitchLateFrames": "PASS",
    "realtimeRenameIsolation": "PASS",
    "oldServerFixtureWithHiddenTrueMetadata": "PASS",
    "trackedWorktreeMatchesCommit": true,
    "androidChanged": false,
    "author": "owen-ever",
    "coauthoredByTrailer": false,
    "changedTextHomeAbsolutePathMatches": 0
  },
  "report": ".omo/evidence/agent-ux-ae654616-task-19-gate-review.md"
}
```
