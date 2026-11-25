# D1-1 corrupt kept registry (verifier finding D11-3)

Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t09`, branch `feat/agent-isolation-8a5b5044-w2e2-t09`, HEAD `e80fe5af` (uncommitted attempts 1-5 plus this fix). Host hold (main command_seq 108): this fix ran only light work. It ran plain `bun test` on the touched unit files. It ran no engine, no gateway process, no heavy slot, no mutation run, no tsc and no scan.

## Root cause (confirmed by code path and run)
`Hub.registry()` (src/hub.ts, before the fix) did `JSON.parse(stored) as RegisteredModel[]` with no guard and no shape check. The setting `omo.modelRegistry` can be unreadable or wrongly shaped (a corrupted or hand-edited store). In that case the parse throws (`JSON Parse error: ...`), or `agentModelLaneIn` throws on a non-array or a `null` entry. This happens before any engine read when nothing is open. Every registered-agent save with a model and every agent start then failed with that raw text. The save gave 400 `invalid_request`. The start gave a refusal with `JSON Parse error: Expected ']'` and 0 opens.

## Change per file
- `src/hub.ts`: new `keptModelRegistry(text)` and `isRegisteredModel(entry)` next to `MODEL_REGISTRY_SETTING`. If the stored value does not parse, is not an array, or has an entry that is not `{provider: string, id: string, api?: string}`, the whole value counts as none kept (`[]`). Then ids decide, as on a fresh install, and the engine still refuses the lane at its send (D-1). `registry()` now reads through `keptModelRegistry`. Nothing else changed. `agentModelLaneIn`, the D1-1 call sites, `readModelRegistry` and `recordModelRegistry` are the same. The rewrite was already in place: `recordModelRegistry` writes the setting whenever the live text differs from the stored text, so the next successful live read replaces a corrupt value. The new guard proves this.
- `test/unit/agent-model-lanes.guards.ts`: one new GUARDS entry, "T09 D1-1: an unreadable or wrongly shaped kept registry counts as none kept (ids decide, as on a fresh install) until the next live read rewrites it". Two new `MUTATION_REGIONS`: `function keptModelRegistry(text: string | null)` and `function isRegisteredModel(entry: unknown)`. The guard first runs a control: a well-shaped kept value, where one entry has no api, still refuses the stored relay-a agent before it opens. Then, for each of six bad values, it checks four things. The six values are: truncated JSON, an object instead of an array, a `null` entry, an id that is not a string, a missing provider, and an api that is not a string. Each bad value also lists relay-a with api `cursor-agent`, so only treating the whole value as none kept lets the relay open. The checks: (1) a plain-lane save with nothing open returns 201; (2) the stored relay-a agent starts by its ids and opens once; (3) a later relay-a agent is refused before it opens, after a live read through the open session; (4) that read rewrote the setting with relay-a's api.

## Fail-first
Marker created first in a temp folder (now in the Trash).
- Red, before the hub.ts change: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-model-lanes.test.ts -t "unreadable or wrongly shaped"` gave exit 1, 0 pass / 1 fail. The first case got actual `[400, "JSON Parse error: Expected ']'", 0]`, expected `[201, "ok", 1]` (logs/corrupt-cache-red.log).
- Green, after the change, same command: exit 0, 1 pass / 0 fail (logs/corrupt-cache-green.log).
- Lane unit files: `env -i ... bun test test/unit/agent-model-lanes.test.ts test/unit/model-control.test.ts` gave exit 0, 16 pass / 0 fail across 2 files (logs/corrupt-cache-suite.log).

## Mutation (not run: host hold)
New test cases: 1. It is a mutation sentinel, because the lanes suite runs every GUARDS entry against each lane mutant: 1/1 = 100%. A pure enumeration with no process spawn (`enumerateMutants(MUTATION_REGIONS)`, logs/corrupt-cache-mutants.log) shows the lane regions now give 81 mutants (67 before). Of these, 14 are new on src/hub.ts:597-603. The expected kill for each new mutant below is INFERRED from the code path. Nothing has been run yet.

| line / operator | killed by (inferred) |
|---|---|
| 597 `&&`->`\|\|` | object case: `.every` is not a function, raw error |
| 597 return deleted | every guard (registry undefined) |
| 601 `!==`->`===`, `===`->`!==` | control (well-shaped value becomes empty, relay opens) |
| 601 `\|\|`->`&&`, return deleted | `[entry, null]` case: destructuring null throws |
| 601 `false`->`true` | `[entry, null]` case: null entry reaches `agentModelLaneIn` and throws |
| 603 provider/id/api equality flips (4) | control |
| 603 `&&`->`\|\|` #0 | id-not-string case (relay refused instead of opening) |
| 603 `&&`->`\|\|` #1 | missing-provider case |
| 603 `\|\|`->`&&` in the api check | control |
| 603 return deleted | control |

EQUIVALENT: none added.

## Owed heavy steps (for the verifier after the host hold ends)
Run from the worktree root, each in its own heavy slot, in the foreground. `ENV` is `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8`.
1. Fresh-seed lane mutation: `$ENV bun run heavy mutation -- bun run test:mutation agent-isolation-t09`. Expect 0 survivors in both the engine and lanes suites. Record the seeds.
2. All 81 lane mutants (the 14 new ones included): `$ENV D11_WT="$WT" bun run heavy mutation -- bun test .omo/evidence/agent-isolation/8a5b5044/task-9/attempt-5/d1-1/scripts/all-lanes.test.ts`. Expect `ALL_LANE_MUTANTS {"total":81,"survivors":[]}`.
3. Typecheck: `$ENV bun run heavy test -- bunx tsc --noEmit`. Expect exit 0.
4. Temporary-index scan: `GIT_INDEX_FILE="$RUN_TMP/scan-index" git -C "$WT" read-tree HEAD`, then `GIT_INDEX_FILE="$RUN_TMP/scan-index" git -C "$WT" add -A`, then `GIT_INDEX_FILE="$RUN_TMP/scan-index" "$HOME/.bun/bin/zigmini" scan "$WT"`. Expect exit 0 and `SECURITY_SCAN_SUMMARY` with didScan true and total 0. The real index must stay unchanged.

## Cleanup receipt
- `find ~/.zigmini -newer <marker> -not -path '*/heavy-slots/*'`: 0.
- `.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl`: not rewritten (`git status` shows no change), so there was nothing to restore.
- Processes left: 0 (only foreground `bun test` and `bun` runs, all exited). Launchd test labels: 0. Temp folders left: 0 (my one temp folder went to the macOS Trash).
- Not changed: CHANGELOG.md, docs/patch-notes-next.md, the plan, the crosswalk. No commit.
