# Todo 22 independent gate review

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "recommendation": "REJECT",
  "goalId": "agent-ux-ae654616-task-22",
  "commit": "0d7727f1031ba5557e300e506ea01f3e42d00bd8",
  "branch": "feat/agent-ux-ae654616-t22",
  "originalIntent": "Explain an archived agent's same-ID restore conflict and let the operator restore it under a new ID without overwriting the existing agent.",
  "desiredOutcome": "A readable Korean/English notice beneath the conflicting archive row, accessible Restore under a new ID and Cancel buttons, an explicit newId retry, and truthful success/failure feedback on desktop and mobile.",
  "userOutcomeReview": "The ordinary flow works and the captures show usable buttons and mobile layout. The in-flight lock belongs only to a disposable button. Reopening or replacing the notice can launch another restore while the first is pending; the late refusal then replaces the successful restore result.",
  "blockers": [
    {
      "id": "T22-B1",
      "severity": "medium",
      "status": "needs-fix",
      "violatedCriterion": "Todo 22 result feedback (plan line 431) and the review brief's double-click lock, stale_state, misleading_success_output, and repeated interruptions checks",
      "observation": "Replacing the conflict notice while a retry is pending resets the lock; two newId requests can run, and a late 404 overwrites the first request's successful restore message.",
      "evidencePointer": "web/app.js:5384,5397-5401,5368-5374,5408-5412; this report's Deterministic adversarial reproduction section",
      "requestedCorrection": "Keep pending restore ownership at the archive-entry/request level rather than on one DOM button, and prevent a superseded request from replacing the completed restore result. Add an event-controlled regression exercising notice replacement/cancel and reordered responses."
    }
  ],
  "checks": {
    "requiredUnitCommand": "40 pass, 0 fail, 241 expect calls",
    "requiredTypecheck": "TYPECHECK_EXIT=0",
    "sameButtonDoubleClick": "PASS",
    "replacementNoticeDuringRetry": "FAIL: two concurrent newId requests; late failure replaces success",
    "staleRemovedEntry": "PASS: inline refusal and retry unlocked",
    "desktopAndMobileCaptures": "PASS for the four captures viewed",
    "commitIdentityAndChangedFileHomePaths": "PASS"
  },
  "evidenceGaps": [
    "No separate todo-22 code-review report or notepad path was supplied or found in the scoped evidence; its explicit skill/overfit coverage cannot be confirmed.",
    "Browser QA was not rerun because this review explicitly forbids opening tabs; screenshots, driver, logs and the unit harness were inspected instead.",
    "The unit harness does not prove actual browser Tab/Enter/Space behavior; native button semantics and focus calls were inspected, and executor focus evidence was checked.",
    "Full test:all, a private-baseline security scan, and plan-wide E2E were not run for this isolated todo gate."
  ]
}
```

Reviewed on 2026-11-05. T denotes `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t22`; P denotes `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`. Source references below are relative to T unless stated otherwise. This report is the only reviewer-written file. Implementation and tests were read, not edited. No commits were created, browser tabs opened, operational processes changed, or operational databases opened.

The explicit report destination in the task overrides the generic attempt-directory convention. This tool session has no JS eval/toolkit status tool, so no `currentAttemptDir` lookup is claimed.

## Blocking finding: T22-B1

The issue is not an ordinary double-click on the same disabled button: that case passes. It is losing the lock when the user interacts with the still-enabled archive row or cancels/reopens the notice during the request, one of the interruption classes explicitly requested for this review.

- `web/app.js:5346` leaves the original row's Restore button available.
- `web/app.js:5384` removes any existing notice when another 409 arrives.
- `web/app.js:5397-5399` disables only the old retry button; the new notice gets a new enabled button. There is no shared in-flight state in `restoreAgent`.
- `web/app.js:5401` also permits removing the notice while its retry remains pending.
- `web/app.js:5368-5371` reports the first successful restore and switches to the list, removing the notice.
- `web/app.js:5408-5412` then puts a later retry's 404 in the global status because there is no longer a notice. The operator sees failure even though the archived agent was restored and both agents remain.

This is tied to the requested lock/interruption checks and the todo's successful retry result, not a hypothetical future requirement. No data overwrite was reproduced or alleged.

### Deterministic adversarial reproduction

Executed using the repository's `appFunctions` unit harness, the actual functions extracted from the checked-out `web/app.js`, actual `restoreRequest`/`restoreOutcome`/translations, and deferred fetch responses. The DOM fake respects disabled-button clicks. The `showAgentView` fake removes the archive list as the real view switch does (`web/app.js:4836-4843`). There are no sleeps, polling, browser tabs, gateway calls, or filesystem writes in the probe.

Sequence:

1. A plain restore receives 409 `exists`; the notice appears.
2. Click the new-ID retry; hold its response pending. Clicking that same disabled button again does not send a request.
3. Invoke the still-enabled original row's Restore action; let that plain request receive 409 before the pending new-ID request is processed by the server.
4. The notice is replaced. Its new-ID button is enabled while the first retry is still pending. Click it.
5. Deliver a valid successful response to the first retry. One agent update and a success line are recorded; the view changes to the list.
6. Deliver 404 `agent_not_found` to the second retry because the archive entry has already moved. The final global status is a failure, replacing success.

Exact observed output:

```json
{"probe":"same_button_double_click","pass":true,"requests":2,"retryBody":"{\"newId\":true}"}
{"probe":"cancel_reopen_late_plain_refusal","updates":1,"statuses":[{"text":"Restored under a new ID: Restored","kind":"ok"},{"text":"Agent not found","kind":"error"}]}
{"probe":"replaced_notice_bypasses_lock","concurrentNewIdRequests":2,"updates":1,"statuses":[{"text":"Restored under a new ID: Both remain","kind":"ok"},{"text":"Could not restore under a new ID: Agent not found","kind":"error"}]}
{"probe":"stale_removed_entry","pass":true,"error":"Could not restore under a new ID: Agent not found"}
{"probe":"malformed_success_note","emptyObject":{"kind":"restored","detail":{}},"nullBody":{"kind":"error","message":"Request rejected (HTTP 200)"}}
```

The probe exited 0: its assertions confirm the observed defect, not acceptance of that behavior. The second output is a separate cancel/reopen ordering. The third output alone establishes T22-B1 with valid endpoint response shapes.

Minimal reproduction, runnable with `bun -e` from T (read-only harness source loading):

```js
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { appFunctions } from "./test/unit/settings-i18n-web.guards.ts";
import { restoreRequest, restoreOutcome } from "./web/agents.js";
import { registerStrings, setLanguage, t } from "./web/i18n.js";
import mainStrings from "./web/i18n/main.js";
registerStrings(mainStrings);
setLanguage("en", null);
const app = readFileSync("web/app.js", "utf8");
const entry = "abcdef01-2026-01-02T03:04:05.006Z";
class Node {
  children = []; dataset = {}; className = ""; disabled = false;
  textContent = ""; onclick = null;
  constructor(tag) { this.tag = tag; }
  append(...nodes) { this.children.push(...nodes); }
  after(node) { list.children.splice(list.children.indexOf(this) + 1, 0, node); }
  remove() {
    const index = list.children.indexOf(this);
    if (index >= 0) list.children.splice(index, 1);
  }
  focus() {}
  querySelector(selector) {
    return this.children.find(node => "." + node.className === selector) ?? null;
  }
  click() { if (!this.disabled) return this.onclick?.(); }
}
const list = new Node("ul");
const row = new Node("li"); row.dataset.entry = entry; list.append(row);
const document = {
  createElement: tag => new Node(tag),
  querySelectorAll: selector => list.children.filter(node =>
    selector.includes("data-entry") ? node.dataset.entry : node.dataset.conflict)
};
const pending = [], calls = [], statuses = [], updates = [];
const fetch = (path, init) => {
  calls.push({ path, body: init.body ?? null });
  return new Promise(resolve => pending.push((status, body) =>
    resolve({ status, json: async () => body })));
};
const fns = appFunctions(app,
  ["restoreAgent", "showRestoreConflict", "showRestoreConflictError", "restoreConflictBox", "peButton"],
  { document, fetch, t, restoreRequest, restoreOutcome,
    receiveAgentUpdate: detail => updates.push(detail),
    showAgentStatus: (text, kind) => statuses.push({ text, kind }),
    showAgentView: async () => { list.children = []; } });
