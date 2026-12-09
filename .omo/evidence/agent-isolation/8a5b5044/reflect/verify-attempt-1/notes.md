# reflection/dream gate: independent verification, attempt 1 (gateway work 8a5b5044, wave 5)

Verifier: senpi-task st_01a24474, Claude Opus 5.5 (claude-opus-5-5). This was verification only. No product or test file in the worktree was edited, and nothing was committed or pushed. Evidence is in this folder and in reflect/verify-attempt-1.json.

Decision under test (2026-12-05 card, question 1, answer "(가)"): until a separate-process memory worker exists, OMO's automatic background memory is off for registered-agent sessions. That covers facts (40e4af2f), reflection and dream. The kibitzer is unchanged. Main, work and unmanaged sessions stay stock. Agents keep MEMORY.md and the memory tool.

## 0. Bytes and scope

- Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix, branch feat/agent-isolation-8a5b5044-w5-gfix, HEAD 40e4af2f, uncommitted. `git status` shows 6 modified files (t11 patch, both candidate manifests, test/contract/agent-memory-facts.contract.test.ts, test/fixtures/agent-memory-identity.ts, test/unit/agent-isolation-t11.guards.ts) and 2 untracked paths (test/contract/agent-memory-background.contract.test.ts and the reflect/ evidence).
- The sha256 of all 7 files equals doneclaim.json `sourceSha256` (7/7, checked in this session).
- `git diff --stat 40e4af2f -- src host/omo-bridge host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json src/engine/compat.json CHANGELOG.md docs/patch-notes-next.md` is empty, and there are no untracked files under those paths. The deploy manifest, compat.json, CHANGELOG.md and docs/patch-notes-next.md are unchanged.
- My scratch root was ~/Developer/zigmini-gateway-wt/reflect-verify1-root (removed at the end). Trees:
  - `head40` = git clone at 40e4af2f.
  - `ffirst` = head40 plus only the new contract, the fixture and the guards (fail-first).
  - `finalr` = head40 plus the 7 files. `diff -rq` against the worktree, excluding node_modules/.git/.omo, is empty.
  - `probe-ff` and `probe-fin` = ffirst and finalr plus my probe files.
  - node_modules in each tree is an APFS clone of the int worktree's (bun.lock and package.json have the same sha256 as the worktree).
- Engines are my own, outside $TMPDIR, built offline from the shared read-only stock 5.1.79:
  - Contract engine 5.1.79-zgw.10 (key 5.1.79-3be88f96dda4a94a).
  - E2 revision 3 (5.1.79-zgw.3; patches from `git archive 5a774c7f host/omo-check/patches`), used as AGENT_TOOL_ENGINE_SOURCE.
  - The E2 r3 digest stayed 15f77223... before and after every heavy command.
  - The contract engine digest moves only through its `last-used` stamp and through OMO's own first-launch preparation of my copy (`.omo-engine-prepared` plus a rewritten rpc-mode.js, the same thing earlier verifiers recorded). A fresh rebuild differs from my used copy in exactly those two files.
  - The shared engine digest was 253e8d12... at the start and at the end (logs/shared-engine-digest.log).
  - No bug-449 message occurred.

## 1. Manifests (re-derived independently, logs/manifest-rederive.log)

For each manifest, probes/rederive.ts.txt did this: APFS-clone E2 r3, check every listed originalSha256, apply the manifest's candidate patches in order with the repo's own src/engine/apply-patch.ts, then hash every listed file.

| Manifest | Patches / files | originalSha256 mismatches | derived vs final | changed vs 40e4af2f |
| --- | --- | --- | --- | --- |
| agent-isolation-candidate.manifest.json | 16 / 83 | 0 | 0 | only omo.js: fe6d6068... -> eda9fe59... (= derived) |
| agent-isolation-candidate-pre-t14.manifest.json | 10 / 62 | 0 | 0 | only omo.js: df8e27ca... -> 4052aadd... (= derived) |

Every other field is identical to 40e4af2f. The deploy manifest is untouched (section 0).

