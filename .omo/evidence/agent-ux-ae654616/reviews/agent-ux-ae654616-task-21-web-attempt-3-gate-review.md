# Todo 21 web, attempt 3: AdversarialVerify

```json
{
  "reviewType": "AdversarialVerify",
  "recommendation": "REJECT",
  "needsFix": true,
  "commit": "b107ff4118c777b2996ac3baf0d2c5fdfb2b0b6d",
  "originalIntent": "Apply a changed saved agent definition immediately from its editor without sending a chat message, with truthful outcome messages and controls that follow the current definition/session state.",
  "desiredOutcome": "Confirmation opens the replacement session; success requires rotation followed by the saved SHA. Delayed list responses must not erase newer updates or saves. Agent names, icons, stale warnings and Apply now remain consistent. Main keeps ordinary rotation behavior.",
  "userOutcomeReview": "The list-write stamp fixes B2 in the reproduced live lifecycle, and B1 remains fixed. Required tests and typechecking pass. Approval is blocked by all five newly added EQUIVALENT exclusions: each has an observable public-API counterexample, violating the explicit strict equivalence criterion and weakening mutation coverage.",
  "blockers": [
    {
      "id": "T21W-B3",
      "severity": "P2",
      "violatedCriterion": "EQ-NO-OBSERVABLE-CHANGE: the review brief permits EQUIVALENT only when no input can observe the mutation; plan Must NOT weakens no tests",
      "location": "test/mutation/agent-web.test.ts:18-21",
      "observation": "All four equality-flip exclusions retain completed lanes. Retouching a completed draft changes Map iteration order, so public flush() invokes the supplied save callback in a different order. This is not memory-only.",
      "evidencePointer": "web/agents.js:838,870-877; this report / GATE_EQ_ORDER",
      "requestedCorrection": "Remove or reclassify these four exclusions. Do not claim equivalence from the absence of pending state: account for observable subsequent flush behavior. Restore honest mutation coverage without changing unrelated production behavior merely to justify the exclusions."
    },
    {
      "id": "T21W-B4",
      "severity": "P2",
      "violatedCriterion": "EQ-NO-OBSERVABLE-CHANGE: the review brief permits EQUIVALENT only when no input can observe the mutation; plan Must NOT weakens no tests",
      "location": "test/mutation/agent-web.test.ts:22",
      "observation": "The logical-flip exclusion can delete an active lane. A synchronous save callback can reenter touch()/flush(), starting an asynchronous save on that lane before the outer prune. The mutant ignores inflight when latest is null, then a third state sends concurrently instead of waiting; pending also differs.",
      "evidencePointer": "web/agents.js:838-850,860-861; this report / GATE_EQ_REENTRANT",
      "requestedCorrection": "Remove this exclusion and cover the observable one-request-per-draft lifecycle if closing its mutation gap. The stated invariant that inflight is always null at prune is false for the public callback contract."
    }
  ],
  "equivalentVerdicts": [
    { "entry": "equality-flip#0", "location": "test/mutation/agent-web.test.ts:18", "verdict": "INVALID_NON_EQUIVALENT", "evidence": "GATE_EQ_ORDER: control a:1,b:1,a:2; mutant a:1,a:2,b:1" },
    { "entry": "equality-flip#1", "location": "test/mutation/agent-web.test.ts:19", "verdict": "INVALID_NON_EQUIVALENT", "evidence": "GATE_EQ_ORDER: control a:1,b:1,a:2; mutant a:1,a:2,b:1" },
    { "entry": "equality-flip#2", "location": "test/mutation/agent-web.test.ts:20", "verdict": "INVALID_NON_EQUIVALENT", "evidence": "GATE_EQ_ORDER: control a:1,b:1,a:2; mutant a:1,a:2,b:1" },
    { "entry": "equality-flip#3", "location": "test/mutation/agent-web.test.ts:21", "verdict": "INVALID_NON_EQUIVALENT", "evidence": "GATE_EQ_ORDER: control a:1,b:1,a:2; mutant a:1,a:2,b:1" },
    { "entry": "logical-flip#0", "location": "test/mutation/agent-web.test.ts:22", "verdict": "INVALID_NON_EQUIVALENT", "evidence": "GATE_EQ_REENTRANT: control saves 1,2 with pending:true; mutant saves 1,2,3 with pending:false before request 2 answers" }
  ],
  "previousBlockers": [
    { "id": "T21W-B1", "result": "FIXED in reproduced successful-reload lifecycle", "evidence": "GATE21WC_B1" },
    { "id": "T21W-B2", "result": "FIXED in reproduced update/save/list races", "evidence": "GATE21WC_B2, GATE21WC_OVERLAP_EVENTS, GATE21WC_OVERLAP_GETS" }
  ],
  "verification": {
    "unit": { "pass": 606, "fail": 0, "files": 34, "assertions": 4490, "exitCode": 0 },
    "typecheck": { "exitCode": 0 },
    "contract": { "pass": 14, "fail": 0, "assertions": 120, "exitCode": 0 },
    "independentEquivalenceProbe": { "exitCode": 0, "nonEquivalentEntries": 5 },
    "independentLifecycleProbe": { "exitCode": 0, "cleanupNote": "An in-flight reconciliation request logged ConnectionRefused after the isolated gateway was intentionally stopped; completed assertions precede teardown." },
    "repairDiffCheck": { "exitCode": 0 },
    "cleanup": "Both probe homes and the detached checkout were trashed; stopped probe process tree verified absent; worktree registration pruned."
  }
}
```

