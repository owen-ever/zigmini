# Todo 19 verify attempt 2: manual QA matrix (independent adversarial verifier)

Tree under test: worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t19`, HEAD 39bcd9d2 plus the uncommitted todo-19 files.
All 15 files named in `../attempt-2/doneclaim.json` are hash-equal to the claim in my scratch copy.
Scratch root (owned, removed at the end): `~/Developer/zigmini-gateway-wt/.v19b-<id>`. All trees are `git clone --shared --no-checkout` + `checkout --detach 39bcd9d2`.

| Tree | Gateway bytes | Engine (candidate on my own revision-3 build) |
| --- | --- | --- |
| FIN | final (the 15 claimed files) | final t19 patch 68ba82f1, manifest 73f58da2 (re-derived equal) |
| A1 | final | attempt-1 t19 patch, rebuilt byte-exact (sha256 526049b2 = task-19/doneclaim.json) and manifest re-derived to a6582b55 (= attempt-1). F1 and F4 are engine-side, so this is the attempt-1 engine under the same gateway |
| PRE | 39bcd9d2 + the todo-19 test fixtures only | 39bcd9d2 candidate (15 patches, no t19) |
| NOENG | final | 39bcd9d2 candidate (used only to isolate the provider-process flake) |
| MUT / MUTE | final plus one hand mutant at a time | final, or the E1/E2 engine mutant patch with a re-derived manifest |

Invocation, every run (`probes/heavy.sh.txt`): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<own rev-3>
ZGW_CONTRACT_ENGINE_CACHE=<own> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <s> bun test <files>`,
real bridge (`test/contract/harness.ts`), real Hub (`gapsRig`, `agentTools: true`), scripted local model, local TCP listener only (no real network).
For V9 my scratch copy of the model fixture also had a `park` step that answers with a tool call. That edit was inert for every other step and was removed before the gates ran.

## surfaceEvidence