Engine byte diff (logs/engine-diff.log): the 40e4af2f and final candidate clones differ in exactly 1 file, omo.js. Split on `;`, it differs in exactly 5 places: `zgwNoRuntime` (added declaration), `lce` header `let zgwBg=void 0===e.env?.[zgwIdentityKey],`, `m(t)` `(zgwBg?e.createRuntime??jee:zgwNoRuntime)`, `g(e)` `let t=zgwBg?s(e):void 0`, and `factsEnabled` `zgwBg&&(...)`, which was `void 0===e.env?.[zgwIdentityKey]&&(...)`. Without the key, `zgwBg` is true and every changed expression evaluates to the stock one: `??` binds tighter than `?:`, `true&&x` is `x`, the new declaration is unused, and the `let` has no side effect. The executor's "exactly 5 omo.js places" claim is confirmed.

## 2. Fail-first and final with the same contract (exact-signal waits, no sleeps)

| Run | Tree | Result | Log |
| --- | --- | --- | --- |
| contract QA-BACKGROUND | ffirst (40e4af2f product bytes) | exit 1. agentReflection 2, agentDream 2, 72 run paths under both agent roots. Agent `/dream` gives "dream run reflection-run-1 reserved"; agent `/reflect` gives "reflection request queued as reflection-run-2 ...". Controls present: control reflection 2, control dream 1, reflection model fixture-quick, managed kibitzer fixture-memory | logs/ff-bg.log |
| t11 unit guards | ffirst | 9 pass / 1 fail. The new guard fails with the stock replies plus agent `reflection/active.lock, pending.json, run-id.json` | logs/ff-bg.log |
| t11 unit guards | finalr | 10 pass / 0 fail | logs/fin-guards.log |
| contract `--rerun-each 3` | finalr | 3 pass / 0 fail. Each run: agentReflection 0, agentDream 0, agentRunPaths []. Agent `/dream` and `/reflect` are refused ("dreaming is not available without a bound memory session", "error: reflection reservation rejected"). Main dream reserved and sent; control reflection 2 (main and work); reflection model fixture-quick; managed kibitzer fixture-memory; processesLeft 0 x3 | logs/g-background-x3.log |

