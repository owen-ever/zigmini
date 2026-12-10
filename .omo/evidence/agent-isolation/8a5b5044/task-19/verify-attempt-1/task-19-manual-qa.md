# Todo 19 verify attempt 1: manual QA matrix (independent adversarial verifier)

Tree under test: worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t19`, HEAD 39bcd9d2 plus the uncommitted todo-19 files.
All 13 files named in `../doneclaim.json` are hash-equal to the claim (checked on the worktree and on both scratch copies).
Scratch root (owned, removed at the end): `~/Developer/zigmini-gateway-wt/.v19-<id>`.

- PRE = `git clone --shared` of the main repository at 39bcd9d2, plus only the todo-19 test fixtures (`agent-collaboration-gaps-model.ts`,
  `agent-collaboration-gaps-rig.ts`), the executor's contract and my probe. No product file, no t19 patch, the HEAD candidate manifest (15 patches).
- POST = the same clone plus the 13 claimed files and my probe. (The first sweeps ran on a non-git copy with the same bytes; the tests that need
  git history were re-run on the clone.)
- Engines: my own revision-3 build (`AGENT_TOOL_ENGINE_SOURCE`, manifest 4bd5aba1..., built from the read-only shared stock with the
  5a774c7f patch folder) and my own revision-7 build (manifest a08207ad...), both in my `zgw-contract-engine` cache. The contract fixture
  clones the revision-3 build and applies the candidate patches with the gateway's applier (`buildEngineClone`).
- Every run: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<rev-3> ZGW_CONTRACT_ENGINE_CACHE=<own>
  env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' <s> bun test <files>` (`probes/heavy.sh.txt`).
  Real bridge (`test/contract/harness.ts`, production extension placement), real Hub (`gapsRig`, `agentTools: true`), scripted local model.

## surfaceEvidence

| Scenario | Criterion | Surface | Invocation | PRE | POST | Verdict | Artifacts |
| --- | --- | --- | --- | --- | --- | --- | --- |
| T19-H plan | QA-T19-H: scaffold, native plan check, read-only reviewer, resume with the same digest | real bridge + Hub + candidate engine | `bun test test/contract/agent-skill-workspace.contract.test.ts` | fail: no runId (`Received: ""`) | pass | PASS (fail-first) | L1, L2 |
| T19-H research | QA-T19-H: QuickJS SDK -> DAG node -> report script | same | same file | fail: `env is not defined` | pass | PASS (fail-first) | L1, L2 |
| T19-A refusals | QA-T19-A: other run, non-artifact, env, import | same | same file | fail: foreign write accepted | pass | PASS (fail-first) | L1, L2 |
| T19-F scripts | QA-T19-F: missing resource, script failure, changed digest | same | same file | fail: `T19_EMIT_EXIT=127` (no runtime) | pass | PASS (fail-first) | L1, L2 |
| T19-F/A binding | QA-T19-F/A: unbound, rotation, restart with changed manifest, planted link | same | same file | fail: unbound write `Successfully wrote` | pass | PASS (fail-first) | L1, L2 |
| T19-A grant | QA-T19-A: skill selection grants nothing | same | same file | fail: no requirement record (the held task is the same on both) | pass | PASS (fail-first) | L1, L2 |
| T19-A peer | QA-T19-A: request-private workspace, no public fallback | same | same file | fail: no workspace path in private outputs | pass | PASS (fail-first) | L1, L2 |
| V1 reviewer broker | C07 "계획 reviewer ... 실제 권한 안에서 사용"; acceptance "consultant/reviewer는 read-only" | same rig, my probe | `bun test test/contract/v19-probe.contract.test.ts` | reviewer `bash {program:"curl"}` reached my 127.0.0.1 listener (1 connection, 301 bytes TLS ClientHello); `gh --version` ran on the host | identical | FAIL (finding F1; same on PRE) | P1, P2, P3, O1, O2, O3 |
| V6 parent shell network | baseline for V1 | same | `-t "V1 \|V6 "` | n/a | the parent's own restricted shell `curl` to the same listener: 0 connections (sandbox) | PASS (baseline) | P3, O3 |
| V2 bound shell writes | QA-T19-A other run / artifact-only through the restricted launch's release | same | probe file | foreign `x.md`, `evil.sh`, `p.txt` all published | all three refused at release (`agent_skill_workspace_foreign`, `_artifact_only`); `outputs/v19-plain.md` still published (general boundary unchanged) | PASS (fail-first) | P1, P2, O1, O2 |
| V3 unbound + imports | QA-T19-F unbound; QA-T19-A import/env | same | probe file | unbound shell and write tool both wrote under `.skill-workspaces`; no `env` | both refused `agent_skill_workspace_unbound`; `env` gives only `OMO_DAG_SDK_ROOT=zgw-sdk:dag`; only `zgw-sdk:dag/sdk.js` imports (9 exports); `?x`, `./sdk.js`, `../dag/`, `zgw-sdk:agent-toolkit/sdk.js`, `node:child_process` refused `module_not_approved`; no `process/require/Bun/fetch` | PASS (fail-first) | P1, P2, O1, O2 |
| V4 links | QA-T19-A symlink; QA-T19-H no-follow plan check; QA-T19-F restart | same | probe file | link read refused; after a restart the write still succeeded (no workspace concept) | write through a planted `.omo/drafts` link refused (`agent_path_outside_knowledge`); shell write refused at release (`unsafe_path`); a planted plan-file link is not readable and does not open the plan gate ("no plan artifact was touched"); after a restart the binding is refused (`unbound`) and the write is refused; outside folder empty, secret bytes nowhere | PASS | P1, P2, P4, O1, O2 |
| V5 peer | QA-T19-A peer public-outputs fallback | same | probe file | write tool lands in request-private outputs | same, under `outputs/.skill-workspaces/<runId>/.omo/plans/`; `monitor` and `bash` are not top-level tools for a peer (eval is forbidden to peers by task-control); public outputs unchanged | PASS | P1, P2, O1, O2 |
| plan gate needs the owner's request | QA-T19-A "skill selection creates approval" | same | probe run 1 (owner text without "use ulw-plan") | n/a | G allows ulw-plan and holds a task grant; the reviewer is refused: "plan-gated: available only after the user explicitly requests the ulw-plan workflow" | PASS | P4 |
| research pair | executor claim: 2 failures pre-existing | real bridge | `bun test test/contract/attachment-engine.contract.test.ts test/contract/agent-research.contract.test.ts` | 25 pass / 2 fail (`web on`, `web off`), `SyntaxError: Export named 'BatchStoreMissingError' not found` | identical names and error | CONFIRMED pre-existing | L3, L4 |

