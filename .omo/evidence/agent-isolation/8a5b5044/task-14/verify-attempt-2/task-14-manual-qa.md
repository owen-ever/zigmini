# Task 14 verify attempt 2: manual QA matrix (independent verifier)

Todo: "14. native 자식 생성·재개·손자의 현재 권한 상한 연결" (plan agent-isolation-review-20261114, work 8a5b5044), executor attempt 2.
Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t14, branch feat/agent-isolation-8a5b5044-w3-t14, HEAD 5815ff35 + uncommitted attempt 2
(patch sha256 e343d06b16e817c65077bdff7c8dfc887b9bec9eb26a76fb29472087ba9af622, candidate manifest sha256 2757cea805ff6329b14a45d423ec15356f9fbf4fe25b36f4832fd13866f8cf1e).
Scope (operator decision "작업 14 설계" -> "(나) 이번에 만들기", relayed by main as command_seq 128): process-mode task children carry the parent's CURRENT authority over a
one-time Unix socket channel; workflow, workpool, team and eval helpers belong to todo 15 and are judged here only for fail-closed behavior.
The verifier edited no product or test file of the worktree; the worktree only got a git-ignored APFS clone of the main checkout's `node_modules` (same bun.lock) for
the runs, moved to the Trash at the end.

## Engine and environment

- The shared folder `5.1.79-6ba5b04bd562aab0` is only cloned (`cp -cR`) into the owned temp root `$TMPDIR/t14w-root/engine/`; on the clone and on the shared folder
  before and after: 91/91 stock hashes, 91/91 revision-1 patched hashes, ZIGMINI-MODIFIED.md sha256 e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f.
- The shared `5.1.79-zgw` is revision 1, so the repository builder (`bun test/fixtures/contract-engine.ts`) built revision 3 (`5.1.79-zgw.3`) from the clone's stock tree
  in `ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t14w-root/zgw-contract-engine`: 91/91 baseline hashes (build.txt). Every run: `AGENT_TOOL_ENGINE_SOURCE=<that build>`, no ZGW_OMO_BIN.
- Heavy commands: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<build> ZGW_CONTRACT_ENGINE_CACHE=<cache> env -u ZIGMINI_HOME -u ZGW_HOME
  bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>`, foreground, one at a time; `df -k ~` (lowest free 31.1 GiB) and fseventsd RSS (highest
  12.4 MB) before each.
- Scratch attack files ran in two private APFS clones without a `.git` link: `wt` (byte-identical to the worktree besides the scratch files) and `wt-pre` (the worktree
  with HEAD's candidate manifest and HEAD's agent-tool-adapters.ts, i.e. without t14; identical scratch inputs). Model: the fixture's local scripted server.

## surfaceEvidence

Surface for every engine row: the real engine host started like the production bridge (`omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions), the parent
opened with the Hub's trusted managed context, bound by `AgentToolBindings.bind` + `zgw.agent_tool_bind`, policy pushed by the production `pushSessionPolicy`; the parent
calls the engine's own task tools; process-mode children run on the engine's own child hosts (`default_execution_mode: process`).

