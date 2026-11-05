# Task 21 web, attempt 2: AdversarialVerify

```json
{
  "reviewType": "AdversarialVerify",
  "recommendation": "REJECT",
  "needsFix": true,
  "commit": "4e68044d73aa1730a950f52702794fe55f4aa71f",
  "scope": "Todo 21 steps 3 and 4, including reconciliation after applying a definition",
  "originalIntent": "Apply a changed saved agent definition immediately from the editor without sending a chat message, with truthful confirmation, outcome messages, and header controls.",
  "desiredOutcome": "A confirmed request opens the replacement agent session. Success requires its matching applied SHA after rotation. Editor and header controls reflect authoritative saved/session state, including failures and subsequent saves. Main retains its existing behavior.",
  "userOutcomeReview": "The previous failed-open defect T21W-B1 is fixed when the reconciliation GET succeeds. Required suites pass. A delayed reconciliation GET can nevertheless overwrite a newer real agent.updated event and save result: the API reports stale:true while the header loses its warning and Apply now disappears.",
  "blockers": [
    {
      "id": "T21W-B2",
      "severity": "P2",
      "violatedCriterion": "IS-13; todo 20 stale-state highlighting; todo 21 changed-save Apply now condition and step 4 stale-agent open:true behavior",
      "location": "web/app.js:4887-4892",
      "observation": "The load counter orders GETs only. A newer agent.updated/save response does not invalidate the outstanding GET, so its older nonstale snapshot can erase a newer stale definition and hide Apply now.",
      "evidencePointer": "web/app.js:4882-4895,4985-4997,6394; web/agents.js:1119-1126; this report, Independent lifecycle evidence / GATE21WB_LIVE_UPDATE_RACE",
      "requestedCorrection": "Prevent outstanding list answers from overwriting newer authoritative agent updates or save responses. Add a deterministic regression that holds the post-apply GET, saves another changed definition, delivers its update, then releases the older GET and checks the warning, Apply now, and open:true header request. Preserve the B1 correction."
    }
  ],
  "previousBlockers": [
    {
      "id": "T21W-B1",
      "result": "FIXED for a successful authoritative reload",
      "evidencePointer": "Independent lifecycle evidence / GATE21WB_B1"
    }
  ],
  "verification": {
    "unit": { "pass": 603, "fail": 0, "files": 34, "assertions": 4470, "exitCode": 0 },
    "typecheck": { "exitCode": 0 },
    "contract": { "pass": 14, "fail": 0, "assertions": 120, "exitCode": 0 },
    "independentLifecycleProbe": { "exitCode": 0, "confirmedDefect": "T21W-B2" },
    "repairDiffCheck": { "exitCode": 0 },
    "cumulativeWebDiffCheck": { "exitCode": 0 },
    "cleanup": "Gateway and fake engine stopped; isolated home and detached checkout moved to Trash; worktree registration pruned."
  }
}
```

Reviewed on 2026-11-05. The worker checkout was read-only. This report is the only authored file. No browser tabs were opened, listed, or attached. No production database or production service was accessed.

## Finding: T21W-B2

The new `loadAgents` guard at `web/app.js:4887` rejects answers from older GET requests, but not answers older than a live update. `receiveAgentUpdate` at `web/app.js:4985-4997` replaces the cached summary and redraws the header without invalidating the load sequence. `saveAgentEditor` also feeds its response through that function before offering Apply now at `web/app.js:6394`.

Reproduced with the real isolated gateway and wire-level fake engine:

1. Open A, save B, and apply B successfully through the actual app apply handler and WebSocket transport.
2. Hold delivery of the post-apply list responses after obtaining their real HTTP bodies. The latest request contains B, `stale:false`.
3. Save C through the real API while B is running. Deliver its real `agent.updated` through the actual app event handler. C is `stale:true`; the header is highlighted. Offer C using the same `applyNowTarget`/`showAgentStatus` calls as the save handler.
4. Release the latest outstanding GET. No newer GET was started: the counter remains 3. Its B snapshot passes the guard and replaces C in `agentState.list`.
5. The header shows ordinary New session and Apply now disappears, although a fresh detail response still reports C and `stale:true`. The cached name also reverts from Reviewer C to Reviewer.

This violates the requested changed-definition controls. The new post-apply reload creates the outstanding request in this apply-then-save sequence. The next header request is derived from the overwritten list at `web/app.js:2368-2370` and `web/agents.js:1123-1126`, so it omits immediate opening when the authoritative state requires it.