Reviewed on 2026-11-05. `EQ-NO-OBSERVABLE-CHANGE` labels the explicit criterion in this review's brief, not an invented product requirement. The findings concern new exclusions in this commit, not the separately tracked old survivors at agents.js lines 903, 1017, 1061, 1379 and 1383.

Only this report was authored. The worker checkout was read-only. No browser tabs were opened, listed or attached. No production database or service was accessed.

## Direct counterexamples to all five exclusions

### T21W-B3: retained lanes change the public callback trace

The four equality flips all prevent the normal deletion of a finished lane in the ordinary synchronous-save case. The reason says the next touch behaves identically. It does not: `laneOf` reuses the retained lane in its original Map position, while the original deletes it and inserts the retouched lane after other drafts. `flush()` iterates that Map.

Using normal non-null timer handles, a synchronous `save` that records its argument, and only public operations:

```js
saver.touch(A("1"));
saver.flush();          // A completes; original prunes it, each equality mutant retains it.
saver.touch(B("1"));
saver.touch(A("2"));
saver.flush();
```

Observed callback order:

```text
GATE_EQ_ORDER {"name":"control","saved":["a:1","b:1","a:2"]}
GATE_EQ_ORDER {"name":"equality-flip#0","saved":["a:1","a:2","b:1"]}
GATE_EQ_ORDER {"name":"equality-flip#1","saved":["a:1","a:2","b:1"]}
GATE_EQ_ORDER {"name":"equality-flip#2","saved":["a:1","a:2","b:1"]}
GATE_EQ_ORDER {"name":"equality-flip#3","saved":["a:1","a:2","b:1"]}
GATE_EQ_ORDER {"name":"logical-flip#0","saved":["a:1","b:1","a:2"]}
```

This does not impose a new product guarantee about cross-draft ordering. It disproves the stricter claim the brief explicitly asks us to assess: NO input can observe a difference. The supplied public `save` callback can observe the order without accessing private state, allocation counts, timing or the Map.

### T21W-B4: a legitimate reentrant callback invalidates the prune invariant