const notice = () => list.children.find(node => node.dataset.conflict);
const retry = () => notice().querySelector(".pe-actions").children[0];
const opening = fns.restoreAgent(entry);
pending.shift()(409, { error: "exists", id: "abcdef01" });
await opening;
const oldButton = retry(), first = oldButton.click();
oldButton.click();
assert.equal(calls.length, 2);
const plain = fns.restoreAgent(entry);
const firstAnswer = pending.shift(), plainAnswer = pending.shift();
plainAnswer(409, { error: "exists", id: "abcdef01" });
await plain;
assert.notEqual(retry(), oldButton);
assert.equal(retry().disabled, false);
const second = retry().click();
assert.equal(calls.filter(call => call.body !== null).length, 2);
firstAnswer(200, { id: "abcdef03", name: "Both remain", convId: "c3" });
await first;
pending.shift()(404, { error: "agent_not_found" });
await second;
console.log(JSON.stringify({ updates: updates.length, statuses }));
```

Correction should preserve ownership of the in-flight restore across notice replacement/cancel and keep stale completions from superseding the completed operation. A controlled-response regression belongs in the existing web harness. No corrective implementation was made by this reviewer.

## Criteria and user-visible outcome review

| Criterion | Result and evidence |
| --- | --- |
| IS-22 / todo 22: same-ID cause and remedy beneath the row | PASS in the ordinary flow. `web/app.js:5378-5404`; the checked Korean mobile and English desktop captures show the planned explanation beneath the archive row. |
| Natural polite Korean and natural English | PASS by direct copy review, `web/i18n/main.js:517-521` and captures. The Korean explanation uses polite sentence endings; the English cause/remedy and result labels are natural. |
| Two choices visibly look like buttons | PASS. Captures show a filled primary new-ID button and a distinct Cancel button, not inline links. Actual elements are native `button type=button` through `peButton` at `web/app.js:4716-4724`. |
| Retry sends `{newId:true}` only after the conflict choice | PASS for the UI wiring. Initial request has no body; the conflict notice's click sends exactly the JSON body. `web/agents.js:682-684`; the independent probe records the initial body and retry body. No automatic retry was observed. |
| No overwrite option | PASS. Only new-ID and Cancel buttons are added; the production path uses todo 7's existing API. No server changes are in this commit. |
| Success and failure lines | PASS for isolated requests; FAIL across replaced-notice pending requests, T22-B1. The captures show the intended ordinary success and inline failure. |
| Double-click lock | PASS on the same button. FAIL when that button is replaced during the same entry's pending request, T22-B1. |
| Focus / keyboard access | Structural PASS: the notice has `tabIndex=-1`, receives focus, and contains native buttons. The unit probe verifies focus target and button type. Executor QA records focused=true. Actual keyboard traversal was not independently driven; see evidence gaps. |
| Mobile layout | PASS in the 390x844 conflict and success captures viewed. Text wraps inside the viewport; both actions are visible with no overlap or horizontal clipping. Archive row secondary text is truncated but the remedy remains readable. |
| stale_state | Removed-entry 404 produces an inline failure and unlocks the button. Replaced pending state exposes T22-B1. |
| misleading_success_output | Ordinary valid success works; late duplicate failure supersedes it (T22-B1). Malformed 200 `{}` is a separate non-blocking contract note below. |
| repeated interruptions | Cancel/reopen and replacing a pending notice can lose request ownership, T22-B1. Idle language redraw/reopen is covered by the inspected executor driver, not enough to establish in-flight safety. |
| No operational tab use | Reviewer opened no browser tabs. The scratch driver opens `server.webUrl` only; the retained run records `127.0.0.1:60639`. The QA report explicitly says no 8700 tab was listed, attached, navigated or closed. No complete browser audit trail was supplied, so this is corroboration, not retrospective proof of every browser operation. |
| Commit identity / privacy | PASS for this commit. Author and committer are `owen-ever`; full commit message has no Co-authored-by trailer. Literal scan of all nine changed files found no `/Users/` or `/home/` path. This is not a full private-baseline scan. |

## Independent verification

From T, ran the exact requested unit command:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-web.test.ts
```