Editor identity and unsaved text survived. This is a summary/control-state defect, not lost editor text. The probe performed the real PUT and real update-event handling, then called the exact target/status functions used by the save handler; it did not execute the complete save-button DOM handler. The header disagreement exists independently of the offer setup.

## Independent lifecycle evidence

The probe ran in a detached exact-commit checkout using `test/contract/question-notifications.harness.ts` and `test/fixtures/agent-session.ts`. Through the existing `appFunctions` harness it executed actual `onServerEvent`, `loadAgents`, `receiveAgentUpdate`, `renderAgentHeader`, `currentConversation`, `showAgentStatus`, `renderApplyNow`, `watchApply`, `applyAgentNow`, and `rotateCurrentSession` functions.

HTTP responses and relevant WebSocket frames were real. Deferred promises controlled delivery after obtaining response bodies. Bounded event/render signals were registered before triggering actions. No sleeps or microtask-count settling were used. Element objects replaced browser rendering; unrelated sidebar/transcript painting was stubbed. Bubble rendering was covered by the repository test, not these stand-ins. The inline probe command remains in this review session's tool transcript; no extra script was written under the report-only restriction.

Observed output:

```text
GATE21WB_LIVE_UPDATE_RACE {"apiStale":true,"apiName":"Reviewer C","before":{"stale":true,"attention":true,"label":"Apply with new session"},"after":{"stale":false,"attention":false,"label":"New session"},"applyHidden":true,"cachedName":"Reviewer","editorIdentityRetained":true,"editorBody":"UNSAVED_EDITOR_SENTINEL","loadsBeforeSave":3,"loadsAfterSave":3}
GATE21WB_B1 {"apiStale":false,"apiAppliedSha":null,"header":{"stale":false,"attention":false,"label":"New session"},"status":"Could not open the new session. The changed definition applies when you send the next message.","applyHidden":true,"nextRequest":{"type":"conversation.rotate","conv":"cmw3irdxt4"},"getRequests":3}
GATE21WB_STORM {"events":100,"getRequests":100,"concurrencyLimit":false}
GATE21WB_NETWORK_FAILURE {"header":{"stale":true,"attention":true,"label":"Apply with new session"},"nextRequest":{"type":"conversation.rotate","conv":"cmw3irdxt4","open":true},"editorIdentityRetained":true}
GATE21WB_MAIN {"request":{"type":"conversation.rotate","conv":"main"},"header":{"stale":true,"attention":false,"label":"New session"},"reloads":0}
GATE21WB_FIXTURE_CLEANUP=stopped-and-trashed
GATE_PROBE_EXIT=0
GATE_THROWAWAY_CLEANUP=trashed-and-pruned
```

Exit 0 means the assertions reproduced these observations, including B2, not that the feature is approved. The first launch failed before running because the reviewer imported a nonexistent named dictionary export. I inspected its exports, corrected the default import, and ran the complete probe.

The MAIN output's internal `stale:true` is the retained child-element value; `renderAgentHeader` hides the entire agent header for main before returning. Main's visible button is ordinary New session, its request omits `open`, and its rotation generates no reconciliation GET.

## Criterion and adversarial coverage

