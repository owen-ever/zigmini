# Task 21 web AdversarialVerify

```json
{
  "reviewType": "AdversarialVerify",
  "recommendation": "REJECT",
  "needsFix": true,
  "commit": "0af28a10292dc99ea0514c3da4303caed27c6ed5",
  "branch": "feat/agent-ux-ae654616-t21w",
  "scope": "Todo 21 steps 3 and 4, including the additive held-rotation error code",
  "originalIntent": "Let an operator apply a changed, saved agent definition immediately from its editor, without sending a chat message, and make the header action accurately reflect the session state.",
  "desiredOutcome": "A confirmed action opens the replacement agent session and reports success only after its matching applied SHA. Failure messages and controls remain truthful. Main keeps its existing behavior.",
  "userOutcomeReview": "The normal editor flow, confirmation, event ordering, SHA check, failure messages, main behavior, and additive error code are supported by reproduced checks. The failed-open path leaves a demonstrably obsolete header state and causes the next header action to send open:true for an agent the authoritative API reports as not stale.",
  "blockers": [
    {
      "id": "T21W-B1",
      "severity": "P2",
      "violatedCriterion": "IS-13 / todo 20 normal-state restoration, as consumed by todo 21 step 4: the highlighted apply action and open:true request are for a stale agent conversation",
      "observation": "After rotation succeeds but replacement opening fails, the editor correctly reports failure, but the header retains the retired session's stale:true. The API reports stale:false and appliedSha:null; a subsequent confirmed header click still sends open:true.",
      "location": "web/app.js:5050-5053",
      "evidencePointer": "web/app.js:1435-1437,1478-1482,2367-2370; src/agent/api.ts:103-114; .omo/evidence/agent-ux-ae654616/task-21-web-qa.json:123-145,607-611; task-21-desktop-1440-open-failed.png; independent GATE21W_FAILURE_STATE reproduction below",
      "requestedCorrection": "Reconcile the agent's authoritative state after the completed rotation/open failure and redraw its header, without treating rotation or stale:false as successful application. Cover the failed-open header state and subsequent header request with a regression."
    }
  ],
  "verification": {
    "unit": { "pass": 602, "fail": 0, "files": 34, "exitCode": 0 },
    "typecheck": { "exitCode": 0 },
    "contract": { "pass": 14, "fail": 0, "exitCode": 0 },
    "independentFailureProbe": { "exitCode": 0, "confirmedDefect": "T21W-B1" },
    "diffCheck": { "exitCode": 2, "note": "Extra blank line at task-21-web-before.txt:72; nonblocking whitespace note" }
  }
}
```

Reviewed on 2026-11-05. The worker checkout was read-only. Tests ran in the requested detached checkout at `$TMPDIR/verify-t21w`, with `node_modules` symlinked to the worker's dependencies. That checkout was moved to the macOS Trash and its worktree registration pruned. This report is the only authored file. No browser tabs were opened or inspected, no production database was opened, and no production service was restarted.

## Finding and user impact

### T21W-B1: failed replacement opening leaves the header describing a retired session

`web/app.js:5050-5053` finishes the apply attempt by changing only the editor status and apply target. The generic error branch at `web/app.js:1435-1437` does not reconcile agent metadata; the handler has no `session.rotated` branch that updates it. Only a subsequent applied/update/list refresh can correct the cached stale value. A failed open produces no `agent.applied` event.

The server deliberately considers this new, unopened session nonstale: `src/agent/api.ts:106-110` ignores applied records before the last rotation, and requires a live session or a post-rotation applied record before setting stale. That is the plan's todo 3 definition, not a server error to change in this gate.

Consequently the operator sees the failed-open explanation in the editor while the header continues to say "Apply with new session" and retains its changed-definition status. The existing PNG shows the highlighted header behind the dialog. The QA JSON separately records `stale:false` for that same agent and `staleShown:true` in its header. I independently reproduced those values and the next confirmed header request against a real isolated gateway, rather than accepting the worker's risk statement.

This fails the IS-13/todo 20 requirement to restore the normal header for nonstale state and the task 21 step 4 restriction of `open:true` to stale agent conversations. It is not a false-success defect: IS-15's editor failure sentence and the round-4 requirement to withhold success without matching applied evidence both work. The correction must preserve that distinction; clearing a notice must not produce "Applied in a new session" without the required event.

Recommended scope of correction: refresh/reconcile the authoritative agent state on the completed-rotation/open-failure path, redraw the relevant controls, and test the resulting header plus its next request. Do not blindly clear stale on every error or every rotation: a held rotation leaves the old session in place, and a mismatched/null applied SHA must remain an unsuccessful application.

## Criteria checked