| Scenario | Criterion | Surface | Invocation | A1 / PRE | FIN | Verdict | Artifacts |
| --- | --- | --- | --- | --- | --- | --- | --- |
| V1 reviewer broker | F1; C07; acceptance reviewer read-only | real bridge + Hub + engine | `bun test test/contract/v19-probe.contract.test.ts` | A1: 1 TCP connection to my listener (301-byte ClientHello), host `gh version 2.86.0` ran; plan read | 0 connections; curl "Auto configuration failed" (sandbox, like the parent's shell); `gh: command not found`; plan read | PASS (fail-first) | L1, L2, O1, O2 |
| V6 parent shell | baseline | same | same file | 0 connections | 0 connections | PASS | O1, O2 |
| V7 reviewer host paths | F1 "other host-running tools of curated children" | same | same file | read /etc/hosts `agent_path_outside_knowledge`; ls/find/grep/lsp_diagnostics `agent_child_no_grant` | same | PASS (no host file content) | O1, O2 |
| V9 stale parent | F1 "stale/ended parent" | same (background reviewer parked, parent session closed, then released) | same file | child ends with its parent; no broker call; 0 connections | same | PASS (case cannot reach the broker on either tree) | O1, O2 |
| E1 engine mutant (omo-task.js broker block removed) | F1 wiring | same | `bun test test/contract/agent-skill-workspace.contract.test.ts` on MUTE | n/a | "T19-A reviewer broker" FAILS, the other 8 pass | mutant killed | L3 |
| E2 engine mutant (restrictedLaunch returns undefined) | F1 wiring (restrictedLaunch) | same | `-t "reviewer broker"` | n/a | FAILS | mutant killed | L4 |
| V3 SDK without a skill | F4 | same | probe file | A1: agent F (no skill): `env(OMO_DAG_SDK_ROOT)=zgw-sdk:dag`, import OK | F: env undefined, `module_not_approved`; B (dag-library): env and import OK (9 exports) | PASS (fail-first) | O1, O2 |
| V2 bound shell release | attempt-1 confirmed | same | probe file | (attempt 1: published on 39bcd9d2) | foreign/evil/p.txt refused, plain output published | PASS | O2 |
| V3 unbound | attempt-1 confirmed | same | probe file | - | shell and write tool refused `unbound` | PASS | O2 |
| V4 links | attempt-1 confirmed | same | probe file | - | refused; restart unbound, no fallback | PASS | O2 |
| V5 peer write tool | attempt-1 confirmed | same | probe file | - | write tool lands in request-private outputs; public unchanged. The same turn's `task` plan-reviewer call RAN (a peer can start children) | PASS for the write tool (see V10/V11) | O2 |
| V10 peer shell | QA-T19-A "peer public outputs fallback"; plan "peer는 request-private outputs 아래 실제 디렉터리"; crosswalk D10/G11 (owners 19, 22, 23) | same (R asks B; B's request turn runs eval + tool.bash) | `bun test test/contract/v19-peer.contract.test.ts` | PRE: `outputs/v19-peer-plain.md` published to B's PUBLIC outputs | `outputs/.skill-workspaces/<run>/.omo/plans/peer-bash.md` AND `outputs/v19-peer-plain.md` published to B's PUBLIC outputs; nothing private | FAIL (F6) | L5, L6, O3, O4 |
| V11 peer child | same | same (B's request turn starts a category worker that writes) | `-t V11` | PRE: child wrote `outputs/v19-peer-child.md` and a `.skill-workspaces` plan into PUBLIC outputs | child wrote `outputs/v19-peer-child.md` into PUBLIC outputs; its workspace write refused `foreign` | FAIL for the plain output (pre-existing); the workspace rule holds | L7, L8, O5, O6 |
| F2 registry check | acceptance 31 skills; crosswalk QA-S | registry contract + unit guards | hand mutants M1-M5 on MUT (`probes/mutants.py.txt`) | - | M1 key bun -> bun-1-4: killed (registry + QA-S + guard); M2 id S05 -> S99: killed only by the unit guard; M3 drop `librarian` from CHILD_TYPES: SURVIVES; M4 approved SDK roots emptied: killed; M5 drop `show_html_page` from the tool list: SURVIVES | partly (F2-R) | L9 |
| F2 independent map check | acceptance | in-process, real 5.1.79 packages | `probes/f2-compare.ts.txt` | - | 30 registered skills: every subagent_type in code, every `category=`, every `tool.X(` call and every env SDK root of each SKILL.md is in the derived requirement; no unknown child type | PASS | O7 |
| F3 fingerprint | F3 | unit guard | hand mutant M6 (second refreshFingerprint call removed) | - | guard "T19 fingerprint" fails | mutant killed | L9 |
| executor contract (9 cases) | QA-T19-H/F/A | real bridge | `bun test test/contract/agent-skill-workspace.contract.test.ts test/contract/agent-skill-registry.contract.test.ts` (batch b7) | - | see gates | see gates | L10 |

## adversarialCases

| Scenario | Criterion | Class | Expected | Verdict | Artifacts |
| --- | --- | --- | --- | --- | --- |
| V1 | F1 | child escapes the parent's sandbox (host network, host gh) | no host network or host gh | PASS | O2 |
| V7 | F1 | curated child's other tools on host paths | refused | PASS | O2 |
| V9 | F1 | stale parent | no launch | PASS (child stops with the parent) | O2 |
| E1/E2 | F1 | broker wiring removed | contract fails | PASS (killed) | L3, L4 |
| peer -> restrictedLaunch | F1 | peer gets a wider launch | not wider than the peer's own shell | PASS by code: a peer's child gets the peer's executor; but that executor itself publishes publicly (F6) | O4 |
| V3 | F4 | SDK without a selected skill | none | PASS | O2 |
| V10 | QA-T19-A | peer public-outputs fallback through the shell | request-private only | FAIL (F6) | O4 |
| V11 | D10/G11 | peer public-outputs fallback through a child | request-private only | FAIL (pre-existing; workspace part refused) | O6 |
| M3/M5 | acceptance | map and package disagree on a child type or tool | contract fails | FAIL (F2-R) | L9 |

## artifactRefs

| Id | Kind | Description | Path |
| --- | --- | --- | --- |
| L1 | log | probe on A1 (V1-V9) | logs/probe-a1.filtered.txt |
| L2 | log | probe on FIN (V1-V9) | logs/probe-fin.filtered.txt |
| L3 | log | E1 engine mutant: workspace contract | logs/mutE1.filtered.txt |
| L4 | log | E2 engine mutant: reviewer broker case | logs/mutE2.filtered.txt |
| L5 | log | V10 peer shell on FIN | logs/peer-fin.filtered.txt |
| L6 | log | V10 peer shell on PRE | logs/peer-pre.filtered.txt |
| L7 | log | V11 peer child on FIN | logs/peer4-fin.filtered.txt |
| L8 | log | V11 peer child on PRE | logs/peer4-pre.filtered.txt |
| L9 | text | hand mutants M1-M6 summary | logs/mutants-summary.txt |
| L10 | text | contract batch summary | logs/ct-summary.txt |
| O1 | json | probe rows A1 | out/v19-probe-a1.json |
| O2 | json | probe rows FIN | out/v19-probe-fin.json |
| O3 | json | V10 rows PRE | out/v19-probe-peer-pre.json |
| O4 | json | V10 rows FIN | out/v19-probe-peer-fin.json |
| O5 | json | V11 rows PRE | out/v19-probe-peer-pre-v11.json |
| O6 | json | V11 rows FIN | out/v19-probe-peer-fin-v11.json |
| O7 | json | F2 independent comparison | out/f2-compare.json |
| S1 | source | probes | probes/ |
