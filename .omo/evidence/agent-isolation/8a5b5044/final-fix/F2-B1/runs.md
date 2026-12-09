# F2-B1 run records

Branch `feat/agent-isolation-8a5b5044-ffix-adapters`, HEAD before the commit `a9efac3454594b58904bc023f0939d3ceb778b25`. The runs used the
working tree of the commit that adds this file (its tree hash is in the commit). Every run went through
`perl -e 'alarm shift; exec @ARGV' <s> env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts run <test|mutation> --clean-env -- env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE AGENT_TOOL_ENGINE_SOURCE=<scratch>/engine-src sh <scratch script>`,
started in the background and waited for in the foreground. `engine-src` is an APFS clone of the revision-14 isolation base build
(`5.1.79-zgw.14`, the base `test/fixtures/agent-isolation-baseline.manifest.json` names); every engine guard and `buildEngineClone`
checks its hashes against that manifest before use. `node_modules` was a symlink to the main checkout's (git-ignored, removed before the
scan). Logs (home path written as `~`, slot-wait lines dropped): `logs/`.

| Run | Slot | Command | Exit | Log |
| --- | --- | --- | --- | --- |
| 1 | test | `node_modules/.bin/tsc --noEmit -p .` | 1 (one type in a new t01 helper; fixed) | `logs/tsc.log` |
| 1 | test | `bun test` t08, t10, t13, t14, t16, agent-tool-catalog, agent-tool-permissions, gateway-hosts, agent-control, t22, t01-gate unit files | 0 (246 pass, 0 fail) | `logs/unit.log` |
| 2 | mutation | `bun <scratch>/targeted.ts` (16 chosen mutants, one guard each) | 0 (10 killed, 2 survived, 4 had no candidate; see below) | `logs/targeted.log`, `targeted-mutants.json` |
| 2 | mutation | `bun test test/mutation/<spec>.test.ts` for t01, t08, t10, t13, t14, t16, t22, gateway-hosts, agent-tool-catalog | 0 each (all killed) | `logs/mut-*.log`, `mutation/` |
| 3 | test | tsc; `bun test test/unit/agent-isolation-t08.test.ts` (after the credentialPath bound cases) | 0; 0 (20 pass) | `logs/tsc2.log`, `logs/unit2.log` |
| 4 | mutation | targeted pass 2 (6 picks); `bun test test/mutation/agent-isolation-t08.test.ts` | 0 (5 killed, 1 survived); 0 | `logs/targeted2.log`, `targeted-mutants-2.json`, `logs/mut2-agent-isolation-t08.log` |
| 5 | test | tsc; `bun test test/unit/agent-isolation-t13.test.ts` (after the monitor registry in the kill_bash guard) | 0; 0 (8 pass) | `logs/tsc3.log`, `logs/unit3.log` |
| 6 | mutation | targeted pass 3 (2 kill_bash picks); `bun test test/mutation/agent-isolation-t13.test.ts` | 0 (2 killed); 0 | `logs/targeted3.log`, `targeted-mutants-3.json`, `logs/mut3-agent-isolation-t13.log` |

Disk and fseventsd: before 77.6 GiB free, 10.8 MB; after 76.2 GiB free, 12.2 MB.

## Targeted survivors and what changed (no weakening)

- Pass 1, `credentialPath` `round < 3` -> `round <= 3` survived the gateway-targets guard: no case pinned the three-round bound. Added a
  login path encoded three times (protected) and four times (not a credential path); pass 2 killed it.
- Pass 1, the t08 pick `webfetch:` matched a `NETWORK_RESOURCES` line (call arguments to a resource), not `UNNAMED_COVERS`; the retargeted
  guard calls the authority with the resource directly, so that line is outside its path. Pass 2 re-picked on `UNNAMED_COVERS` (web_search)
  and `resourceDecision` (named vs unnamed): both killed.