The labels below refer to the plan's actual clauses; they do not add requirements.

| Criterion | Result | Evidence |
| --- | --- | --- |
| IS-15 / T21-3 offer condition | PASS | `web/agents.js:1103-1121` compares the saved hash with the previous editor hash and requires changed plus stale. `web/app.js:6344-6347,6380-6388` clears the offer on unchanged save and supplies the saved target on changed save. Reproduced unit/guard cases cover changed/nonstale, unchanged/stale, missing IDs, and agent no longer stale. QA includes unchanged and changed saves. |
| T21 confirmation, no bypass | PASS | Both `applyAgentNow` at `web/app.js:5045-5050` and `rotateCurrentSession` at `2367-2370` confirm before sending. The apply handler is the only button binding; the passive header status still has no click action. Executed tests exercise cancellation and inspect zero requests. |
| T21-3 subscription before send | PASS | `watchApply` installs the deadline and event listener before calling send at `web/app.js:5026-5041`. The executed web test delivers rotation and applied synchronously from send and receives the result, so this ordering is behaviorally exercised. |
| T21-3 / round 4 finding 2 success evidence | PASS | `applyWatch` at `web/agents.js:1137-1147` accepts only the target conversation, requires rotation first, then compares applied SHA to the saved target. Applied-before-rotation, wrong-conversation rotation/applied, different SHA, and null SHA cases execute in the unit/guards. The contract observes one replacement agent open and matching applied SHA without a prompt. |
| T21-3 failure messages and button state | PASS for editor | Mismatch/null, open_failed, turn_running, and unconfirmed map to the specified localized lines. After completion the button is enabled again; it remains offered only for turn_running, and hides for the other outcomes. These cases run through the actual extracted app functions. Mismatch, held-turn, and failed-open PNGs were viewed. |
| T21-3 30-second bound | PASS at function level | `APPLY_WAIT_MS` is 30,000; the production function passes it to setTimeout and removes its subscription when finishing. The test advances the timer callback explicitly, without sleeping. No real 30-second browser wait was performed or supplied. |
| T21-4 header request / IS-13 normal restoration | FAIL, B1 | Fresh-state unit cases correctly distinguish stale agent, current agent, and main. The failed-open lifecycle leaves cached stale metadata, so the real subsequent header request breaks that distinction. |
| Main unchanged | PASS | `rotateRequest` omits open for main and current agents; the server contract confirms main open:true still does not eagerly open main. Header confirmation keeps the ordinary main text. |
| Held-rotation additive code | PASS | `src/main.ts:579-585` retains the same localized message and adds code only when the existing turn_running condition holds. The new contract at `test/contract/agent-session.contract.test.ts:276-299` passed, asserting code, string message, no rotation, and no replacement agent open. |
| Android compatibility | PASS by source inspection | `android/core/src/main/kotlin/dev/zigmini/core/Protocol.kt:21-39` parses generic JSON data, rather than rejecting an extra error field. `Chat.kt:207-208` displays data.message; it does not branch on this added code. No Android changes or Android build were needed or claimed. |
| i18n | PASS | New keys in `web/i18n/agents.js:61-65,126-130` are natural English and polite Korean, with the exact required distinctions. Korean screenshots show the expected messages. The reproduced dictionary tests verify key/placeholder consistency, not linguistic quality; copy was reviewed directly. |
| Desktop/mobile layout | PASS for supplied captures | Viewed desktop success, mismatch, held-turn and failed-open captures, and mobile offered/success captures. The status/action row is readable, the mobile action is not clipped, and the supplied geometry records a 44-pixel mobile button and no horizontal overflow. |
| Evidence/guards | PASS with limits below | Before/after transcripts exist; new guards execute. The before web failures include missing helpers and exact-source mismatch, so they alone do not prove the whole user behavior. The held-code before failure is a meaningful missing-protocol-value assertion. |
| Commit requirements | PASS | Full metadata identifies owen-ever as author and committer. No Co-authored-by trailer. Search across all 18 changed text files found no `/Users/` or `/home/` absolute paths. This was not a full private-string scan. |

## Independent verification

