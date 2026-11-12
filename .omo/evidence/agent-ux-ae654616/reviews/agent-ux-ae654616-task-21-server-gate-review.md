# Task 21 server/protocol AdversarialVerify

```json
{
  "reviewType": "AdversarialVerify",
  "recommendation": "APPROVE",
  "needsFix": false,
  "blockers": [],
  "findings": [],
  "commit": "f191e1727174e2db13adc18e29ab62c0049785e8",
  "branch": "feat/agent-ux-ae654616-t21",
  "scope": "Todo 21 steps 1 and 2 only; web steps 3 and 4 excluded",
  "originalIntent": "Apply a saved agent definition immediately, without requiring the operator to send an extra chat message.",
  "desiredOutcome": "A successful open:true agent rotation opens the replacement session, records the definition actually applied under todo 3 rules, and clears stale only when that definition matches. Main rotation stays unchanged. Invalid requests and held rotations do not open sessions; a failed replacement open preserves the completed rotation and permits the next input to open it.",
  "userOutcomeReview": "The scoped server/protocol artifact satisfies this outcome in independently reproduced real-WebSocket tests against isolated gateways and a wire-level fake engine. No user-facing web completion is claimed.",
  "verification": {
    "unit": { "pass": 61, "fail": 0, "exitCode": 0 },
    "typecheck": { "exitCode": 0 },
    "contract": { "pass": 13, "fail": 0, "exitCode": 0 },
    "independentAdversarialScenarios": { "pass": 6, "fail": 0 },
    "diffCheck": { "exitCode": 0 }
  }
}
```

Reviewed on 2026-11-05. The reviewed tree was `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t21`. The only review artifact written is this file, in the parent worktree at the exact requested destination. Production and test sources were not edited. Test harnesses created and removed isolated temporary homes; no production database was opened or production service restarted.

## Criteria and outcome

The IDs below name the applicable clauses of the original plan and review request; they are not additional requirements.

| Criterion | Required outcome | Reproduced evidence and result |
| --- | --- | --- |
| T21-1 | Optional `open` accepts only true when present. | `src/protocol.ts:168` declares `open?: true`; `src/main.ts:575-578` rejects other present values before rotation. Independent wire probes rejected false, null, 0, 1, string, object, and array with `invalid_open`; zero RPC side effects and zero persisted rotations. |
| T21-2 | Successful agent rotation opens the next session immediately. | `src/main.ts:579-591` gates opening on successful rotation; `src/hub.ts:1386-1391` delegates to existing `ensureSession`. Rerun contract and guard observed exactly one replacement native open. |
| T21-APPLIED | One matching applied record after rotation, no extra user message, stale false. | `test/unit/agent-session.guards.ts:600-629` checks exactly one applied record after the rotation boundary and zero prompts. Contract at `test/contract/agent-session.contract.test.ts:192-222` verifies the replacement thinking level, matching SHA, and HTTP stale false. Independent double-open history probe additionally found zero `message.user` records. |
| T21-NO-OPEN | Absent open and main open:true preserve existing lazy-open behavior. | Contract at `test/contract/agent-session.contract.test.ts:224-253` passed. The test explicitly attributes the later agent open to its barrier request, not to main rotation. No replacement main open occurs. |
| T21-FAILURE | Failed replacement opening returns agent_open_failed; rotation stands and next input can open. | Contract at `test/contract/agent-session.contract.test.ts:255-274` passed. Independent one-shot rejection probe verified a persisted rotation, no applied record after that boundary before retry, then one successful replacement open on the next user input, matching saved SHA, and stale false. |
| T21-HELD | A running turn holds rotation and prevents early opening. | Independent real-WebSocket probe waited for the native prompt before sending open:true: localized held error, zero rotations, zero new opens. |
| T21-CONCURRENCY | Two quick requests and immediate input do not double-open. | Two adjacent open:true frames produced one held error, one rotation, and one replacement open. Adjacent rotate/input frames safely held rotation with zero new opens. Input admitted while a replacement open was paused shared that opening: one new open and one user message. |
| T3-FRESH | Replacement opening keeps todo 3 fresh-session applied rules. | `src/hub.ts:3024-3076` remains the single applied-record path. Matching fresh SHA/control test and both model/thinking save-race cases passed; mismatches remain mixed/null, not falsely fresh. |
| T3-LATE | Late RPC reports cannot update replacement session state. | The generation/session/rotation guard at `src/hub.ts:3037-3039` is unchanged and reached by the new method. All five late-definition-report guard cases passed, covering generation changes, closure, rotation, and rotation record changes. |
| T21-RED | Store pre-fix behavioral failure evidence. | Inspected `task-21-server-before.txt`: the old source produced zero replacement opens instead of one, did not reject malformed open, and did not return agent_open_failed. The helper-missing unit failure alone is not relied on as behavioral evidence. |
| T21-GUARD | Include the requested server mutation guard. | New behavior guard exists at `test/unit/agent-session.guards.ts:600-629`; its production region is registered at line 90. One guard among four new cases is 25 percent. The guard ran in the reproduced unit suite. |
| COMMIT | Author owen-ever, no Co-authored-by, no home absolute paths in the change. | Full commit metadata names owen-ever as author and committer and contains no Co-authored-by trailer. Inspected the complete eight-file diff; searched the changed source/test/evidence files for home absolute paths and found none. Evidence uses tilde paths. `git diff --check f191e172^ f191e172` passed. |

