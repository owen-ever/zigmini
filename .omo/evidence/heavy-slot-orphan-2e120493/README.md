# Bug 520 evidence (work 2e120493)

Branch `fix/heavy-slot-orphan-2e120493`, base origin/dev `0c277c16`. Times are KST.

## Reproduction (real CLI, before and after)

- `repro-kill-release.ts`: runs `bun host/heavy-slot.ts run mutation -- sh -c 'echo started; exec sleep 60'` as its own process group, sends SIGTERM to the group and SIGKILL 0-3 ms later, lists the slot folder, then runs `reap()` once. Temp slot folders only.
- `repro-before.txt` (origin/dev `0c277c16`): 22 of 300 kills left a slot name without `pid`; 5 left `total-1[info.json]`. After one reap, `total-1[info.json]` stays alone, which is the state found at 10:03 on 2026-12-04.
- `repro-block-before.txt`: with `total-1[info.json]` left, a mutation run and a test run both still wait after 4 s.
- `repro-after.txt` (fix tree): 0 of 300 kills left a slot name without `pid`; after one reap 0 entries stay. Interrupted deletes leave only `.gone-<name>-<pid>` folders.
- `incident-trace.md`: timeline from the session records (mutation-run17 started 09:09:24, `kill_bash` 09:15:33, removed by hand 10:03:33).

## Guards

- `run-guards.ts <commit|WORKTREE>` runs the guards of this tree against `host/heavy-slot.ts` of a commit.
- `guards-before.txt`: against origin/dev `0c277c16`, 4 of the new guards fail (incident case included). Against the fix tree all 34 pass.

## Mutation (local, `bun run heavy mutation -- bun run test:mutation heavy-slot`)

| Run | Seed | Result |
|---|---|---|
| first sampled run | heavy-slot 173373791 / heavy-slots 1966698415 | 15/16 (survivor: `exclusive && ...` logical flip) / 8/8 |
| replay after the new guard | 173373791 / 173373791 | 16/16 / 8/8 |
| fresh | 1143950809 / 397087488 | 16/16 / 8/8 |
| exhaustive heavy-slot (`ZGW_MUTATION_COUNT=200`) | 1691982715 | 117/120 (3 guard gaps in unchanged wait-marker lines) |
| exhaustive after two more guards | 1726838867 | 120/120 |
| fresh, final | 1616408618 / 1336926864 | 16/16 / 8/8 |

Result files are in `mutation/`. No equivalent mutants are excluded; the four former race-only exclusions no longer match any line.

## test:all

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` on `1e8bdda1` (2026-12-04 10:40-11:22): tsc 0, unit shared=365 alone=5 failed=none, contract shared=112 alone=3 failed=none, TREE_CHECK clean, exit 0. Only the shared compile cache (`~/.zigmini/cache/node-compile-cache`) got new files under `~/.zigmini` during the run; running engine sessions write there too.

## GC survey

`gc-survey.md`: read-only survey of the housekeeping collectors and design candidates for leftover slot folders.