Observed Bun 1.4.2, 40 pass, 0 fail, 241 expect calls, 142 ms. This reproduces the worker's green test result, but the suite does not cover notice replacement while a retry is pending.

Ran the requested typecheck:

```sh
bunx tsc --noEmit -p .
```

Observed `TYPECHECK_EXIT=0`, no diagnostics. The first background invocation's exit receipt was inaccessible because this tool session exposes neither bash_output nor monitor. After a one-time process check found no matching typecheck process, the command was rerun in the foreground to obtain the exit status. The test suite was not rerun. `tsconfig.json` includes `src`, `test`, and `host`; this success is not a claim that the browser JS implementation is checked by tsc.

The independently executed deferred-response harness also exited 0 and produced the reproduction output above. No full-suite run was attempted. The known unrelated `decisions-web.test.ts` / `botRow is not defined` issue was not promoted into a todo 22 finding.

The worker's red artifact records the missing retry body before implementation (39 pass, 1 fail). Its green artifact records 40 pass, 0 fail. These were read, not treated as a substitute for the independent run.

## Direct remove-ai-slops and programming review

Loaded and applied:

- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/references/typescript/README.md`

Their implementation/refactoring procedures do not authorize edits in this explicitly read-only review. Architectural taste, broad file splitting, adding validation libraries, and hypothetical future contracts are not acceptance gates for this todo.

Direct diff/test/production assessment:

- **Excessive/useless tests:** The added test combines request construction, classification, translations, focus, cancellation, replacement, lock, failure, success and network error into one scenario (`test/unit/agent-web.test.ts:378-487`). Most assertions exercise real behavior, but one early failure hides later cases. This is a maintenance NOTE, not an extra blocker.
- **Deletion-only / requested-removal assertions:** No deleted test and no test merely proving a requested removal. The cancel assertion observes the actual user's action; it is not a deletion-only test of source code.
- **Tautologies / implementation mirroring:** `test/unit/agent-web.test.ts:466` pins source text `restoreAgent(entry, true)` even though the following request assertion already proves that behavior. This is redundant implementation coupling. Literal dictionary wording checks at lines 399-400 are also weaker than observing rendered state. The rendered notice equality with the dictionary is legitimate shipped-copy wiring, not independently proving the Korean prose quality. Review, rather than a string pin, establishes that quality here.
- **False confidence in mocks:** The main test's `showAgentView` only records a view name (`:442`), leaving fake archive nodes in place, whereas production removes them (`web/app.js:4840`). Its retry check asserts `disabled` but never replaces the notice during flight. The worker's claim that a 404 cannot overwrite success (`task-22-qa.txt:61`) is therefore stronger than its evidence and is directly disproved by T22-B1.
- **Unnecessary extraction/parsing/normalization:** No new parser, normalization framework, dependency, or speculative abstraction. `restoreOutcome` follows the existing pure web-module seam. `restoreConflictBox` has two callers. The single-use error renderer is small and does not justify a blocker. Several comments restate the plan and branch behavior; this is a low-cost readability NOTE, not functional failure.
- **Programming / async correctness:** Pending state is encoded in one removable DOM node, not the entry/request lifetime. That causes T22-B1. Existing code conventions explain native fetch and the large app module; replacing those patterns is outside this gate.
- **Programming / boundary typing:** `web/agents.d.ts:197-201` promises AgentDetail for restored results, while `web/agents.js:692` accepts any object. The independent `restoreOutcome(200,{})` probe returns restored. The inspected endpoint returns a detail on successful restore, and this todo does not specify arbitrary malformed success payload hardening. This is NOTE N1, not a blocker or a demand to add a response parser.
- **Nondeterminism:** The added unit test awaits returned promises and has no sleep. The scratch UI driver uses MutationObserver plus bounded deadlines. Its already-true one-notice wait after a second Restore click (`/tmp/zgw-agent-ux-qa-t22/qa.ts:150-151`) can complete before the second response is processed; it does not establish response ordering. The gate's reproduction controls the responses directly.
- **Scope and burden:** No unrelated production file changes or dependencies are introduced in this commit. The four text evidence files are larger than the behavior change, but serve the plan's named evidence requirement. No evidence-count threshold was used as approval.

Peer-report comparison: no separate todo-22 code-review artifact was supplied or located in T's task evidence or P's review directory. Thus its explicit remove-ai-slops/programming and full overfit-category coverage cannot be confirmed. This direct review does not invent that prior coverage. This input gap is a NOTE, not a new product blocker.

## Checked artifact paths

Intent and commit:

- P/`.omo/plans/agent-ux-ae654616.md`: IS-22 at line 77; todo 22 at lines 430-438; must-have bilingual copy and guardrails; evidence mapping at line 527.
- Commit `0d7727f1` full metadata, changed-file list and full implementation/test diff against its parent. Worktree HEAD is this commit. Initial status contains only an untracked `node_modules` entry; it was left untouched.

Changed implementation and tests:

- T/`web/app.js`, especially `peButton`, `showAgentView`, `renderAgentTrash`, and the new restore functions.
- T/`web/agents.js` and `web/agents.d.ts` request and result contracts.
- T/`web/i18n/main.js` bilingual additions.
- T/`test/unit/agent-web.test.ts` complete todo-22 test.
- T/`test/unit/settings-i18n-web.guards.ts` existing function-extraction harness.
- T/`src/agent/api.ts` existing restore route, conflict handling and restoreAs path (context only).
- T/`tsconfig.json` actual typecheck scope.

Executor evidence:

- T/`.omo/evidence/agent-ux-ae654616/task-22-before.txt`
- T/`.omo/evidence/agent-ux-ae654616/task-22-after.txt`
- T/`.omo/evidence/agent-ux-ae654616/task-22-qa.txt`
- T/`.omo/evidence/agent-ux-ae654616/task-22-qa.json` (structured output partly elided by the read tool; every scenario's raw CHECK result was also read in the retained run log)
- T/`.omo/evidence/agent-ux-ae654616/task-7-restore.txt` (supporting server-lane historical evidence, not rerun here)
- `/tmp/zgw-agent-ux-qa-t22/qa.ts`, complete driver including cleanup
- `/tmp/zgw-agent-ux-qa-t22/run2.log`, complete successful run, including isolated ports, 20 desktop and 8 mobile checks, and stop sentinel

PNG files actually viewed:

- T/`.omo/evidence/agent-ux-ae654616/task-22-desktop-1440-conflict-notice-en.png`
- T/`.omo/evidence/agent-ux-ae654616/task-22-desktop-1440-new-id-failed.png`
- T/`.omo/evidence/agent-ux-ae654616/task-22-mobile-390-conflict-notice.png`
- T/`.omo/evidence/agent-ux-ae654616/task-22-mobile-390-restored-new-id.png`

The other four task-22 PNG names were verified present in the evidence directory but not individually viewed: desktop archive-two-entries, conflict-notice, conflict-cancelled, and restored-new-id. The screenshots are git-ignored on-disk artifacts, as the worker reports.

## Exact evidence gaps and disposition

1. No separate original-user transcript was supplied; intent comes from the named plan and this review brief. No separate code-review report or notepad was supplied/found. These are documented input gaps, not additional failures of IS-22.
2. No independent browser reopening, keyboard event run, or fresh screenshot was performed, honoring the explicit no-tabs instruction. Native button semantics, actual code, retained images, driver and logs were inspected; adversarial UI state was exercised through the existing unit harness.
3. No complete historical browser-tab audit was available. The checked driver and run use the isolated server and the QA report explicitly disclaims 8700 tab use. The reviewer made no browser calls at all.
4. No full test:all, lint suite, private-baseline scan, fresh server-lane test run, or integration of the other todos was performed. The literal changed-file path scan and tsc success are reported at their actual scope.
5. Plan todo 22 explicitly requires no additional mutation guard because the server guard is in todo 7. Absence of a new todo-22 mutation test is not a blocker.

Recommendation remains **REJECT** solely for T22-B1. The normal visual and request flow is sound; preserve it while fixing in-flight ownership and result ordering.