There is no runtime parser in `src/protocol.ts`: it contains the message type declaration. The actual ingress parses JSON in `src/main.ts:452-458`, and its rotation branch validates `open` at lines 575-578. This implementation is consistent with the declared literal-true type and with the requested rejection behavior; no missing parser modification was inferred from the review request's shorthand.

The immediate-input result is deliberately distinguished from successful application: when the input is admitted before retirement commits, existing rotation admission checks preserve the current session and return the held error. When retirement has committed and replacement opening is pending, input shares that one opening. Neither schedule creates two native sessions or duplicates the user's message.

## Independently executed checks

Executed from the reviewed worktree:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-session.test.ts test/unit/rotate-main.test.ts
bun run typecheck
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-session.contract.test.ts
git diff --check f191e172^ f191e172
```

Observed terminal results:

```text
61 pass
0 fail
Ran 61 tests across 2 files. [714.00ms]
GATE_UNIT_EXIT=0
$ tsc --noEmit
GATE_TYPECHECK_EXIT=0
13 pass
0 fail
113 expect() calls
Ran 13 tests across 1 file. [1135.00ms]
GATE_CONTRACT_EXIT=0
```

The initial background check run returned only partial output, and the exposed tool set supplied no session-output reader. After confirming no matching test/typecheck processes remained, I reran the required commands with observable exit-code markers. Only the observed complete run above is counted as reviewer evidence; this was output recovery, not retrying a failing test.

## Independent adversarial probe matrix

The additional probe was an inline Bun program run under the same minimal environment and `bun run heavy test -- bun -e ...`. It imported the existing isolated gateway/socket harness and wire-level engine fixture, but implemented its own assertions and six scenario flows. A transparent RPC proxy rejected exactly one replacement `open_session` in the recovery case, without changing production code or the fixture's permanent reject switch. Events and RPC-state signals were awaited with bounded timeouts; there were no fixed sleeps or polling delays.

| Scenario | Trigger and synchronization | Observed result |
| --- | --- | --- |
| invalid-values | Subscribe to each error before sending seven invalid open values; inspect RPC call count and stored history. | Seven invalid_open errors; zero new RPC calls; zero rotations. |
| running-turn | Await native prompt, then send open:true and await held error. | Zero new opens; zero rotations. |
| double-open | Subscribe to error and applied event, then send two rotation frames consecutively. | One held error; one replacement open; one rotation; zero user messages. |
| immediate-input | Subscribe to prompt, send rotation then input consecutively, read history after prompt. | Rotation held; zero replacement opens; one user message; no double open. |
| input-during-open | Pause replacement open response via an explicit entered/release promise, send input after entered, release, await applied and prompt. | Exactly one replacement open; one user message. |
| failed-open-recovery | Reject one replacement native open; await rotated and error; inspect history; send input and await applied plus prompt. | Rotation preserved; no premature applied record; retry opens once; saved SHA applied; stale false. |

Observed probe output:

```text
GATE21 {"scenario":"invalid-values","rejectedValues":7,"rpcSideEffects":0}
GATE21 {"scenario":"running-turn","newOpens":0,"rotations":0}
GATE21 {"scenario":"double-open","newOpens":1,"rotations":1,"userMessages":0}
GATE21 {"scenario":"immediate-input","newOpens":0,"rotations":0,"errors":["The same session is kept because some work is in progress or not yet confirmed."]}
GATE21 {"scenario":"input-during-open","newOpens":1,"userMessages":1}
GATE21 {"scenario":"failed-open-recovery","rejectedOpens":1,"successfulNewOpens":1,"rotations":1,"stale":false}
```

## Direct remove-ai-slops and programming review

The available skill root exposed only `bun-1-4/SKILL.md`, which was read before Bun work. Neither `remove-ai-slops` nor `programming` was available there or in the supplied skill list. Their criteria supplied in the task/context were applied directly to the full diff, changed tests, and relevant production control flow.

| Perspective | Direct check | Finding |
| --- | --- | --- |
| Excessive/useless tests | Reviewed all four added cases, assertions, and fake-engine behavior. | No blocker. They cover distinct protocol outcomes plus the mutation guard's integrated lifecycle behavior. |
| Deletion-only/removal-only tests | Checked whether added tests merely pin the absence of removed code. | None. There is no removal feature or source-text absence assertion in the added cases. |
| Tautological tests | Checked whether expected SHA/open values were only compared to themselves. | None. Expected saved SHA is checked against the emitted event and independent HTTP summary; native open controls and recorded history are also asserted. |
| Implementation-mirroring | Checked whether the tests reproduce the production branch instead of exercising it. | No blocker. Real HTTP/WebSocket ingress and Hub lifecycle run against the wire-level engine double. The added helper-method unit test also asserts lifecycle effects, not merely its existence. |
| Unnecessary production extraction | Reviewed the public helper and handler changes. | No blocker. The requested small method exposes existing ensureSession behavior; it does not duplicate session creation or applied-record logic. |
| Unnecessary parsing/normalization | Checked ingress changes and protocol declaration. | None. One literal-value boundary check; no additional parser or normalization layer. |
| False confidence | Compared summary counts with individual assertions and evidence. | Contract transcript appliedEvents=2 includes the initial session; the unit guard explicitly verifies exactly one record after the rotation boundary. Counts were not treated as sufficient proof. |
| Programming/lifecycle | Checked async failure propagation, shared opening, rotation gating, main guard, and late-RPC ownership. | No criterion-backed defect. Existing ensureSession opening promise and late-report guard remain in use. |
| Scope drift | Compared eight changed files with server/protocol steps 1-2. | None. No web step implementation or unrelated production change in this commit. |

No separate task-21 code-review report was supplied or found in the reviewed evidence/reviews locations. Consequently I cannot confirm that another review explicitly performed these same skill-perspective checks. This is an evidence NOTE, not a blocker: no scoped success criterion requires that additional artifact, and the direct pass above was performed independently.

## Checked artifacts

Parent worktree `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`:

- `.omo/plans/agent-ux-ae654616.md`: original intent, todo 3 applied rules, todo 21 steps and acceptance criteria, scope and verification constraints.
- `.omo/plans/agent-ux-ae654616.review-notes.md:29-34`: round 4 findings, especially finding 2; subsequent resumed-session clarification also inspected.
- `.omo/evidence/agent-ux-ae654616/reviews/`: inspected listing for a separate task-21 review.

Reviewed worktree `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t21`:

- Complete diff and full metadata for `f191e1727174e2db13adc18e29ab62c0049785e8` against its parent.
- `src/hub.ts:1382-1505` and `src/hub.ts:2998-3090`.
- `src/main.ts:447-596`, plus WebSocket dispatch at `src/main.ts:1009-1012`.
- `src/protocol.ts`, including literal-true message type.
- `test/unit/agent-session.guards.ts`: fixture, mutation regions, full changed guard; unit execution covered all registered guards.
- `test/unit/rotate-main.test.ts`: existing regression test structure and executed suite.
- `test/contract/agent-session.contract.test.ts`: fixture, original lifecycle tests, and all added cases.
- `test/fixtures/agent-session.ts`: engine double, open failure switch, applied SHA hook, event-based wait implementation.
- `test/contract/question-notifications.harness.ts`: socket/gateway fixture and bounded-event wait helper.
- `.omo/evidence/agent-ux-ae654616/task-21-server-before.txt`.
- `.omo/evidence/agent-ux-ae654616/task-21-server-after.txt`.
- `.omo/evidence/agent-ux-ae654616/task-21-open.txt`.

## Exact evidence gaps and nonblocking notes

1. No standalone task-21 code-review artifact, manual-QA matrix, or notepad path was supplied. The expected `.omo/notepads/agent-ux-ae654616` directory was absent. The server QA matrix in this report records the independently executed probes; no unseen artifact is claimed reviewed.
2. The executor's mutation transcript reports seed 1678945388, 16 killed, zero survived. It was inspected, not independently rerun. That sample does not list a mutation in the new openAgentSession region, so it is not proof that this particular region was mutated. The newly registered guard itself passed in the independent unit run. The requested gate commands did not include a mutation rerun.
3. The pre-fix transcript was inspected against the diff, not recreated in a historical checkout. The after-state behavior and required tests were independently reproduced.
4. LSP reference lookup was unavailable: the workspace TypeScript 7.0.2 installation provides no tsserver.js. Direct source inspection and the passing `bun run typecheck` supplied the relevant evidence instead.
5. The reviewed worktree had only the pre-existing untracked `node_modules` entry in both observed status checks. It was not modified by the reviewer. No full private-string scanner or full repository test:all run is claimed; this review checked the requested commit metadata and changed files for home absolute paths and ran the requested scoped gates.
6. Web steps 3-4, browser screenshots, real-provider/native-engine QA, deployment, and merging are outside this gate. Approval applies only to the reviewed server/protocol commit.

No evidence gap above proves failure of a stated server/protocol success criterion. Recommendation: APPROVE.
