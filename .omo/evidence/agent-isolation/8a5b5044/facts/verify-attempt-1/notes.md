# facts fix: independent verification, attempt 1 (gateway work 8a5b5044, wave 5)

Verifier: senpi-task st_01a24167, Claude Opus 5.5 (claude-opus-5-5). Verify only: no product or test file in the worktree was edited; nothing committed or pushed. Evidence is written only in this folder and in facts/verify-attempt-1.json.

Operator decision under test (2026-12-04, card "기억 정리 세션", answer "(나) 등록 에이전트에서는 끔"): OMO's memory facts background session does not run for managed registered-agent sessions; main and work sessions are unchanged; agents keep MEMORY.md and the memory tool.

## 0. Bytes and scope

- Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix, branch feat/agent-isolation-8a5b5044-w5-gfix, HEAD d5d3db10, change uncommitted. `git status`: 5 modified files (t11 patch, both candidate manifests, test/fixtures/agent-memory-identity.ts, test/unit/agent-isolation-t11.guards.ts) and 2 untracked paths (test/contract/agent-memory-facts.contract.test.ts, the facts/ evidence folder).
- sha256 of all 6 files equals doneclaim.json `sourceSha256` (6/6).
- Unchanged against d5d3db10 (`git diff --quiet d5d3db10 -- src host/omo-bridge CHANGELOG.md docs/patch-notes-next.md src/engine/compat.json`, and the deploy manifest host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json: 0 diff lines): confirmed (logs/manifest-rederive.log).
- My trees (scratch root ~/Developer/zigmini-gateway-wt/facts-verify1-root, removed at the end): `headf` = git clone at d5d3db10 (pristine); `ffirst` = headf + the new contract file and the new fixture helpers only (fail-first); `finalf` = headf + the 6 files (`diff -rq` against the worktree excluding node_modules/.git/.omo: empty); `probef` = finalf + my probe files. node_modules: APFS clone (`cp -c -R`) of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int/node_modules (bun.lock and package.json sha256 equal in worktree and int).
- Engines (own, outside $TMPDIR, built offline from the shared read-only stock 5.1.79 with the gfix verifier's scripts): contract engine 5.1.79-zgw.10 (key 5.1.79-3be88f96dda4a94a) as ZGW_CONTRACT_ENGINE_CACHE; E2 revision 3 (5.1.79-zgw.3, patches from `git archive 5a774c7f host/omo-check/patches`) as AGENT_TOOL_ENGINE_SOURCE. Digests (contract 9f0b1aeb..., e2r3 b900979d...) equal before and after every heavy command (each log's `engine-digest` lines). Shared engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine digest 253e8d12... at the start and at the end (logs/shared-engine-digest.log). No bug-449 "Cannot find module" occurred.

## 1. Manifests (re-derived independently)

probes/rederive.ts.txt: APFS clone of my E2 r3 engine, every listed file's originalSha256 checked, the manifest's candidate patches applied in order with the repo's own src/engine/apply-patch.ts, every listed file hashed (logs/manifest-rederive.log):

| Manifest | Patches / files | originalSha256 mismatches | derived vs final | changed vs pristine |
| --- | --- | --- | --- | --- |
| agent-isolation-candidate.manifest.json | 16 / 83 | 0 | 0 mismatches | only omo.js: fa6dd984... -> fe6d6068... (= derived) |
| agent-isolation-candidate-pre-t14.manifest.json | 10 / 62 | 0 | 0 mismatches | only omo.js: 65aa1ccd... -> df8e27ca... (= derived) |

Every other field of both manifests is identical to d5d3db10. Deploy manifest and compat.json untouched.

Engine byte diff (probes/engine-diff.ts.txt, logs/engine-diff.log): the pristine (d5d3db10) and final candidate clones differ in exactly 1 of 31685 files, omo.js, and only in one expression at offset 1220192: `t.agents[n.identity]?.facts?.enabled??t.facts.enabled` became `void 0===e.env?.[zgwIdentityKey]&&(<same>)`.

## 2. The gate and its scope (code, candidate clone)