Commands executed in the detached exact-commit checkout:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts test/unit/rotate-main.test.ts test/unit/hub-text.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-session.contract.test.ts
```

Observed complete results:

```text
602 pass
0 fail
4450 expect() calls
Ran 602 tests across 34 files. [1219.00ms]
GATE_WEB_UNIT_EXIT=0
GATE_TYPECHECK_EXIT=0
14 pass
0 fail
120 expect() calls
Ran 14 tests across 1 file. [1.61s]
GATE_CONTRACT_EXIT=0
```

The first background runs exposed only initial output; no monitor or session-output reader was available in this child tool set. After checking that those commands were no longer running, I recovered complete results with foreground runs and explicit exit markers. This was output recovery, not retrying a known test failure. Only the complete observed results above are counted.

The independent failure probe ran under the same clean environment and heavy test slot. It used the existing isolated gateway and wire-level fake engine, created/opened an agent, saved a changed thinking level, then made the engine reject the replacement open. It executed the actual `onServerEvent`, `watchApply`, `applyAgentNow`, header renderer, and header action through the repository's `appFunctions` harness. WebSocket frames and the follow-up API response came from the real gateway. Element objects replaced browser rendering only; no request/result state machine was reimplemented. It subscribed before sending and awaited bounded events, with no fixed sleep. The gateway and socket were stopped, the engine stopped, and the isolated home moved to Trash.

```text
GATE21W_FAILURE_STATE {"apiStale":false,"apiAppliedSha":null,"headerStale":true,"headerLabel":"Apply with new session","editorStatus":"Could not open the new session. The changed definition applies when you send the next message.","applyButtonHidden":true,"nextHeaderRequest":{"type":"conversation.rotate","conv":"cmw3ib3u14","open":true}}
GATE21W_FAILURE_PROBE_EXIT=0
GATE_THROWAWAY_CLEANUP=trashed-and-pruned
```

The probe passing means it reproduced the reported defect; it is not an approval check.

## Direct remove-ai-slops and programming review

Loaded the installed `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` before completing this review. Their criteria were applied directly to the production diff, tests, and lifecycle, not inferred from another review. The user restricts this task to a gate report; no cleanup or architectural changes were made.

| Perspective | Direct finding |
| --- | --- |
| Excessive/useless tests | NOTE: `test/unit/agent-web.test.ts:1751-1884` combines many outcomes in one large test and duplicates several guard cases. Its executed handlers are useful, but the first failure hides later independent outcomes. |
| Deletion-only/removal tests | No new deletion-only feature test. The retained assertion that the stale status has no click handler is a source-absence check from earlier work, not evidence of the complete confirmation flow. Actual cancellation/send assertions provide that evidence. |
| Tautological tests | Expected target/SHA/request values are independent fixtures. No result-versus-itself comparison was found in the new behavior cases. The fake send's synchronous event delivery meaningfully tests subscription ordering. |
| Implementation-mirroring | NOTE: exact app source strings, serialized HTML, and handler binding strings in the new test lock implementation details. They do not prove the event lifecycle. B1 demonstrates the gap: the unit harness injects a fixed agent list while checking failure lines, and never compares the post-failure header with a real API summary. |
| Prose/copy pins | NOTE: dictionary literals and repeated full status sentences add maintenance coupling. The rendered result assertions do test message selection, and some exact text is explicitly specified by the plan. No new model-prompt prose test was introduced. |
| Unnecessary production extraction | Small view/target helpers follow the existing agents.js/app.js split and provide a real test seam. No new module, dependency, generalized framework, or duplicated session-opening implementation was introduced. Some comments restate short helpers; this is not a success-criterion failure. |
| Parsing/normalization | No new parser or normalization machinery. The save-response ID/hash checks sit at the HTTP boundary, and event filtering belongs to the apply watcher. |
| Async/resource discipline | Listener registration precedes send; completion removes the listener and clears the timer; unavailable send resolves unconfirmed. The held-code contract uses event signals, not sleep. B1 is the concrete missing lifecycle reconciliation. |
| Types/maintenance | New declaration fields are readonly, and no production type suppression was added. Tests use existing assertions/casts and a timer non-null assertion; these are weaker than the skill's strict type discipline. Large existing app/agents/test modules remain maintenance debt, not authorization for a broad refactor in this scoped gate. |
| Scope drift | Production changes are confined to the requested web behavior and additive error code. No Android code, deployment, or unrelated feature implementation was added. |

No standalone task-21-web code-review report was supplied or found in the worker/parent review directories. Therefore I cannot confirm that another code reviewer explicitly covered these same skills and overfit criteria. The server gate report covers steps 1-2, not this web diff. This missing peer-review artifact is a NOTE, not the reason for rejection: no scoped plan criterion requires that separate artifact.

## Adversarial classes and evidence gaps

- Stale state: exercised fresh/current/stale/mismatch cases in the suite and independently reproduced the post-open-failure disagreement (B1).
- Cancel/resume and repeated actions: handler tests verify cancel sends nothing; a held attempt retains an enabled retry action. The busy guard prevents another editor request while one is pending. A long live-browser repeated-click stress run was not performed.
- Misleading success: the saved SHA and event ordering are tested. The failed-open editor correctly avoids success; the misleading header is B1.
- Malformed input: the target helper rejects missing/nonstring identifiers and hash; the rerun server contract rejects malformed open. No new parser is introduced.
- Hung commands/flakiness: timeout is tested by an explicit callback, not wall-clock sleeping. The QA driver uses DOM MutationObserver conditions and native-event waits. Required suites passed in an observed single complete run.
- Prompt injection: not applicable to this dictionary/event-driven control change; no model prompt construction was added.
- Dirty checkout: checks used an exact detached commit, not the live worker tree. The worker had an untracked node_modules entry before review; it was not changed.
- Browser limits: no live browser replay was performed, as requested. Six existing PNGs were viewed directly. The full QA JSON/text and `/tmp/zgw-agent-ux-qa/qa21.ts` were inspected; their PASS flags were not treated as approval. In particular, the driver's open-failed assertion checks editor line/button but only records, rather than validates, the stale header.
- No English screenshot or real 30-second browser-timeout capture was supplied. English copy was reviewed in the dictionary and appeared in the independent failure probe. Timeout logic ran under the deterministic unit timer.
- Mutation reports were inspected, not rerun. Final exhaustive report seed 2019317226 has 16 survivors outside the task-21 code, in pre-existing upload/file/preview/draft regions. The earlier exhaustive report includes two task-21 survivors later addressed by the flattened watcher and non-error-event guard. Final sample seed 1110049745 has no survivors. These artifacts do not cover the missing app-level failure reconciliation.
- `git diff --check 0af28a10^ 0af28a10` returned 2 for one new blank line at `.omo/evidence/agent-ux-ae654616/task-21-web-before.txt:72`. This is a nonblocking whitespace finding, not a behavioral gate failure.
- LSP diagnostics could not initialize because the workspace TypeScript 7.0.2 installation provides no tsserver.js. The requested compiler check completed with exit 0.
- Full test:all, full security-baseline scan, Android Gradle checks, fresh mutation execution, and deployment were not requested or performed. No claim about those gates is made.
- No notepad path was supplied; the worker `.omo/notepads` directory is absent. There is no JS eval tool in this child, and the explicit final destination overrides the generic attempt-directory convention.

## Checked artifact paths

Plan/parent root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`.

