# gfix2 F: gates on the final bytes (gateway work 8a5b5044, wave 5)

Final bytes: the 3 changed files in doneclaim.json (`sourceSha256`, also logs/final-bytes.sha), worktree HEAD 7e677267, uncommitted. Every gate ran once on these bytes through the dev heavy slot, in the foreground, under `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE`, with own engines outside $TMPDIR (~/Developer/zigmini-gateway-wt/.gfix2-root/engines: E2 r3 5.1.79-zgw.3 as AGENT_TOOL_ENGINE_SOURCE, contract 5.1.79-zgw.10 as ZGW_CONTRACT_ENGINE_CACHE). No bug-449 message occurred.

| Gate | Result | Log |
| --- | --- | --- |
| tsc 7.0.2 `--noEmit -p .` | exit 0 | logs/g-tsc.log |
| whole unit suite `bun scripts/test-split.ts unit` | shared 387 files: 6397 pass / 2 fail; the 5 timing files alone: all exit 0. The 2 failures are `T12 generate_image sends references ...` and `bug 418 lab engine: the lab runs the patched code ...`, the same 2 the todo-26 verifier recorded as pre-existing (T12 8/0 alone; bug 418 the same on pristine). See "Pre-existing" below | logs/g-units.log |
| t01 and t11 guard and contract files: agent-tool-catalog (t01 GUARDS), agent-isolation-t01-gate, agent-isolation-t11 (ENGINE_GUARDS on the real engine + manifest hashes), agent-memory-identity contract | 55 pass / 0 fail | logs/g-t01-t11.log |
| facts and background contracts (agent-memory-facts, agent-memory-background) | 2 pass / 0 fail | logs/g-facts-background.log |
| ownership x3 (agent-thread-ownership, `--rerun-each 3`) | 48 pass / 0 fail | logs/g-ownership-x3.log |
| known-failure group (agent-api, agent-collaboration-gaps-restart, agent-maintenance, agent-session-resume, attachment-flow contracts) | 9 pass / 19 fail; the 19 failing names equal the pristine 474dcca5 list exactly (logs/g-known.fails.txt vs logs/known-expected.txt, taken from gfix/verify-attempt-1 g-known-pristine.fails.txt and reflect g-known.fails.txt, which are identical) | logs/g-known.log, logs/known-expected.txt |
| mutation t11 exhaustive (seed 1111, count 99) | gateway 1/1, engine 16/16, control 16165 ms, file 237 s inside the 300 s limit, exit 0 | logs/m-t11-after-all.log |
| mutation t01 exhaustive (seed 3333, slices 1..10) | 163/163 killed, 0 survivors, all 10 files pass; the 4 relocation mutants are killed by `T01 relocation: ...` | logs/m-t01-after-all.log |
| mutation fresh seeds | t11: gateway 336268098 1/1 + engine 2116652538 10/10 (control 15948 ms); gateway 256549534 1/1 + engine 1330334697 10/10 (control 18282 ms). t01: 1931921401 20/20, 14834453 20/20 | logs/m-fresh.log |
| `~/.bun/bin/zigmini scan <worktree> --scope tracked` with a temporary GIT_INDEX_FILE (copy of the worktree index plus the 3 changed files and the whole gfix2/ folder, force-added) | scan-1: exit 0, didScan true, total 0, baseline revision 6 verified, 112 staged (3 product, 109 evidence), worktree index unchanged; scan-2 after the last evidence edits: see logs/scan.log | logs/scan.log |

Disk (`df -k ~`) stayed at 72-75 GiB free; fseventsd RSS stayed under 25 MB and its CPU fell below 50% within 0-6 s after each heavy command (pre/post lines in each log).

## Control time on the final bytes, every observation

15392, 15438, 15206, 15364, 14978 (paired with pristine, mutation.md), 16165 (exhaustive), 15948, 18282 (fresh seeds) ms. Maximum 18282 ms = 76% of the 24000 ms ceiling; the five paired runs 64% at most. Pristine in the same slot conditions: 21726-25826 ms, and 2 of the pristine runs in this session stopped at mutation_control_slow (24735, 25826 ms).

## Pre-existing (not caused by this change)

- `bug 418 lab engine: the lab runs the patched code from a check-omo layout and writes nothing into its candidate` (test/unit/engine-compaction-original-lab.test.ts): fails the same way on final and on pristine 7e677267 when run alone (both trees: that file plus agent-isolation-t12.test.ts give 15 pass / 1 fail, the one failure being this test; logs/g-preexisting.log). It does not touch the 3 changed files.
- `T12 generate_image sends references ...` (test/unit/agent-isolation-t12.test.ts): fails only inside the shared 387-file run; alone it passes on final and on pristine (logs/g-preexisting.log). Not caused by this change; recorded as pre-existing by the todo-26 verifier as well.
- The 19 known-group failures (above): identical to pristine.
