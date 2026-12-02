# Bug 455 evidence: `zigmini scan` (scope all) on a large repository

Work 0a77dc7e, 2026-12-03 KST. Before = origin/dev `704d2c92`. After = branch `fix/scan-all-memory-455`.
All runs used the heavy command slot (`bun run heavy test -- ...`), a clean environment, an isolated home and a closed gateway port.
Memory is `/usr/bin/time -l` on macOS: "peak memory footprint" (what macOS charges the process) and "maximum resident set size".

## Test repository

`gen.ts <dir> 48 6`: 6 commits, 629 MB of Git objects. Every commit replaces a 48 MiB random binary, a 48 MiB zip
(two 24 MiB entries and a text entry) and a 16 MiB text file. Synthetic findings sit in the text, in a zip entry, as UTF-16 in
the binary, across 1, 4 and 16 MiB offsets, and in one old version only. `gen.ts <dir> 48 12` makes the same with 12 commits
(1.2 GB). The baseline file holds the two synthetic list terms; the repository hash file holds one synthetic hash.

## Results

| Run | Before | After |
| --- | --- | --- |
| `zigmini scan <repo>` (6 commits), limit 30 min and RSS 6 GiB | stopped at the RSS limit after 70 s (exit 143), footprint 5,215 MiB, RSS 6,165 MiB | 27.9 s and 29.5 s in two runs, exit 1, 46 findings, footprint 809 and 983 MiB, RSS 1,716 and 1,791 MiB |
| `zigmini scan <repo>` (12 commits) | not run | 55.3 s, exit 1, 76 findings, footprint 906 MiB, RSS 2,075 MiB |
| one random binary, 8 / 32 / 96 MiB (`scanBytes`) | footprint 245 / 995 / 1,913 MiB, 18 MiB/s | footprint 203 / 357 / 837 MiB, 29 MiB/s |
| one text file, 16 MiB | 9.6 MiB/s | 16.6 MiB/s |
| Git object phase of the 6-commit repository by read size (RSS) | 256 MiB reads: 3.0 GB | 32 MiB reads: 1.7 GB; one object per read: 1.7 GB |

Doubling the history doubled the time and added 12% footprint, so memory now follows the largest object, not the history size.

## Same findings

`compare.ts <before checkout> <after checkout> <repo>` checks every Git object and working-copy file of the 6-commit repository
with both `scanBytes` versions. Values and tokens are compared as SHA-256 prefixes and never printed.
Result: 29 of 29 items equal in rule, value, file, line, offsets and tokens; 46 findings before and after
(private-term 4, private-list 8, user-home-path 6, email 24, phone-model 2, mac-address 2). The after run's report has the same
counts by rule. The emails are random-data matches in the binaries.

## Mutation sweep of the changed lines

`sweep.ts <out.json>` (run from the worktree root, mutation slot) enumerates every default, relational and number mutant on the
changed lines and runs all private-strings guard lists against each. `sweep-changed-lines.json`: 60 mutants, 55 killed,
1 timeout (an endless loop, counted as killed), 4 survivors, all equivalent with the reasons in that file. A first sweep found
15 survivors; the guards for lazy decoding, exact piece ends, record counts and the saved flag were added for them.

## Test runs

- `bun run test:all` on `031882dc`: exit 0 (unit 5,818 tests and contract 327 tests, 0 failed).
- `bun run test:mutation` with fresh seeds: private-strings 20/20 (seed 870900497), private-git-scope 13/13 (973570722),
  scan-cache 18/18 (1500705507), scan-memory binary 13/13 (506702813) and reuse 8/8 (772829109). Files are in `.omo/evidence/mutation/`.
  The first run of the last three stopped at stale anchors (the source lines had moved); the anchors were updated and all three ran again.