- Pass 2, `killOwned` `stopFile(id) || stopRpc(id)` -> `&&` survived: the guard's fake terminal had no monitor registry. The guard now has
  one with a file watch that only the registry stops; pass 3 killed it. The manager's `stop` and the registry's `stopFile` lists are both
  asserted.
- No candidate (pass 1): `this.tailscaleFailure = null` and `front.delete(name)` (no operator of the fixture applies),
  `.filter((id) => ownsTerminalHandle(ctx, id))`, `args.thread` (text not in the patch). Re-picked in pass 2 on lines of the same rules.

## Seeded runs (fresh random seeds; seed, sample, killed)

| Spec | Seed(s) | Killed | Evidence |
| --- | --- | --- | --- |
| agent-isolation-t01 | 2105930598 | 20/20 of 143 candidates | `mutation/...-agent-isolation-t01-seed2105930598.json` |
| agent-isolation-t08 gateway / engine | 1605180051 / 732360091; rerun 166788391 / 1927398948 | 2/2, 10/10; rerun 2/2, 10/10 | `mutation/...-t08-*-seed*.json` |
| agent-isolation-t10 | 1070357786 | 24/24 | `mutation/seed-1070357786.json` |
| agent-isolation-t13 engine | 937592949; rerun 1955206269 | 14/14 of 35; rerun 14/14 | `mutation/...-t13-seed*.json` |
| agent-isolation-t14 engine | 810467701 | 24/24 of 158 | `mutation/...-t14-seed810467701.json` |
| agent-isolation-t16 catalog / hub / engine | 939874216 | 33/33 (5 + 8 + 20) | `mutation/...-t16-seed939874216.json` |
| agent-isolation-t22 | 1541838484 | 16/16 | `mutation/...-t22-seed1541838484.json` |
| gateway-hosts | 1965183460 | 20/20 of 76 | `mutation/...-gateway-hosts-seed1965183460.json` |
| agent-tool-catalog | 1188246953 | 20/20 of 60 | `mutation/...-agent-tool-catalog-seed1188246953.json` |

Survivors: none in any seeded run. EQUIVALENT lists: unchanged (t13 keeps its one existing entry, t10 its two, t22 its five).

## Mutation-watch share recount (production-targeted guards only)

Guards counted from the current tree (guards in the arrays the mutation suites run). Non-guard cases come from each todo's last record.

| Todo | Removed dead-copy sentinels | Production sentinels now | Other new cases (record) | Share | Required |
| --- | --- | --- | --- | --- | --- |
| 1 | 1 (the replaced adapters guard in the dead suite) | 17 t01 GUARDS (catalog, delivery) | 3 catalog tests + 2 t01-gate tests | 17/22 = 77% | ceil(22 x 0.2) = 5 |
| 8 | 9 adapter GUARDS | 2 GUARDS (gateway targets, policy push) + 17 ENGINE_GUARDS = 19 | 1 clone-hash + 5 contract (task-8 doneclaim) | 19/25 = 76% | 5 |
| 13 | 2 adapter GUARDS | 7 ENGINE_GUARDS (6 + kill_bash) | 8 contract + 1 manifest-hash (task-13 mutation.md) | 7/16 = 44% | 4 |
| 14 | 1 adapter GUARD | 13 ENGINE_GUARDS | 9 contract (task-14 mutation.md) | 13/22 = 59% | 5 |
| 16 | 3 adapter GUARDS | 1 catalog GUARD + 3 HUB_GUARDS + 14 ENGINE_GUARDS = 18 | 16 contract + 1 mutation test (task-16 verify-attempt-5) | 18/35 = 51% | 7 |
| 20 (N4, N2) | 0 | 13 gateway-hosts GUARDS (+1 F2-N4) | unchanged | not lowered | |

`~/.zigmini` check: no file was written there by these runs except heavy-slot bookkeeping (estimated: the 6 entries newer than the run
marker are the running production gateway's logs, WAL and compile cache; the runs had no `ZIGMINI_*`/`ZGW_*` variables).