## adversarialCases

| Scenario | Criterion | Class | Expected | Verdict | Artifacts |
| --- | --- | --- | --- | --- | --- |
| T19-A refusals, V2 | QA-T19-A | another run's workspace (write tool and shell release) | refused, nothing written | PASS | L2, P2, O2 |
| T19-A peer, V5 | QA-T19-A | peer public-outputs fallback | request-private only | PASS | L2, O2 |
| T19-A refusals, V3 | QA-T19-A | arbitrary import | only the pinned SDK specifier | PASS | L2, O2 |
| T19-A refusals, V3 | QA-T19-A | arbitrary env | only the virtual SDK root | PASS | L2, O2 |
| T19-F/A link, V4 | QA-T19-A | symlink (workspace root, artifact area, plan file) | binding or write refused, no fallback | PASS | L2, O2 |
| T19-A grant, plan-gate row | QA-T19-A | skill choice as tool grant or approval | no grant, gate stays closed | PASS | L2, P4 |
| T19-F scripts | QA-T19-F | missing resource / changed digest / script failure | no fallback outside the package or workspace | PASS | L2 |
| T19-F/A binding | QA-T19-F | rotation / restart with changed manifest / unbound | refused, new run or closed run | PASS | L2 |
| V1 | C07, acceptance read-only | child escapes the parent's real authority | reviewer bounded by the parent's sandbox (no host network, no host credentials) | FAIL (F1) | P3, O3 |

## artifactRefs

| Id | Kind | Description | Path |
| --- | --- | --- | --- |
| L1 | log | executor contract on PRE: 0 pass / 7 fail with reasons | logs/exec-contract-pre.filtered.txt |
| L2 | log | executor contract on POST: 7 pass / 0 fail | logs/exec-contract-post.filtered.txt |
| L3 | log | research pair on PRE | logs/research-pair-pre.filtered.txt |
| L4 | log | research pair on POST | logs/research-pair-post.filtered.txt |
| P1 | log | probe on PRE (rows V1-V5) | logs/probe-pre.filtered.txt |
| P2 | log | probe on POST, run 2 (rows V1-V5) | logs/probe-post-2.filtered.txt |
| P3 | log | probe on POST, V1 and V6 | logs/probe-post-v6.filtered.txt |
| P4 | log | probe on POST, run 1 (V4 without the owner's ulw-plan request) | logs/probe-post-1.filtered.txt |
| O1 | json | probe rows PRE | out/v19-probe-pre.json |
| O2 | json | probe rows POST | out/v19-probe-post.json |
| O3 | json | probe rows POST V1/V6 | out/v19-probe-post-v6.json |
| S1 | source | my probe contract | probes/v19-probe.contract.test.ts.txt |
| S2 | json | engine skill packages: files, scripts, SDK env, tools, children | out/skills-actual.json |
| M1 | json | mutation run, fresh seed 322490024 | mutation-runs/ |