`createDraftSaver` accepts a callback returning either void or a promise (`web/agents.d.ts:287`). There is no non-reentrancy restriction. `send` calls that callback before inspecting its result (`web/agents.js:841-845`). A synchronous callback for state 1 can call `touch(A2)` and `flush()`, whose nested save returns an unresolved promise. On return to the outer `send`, `lane.latest` and `lane.handle` are null, but `lane.inflight` is now that nested request.

The original prune retains this active lane. Flipping the first `&&` makes the condition `latest === null || (handle === null && inflight === null && due.length === 0)`, which deletes it. The next touch of A creates another lane and sends state 3 while state 2 is still on the wire.

Executed public-API scenario:

```js
const held = Promise.withResolvers();
let saver;
saver = makeSaver(state => {
  saved.push(state.text);
  if (state.text === "1") {
    saver.touch(A("2"));
    saver.flush();
    return;
  }
  if (state.text === "2") return held.promise;
}, scheduler);
saver.touch(A("1"));
saver.flush();
saver.touch(A("3"));
saver.flush();
// Observe before held.resolve().
```

```text
GATE_EQ_REENTRANT {"name":"control","saved":["1","2"],"pending":true}
GATE_EQ_REENTRANT {"name":"logical-flip#0","saved":["1","2","3"],"pending":false}
GATE_EQ_EXIT=0
```

The scheduler stores callbacks in a Map, returns increasing positive numeric handles and removes handles in `clearTimer`; no null handles, synchronous timer callbacks, stale timer invocation, fixed delays or microtask-count assumptions are involved. Both runs release the held promise and await `saver.idle` afterwards.

The probe imported the real control, extracted the exact existing createDraftSaver source using the repository's function harness, and changed only the named operator in the prune line for each mutant. It evaluated mutants in memory and asserted the traces above. It did not edit the module or mutation suite. The first probe launch failed before exercising any scenario because Bun's function-to-string formatting did not preserve the source line literally. Switching to the exact source extraction corrected that harness issue; the complete run passed.

## Independent lifecycle verification

The probe used the existing isolated gateway harness and wire-level fake engine, real HTTP list/detail/save responses, and real update/rotation/error WebSocket frames. It executed actual extracted app functions: `onServerEvent`, `loadAgents`, `writeAgents`, both receive functions, `renderAgentHeader`, `renderApplyNow`, `watchApply`, `applyAgentNow`, `rotateCurrentSession`, `repaintSpeaker`, `speaker`, and `currentConversation`. Bubble names/icons used the real profile painters over element stand-ins; unrelated transcript/sidebar rendering was stubbed.

Deferred promises held response delivery only after obtaining actual HTTP bodies. Request/capture/render signals were registered before triggering actions and awaited with bounds. No sleeps or timed retries were used.

1. Open A, save B and rotate/apply B through the real gateway. Confirm the real API reports B nonstale.
2. Send a held GET of B. Save C through the real API, process its real `agent.updated` in `onServerEvent`, and feed the full save response through `receiveAgentUpdate`, as the save handler does. Offer its saved target. Release the B answer. It does not overwrite C; exactly one re-request starts.
3. Capture that re-request's C answer, save D and process its update/save response, then release the C answer. D survives; there is no third request. Header attention, Apply now, bubble name/icon, reference label and editor identity/text are checked.
4. Send two overlapping GETs of D. Deliver a synthetic matching SHA to the actual `receiveAgentApplied` receiver, checking that the header becomes ordinary while names remain intact. Release each GET, capture both re-requests, then save E through the real API/event path. Release the retries in reverse order. E remains authoritative and highlighted; its bubble, icon and reference label agree.
5. Send two ordinary overlapping GETs. Release the later one first, then the earlier one and its re-request. Both accepted writes preserve the correct names, warning and offer. This covers GET-versus-GET writes separately from live/save writes.
6. Make the fake engine reject replacement opening. Execute the actual apply handler with immediate HTTP responses and actual WebSocket dispatch. The API reports stale:false/appliedSha:null, the header becomes ordinary, the failure message remains, Apply now hides, and the next confirmed header request omits open.
7. Switch to main: agent header hidden, no attention, plain rotation request.