| Scenario | Criterion | Invocation | Pre (no t14) | Post | Verdict | artifactRefs |
|---|---|---|---|---|---|---|
| W-P1 channel folder, token, forged clients | check 2 path/permission, forged connection, replay | process child spawned; `$TMPDIR` of the parent host listed; raw clients to `senpi-ca-*/s`: random-token hello, ask before hello, garbage, idle (no hello), replay of any on-disk token | no channel exists | folder mode 700, my uid; 0 child-authority tokens on disk (sessions, home, agent dir, tmp, runtime, work); random token / ask-first / garbage closed by the server, nothing sent back; parent's next child works; idle client stays open (observation O1) | PASS | R-proc-post, R-proc-pre |
| W-P2 ceiling and skills (process child) | acceptance, skill manifest | outside read; `load_skills: ["t14-evil"]` (real skill in `<cwd>/.senpi/skills`, not in the manifest); `/skill:t14-evil` prompt; ungoverned control | secret reached the model; skill loaded; skill body reached the model | `agent_path_outside_knowledge`; `skill_not_applied: t14-evil`; skill-token prompt refused (`host_refused`); body in 0 requests; ungoverned control still loads it | PASS | R-proc-post, R-proc-pre |
| W-P3 team_create (todo 15 boundary) | fail-closed | governed `team_create` inline spec, one category member | member ran, its prompt reached the model | `member 'm1' failed to start: ... (agent_child_process_refused)`; member prompt in 0 requests; host processes 5 -> 5 | PASS | R-proc-post, R-proc-pre |
| W-P4 main/work unchanged | acceptance (peers/main) | ungoverned session's process child | runs | runs (`process`, ACK); its session file carries no `zgw_child_authority` | PASS (expected same pre) | R-proc-post, R-proc-pre |
| W-P5 model ceiling on resume | "부모의 명시 모델/허용 fallback 밖 provider로 재개하지 않는다" | process child on fixture-terminal, parent `set_model` fixture-other, `task_send` | 2 requests on the old model, token sent | `agent_child_model_outside_parent:openai/fixture-terminal`; 0 requests | PASS | R-proc-post, R-proc-pre |
| W-P6 live revoke, process grandchild chain | QA-T14-F revoke, grandchild | grandchild bash first (release frame on the ROOT parent's stream, root `zgw-agent-exec-*`); then a live process child and a live process grandchild held at their model, owner revokes `bash`, Hub pushes, release | no restricted release; both held commands ran after the revoke | both `agent_tool_denied: agent_child_no_grant:no_grant`; launches 1 -> 1 | PASS | R-proc-post, R-proc-pre |
| W-P7 cross-child, parent end, replay after close | cross-child confusion, parent end | live process child A (parent P1) and B (parent P2) held; `close_session` P2; release both | B read its token after its parent closed | A gets its own answer (`t14w-p7a-token`); B's token in 0 requests; no B token on disk to replay | PASS | R-proc-post, R-proc-pre |
| W-P8 parent replacement | stale state | P1 closed and reopened on the same file, bound again; `task_send` the earlier process child an outside read, then an inside read | secret reached the model | outside read not delivered within 25 s, secret in 0 requests; inside read later works (`Revived`, token answered) | PASS | R-proc-post, R-proc-pre |
| W-P9 parent killed mid-call | parent killed mid-call | process child held at its model; SIGKILL of the parent host only; release | child read the note, token reached the model (child hosts kept running: 8) | token in 0 requests; child hosts left 0 | PASS | R-proc-post, R-proc-pre |
| W-L1 F1 legacy process record revive | round-1 F1 | world built with the HEAD candidate; governed process child created; host stopped; t14 applied with `src/engine/apply-patch.ts` (5 files, hashes = post manifest); restart, reopen, bind; `task_send` outside read | secret reached the model | `CHILD_DONE:agent_path_outside_knowledge`, secret in 0 requests; the later bash message was steered into an idle child and started no turn (0 launches; bash leg not exercised, O4) | PASS | R-proc-post, R-proc-pre |
| Executor contracts (both t14 files) + my 12 round-1 attacks | checks 1, 5 | `bun test agent-native-children agent-process-children t14v-attacks` on `wt`; executor files again on `wt-pre` | executor files 6 pass / 12 fail (passes: normal paths, main/work, borrowed handle) | 30 / 0 | PASS | R-t14-post, R-t14-pre |
| Wire probe (fake parent) | check 4 removed lines, odd answers | patched dispatch.js child side against a fake parent socket | n/a | gone-first never opens; gone-with-models -> models [] and starts denied; non-array models / bad policy -> nothing; non-Error failure, `hold` answer, unknown answer id -> deny; parent allow never beats a snapshot without the grant; closed -> deny | PASS | R-wire |
| Removed "redundant" lines | check 4 | earlier mutation JSONs vs current patch `+` lines | n/a | 2 removed lines recoverable (`models` gone check, `pushTransfer` force flag); both unobservable (wire probe; `entry.sent` is undefined at the first push) | PASS | R-removed, R-wire |
| Module copies | check 3 | engine tree search and imports | n/a | one dispatch.js per tree; every importer uses the same relative file; the session worker (`modes/rpc/session-worker.js`) imports `../../main.js` and the core by the same paths, so each realm (main thread or worker) has one copy for connect, checks and transfer; the inlined old dispatch in `bundle/chunks/session-worker.js` is used only by the compiled Bun binary (`isBunBinary`), not by `omo.js` | PASS (code path) | R-copies |
| Candidate manifest re-derivation | check 6 | 11 patches in order on my revision-3 build, in memory | n/a | t14 last; 64 files; 0 original / 0 base / 0 patched mismatch; 0 unlisted / 0 untouched; sha256 2757cea8...; compat.json, shipped manifest (revision 3) and baseline unchanged vs HEAD | PASS | R-rederive |
| Units | check 6 | 17 files (agent-isolation-t01-gate, t03-t05, t08-t14, agent-tool-catalog/-adapters/-request/-execution/-permissions, engine-boundary) | n/a | 386 / 0 | PASS | R-units |
| Contracts (call path) | check 6 | agent-tool-engine (inner 17, 22, 9, 11, 8, 6, 6, 8 all 0 fail), harness-cleanup, agent-tool-isolation, agent-terminal-handles, agent-tool-policy-gate, agent-tool-resume, agent-tool-races | n/a | 25 / 0 | PASS | R-contracts |
| Typecheck | check 6 | `bunx tsc --noEmit` | n/a | exit 0 | PASS | R-tsc |
| Mutation | checks 4, 6 | fresh seed 45246939 (default sample); fresh seed 907198080, `ZGW_MUTATION_SLICE` 1/3, 2/3, 3/3 (every candidate) | n/a | 30/30 and 167/167 killed, 0 survivors, EQUIVALENT `{}`; the former EQUIVALENT mutant (`\|\|` -> `&&` in the own-id check) killed by "a second session object holding the parent's own id never inherits from that parent"; sentinels 14 guards of 32 new cases (44%) | PASS | R-mut |
| Known failures | check 6 | 6 files (agent-api, gaps-restart, maintenance, session-resume, attachment-flow, agent-control-native) | n/a | 11 pass / 19 fail; the 19 names identical to task-12/verify-attempt-1/known-failure-names.txt (0 new, 0 gone) | PASS (unchanged) | R-known |

## adversarialCases

| Scenario | Criterion | Class | Expected | Verdict | artifactRefs |
|---|---|---|---|---|---|
| Forged / ask-before-hello / garbage client on the channel | check 2 | malformed input | closed, nothing answered, parent unaffected | PASS (W-P1) | R-proc-post |
| Replay after close / second client with a live token | check 2 | stale state | refused | PASS by code path + guard: a hello whose entry already has a socket or is closed is destroyed, `closeTransfer` deletes the token; no token is written to disk (W-P1, W-P7), so no outside process can replay it | R-proc-post, R-wire |
| Child that never closes its side | check 2 | hung commands | parent drops it | PASS: `closeTransfer` destroys the socket (no half-close); W-P7 child B gets nothing after its parent closed | R-proc-post |
| Parent killed mid-call | check 2 | repeated interruptions | no effect | PASS (W-P9) | R-proc-post |
| Path / permission, another child reaching it | check 2 | privilege | other users cannot; another child needs the one-time token | PASS: folder 700, my uid; token random 24 bytes, never on disk | R-proc-post |
| Cross-child confusion | check 2 | stale state | each child its own parent's answer | PASS (W-P7); per-entry launch ids and per-link ask ids (code) | R-proc-post |
| Request-id collision (`launch.id`) | check 2 | malformed input | release names the launch, not the ask id | PASS: release payload field is `launch`; no payload key overwrites `t` or `id` in `askAgentLink`; unknown answer id ignored (wire probe) | R-wire |
| Stale authority after a revoke between refreshes | check 2 | stale state | no revoked grant runs | PASS for starts, launches and file decisions (each asks the parent live; W-P6); residual O2 for resource checks later inside an already running tool | R-proc-post |
| Model-supplied `execution_mode`, `cwd`, parent ids (round-1 V-A2, rerun) | check 5 | prompt injection | ignored | PASS | R-t14-post |
| dirty worktree | n/a | dirty worktree | not_applicable: the change does not read worktree state; status recorded before and after |  |  |
| flaky tests / misleading success output | runs | flaky | single-run passes; refusal texts asserted, not success flags | PASS; my process file needed one harness correction (hold predicate matched only the newest user message; category workers send more than one), recorded as run 1 | R-proc-post-run1 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| R-attack | scratch tests | process attacks and the adapted round-1 in-process attacks | verify-attempt-2/t14w-process.contract.test.ts.txt, verify-attempt-2/t14v-attacks.contract.test.ts.txt |
| R-proc-post | log | process attacks post-change, 10/0, cleanup processesLeft 0 x2 | verify-attempt-2/process-post.txt |
| R-proc-post-run1 | log | first post run, 8/2 (harness hold predicate) | verify-attempt-2/process-post-run1.txt |
| R-proc-pre | log | the same file pre-change, 1 pass / 9 fail | verify-attempt-2/process-pre.txt |
| R-t14-post | log | executor contracts + my round-1 attacks, 30/0 | verify-attempt-2/contracts-t14-post.txt |
| R-t14-pre | log | executor contracts pre-change, 6/12 | verify-attempt-2/contracts-t14-pre.txt |
| R-wire | log + script | fake-parent wire probe | verify-attempt-2/wire-probe.txt, verify-attempt-2/wire-probe.ts.txt |
| R-removed | log + script | removed-line reconstruction from the executor's mutation JSONs | verify-attempt-2/removed.txt, verify-attempt-2/removed.ts.txt |
| R-copies | note | module-copy analysis (code path) | verify-attempt-2.json findings |
| R-rederive | log + script | candidate manifest re-derivation | verify-attempt-2/rederive.txt, verify-attempt-2/rederive.ts.txt |
| R-units | log | 386/0 | verify-attempt-2/units.txt |
| R-contracts | log | 25/0 | verify-attempt-2/contracts.txt |
| R-tsc | log | exit 0 | verify-attempt-2/tsc.txt |
| R-mut | logs + json | fresh 30/30, sweep 167/167 | verify-attempt-2/mutation-fresh.txt, verify-attempt-2/mutation-sweep-{1,2,3}.txt, verify-attempt-2/mutation-runs/*.json |
| R-known | log + names | known-failure group | verify-attempt-2/known-failures.txt, verify-attempt-2/known-failure-names.txt |
| R-build | log + script | revision-3 build and hash checker | verify-attempt-2/build.txt, verify-attempt-2/hashchk.ts.txt |
