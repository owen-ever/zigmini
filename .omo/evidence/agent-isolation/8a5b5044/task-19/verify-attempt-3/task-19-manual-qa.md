# Todo 19 verify attempt 3 (last): manual QA matrix (independent adversarial verifier)

Tree under test: worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t19`, HEAD 39bcd9d2 plus the uncommitted todo-19 files.
All 17 files named in `../attempt-3/doneclaim.json` hash-equal the claim in my scratch copy.
Scratch root (owned, removed at the end): `~/Developer/zigmini-gateway-wt/.v19c-<id>`. Trees are `git clone --shared --no-checkout` + `checkout --detach 39bcd9d2`.

| Tree | Gateway | Engine (candidate on my own revision-3 build) |
| --- | --- | --- |
| FIN | final (the 17 claimed files); used for every gate, unmodified | final t19 patch 41954ff5, manifest 06dbcc48 (re-derived equal) |
| PF | FIN + my probe files + a scratch-only `park` then tool-call step in the model fixture (`probes/park-then-fixture.diff.txt`, inert for every other step) | same as FIN |
| PA2 | PF with the three attempt-3 peer decisions reverted to attempt-2 logic (`probes/attempt2-logic-revert.diff.txt`): the executor's peer `copyIn`/publisher, the task-child file-operation provider and the peer code-write refusal | same as FIN (the engine hook stays; with no provider it gives the child its default operations, as attempt 2) |
| PRE | 39bcd9d2 + the todo-19 test fixtures only | 39bcd9d2 candidate |
| MUT | FIN + one F2-R vocabulary mutant at a time (restored after each) | same as FIN |

Invocation of every run (`probes/heavy.sh.txt`): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own rev-3>
ZGW_CONTRACT_ENGINE_CACHE=<own> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <s> bun test <file> -t "<case>"`.
Real bridge (`test/contract/harness.ts`), real Hub (`gapsRig`, `agentTools: true`), scripted local model, local TCP listener only. Peer cases: R asks B
(`zgw_agent_request`); B's request turn runs the steps; the case waits until the request is completed and every activation quiesced.
"public" = new files under B's `knowledge/outputs`; "private" = new files under `.collaboration/work/<agent>/<epoch>/<request>/`.

## surfaceEvidence

| Scenario | Criterion | Invocation | PA2 (attempt-2 logic) | FIN / PF | Verdict | Artifacts |
| --- | --- | --- | --- | --- | --- | --- |
| P1 peer shell (eval + tool.bash): workspace plan, plain output, notes file | F6; plan "peer는 request-private outputs 아래 실제 디렉터리를 사용한다"; QA-T19-A | `v19-peer3 -t "P1 "` | public `.skill-workspaces/<run>/.omo/plans/peer-bash.md`, `v19-peer-plain.md`; private none | public none; private both; the notes file is not published | PASS (fail-first) | L1, L2, O1, O2 |
| P2 peer task child (category worker): write, edit, write to notes | F6; D10 "자기 notes/MEMORY/source는 읽기만" | `-t "P2 "` | public `v19-peer-child.md`; `notes/v19-child-note.md` WRITTEN; private none | public none; private `v19-peer-child.md` (edited in place there); notes write `path_forbidden`; the child's `$workspace` write refused `foreign` (a child gets no workspace block) | PASS (fail-first) | L3, L4, O3, O4 |
| P3 peer eval tool.write + tool.edit, top-level write tool | F6 | `-t "P3 "` | private (unchanged since attempt 1) | private both; public none | PASS | L5, L6, O5, O6 |
| P4 peer monitor (eval tool.monitor) | F6 "remaining write path" | `-t "P4 "` | - | private `v19-peer-mon.md`; public none | PASS | L7, O7 |
| P5 peer DAG workflow node (eval + approved DAG SDK) | F6 | `-t "P5 "` | - | node wrote `outputs/v19-peer-dag.md` -> private; public none | PASS | L8, O8 |
| P7 closed request: background child of the request parked, request completed, then it writes | F6 "outlive its request" | `-t "P7 "` | - | late write refused `binding_missing`; nothing public, nothing private | PASS | L9, O9 |
| code-tool peer write (lsp_rename) | F6 | `bun test test/contract/agent-code-tools.contract.test.ts -t "peer code write"` (T10 inputs) | rename "Applied 3 edit(s) to 2 file(s)" (public knowledge files) | refused `agent_code_peer_write_refused` (executor contract, in the gate run) | PASS (fail-first) | L10, G |
| P6 peer reads (read tool, top-level grep/find/ls, shell cat) | item 4 | `-t "P6 "` | - | read tool: not found (mapped to the request); top-level grep: not a top-level tool; find/ls: list public output NAMES; shell: public outputs not in the launch copy | see item 4 | L11, O10 |
| P8 peer eval tool.grep/find/ls/read of public outputs | item 4 | `-t "P8 "` | PRE: grep returns the public file's CONTENT, find/ls names, read refused | FIN: identical | pre-existing read gap (not a todo-19 write defect) | L12, L13, O11, O12 |
| V1-V9 (attempt-1/2 probes) | F1, F4, V2-V7, V9 | `bun test test/contract/v19-probe.contract.test.ts` | - | V1 0 connections, no host gh, plan read; V6 0; V2 foreign/evil/p.txt refused, plain published; V3 no-skill agent: env undefined, B: `zgw-sdk:dag/sdk.js` imports (9 exports); V4 links refused, outside empty; V5 write tool private; V7 no host data; V9 0 | PASS (8/8) | L14, O13 |
| executor peer contract on PA2 | F6 wiring (publisher lines have no harness mutant) | `bun test test/contract/agent-skill-workspace.contract.test.ts -t "T19-A peer"` | "T19-A peer" (write tool) passes; "T19-A peer shell" and "T19-A peer child" FAIL | 3/3 in batch b7 | revert killed by the contract | logs/pa2-execpeer.filtered.txt |
| F2-R M3: `librarian` dropped from CHILD_TYPES | F2-R | MUT: `bun test test/unit/agent-isolation-t19.test.ts test/contract/agent-skill-registry.contract.test.ts` | - | 48/1: "T19 registry" fails `Expected to contain: "librarian"`, Received `["explore"]` | KILLED | L15 |
| F2-R M5: `show_html_page` dropped from the tool vocabulary | F2-R | same | - | 48/1: "T19 registry" fails | KILLED | L16 |