```text
GATE21WC_B2 {"afterOldGET":{"name":"Charlie","stale":true,"attention":true,"applyNow":true,"bubble":"Charlie","icon":"C","reference":"Charlie","writes":2},"afterOvertakenRetry":{"name":"Delta","stale":true,"attention":true,"applyNow":true,"bubble":"Delta","icon":"D","reference":"Delta","writes":4},"apiStale":true,"requests":2}
GATE21WC_OVERLAP_EVENTS {"name":"Echo","stale":true,"attention":true,"applyNow":true,"bubble":"Echo","icon":"E","reference":"Echo","writes":7}
GATE21WC_OVERLAP_GETS {"name":"Echo","stale":true,"attention":true,"applyNow":true,"bubble":"Echo","icon":"E","reference":"Echo","writes":9}
GATE21WC_B1 {"apiStale":false,"appliedSha":null,"header":{"name":"Echo","stale":false,"attention":false,"applyNow":false,"bubble":"Echo","icon":"E","reference":"Echo","writes":10},"status":"Could not open the new session. The changed definition applies when you send the next message.","nextRequest":{"type":"conversation.rotate","conv":"cmw3jf0344"}}
GATE21WC_MAIN {"type":"conversation.rotate","conv":"main"}
GATE21WC_PROBE_EXIT=0
GATE21WC_FIXTURE_CLEANUP=stopped-and-trashed
```

Limits: the save-button DOM handler was not executed in this probe; the real PUT, its real event, and its response's actual receiver/offer functions were executed. The overlapping applied input was synthetic at the actual receiver boundary, not a claim that the server had applied D. Real successful application and failed opening were separately exercised through the gateway, and the contract suite reproduced server semantics. This is function-level visible-state checking, not browser layout rendering.

The initial lifecycle driver accounted incorrectly for the extra GET caused by dispatching its synthetic applied event through the full dispatcher, so its indexed deferred responses left a request unresolved. It was stopped as a targeted process group, not treated as a product failure. The corrected run calls the actual applied receiver for that synthetic interleaving and bounds completion waits. Its output is above. A remaining reconciliation request logged `ConnectionRefused` during intentional gateway teardown after all assertions; this does not establish an application failure while the gateway is running.

## Criterion and adversarial coverage

| Criterion/class | Result | Evidence |
| --- | --- | --- |
| B2 newer update/save versus old GET | PASS | Live C/D saves survive held B/C responses; warning, offer and visible metadata remain current. |
| Two GETs plus writes; retry overtaken | PASS | Both overlapping reads retry at most once; later E update wins over both retries. |
| GET-versus-GET ordering | PASS | An accepted answer invalidates the other outstanding request; its fresh retry can land. |
| B1 failed replacement opening | PASS | Real failure, authoritative nonstale reload, preserved failure line and plain next request. |
| Todo 19 metadata repaint | PASS at function/element level | Actual painters preserve bubble name/icon and reference labels after update/save and accepted GET writes; applied changes SHA only. |
| Todo 20 / IS-13 attention | PASS in probed interleavings | Header follows true/false stale state after each externally observed write. |
| IS-15 / todo 21 offer, confirmation, success evidence | PASS in executed suites | Unit/guards cover offer conditions, cancellation, subscription-before-send, rotation-before-matching-SHA, mismatch/null/wrong-conversation and timer outcome. |
| Failure messages and main | PASS | Live open-failed message and plain main request; unit/contract held-turn and no-early-main behavior. |
| Editor preservation | PASS in probe | Same editor object and UNSAVED_SENTINEL body across reconciliation. Full concurrent editor interactions were not added to scope. |
| All five EQUIVALENT entries | FAIL | Direct public-API counterexamples above. |
| Existing other mutation survivors | OUT OF SCOPE | Inspected sampled report confirms three survivors at 1017/1061; excluded from todo 21 findings as instructed. |
| Desktop/mobile | Historical capture review only | Readable mobile offer and desktop failed-open capture viewed; no new screenshots or tabs. |
| Author/trailers/home paths | PASS for scoped checks | b107ff41 author and committer are owen-ever; no Co-authored-by. Scoped search of changed source/tests and task-21 evidence found no home-absolute prefixes or trailer. |

