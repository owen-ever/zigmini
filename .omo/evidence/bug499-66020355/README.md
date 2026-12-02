# Bug 499 evidence (work 66020355)

Scope (operator decision 2026-12-02, "(가) 2겹만 지금 머지"): the second layer (session git hooks) for separate-process
sub-tasks. The first layer for them is bug 507.

## Reproduction before and after the fix

Test: `test/contract/git-guard-subagent.contract.test.ts` (isolated harness, real bridge and engine, scripted model
`test/fixtures/git-guard-subagent-model.ts`). A session with the work context of `src/work.ts` starts category children;
the baseline lives in the isolated gateway home. Run under `bun run heavy test` with a clean `env -i` environment.

| File | Tree | Engine | Result |
| --- | --- | --- | --- |
| `repro/before-fix-rev8.txt` | origin/dev `1af49961` plus the two test files | `5.1.79-zgw.8` | process test fails; in-process test passes |
| `repro/after-fix-rev9.txt` | this branch | `5.1.79-zgw.9` | both pass |
| `repro/before-fix-rev8-run1-no-author.txt` | first run, before the test repositories had a local author | `5.1.79-zgw.8` | same environment finding; the commits failed for the missing author |

Before the fix (process child, `GG499_PROCESS_EVIDENCE`): hooks folder `.git/hooks`, `GUARD_ENV false`; a commit with a
finding from an eval cell and through `tool.bash` both committed (`head gg499`), the push reached the remote
(`refs/heads/dev`), and the guard state got 0 denials and 0 passes. After the fix: hooks folder is the gateway's guard
folder, `GUARD_ENV true`; both commits and the push are refused ("Git security check: commit/push refused"), each with
one denial record; a clean commit passes with one pass record. The in-process child is refused in both runs.

## First layer measurement (temporary instrumentation, not committed)

During the work the git guard extension temporarily appended its factory calls (process id, argv, session kind and
context) and its `tool_call` calls to a file under `/tmp`, and the contract test ran once with it. Findings:

- The factory ran in the engine process (`senpi/dist/cli.js ... -e .../git-guard.ts`) for the work and other sessions,
  and in the model list probes (`bundle/cli.js --no-extensions --extension ... --list-models`, kind interactive, empty
  context). It never ran in the processes that run the child sessions.
- No `tool_call` of a child session reached the extension; every logged call came from the engine process.
- A child session file header has `spawnedBy.rootSessionId` (the work session id).
- With the extension change that this measurement tested, a child's `git commit --no-verify` through `tool.bash` still
  committed. That change was removed; the gap is bug 507.

## Mutation (local, before the dev merge)

Command: `env -i … ZGW_MUTATION_EVIDENCE_DIR=<this folder>/mutation bun run heavy mutation -- bun run test:mutation git-guard`.

| Run | Seed | Result |
| --- | --- | --- |
| default sample, `engine-5179-git-guard-env` | 1828217279 | 3/3 killed |
| default sample, `git-guard` | 842076725 | 10/10 killed |
| full sweep (`ZGW_MUTATION_SLICE=1/1`), `engine-5179-git-guard-env` | 533969880 | 19/19 killed |
| full sweep, `git-guard` | 1383848534 | 260/261; survivor `claimClearedCards` `if (passes.length === 0) return [];` deletion |
| full sweep after adding that equivalent mutant | 452924041 / 1796600479 | 19/19 and 260/260 killed |

The survivor is equivalent: with no pass, the next claim's filter (`passes.some`) accepts no card, so it renames nothing
and returns `[]` as well. It is listed in `EQUIVALENT` of `test/mutation/git-guard.test.ts` with that reason.

New tests: 13 (engine guards 6, git guard guards 2, contract 2, mutation sentinels 3); mutation sentinels 3/13 = 23%.
