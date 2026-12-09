# manualQa - todo 25 independent verification, attempt 1

Verifier: senpi-task st_01a23f0c (Claude Opus 5.5), gateway work 8a5b5044.
Bytes under test: d0103dc2 + the 16 uncommitted todo-25 files, sha256 equal to doneclaim.json `sourceSha256` (16/16, checked in the worktree and in my clone `trees/finalg`; `diff -rq` against the worktree empty). Pristine: a clone at d0103dc2.
Surface for every scenario: a real `bun src/main.ts` gateway process (isolated home, harness `startQuestionGateway`) talking over a WebSocket to a wire-level engine fixture that answers the two-step policy boundary (install ACK with content + binding digest, then the activate). Owner API calls use the real owner cookie + page nonce from `POST /api/agent-tool-client`. No model runs; no real network. Probe source: probes/zz-t25v-probe.test.ts.txt. Raw observations: probe-out/*.json. Runner logs: logs/probe-final.log, logs/probe-pristine-compat.log, logs/fail-first.log, logs/g-planqa.log.

## surfaceEvidence

| Scenario | Criterion | Surface | Invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| QA-T25-H (executor contract, rerun) | QA-T25-H: zero-grant -> allow -> ACK wait -> applied -> revoke; saved vs applied skills | HTTP owner API + engine wire | `bun test ... test/contract/agent-tool-application.contract.test.ts` (in the plan QA run) | PASS | A3, A4 |
| V-ROT | QA-T25-F "rotation 중 조회" (wire-level, the executor only had unit level) | HTTP owner API + WS `conversation.rotate` + engine wire (held `zgw.continuity_readiness`) | `PROBE_TREE=final bun test test/contract/zz-t25v-probe.test.ts` | PASS: before `applied` rev 0; during rotation `pending`, appliedRevision null, `policy.appliedRevision` null, session row `pending`; `/runtime` `session: none, skills: null`; after the refused rotation `applied` again | A1, A2, A5 |
| V-INC | QA-T25-F other-incarnation ACK, unknown state after disconnect | engine WS dropped by the fixture (close 1012), gateway reconnect, reopen with the policy install held | same file | PASS: disconnected `no_session`; reconnected `no_session`; reopen with install held: session `stale` (ledger row of the previous binding), agent `unknown`, appliedRevision null; after the install+activate `applied` | A1, A2, A6 |
| V-RT | `/runtime` saved vs applied, never opens a session, trusted web only | HTTP `/api/agents/:id/runtime` on trusted and LAN listeners | same file | PASS: open agent A `session: open`, applied manifest + items; closed agent B `session: none`, `skills: null`, `recordedSha: null`, no A conv id in B's answer; open_session frames 1 before and after both GETs; unknown id 404 `agent_not_found`; malformed id 404; POST 405; LAN listener 403 `forbidden`; foreign Host 403 `forbidden_host`; cross-site Origin 200 with no `Access-Control-Allow-Origin` | A1, A2, A7 |
| compat | Acceptance "구형 클라이언트 응답 호환" | HTTP list + catalog, pristine vs final | `PROBE_TREE=pristine bun test ... -t compat` on the pristine clone; same on final | PASS: all 18 pristine leaf keys present with the same JSON types; `tools` of the catalog byte-identical; added only `mode`, `baseline`, `application.*`, `policy.appliedRevision` | A1, A8, A9 |
| fail-first | executor claim 20/20 + 3 contracts on d0103dc2 | same tests, pristine src + the 4 new test files | `bun test test/unit/agent-tool-application.test.ts test/contract/agent-tool-application.contract.test.ts` | PASS (reproduced): 0 pass / 20 fail; the 3 contracts fail at the missing `mode`/`baseline`/`application` values, not at setup | A10 |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| V-YAML | QA-T25-A | YAML `tools: {web: true}`, skills named like tools (`read`, `webfetch`), `model: {provider: read, modelId: webfetch}` (same-name model) | no grant, no applied | PASS: created 201; `mode: managed`, `baseline: []`, 0 grants; catalog `all` and `tools` with no granted operation; open with an other-digest install: `pending`, appliedRevision null, no activate frame; `/runtime` shows the two skills `ready` while no tool is granted | A1, A2, A11 |
| V-ACK | QA-T25-A forged client / signed agent-session ACK write | POST `/internal/agent-tools/policy-ack` and `/internal/agent-tools/policy` with the engine token, on trusted and LAN listeners, while the activate is held | refused; state stays not applied | PASS: trusted policy-ack 404, trusted policy POST 405, LAN policy-ack 401, LAN policy 404; state `pending`/`installed` before and after; `applied` only after the real activate | A1, A2, A12 |
| executor A contract (rerun) | QA-T25-A forged query/header values | `?appliedRevision=N&state=applied`, header `x-zigmini-applied-revision` | ignored | PASS | A3, A4 |
| delayed ACK | QA-T25-F | activate held by the engine | `installed`/`pending` until the activate | PASS (executor H contract rerun; V-ACK held phase) | A3, A4, A12 |
| failed ACK | QA-T25-F | activate refused by the engine | never applied | PASS (executor F contract rerun) | A3, A4 |
| unknown model state | QA-T25-F | every probe session has `modelOrigin {source: unknown}` (set at open, fixture never reports a model) | tool `applied` only from the tool ACK; no ACK -> not applied | PASS: V-ROT `applied` from the ACK with model unknown; V-YAML not applied with model unknown; no added line reads `modelOrigin` (grep of the diff: 1 hit, a doc comment) | A2, A5, A11 |
| cross-agent read | /runtime leak | agent B's runtime while only A is open | only B's own values | PASS | A7 |
| outside trusted origin | /runtime reach | LAN listener, foreign Host, cross-site Origin | refused or unreadable | PASS: 403, 403, 200 without ACAO (same posture as every other `/api/agents` GET; see notes, finding N7) | A7 |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | log | probe run on the final bytes, 6 pass / 0 fail, slot pre/post disk + fseventsd + engine digests | logs/probe-final.log |
| A2 | source | wire-level probe source | probes/zz-t25v-probe.test.ts.txt |
| A3 | log | plan QA command + todo-25 tests on final bytes: 116 pass / 8 fail (8 = known group names) | logs/g-planqa.log |
| A4 | source | executor contract (unchanged, in the worktree) | test/contract/agent-tool-application.contract.test.ts |
| A5 | data | rotation observations | probe-out/rotation-final.json |
| A6 | data | disconnect / other-incarnation observations | probe-out/incarnation-final.json |
| A7 | data | /runtime boundary observations | probe-out/runtime-final.json |
| A8 | data | compat dumps | probe-out/compat-pristine.json, probe-out/compat-final.json |
| A9 | data | compat comparison | logs/compat-compare.json |
| A10 | log | fail-first on pristine | logs/fail-first.log |
| A11 | data | YAML / same-name model observations | probe-out/yaml-final.json |
| A12 | data | forged ACK observations | probe-out/forged-ack-final.json |