## Commands and observed results

Created the requested detached checkout at `$TMPDIR/verify-t21wc`, exact commit b107ff41, with node_modules symlinked to the main checkout's installed dependencies. Executed:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts test/unit/rotate-main.test.ts test/unit/hub-text.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-session.contract.test.ts
git diff --check b107ff41^ b107ff41
```

```text
606 pass
0 fail
4490 expect() calls
Ran 606 tests across 34 files. [1057.00ms]
GATE_UNIT_EXIT=0
GATE_TYPECHECK_EXIT=0
14 pass
0 fail
120 expect() calls
Ran 14 tests across 1 file. [1477.00ms]
GATE_CONTRACT_EXIT=0
GATE_THROWAWAY_CLEANUP=trashed-and-pruned
```

The initial background suite calls exposed only their initial output; this child's allowed tools have neither a monitor nor a session-output reader. Complete results were recovered with a foreground run that captured stdout/stderr and exit codes. This was output recovery, not rerolling a known failing test. Only the fully observed runs above are certified. LSP initialization failed because workspace TypeScript 7.0.2 provides no tsserver.js; the requested compiler check independently passed. Repair whitespace check exited 0.

## Direct remove-ai-slops and programming review

No matching skill file was available in the supplied roots/installed package search or the checked user skill directory. I read the available Bun skill and directly applied the documented remove-ai-slops/programming criteria from the review instructions.

| Perspective | Direct assessment |
| --- | --- |
| Excessive/useless tests | NOTE: the new roughly 100-line race test repeats equality checks also in the guard and couples many schedules in one test. The behavioral race assertions are useful; failures could be easier to isolate. |
| Deletion-only/removal tests | No new deletion-only feature test. The one-writer source-count assertion is a structural check, not independent proof of correct ordering. |
| Tautological/implementation-mirroring tests | NOTE: direct testing of a two-argument equality helper and exact source strings mirror implementation. Actual app-function schedules provide the useful evidence; the equality helper alone cannot establish race correctness. |
| False confidence / exemptions | BLOCKERS B3/B4: unproven prune invariants suppress observable mutants. Their memory-only justification omits Map iteration order and synchronous save reentrancy. |
| Production extraction | NOTE: exporting `freshListAnswer` solely to compare two numbers adds a public declaration and guard surface for a single-use expression. No parser or normalization layer was added. This is maintenance cost, not a product blocker. |
| Async discipline | Improved: the prior five-microtask settling loop was replaced with explicit signals. NOTE: several test scenarios leave deferred GETs unresolved; the B1 test also predicts exact retry counts, coupling it to implementation scheduling. No new fixed sleep was found. |
| Red/green evidence | NOTE: task-21-fix2-before.txt fails on missing freshListAnswer before its race assertions. It does not itself prove a behavioral red. The prior gate's actual B2 reproduction and the new independent passing probe supply the relevant evidence. |
| Prose pins | New test names/comments and inherited exact-copy assertions add verbosity/coupling. No new prompt-prose behavior test. |
| State ownership | The actual one-writer stamp protects all three identified list-write paths. Rejected answers do not repaint. Accepted reloads preserve the editor and repaint shared metadata. |
| Scope | The new draft/upload guards and prune exclusions are outside the web race repair but were explicitly brought into this review. No unrelated production repair, architecture change, Android edit, merge or deployment was performed. |

The prior attempt-1 and attempt-2 gate reports explicitly cover these skill perspectives, including useless/deletion-only/tautological/implementation-mirroring tests and unnecessary extraction/parsing. They do not review b107ff41. No standalone current task-21-web code-review artifact was supplied or found in either checked review directory. Therefore current peer-report coverage cannot be confirmed. That is an evidence NOTE, not an additional blocker; this gate performed the direct pass itself.

## Exact evidence gaps

- No current standalone code-review report or notepad path was supplied; the worker notepad search returned no matching artifact. No eval/status SDK tool is exposed. The explicit report destination was followed rather than the generic attemptDir convention.
- No fresh browser QA for b107ff41. The inspected desktop fix capture predates this repair; the mobile offer capture predates both repairs. Layout was not changed by b107ff41. No live browser tabs were used.
- `task-21-fix-qa.json` says pass but records a second-rotation timeout and four replacement-open attempts. Its captured plain next request is evidence of request shape, not completed second rotation. The independent probe and separately executed contract cover the relevant behavior without relying on that PASS flag.
- The supplied exhaustive mutation claim (516/522, seed 376145875) says its JSON was kept outside the repository and supplies no path. It was not certified. The committed sampled JSON (21/24) was inspected; its out-of-scope survivors are not blockers. No full new mutation sample was run: all five disputed exclusions were executed directly against exact in-memory mutants with controls.
- Full test:all, full private-string/security-baseline scan, Android builds and deployment were not requested or run. The scoped author/path checks are not substitutes for those gates.
- A real 30-second browser timeout was not exercised; explicit timer callback coverage ran in the unit suite.

## Checked artifact paths

Parent root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`.