Waits: the contract and fixture subscribe before triggering (`personaRequests` wraps the payload recorder; `slash` subscribes to the notice or extension_error before `prompt`) and use bounded timeouts (MEMORY_WAIT_MS 60 s unchanged; the new contract's own LAUNCH_WAIT_MS 240 s). There is no sleep or polling.

The absence checks are sound. The stock engine produces the agent requests during the same flow (fail-first above). Every positive control comes after all agent turns, and one more agent turn follows the last control.

## 3. Probe: the automatic dream origins on both byte sets (probes/zz-rv1-*.test.ts.txt; scratch, not committed)

| Probe | Result | Log |
| --- | --- | --- |
| v1 `dream.idle_minutes 0`, `compile_warn_tokens 1` | Not a signal: `idle_minutes<=0` disables the idle timer (code), so the stock control also had no main dream within 240 s | logs/probe-dream-ff.log, logs/probe-dream-fin.log |
| v2 `dream.idle_minutes 1` | Not a signal: on stock, no idle dream for main or the agents within 240 s (only kibitzer requests). The idle origin does not fire in this fixture. Pressure needs a UI (`T6` returns without one), so it is not reachable here either. The final run was cancelled while it waited for a slot (own pids, logged) | logs/probe2-dream-ff.log, logs/probe2-dream-fin.log |
| v3 | Compaction step: "Nothing to compact (session too small)"; the final run was cancelled while waiting (own pids, logged) | logs/probe3-shut-ff.log, logs/probe3-shut-fin.log |
| v4: 3 turns + 6 long turns per managed agent, RPC compact, close_session of both agents (shutdown origin), then main's manual `/dream` as the positive control | **Stock (40e4af2f): agentDream 1 (managed agent-a, shutdown origin), 20 run paths under agent-a (dream-policy.json, dream-state.json, run ledger, child logs). Final: agentDream 0, agentReflection 0, agentRunPaths [].** Main's manual dream was reserved and sent in both. The compaction outcome was identical in both ("Compaction failed; previous context retained": the fixture model cannot produce a summary). The memory write after compaction returned `permission_pending` in both (my design: the managed agent has an empty policy). Those two assertions of mine failed in both runs and carry no signal; the comparable signals are equal | logs/probe4-shut-ff.log, logs/probe4-shut-fin.log |

So the shutdown origin is confirmed at runtime as a discriminating case (stock 1 -> final 0). Manual `/dream` and `/reflect` are confirmed by the contract. Idle and pressure are confirmed by code flow only, through the same `g(e)` (section 4). The fixture cannot fire them even on stock.

## 4. Attacks: start paths, identity key, stub runtime, stock equality

All of this was read in the bytes of my final candidate clone. logs/callgraph.log comes from probes/callgraph.ts.txt and uses character offsets of that omo.js.

### 4.1 Every reflection or dream `-p` launch goes through `m(t)`; every dream session through `g(e)`

- There is one supervisor spawn site (`r7(process.execPath,[e.supervisorPath??s9(),e.runDir],...)`, 949496, in `m7`). `m7` has one caller, `Z7`; `Z7` has one caller, class `eee` (the runner); `new eee(` appears once, inside `jee`; `jee` is referenced only at its definition and in `m(t)`'s `(zgwBg ? e.createRuntime ?? jee : zgwNoRuntime)`. An agent session therefore cannot reach a reflection or dream process.
- `.launch(` has 5 sites, all on a runtime from `m`: inside `jee`; the dream scheduler on the session from `g`; `g`'s wrapper; `triggerSessionFor` after `a.store.evaluate`; the reflection sink after `n.store.evaluate`. `_ee` (the queued/stranded relaunch) is called only inside `jee`. Every reconcile caller (onSettled, the stale-holder check `Iue`, the stale-lock reaper `settle`, the sink) takes the runtime from `runtimeFor = m`. `zgwNoRuntime.reconcile` is a no-op, so an old queue from before the change is never relaunched. The executor's probe shows it untouched as well.
- The dream scheduler `Une` exists once per component, created in `Yue`. The idle (agent_settled -> resolveSession -> dreamSessionFor -> g), shutdown (resolveSessionById -> g), pressure (resolveSessionById) and manual (resolveActiveSession -> g) origins each return `no_session`, or arm nothing, when `g` returns undefined. `.store.tryReserve` (the dream reservation) has a single site, on the session from `g`.
- Other bundles: omo-memory-commands.js, -palace.js and -memfs.js use memory-run-supervisor.mjs only as the git hook checker. commands.js only reaps or abandons stale reflection locks; it reports `pendingRunId` and launches nothing (its `settle` comes from omo.js = `m(...).reconcile`). omo-onboarding-scan.js loads only the facts persona. No other bundle spawns reflection or dream.
- The executor's claim "every launch through m, every dream origin through g" is confirmed.

### 4.2 Shared state across sessions

`Vue()` is instantiated once at module level, so its `o` sessions map is shared by the components of every session in one engine process. Each `register`, however, builds its own `Yue`: its own `lce`, `Une`, shutdown drain and user-activity tracker. Every launching resolver is gated by that component's own tracker (`s.has` / `r(e)`), which records only its own `pi`'s input. So main's component cannot resolve an agent session id through the shared map. This is code, confirmed in bytes. At runtime, main and work reflections and main's dream run in the same process as both agents, and agent runs stay 0 (3/3 and v4).

### 4.3 Can an agent session lack the identity key while having a memory component?

- src/hub.ts:4346-4351 is the only `open_session` with `zgw_role: "agent"`. New, reopened, rotated and restored conversations and collaboration peers (each peer is its own agent conversation) all go through it. bridge.ts:664-670 adds `zgw_role: "main"` only to a context that has `zgw_conv` and no role.
- `zgwMemoryEnv` handles the agent role in one of two ways. If the agent id is empty or the root is untrusted (Hub memoryRoot null), it returns `zgwClosed` and the session gets no memory component. Otherwise it returns an env with a non-empty agent id under `ZGW_AGENT_MEMORY_IDENTITY`. The flag is fixed per component at `register`, so it is fail closed for every agent-role session, managed or not.
- Task children, team members, workpool and workflow workers, and kibitzer sessions (todos 14/15) carry `role: child|dag_child|member|...` without `zgw_role`, so their component has no key. They cannot start reflection or dream: the activity tracker's input listener returns early for every worker role (`void 0!==Jk(n,e)`), every trigger and dream resolver needs that activity, and these sessions get no slash commands. This is code only, not changed here (finding R-CHILD).

### 4.4 What the stub keeps

`jee` returns `{identity, store, reservationPort, runner, launch, settled, reconcile}`. `reservationPort` and `runner` have no reader. The only runtime `store` calls are `evaluate` (trigger and sink; `null` is handled with `?.status`) and `tryReserve` (dream, only through `g`). For compaction, `session_compact` sets `pendingCompaction`; the next settle evaluates `compaction_accepted`, gets null and clears the flag; the kibitzer observer still runs. The compaction outcome was identical on stock and final (v4). The memory tool (`Bte`, with the memory-write lock) and MEMORY.md (memory block compile) are separate paths: final t11 guards (own-root write, own memory in the prompt, restart) 10/10 and the todo-11 memory contract 3/3. The kibitzer stays held to the managed agent's own model (contract: managed kibitzer model fixture-memory, 3/3).

### 4.5 Refusing `/reflect` and `/dream` typed in an agent conversation

A manual run is the same detached `-p` process (bash plus edit, the quick category's model, outside the agent's provider fence and allowed models), so allowing it would reopen exactly what the decision closes. Refusal is the consistent, fail-closed reading. The operator should still know: the decision's text says "automatic", and the replies are generic. "error: reflection reservation rejected" arrives as an extension error, and "dreaming is not available without a bound memory session" is misleading, because the session does have a memory component (finding I-MANUAL).

## 5. "Main writes a memory note first": the upstream first-commit race

Code flow (my final clone; stock 5.1.79 omo.js has the same bytes):
- `uq.init()` (class `uq`): if there is no `.git`, run `git init` and `symbolic-ref HEAD refs/heads/main`. Then check `head()`. If there is no head, write the seed files, stage them, check `hasPathChanges`, and run `commitStaged("chore: initialize local memory")`. There is no cross-process lock and no re-check of head before the commit.
- Callers:
  - `Z7` (reflection/dream launch): `existsSync(repo/.git) || init()`, unlocked.
  - The facts extractor (`class Hde`): `existsSync(.git) || init()`, unlocked.
  - `Bte` (memory tool / sync create): takes the `memory-write` lock and re-checks `.git` inside it.
- Two unlocked first-use callers on a fresh repo therefore race in two ways. (a) Both see no head and both stage the same seed; the second commit fails with "nothing to commit, working tree clean", so the reflection/dream launch fails and leaves `active.lock`. (b) The facts run sees the `.git` created by the other writer, skips init, and its `git log` fails with "your current branch 'main' does not have any commits yet", so the facts run stays pending.
- Pre-existing: the `uq.init` bytes hash d95eee4e... in both stock 5.1.79 and the final candidate. The `Z7`, facts and `Bte` init snippets occur once each in both files. No file in host/omo-check/patches (deploy or candidate, so pristine 474dcca5 too) contains `initialize local memory` or `seedFiles` (grep exit 1). The race is stock 5.1.79 and is present on pristine 474dcca5 and in production 5.1.79-zgw.
- Reproduction: logs/race-git-replay.log (probes/race-git.sh.txt) replays `uq.init`'s git command sequence for this interleaving and produces both exact messages. The executor's real-engine diagnostics (reflect/logs/diag-maindream-x5.log, diag-facts-x5.log) show both messages in 1 of 5 runs each, on the main and work (stock) identities.
- Production effect (estimated): it needs a memory repo with no seed commit and two unlocked first-time background starts within milliseconds, before any memory-tool write. An existing operator install already has a seeded repo, so there is no effect. On a new install, the first operator background run can fail once and leave a reservation or a pending facts queue until a later reconcile. Agents are no longer exposed after this change because they run no background memory (before it, every fresh agent repo was).
- Owner: OMO upstream. A gateway follow-up belongs in omo-check: take the memory-write lock in `Z7` and the facts extractor, or seed at component start. It is not this change.
- Is the test change legitimate? Yes. It puts the fixture into the production state (operator repo exists) on the stock main path. The assertions are not touched: the agent counts, the control markers (MAIN_MARK/WORK_MARK prompts, shared-root predicates) and the turn budgets are as before. No wait was lengthened: MEMORY_WAIT_MS is still 60 s, FACTS_TURNS still 30, and the facts contract's only change is the 4-line precondition. It does not hide an isolation defect, because the race is on the operator identity, which this gate leaves stock. It should still be tracked as an open item (finding O-OMO-INIT).

## 6. Gates on the final bytes (finalr)

| Gate | Result | Log |
| --- | --- | --- |
| tsc (`./node_modules/.bin/tsc --noEmit -p .`) | tsc_exit=0 | logs/g-tsc.log |
| new background contract `--rerun-each 3` | 3 pass / 0 fail | logs/g-background-x3.log |
| facts contract `--rerun-each 3` | 3 pass / 0 fail, processesLeft 0 x3 | logs/g-facts-x3.log |
| todo-11 memory contract | 3 pass / 0 fail | logs/g-memory-t11.log |
| todo-9 contracts (agent-tool-engine.contract.test.ts) | 22+9+11+8+6+5 = 61 pass / 0 fail | logs/g-todo9-engine.log |
| provider-process `--rerun-each 3` | 3 pass / 0 fail | logs/g-provider-x3.log |
| ownership `--rerun-each 3` | 48 pass / 0 fail | logs/g-ownership-x3.log |
| known-failure group (5 files) | 9 pass / 19 fail; the 19 names equal the pristine 474dcca5 list (gfix/verify-attempt-1/logs/g-known-pristine.fails.txt): 0 added, 0 missing | logs/g-known.log, logs/g-known.fails.txt |
| whole unit suite (`bun scripts/test-split.ts unit`) | shared 6396 pass / 2 fail. The 2 are the pre-existing `T12 generate_image ...` and `bug 418 lab engine ...` (`engine_hash_mismatch: .../rpc/session-router-close.js`), the same two as pristine and the executor. The 5 alone files exit 0 | logs/g-units.log |
| mutation t11, seed 3840319322 (fresh) | gateway 1/1, engine 10/10; changed lines 38 (`g` equality-flip, killed by the new guard) and 29 (facts logical-flip) killed; 0 survivors; control 23945 ms | logs/m-t11-seed-2.log, mutation/ |
| mutation t11, seed 3488015900 (fresh) | Runs 1 and 2 stopped at the runner's unmutated control: `mutation_control_slow` 24012 ms and 24116 ms against the 24000 ms ceiling (limit/10), no mutant judged, under 3 parallel heavy lanes. Run 3: control 22784 ms; gateway 1/1, engine 10/10; changed lines 29, 32 (`zgwBg` equality-flip) and 38 killed; 0 survivors | logs/m-t11-seed-1.log, m-t11-seed-1-rerun.log, m-t11-seed-1-rerun2.log, mutation/ |
| changed-line coverage (both seeds) | lines 29, 32, 38 sampled and killed (the `+let a=(zgwBg?` region has no candidate: no mutable token; a branch swap would give main a stub `store` without `tryReserve`, so main's `/dream` fails the guard's `ok`) | mutation/ |
| zigmini scan (`~/.bun/bin/zigmini scan <copy> --scope tracked`, temporary GIT_INDEX_FILE with the 7 product files and the whole reflect/ folder incl. this folder and the json) | scan-1: exit 0, didScan true, total 0, baseline revision 6 verified, 132 staged (125 evidence), worktree index unchanged; scan-2 on the final evidence: logs/scan-2.log | logs/scan-1.log, logs/scan-2.log |

The t11 engine mutation control is very close to its ceiling (finding M-CTRL). Every control on record: facts executor 21.9/23.3 s, facts verifier 21.4/21.7 s, reflect executor 22.4/23.7/23.7/23.5 s, mine 23.9/24.0/24.1/22.8 s, against a ceiling of 24.0 s. The new guard adds about 1 s to a suite that was already near the edge at 40e4af2f.

## 7. Findings

- F-GATE (confirmed, not blocking): the fix does what the decision asks for reflection and dream; facts behavior is unchanged. Fail-first gives agent reflection 2 and dream 2 with run state, and final gives 0/0/[] in 3/3 runs. Shutdown origin: stock 1 -> final 0. Code: every launch goes through `m` and every dream session through `g`, fail closed for every agent-role session. Main, work and unmanaged sessions are stock (the 5 expressions are byte-equivalent without the key; controls run). Manifests re-derive and the deploy manifest is untouched.
- M-CTRL (medium, confirmed, not blocking the behavior; fix or decide before the dev merge): the t11 engine mutation control now runs at 22.4-24.1 s against the runner's 24.0 s ceiling, so `bun run test:mutation` with a new seed can fail with `mutation_control_slow` and no survivor on a loaded Mac (2 of my 4 runs did). The limit must not be raised. Make the suite lighter instead, for example by sharing one engine across the t11 engine guards, splitting the suite, or fewer turns in the new guard. Owner: this change's t11 mutation spec (aggravates a pre-existing near-limit control).
- O-OMO-INIT (low estimated production effect, confirmed mechanism, pre-existing upstream, not this change): see section 5. The test precondition is legitimate. Track it as an open item (docs/open-issues.md or an omo-check bug).
- I-MANUAL (info/low UX): `/reflect` and `/dream` in agent conversations are refused, which is consistent with the decision's intent. The replies are generic, and the dream reply is misleading. The operator should be told that manual reflection and dream are off for agents too.
- R-CHILD (low, code-read, pre-existing, not changed): task, team, workpool and kibitzer sessions of an agent have a stock operator memory component, without the key. They cannot start reflection or dream because worker roles never record user activity. This is the todo-11/14 boundary.
- I-OLDQ (info): stale agent reflection locks or queues from before the change stay on disk untouched (no agent path cleans them up now). They are harmless.
- I-PROBE (info): the idle and pressure origins cannot be fired by this fixture even on stock, so they are confirmed by code flow only. Shutdown and manual are runtime-confirmed.

## 8. Cleanup

- Every heavy command ran through ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts with a perl alarm under a clean `env -i` (probes/heavy.sh.txt, chainA/B/C/C2/C3/P/P2/P3/P4). The tool host detached long foreground calls; I waited on each log's exact `HEAVY_DONE` line with bounded loops and ended no turn while any ran. Process-rule deviation: one quick `tsc --noEmit` of my probe tree ran outside a slot, as a type check only.
- Two queued probe runs (probe2-dream-fin, probe3-shut-fin) were cancelled while waiting for a test slot, by exact own pids (logged in each log).
- Disk free never went below 70 GiB (lowest free_kib 74014680). fseventsd RSS peaked at about 28 MB, and the longest post-run wait was 18 s. No stop condition was hit.
- Every contract and probe reports processesLeft 0. The mutation supervisor's `/private/tmp/zgw-mutant-run-*` warning left no directory behind (checked).
- ~/.zigmini was written only by the slot launcher and the scan. ~/.zigmini/data was never opened. Production was reached only through the scan's read-only revision check. There was no real network or tailscale; all model endpoints were local 127.0.0.1 fixtures.
- Git: no commit and nothing staged in the worktree's index (the scan stages in a separate copy with a temporary GIT_INDEX_FILE; the worktree index hash before and after is in the scan log). Hooks were not touched.
- The scratch root ~/Developer/zigmini-gateway-wt/reflect-verify1-root is removed after the last scan, after an absolute-path check.