| Check | Result | Evidence and limits |
| --- | --- | --- |
| B1 failed replacement opening | PASS | Real gateway probe: `stale:false`, appliedSha null, ordinary header, failure message preserved, next request omits open. Three GETs came from rotation, error, and attempt completion. |
| Changed-save offer / IS-15 / todo 21 | FAIL in B2 | Ordinary conditions pass unit/guards. The older list snapshot hides a valid newer changed-save offer. |
| Highlighting / IS-13 / todo 20 | FAIL in B2 | Direct true/false/unknown rendering works; newer authoritative state can be replaced with older data. |
| Subscribe before send | PASS | Watcher registers first. Unit test emits events synchronously from send; live probe completes. |
| Success requires rotation then matching SHA | PASS | Suite covers wrong order/conversation, mismatch/null SHA, cancellation, timeout callback, held/open-failed outcomes. Contract confirms one replacement open, no prompt, matching applied SHA. |
| Main | PASS within scope | Plain confirmed request and zero reconciliation GETs in probe; contract verifies main open:true does not eagerly open it. |
| Reload storms | NOTE | 100 eligible events issue 100 GETs before completion, without coalescing/concurrency bound. Reconciliation precedes the seen-sequence return. No bounded-request success criterion is stated. |
| Reload network failure | NOTE | loadAgents catches/logs and retains cache. Stale cached metadata retains warning and open:true; no visible refresh-failure indicator or automatic retry. No scoped offline-recovery criterion makes this an additional blocker. |
| GET-versus-GET ordering | PASS | New regression resolves latest request with nonstale data and older requests with stale data; older requests do not win. |
| GET-versus-live/save ordering | FAIL | B2: the real newer update leaves the counter unchanged. |
| Editor preservation | PASS | Same editor object/body after delayed and failed reloads. List rendering is limited to list view. Apply visibility is still wrong in B2. |
| Todo 19 bubble repaint | PASS for ordinary reload; shared-state caveat | Existing test executes loadAgents/repaintSpeaker/speaker with row stand-ins, checking delayed/changed name/icon, references, and main. B2 can feed old names into this unchanged painter; no separate renderer defect asserted. |
| Held-rotation error code | PASS | Contract checks turn_running, string message, no rotation/replacement open. Cumulative diff preserves localized message and adds code only. |
| i18n | PASS | Inspected English/Korean outcome keys and reran dictionary tests. English probe and Korean captures agree with outcome selection. |
| Desktop/mobile | PASS for supplied captures only | Viewed repaired desktop failed-open/next-click and mobile offer/success captures. Status/action readable without overlap. No fresh mobile repair capture supplied; no new browser run. |
| Author/trailers/paths | PASS for scoped checks | Both web commits identify owen-ever; no Co-authored-by. Search of all 10 changed source/test files and 15 matching task-21/mutation evidence text files found no home-absolute-path prefixes or trailers. Not a full private-string scan. |

## Required verification

Created the requested detached checkout, with node_modules symlinked to the main repository's installed dependencies:

```sh
git -C ~/Developer/zigmini-gateway worktree add --detach "$TMPDIR/verify-t21wb" 4e68044d
```

Executed each required command once in that checkout:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts test/unit/rotate-main.test.ts test/unit/hub-text.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-session.contract.test.ts
```

```text
603 pass
0 fail
4470 expect() calls
Ran 603 tests across 34 files. [1153.00ms]
GATE_UNIT_EXIT=0
GATE_TYPECHECK_EXIT=0
14 pass
0 fail
120 expect() calls
Ran 14 tests across 1 file. [1.57s]
GATE_CONTRACT_EXIT=0
GATE_DIFF_CHECK_EXIT=0
GATE_CUMULATIVE_DIFF_CHECK_EXIT=0
```

The lifecycle probe used the same clean environment and `bun host/heavy-slot.ts run test`. LSP could not initialize because workspace TypeScript 7.0.2 provides no tsserver.js; the requested compiler check passed independently.

## Direct remove-ai-slops and programming pass

No usable remove-ai-slops or programming skill file was found in this child's supplied roots, installed-package skill search, or checked user skill directories. I applied the prompt's documented criteria directly. The available Bun skill was read.

| Criterion | Direct assessment |
| --- | --- |
| Excessive/useless tests | NOTE: roughly 80-line new regression repeats seven predicate cases also added to a guard. Behavioral header/request checks are useful, but bundled scenarios reduce failure isolation. |
| Deletion-only/removal tests | No new removal-only behavior test. Removing the trailing evidence blank line is housekeeping, not feature coverage. |
| Tautological tests | No result-versus-itself assertion in new behavior checks. Independent expected header/request values are useful. |
| Implementation-mirroring/overfit | NOTE: exact source-string assertions and test-local deliver duplicate handler wiring. Only GET answers compete in the regression; newer updates/saves are absent, so B2 escapes. My probe uses the actual handler and real update frames. |
| Async discipline | NOTE: `test/unit/agent-web.test.ts:1931` settles by five microtasks, coupling completion to implementation scheduling. It passed but is fragile. The adjacent comment says oldest-first although latest is actually resolved first. |
| Red/green evidence | NOTE: task-21-fix-before.txt fails because reconcileAgents does not exist before reaching lifecycle assertions. This proves missing implementation, not a behavioral red by itself. The attempt-1 gate supplies the original defect evidence. |
| Prose pins | Full status text and source snippets add maintenance coupling. Outcome selection is meaningful, and the plan supplies exact outcome wording; not a separate blocker. |
| Unnecessary extraction | The small reconcileAgents predicate follows the existing agents.js/app.js split. No framework, dependency, or duplicated session-opening layer. B2 does not justify architectural expansion. |
| Parsing/normalization | No new parser/normalization layer. Target validation is at the response boundary; filtering belongs to the event watcher. |
| State ownership/false confidence | B2: request numbering protects only one source of metadata writes. GET-versus-GET tests do not prove ordering against updates/saves. |
| Resources/scope | Watcher removes listeners and clears deadline. Reloads are unbounded per event but no self-triggering loop observed. No Android, deployment, or unrelated feature changes. |

The inspected attempt-1 gate explicitly covers these same skill and overfit categories, but reviews the previous commit. No standalone current task-21-web code-review report was supplied or found in the worker/parent review directories. That coverage gap is a NOTE, not a blocker: no scoped success criterion requires a separate peer report. This review performs the direct pass independently.

## Exact evidence gaps and notes

- Fix QA JSON marks pass but records four open attempts and a timeout for the second rotation. Its browser `header rotation done` condition only checks for any system line, including prior ones. It proves the recorded plain rotate request, not completion of a second rotation. The independent B1 probe confirms the request and the separately rerun contract checks server behavior; no additional defect is asserted.
- Repaired failed-open capture is desktop-only. Mobile offer/success captures are from the original implementation. No live browser replay, per no-tabs constraint.
- No real 30-second browser wait; production deadline and explicit timer-callback unit coverage were inspected/executed.
- Mutation sample reports 22/24 killed, with survivors in earlier draft/upload code outside task 21. The claimed exhaustive 509/525 repair run is prose in task-21-fix-after.txt; its JSON was kept outside the repository and no path supplied. Not independently reproduced/certified. The separately tracked pre-existing survivors are not task-21 findings.
- No notepad path supplied; worker .omo/notepads is absent. No JS eval/status SDK tool is exposed. The explicitly required report destination overrides the generic attempt-directory convention.
- Full test:all, full security-baseline/private-string scan, Android, fresh mutation runs, and deployment were not requested/run. No claim about those gates.
- Only this report was authored. Disposable checkout and probe home moved to Trash; registration pruned. Existing contract fixtures perform their own documented temporary-home cleanup.

## Checked artifact paths

Parent root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`.