- `factsEnabled` is a property of the object that `factsWiringFor(n)` (inside `lce(e, ...)`) passes to the facts queue wiring; `e` there is `lce`'s first argument. `lce` is called as `h=lce(e,...)` inside `Yue(e)`, and the memory component calls `S=Yue({sessions:o, loadConfig:t, cwd:l, env:r, ...})` with `r` from `register(a,s,r=zgwMemoryEnv(a,e.env??process.env))` (t11 patch). So `e.env` in the gate is the per-session env built from the Hub's trusted sessionContext. Runtime proof: the contract and the mutation guard both distinguish an agent and a main session in one engine process (the equality-flip mutant turns main off and agents on).
- The gate is read by every caller: `enqueueSettled` (`!e.factsEnabled()` returns before enqueue), `onSettled` (launch), `reconcilePending` (returns [] before listing the queue), `reconcileExtractor` and `launchExtractor`. Nothing else reads `factsEnabled`.
- `zgwMemoryEnv` returns the env unchanged only when `sessionContext.zgw_role !== "agent"`. For an agent role it returns `zgwClosed` (no memory component at all: empty agent id or untrusted root) or `{...env, OMO_MEMORY_HOME: root, ZGW_AGENT_MEMORY_IDENTITY: agent}`, where agent is a non-empty string. So every agent-role session with a memory component carries the key: fail closed, independent of `zgw_tool_authority` (agent-b in the contract has no policy and is off too).
- For a session env without the key the new expression is `true && (stock)`, which returns the stock value: main, work and unmanaged sessions are byte-for-byte the stock gate.

## 3. Fail-first and the new contract (same contract file)

| Run | Tree | Result | Log |
| --- | --- | --- | --- |
| fail-first | ffirst (d5d3db10 product bytes) | exit 1: agentFactsRequests 10, facts files under agents/agent-a-... and agents/agent-b-... (facts-queue, facts/runs), mainTurns 30, workTurns 30, shared facts paths 38 | logs/ff-facts-pristine.log |
| final `--rerun-each 3` | finalf | 3 pass / 0 fail; per run agentFactsRequests 0, agentFactsPaths [], sharedFactsPaths 32/24/24, facts requests 3/3/3 (main+work), mainTurns 21/18/21, workTurns 30/30/29, processesLeft 0 (x3) | logs/g-facts-x3.log |