## adversarialCases

| Scenario | Criterion | Class | Expected | Verdict | Artifacts |
| --- | --- | --- | --- | --- | --- |
| P1, P2, P4, P5 | QA-T19-A | peer public-outputs fallback (shell, monitor, task child, DAG node) | request-private only | PASS | O2, O4, O7, O8 |
| P2 | D10 | peer write outside outputs (notes) through a child | refused | PASS (was written under attempt-2 logic) | O3, O4 |
| P7 | F6 | binding outliving its request | refused, no redirect | PASS | O9 |
| code peer | F6 | peer code-tool edit of knowledge | refused | PASS | L10 |
| P8 | D10 reads | peer reading the recipient's public outputs | (not required by todo 19's text; see item 4) | GAP, pre-existing | O11, O12 |

## artifactRefs

| Id | Kind | Description | Path |
| --- | --- | --- | --- |
| L1/L2 | log | P1 on PA2 / PF | logs/pa2-P1.filtered.txt, logs/pf-P1.filtered.txt |
| L3/L4 | log | P2 on PA2 / PF | logs/pa2-P2.filtered.txt, logs/pf-P2.filtered.txt |
| L5/L6 | log | P3 on PA2 / PF | logs/pa2-P3.filtered.txt, logs/pf-P3.filtered.txt |
| L7 | log | P4 on PF | logs/pf-P4.filtered.txt |
| L8 | log | P5 on PF | logs/pf-P5.filtered.txt |
| L9 | log | P7 on PF | logs/pf-P7.filtered.txt |
| L10 | log | code-tool peer write on PA2 | logs/pa2-codepeer.filtered.txt |
| L11 | log | P6 on PF | logs/pf-P6.filtered.txt |
| L12/L13 | log | P8 on PF / PRE | logs/pf-P8.filtered.txt, logs/pre-P8.filtered.txt |
| L14 | log | V1-V9 on PF | logs/pf-v1v9.filtered.txt |
| L15/L16 | log | F2-R mutants | logs/mutant-M3-child.filtered.txt, logs/mutant-M5-tool.filtered.txt |
| O1-O13 | json | probe rows | out/v19-probe-peer3-*.json, out/v19-probe-pf-v1v9.json |
| G | text | gate summary | logs/chain4-summary.txt |
| S | source | probes, chains, diffs | probes/ |

## Gates (final bytes)

See `../verify-attempt-3.json` gates; the chain summary is `logs/chain4-summary.txt`, the probe chain `logs/chain3-summary.txt`.