- `.omo/plans/agent-ux-ae654616.md`: scope/IS rows, verification, todos 19-21.
- `.omo/plans/agent-ux-ae654616.review-notes.md`: round-4 success criterion and review history.
- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-21-web-gate-review.md`: B1, criteria, explicit skill-perspective coverage.
- Parent/worker review directory listings for current peer-review artifacts.

Worker root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t21w`.

- Full repair diff `4e68044d^..4e68044d`, cumulative production diff `0af28a10^..4e68044d`, both commit metadata records.
- `web/app.js`, `web/agents.js`, `web/agents.d.ts`, `web/i18n/agents.js`, `web/index.html`, `web/style.css`, `src/main.ts`: changed regions and relevant lifecycle context.
- `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`: repair diff and executed feature tests/guards.
- `test/unit/settings-i18n-web.guards.ts`: extraction harness.
- `test/contract/agent-session.contract.test.ts`, `test/contract/question-notifications.harness.ts`, `test/fixtures/agent-session.ts`: reproduced contracts and fixture lifecycle.
- `web/i18n/main.js`, `web/i18n.js`: probe dictionary exports/registration API.
- Evidence directory `.omo/evidence/agent-ux-ae654616/`: task-21-fix-before.txt, task-21-fix-after.txt, task-21-fix-qa.json, task-21-web-qa.txt, task-21-open.txt; contents inspected with limitations above.
- Same directory: `2026-11-05T121844.382Z-agent-web-seed1062417859.json`; header/selected entries inspected, not rerun.
- Directly viewed PNGs: task-21-fix-desktop-1440-open-failed.png, task-21-fix-desktop-1440-after-header-click.png, task-21-mobile-390-apply-offered.png, task-21-mobile-390-applied.png.
- `/tmp/zgw-agent-ux-qa/qa21fix.ts`: full driver inspected read-only, not executed.

Recommendation: REJECT for T21W-B2 only. B1 is fixed on successful reload. Request amplification, network-failure presentation, evidence gaps, and test-maintenance observations are notes, not additional blockers.