Waits: the contract and fixture use exact signals (agent_end per turn, the facts request carrying the control's own marker) bounded by MEMORY_WAIT_MS; no sleep. The absence check is sound: the stock engine sends an agent's facts request during its own 30 turns (fail-first: 10), and both controls wait for a positive facts request after all agent turns, then one more agent turn each ends at its agent_end.

## 4. Attacks (real engine probes, probes/zz-fv1-probe.test.ts.txt and zz-fv1-probe2.test.ts.txt)

| Probe | Question | Result | Log |
| --- | --- | --- | --- |
| P1/P2 | main, work, unmanaged (no context) trigger turns, pristine vs final | pristine 14/30/30, final 30/22/30 (facts requests 5 and 3). My equality assertion failed: the turn of the first facts request is not deterministic (the contract itself shows main 21/18/21 on identical bytes). Not a signal; equivalence is proven by the byte diff in section 1 plus the positive controls (main and work reach a facts request in every run, unmanaged reached it in both P1 and P2) | logs/probe-fv1.log |
| P3 | a facts queue written by the pristine engine for a registered agent, then the same session file reopened on the final engine | pristine: first agent facts request after 19 turns, then 2 more turns; 17 queue entry files + claims/cursor at the handover. Final engine: 8 agent turns, main control to its own facts request (30 turns + wait), 1 more agent turn: agent facts requests 0, pending content sent 0, no queue entry, run or memory file changed. Only 2 lock files under runtime/locks changed (facts-queue.lock, finalize-facts-<run>.lock: queue-store locking and run housekeeping inside the agent's own root, no model request). My assertion "no facts path changed" was stricter than the property and flagged these 2 lock files; the property (no launch, no send) holds | logs/probe-fv1.log |
| P4 | census of every memory background persona request, task children of an agent, a summary-shaped worker session (quick category = the session model) | facts: 0 from either agent; 1 main; 2 from the summary-shaped worker. 6 in-process task children of the agent-role session ran (ACK): their marker is in no persona request and in no memory root. kibitzer: 2 requests carrying agent-b's conversation. reflection: 3 requests (no conversation marker inline). dream: none within 60 s after close_session. processesLeft 0 | logs/probe-fv1.log |
| P5 | attribution by memory root, quick category = openai/fixture-quick (a model no session uses) | facts: 2, both main (shared root); 0 agent. reflection: 1 for agent-a (managed, policy pushed, no grant) and 1 for agent-b, both on fixture-quick, tools bash+edit, naming the agent's own memory worktree. kibitzer: 1 for agent-b (fixture-quick, its conversation marker), 0 for managed agent-a although its memory seed succeeded. dream: none within 30 s. processesLeft 0 | logs/probe2-fv1-quick.log |
| P6 | control for P5: quick category = the agents' own model | kibitzer: 1 for managed agent-a (fixture-memory, its own marker) and 1 for agent-b; reflection: 1 each for agent-a, agent-b and main (shared root), fixture-memory, tools bash+edit; facts: main 1, agents 0; dream: none within 30 s; processesLeft 0. Paired with P5: managed agent-a's kibitzer is sent on its own model but not on a model outside it, while agent-b's (no policy) is sent on both, so the kibitzer is held to the managed agent's allowed models; reflection is not | logs/probe2-fv1-allowed.log |

Probe 2 attempt 1 (logs/probe2-fv1-attempt1.log) failed with `facts_request_timeout` because it added fixture-quick to models.json after the engine had started (the registry is read at start); fixed by a scratch fixture copy that registers it before start (probes/zz-fv1-memory-identity.ts.txt, only the provider model list differs).

Open paths reviewed (code unless marked):
- Reopen and restore: the Hub opens every agent conversation through one call (src/hub.ts:4334-4351), which always sets `zgw_role: "agent"`, `zgw_agent`, and the memory root when trusted; the bridge adds `zgw_role: "main"` only to a context without a role. Reopen on the final engine: P3 (confirmed). Rotation and restore from trash reopen through the same call.
- Collaboration peers: a registered peer runs in its own agent conversation opened by the same Hub call, so it carries its own key.
- Task children (todos 14/15): opened through the host client with `context: {role: child|dag_child|member, task_id, ..., zgw_child_authority}` and no `zgw_role`, so their memory component has no key. Stock skips their user activity (`Jk(n,e)` in the memory input listener returns early for worker roles; the memory run is one-shot), so nothing is enqueued. Confirmed for in-process children in P4 (6 children: no facts request, no memory file). Process-mode children and team members of a governed parent are refused by the t14 patch; for an ungoverned agent they carry the same worker role (code).
- Gateway work sessions (`zgw_role: work`) and the speech-summary worker (`kind: worker`, no context) are not agent sessions; unchanged by this fix (see finding O-SUM).

## 5. Open item: reflection, dream, kibitzer for a managed registered agent

Defaults (omo.js memory config schema): reflection on (trigger step_count 25 and on compaction, category quick, sandbox auto), dream on (idle 30 min, at most once per 24 h, launch at shutdown), recall/kibitzer on (category quick). No gateway file or patch changes any of them (grep of src/, host/, assets/ and all candidate patches).

| Persona | Runs for a managed agent? | How it runs | Provider / fence | Status |
| --- | --- | --- | --- | --- |
| reflection | yes: P5, 1 request for managed agent-a (no grant) and 1 for agent-b | a separate detached `-p` process (`--system-prompt reflection-persona.md --tools bash,edit --no-extensions --model <quick>`, env MEMORY_DIR = the agent's memory worktree, TRANSCRIPT_PATH = the conversation payload, SENPI_MEMORY_REFLECTION=1); fork mode uses `--fork <parent session file>` | model = the operator's quick category (fixture-quick in P5, not the agent's model); a separate process with no gateway context is outside the todo-9 fence and outside the lineage-child allowed-model check | launch, model and tools: confirmed (P5). Conversation content on the wire: estimated (the persona tells the model to read TRANSCRIPT_PATH with bash; the fixture model calls no tool). macOS sandbox profile `(allow default)(deny file-write*)` plus writes to the memory dirs, so reads and network are open: code, estimated at runtime |
| dream | not observed (no dream request within 60 s / 30 s after close_session, P4/P5) | same spawn path as reflection (kind dream; extra usage/policy files) | same as reflection | estimated: when its schedule fires it has reflection's exposure |
| kibitzer | yes for an agent session without a policy (P4, P5: agent-b's conversation on the quick model); managed agent-a: none in P5 (quick model outside its own) and 1 in P6 (quick category = its own model) | in-process task session, `parentSessionId` = the primary session id, tools grep/memory/nudge/read/session_entries | when the parent is a live governed session it inherits the parent's authority through todo 14 (`inheritAgentAuthority` from `spawnedBy.parentSessionId`), so the allowed-model check applies | runs for managed agents and sends the agent's conversation: confirmed (P6). Held to the managed agent's own model: confirmed by the P5/P6 pair (outside model: not sent; own model: sent). Mechanism (todo-14 inheritance, which also applies the todo-9 fence): code-read |

Severity: reflection (and dream when scheduled) for managed agents is **high (estimated)**: an ungoverned process with bash and edit, host-wide reads and network, driven by the agent's conversation (which may contain untrusted content), writing into the agent's memory that the agent reads back, on a model the agent is not allowed to use. The model/provider bypass itself is **medium (confirmed)**. Kibitzer: see the table.

Does the operator decision cover them? Not literally: the card named the facts session ("기억 정리 세션"), and the executor scoped it so. Reflection and dream are also automatic background memory maintenance, so the decision's intent ("turn off automatic background memory for agents") covers them naturally, but they are what keeps MEMORY.md current automatically, so turning them off is a different user-visible effect and needs an explicit operator confirmation. Options:
1. Extend (나) to reflection and dream (and kibitzer) for registered-agent sessions: the same identity-key gate at their launch points (one engine patch in the t11 candidate set). Result: no ungoverned background process or model for agents; agents keep MEMORY.md and the memory tool but lose automatic memory upkeep, consolidation and recall advice.
2. Govern them instead: run reflection/dream for an agent as governed children (the agent's allowed models, its executor's bash limits, the todo-9 fence). Result: agents keep automatic upkeep; a larger engine change (the `-p` process would need the gateway's authority channel), new tests.
3. Accept and document: keep the quick category acceptable for every agent and accept host-wide reads by the reflection bash. Result: no change; residual risk stays.
Recommendation: 1 for reflection and dream; kibitzer stays inside the todo-9/14 limits for managed agents and cannot write (advice only); include it in option 1 only if the operator reads (나) as all automatic background memory. Agent sessions without a pushed policy are not governed, so none of these limits applies to them. Owner: todo 11 (memory component) with todo 9/14; decide before the wave-5 dev merge, at the latest at todo 30's final gate.

## 6. Gates on the final bytes (finalf)

| Gate | Result | Log |
| --- | --- | --- |
| tsc (`./node_modules/.bin/tsc --noEmit -p .`, 7.0.2) | tsc_exit=0 | logs/g-tsc.log |
| new contract `--rerun-each 3` | 3 pass / 0 fail | logs/g-facts-x3.log |
| todo 11 memory contract (agent-memory-identity) | 3 pass / 0 fail | logs/g-memory-t11.log |
| todo 9 contracts (agent-tool-engine.contract.test.ts) | 22+9+11+8+6+5 = 61 pass / 0 fail, exit 0 | logs/g-todo9-engine.log |
| provider-process `--rerun-each 3` | 3 pass / 0 fail | logs/g-provider-x3.log |
| ownership `--rerun-each 3` | 48 pass / 0 fail | logs/g-ownership-x3.log |
| known-failure group (5 files) | 9 pass / 19 fail; the 19 names are identical to the pristine 474dcca5 list (gfix verify-attempt-1 g-known-pristine.fails.txt): 0 added, 0 missing | logs/g-known.log, logs/g-known.fails.txt |
| whole unit suite (`bun scripts/test-split.ts unit`) | main group 6395 pass / 2 fail; the 5 alone files exit 0. The 2: `T12 generate_image ...` and `bug 418 lab engine ...`, the same two recorded on pristine 474dcca5 (6394 / 2; +1 = the new guard). Run with only their two files: T12 passes on final and on pristine d5d3db10; bug 418 fails identically on both (`engine_hash_mismatch: .../rpc/session-router-close.js`), 15 pass / 1 fail each | logs/g-units.log, logs/c-two-fails-*.log |
| mutation t11, seed 149329189 | gateway 1/1, engine 10/10 (15 candidates, 0 excluded), 0 survivors; changed line 29 equality-flip killed by "t11 engine F" (`facts_request_timeout:GUARD_FACTS_MAIN`) | logs/m-t11-seed-1.log, mutation/ |
| mutation t11, seed 2425343738 | gateway 1/1, engine 10/10, 0 survivors; changed line 29 logical-flip killed by "t11 engine F" (deep-equal: agent facts present) and equality-flip killed (`facts_request_timeout:GUARD_FACTS_MAIN`) | logs/m-t11-seed-2.log, mutation/ |
| zigmini scan (`~/.bun/bin/zigmini scan <copy> --scope tracked`, temporary GIT_INDEX_FILE with every changed and untracked file and the whole facts/ folder incl. this folder and the json) | scan-1 (before the logs were copied): exit 0, didScan true, total 0, baseline revision 6 verified, 48 files staged, worktree index unchanged; scan-2 (final evidence incl. this folder and the json): see logs/scan-2.log and verify-attempt-1.json `gates.scan` | logs/scan-*.log |

Changed-line mutants: both (equality-flip, logical-flip) sampled by my two seeds, 3 of 3 runs killed by the new guard; 0 survivors. Mutation sentinel ratio: 2 new tests, 1 mutation guard (>= ceil(2 x 0.2) = 1).

## 7. Findings

- F-FIX (confirmed, not blocking): the fix does what the decision asks. Fail-first 10 agent facts requests -> 0 in 3/3 final runs, 0 in P3/P4/P5; main and work keep facts; the gate is fail-closed for every agent-role session and byte-identical to stock otherwise; the old queue is not launched after the upgrade; manifests re-derive; the guard kills both changed-line mutants.
- O-REFL (high estimated / medium confirmed, not blocking this fix, blocking for todo 30 unless decided): reflection (and dream by code) run for managed registered agents outside the todo-9 fence and allowed-model check, as a separate process with bash and edit. Operator decision needed (section 5).
- O-KIB: (low, confirmed, not blocking) the kibitzer runs for registered agents and sends the agent's conversation to the quick-category model; for a managed agent it is held to the agent's own model (P5/P6). Part of the operator question in section 5.
- O-SUM (low, estimated reachability, pre-existing, not this fix): the gateway's speech-summary worker (src/speech-summary.ts: `kind: worker`, no context) is an ordinary memory session of the operator. A summary prompt carrying an agent's reply text is journaled into the operator's shared memory root and fed to its facts and kibitzer runs (P4: 2 facts and 1 kibitzer request with the summary and agent markers; marker found in the shared root). Whether the web client sends agent-conversation replies to /api/tts/summary (web/app.js) was not traced. Owner: todo 11 follow-up.
- I-P2 (info): the trigger-turn equality probe is not a valid signal (nondeterministic turn of the first facts request); replaced by the byte-diff argument.
- I-LOCK (info): opening an agent whose root holds an old facts queue touches 2 lock files (housekeeping), no launch, no request.

## 8. Cleanup

- Every heavy command ran through ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts with a perl alarm in the foreground, under a clean `env -i` (probes/heavy.sh.txt, chainA-E). The tool host detached long foreground calls; I waited on each log's exact `HEAVY_DONE` line with bounded loops and ended no turn while one ran.
- Disk free stayed above 54 GiB in every pre/post check; fseventsd RSS at most about 14 MB, post-run CPU waits 0 s (logs).
- Every contract and probe reports processesLeft 0. Own engines and trees only; shared engine read-only (digest 253e8d12... start and end).
- ~/.zigmini written only by the slot launcher (heavy-slots) and the scan; ~/.zigmini/data never opened; production only through the scan's read-only revision check. No real network or tailscale; all model endpoints were local 127.0.0.1 fixtures. ~/.Trash and /usr/bin/trash not used.
- Git: no commit, no stage in the worktree's index (the scan stages in a separate copy with a temporary GIT_INDEX_FILE; worktree index hash before/after in the scan log); hooks not touched.
- The scratch root ~/Developer/zigmini-gateway-wt/facts-verify1-root is removed after the last scan (absolute-path check), see verify-attempt-1.json `cleanup`.