- `.omo/plans/agent-ux-ae654616.md`: original intent, IS-13/IS-15, todo 3 stale semantics, todo 20 normal restoration, todo 21, verification and guardrails.
- `.omo/plans/agent-ux-ae654616.review-notes.md:29-34`: round 4 findings, especially immediate opening and applied-SHA success.
- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-21-server-gate-review.md`: earlier scoped approval and its evidence limits.
- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-20-gate-review.md`: header intent and earlier scope.
- Both parent and worker review directory listings were checked for a separate web code-review artifact.

Worker root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t21w`.

- Complete implementation/test diff and full commit metadata for `0af28a10` against its parent.
- All changed implementation/test files: `src/main.ts`; `web/app.js`; `web/agents.js`; `web/agents.d.ts`; `web/i18n/agents.js`; `web/index.html`; `web/style.css`; `test/unit/agent-web.test.ts`; `test/unit/agent-web.guards.ts`; `test/contract/agent-session.contract.test.ts`.
- Supporting source: `src/agent/api.ts:103-125`; Android `Protocol.kt:19-39` and `Chat.kt:207-208`; existing `test/unit/settings-i18n-web.guards.ts` extraction helper; `test/fixtures/agent-session.ts`; `test/contract/question-notifications.harness.ts`.
- Evidence under `.omo/evidence/agent-ux-ae654616/`: `task-21-web-before.txt`, `task-21-web-after.txt`, `task-21-web-qa.txt`, `task-21-web-qa.json`, and `task-21-open.txt`.
- Mutation JSON headers/entries/survivor lists inspected as applicable: `2026-11-05T120218.076Z-agent-web-seed184822517.json`, `2026-11-05T120310.348Z-agent-web-seed1245572785.json`, `2026-11-05T120450.054Z-agent-web-seed2019317226.json`, `2026-11-05T120758.869Z-agent-web-seed1110049745.json`. The large reports were reviewed selectively, not claimed as a line-by-line read of every mutant.
- PNGs viewed: `task-21-desktop-1440-applied.png`, `task-21-desktop-1440-mismatch.png`, `task-21-desktop-1440-turn-running.png`, `task-21-desktop-1440-open-failed.png`, `task-21-mobile-390-apply-offered.png`, `task-21-mobile-390-applied.png`.
- QA driver: `/tmp/zgw-agent-ux-qa/qa21.ts`, read only, not rerun.

Recommendation: REJECT for T21W-B1 only. The remaining observations are notes, not additional blockers.