- `.omo/plans/agent-ux-ae654616.md`: original intent, IS-13/IS-15/IS-16, guardrails, mutation equivalence rule and todos 19-21.
- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-21-web-gate-review.md` and `agent-ux-ae654616-task-21-web-attempt-2-gate-review.md`: previous findings, criteria, evidence limitations and skill coverage.
- Parent and worker review-directory listings for current peer-review artifacts.

Worker root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t21w`; execution used the detached exact-commit checkout.

- Full repair diff/metadata b107ff41^..b107ff41; scoped source/evidence path/trailer search.
- `web/app.js`: all repair hunks plus event dispatch, save, apply, header, repaint and reload context.
- `web/agents.js`: draft saver, target/watch/result/reconciliation helpers; `web/agents.d.ts`: public scheduler/save contracts and changed declaration.
- `web/profile.js`: actual row and icon painters.
- `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`: repair diff and relevant lifecycle/repaint tests.
- `test/unit/settings-i18n-web.guards.ts`: actual function-extraction harness.
- `test/mutation/agent-web.test.ts`: complete exclusion/runner implementation; `test/fixtures/mutation.ts`: operator definitions and enumeration implementation.
- `test/contract/agent-session.contract.test.ts`, `test/contract/question-notifications.harness.ts`, `test/fixtures/agent-session.ts`, `test/unit/agent-session.guards.ts`: inspected relevant fixture/contracts and reproduced contract execution.
- `.omo/evidence/agent-ux-ae654616/task-21-fix2-before.txt`, `task-21-fix2-after.txt`, `task-21-fix-qa.json`, `task-21-web-qa.txt`, `task-21-open.txt`.
- `.omo/evidence/agent-ux-ae654616/2026-11-05T123601.612Z-agent-web-seed1350020558.json`: header/exclusions, sampled survivor entries and survivor list inspected.
- Directly viewed images: `.omo/evidence/agent-ux-ae654616/task-21-fix-desktop-1440-open-failed.png` and `task-21-mobile-390-apply-offered.png`.

Recommendation: REJECT for T21W-B3 and T21W-B4 only. B1/B2 and the requested list-write interleavings pass the reproduced checks. All five new EQUIVALENT entries must be removed or corrected before this artifact can be approved.
