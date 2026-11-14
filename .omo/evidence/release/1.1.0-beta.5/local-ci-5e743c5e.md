# 1.1.0-beta.5 local checks in place of the failed PR CI (5e743c5e)

- PR: #32 "Release 1.1.0-beta.5", head `5e743c5e` (dev), base main `fd87c7b8`.
- Operator permission: 2026-11-14 KST, inbox question "CI 대체", answer "이번만 로컬 검사로 진행" (this release only). It is valid for 1.1.0-beta.5 only and is not reused for any other release. The 1.1.0-beta.4 permission was not used.

## PR CI result (run 43575986187)

| Job | Result |
| --- | --- |
| android | pass |
| unit | fail: shared run 4960 pass, 61 skip, 88 fail (307 files); alone file `private-strings.test.ts` 3 fail; other alone files pass |
| contract | fail: shared run 216 pass, 12 skip, 60 fail (91 files); alone files 3/3 pass |
| mutation | skipped (manual runs only) |

## Comparison with the 1.1.0-beta.4 PR CI (#31, run 43415697999)

The failing test names were taken from both job logs (`(fail)` lines) and compared.

- unit: 0 new failing names. One failure of beta.4 did not occur (`two concurrent applies start one fake per port`, voice-host). The shared run has 88 failures in both runs.
- contract: the same 60 failing names (0 new, 0 gone). The log has the bug 353 error `cp: invalid option -- 'c'`.
- The new bug 335 tests are not in the failure lists.

Known causes: bug 353 (macOS-only `cp -c` in the Aside contract helper, confirmed), bugs 278 and 279 (CI security baseline and runner name), and the CI-only unit failures recorded in bug 353 (cause not confirmed).

## Local checks on the release commit

Record: `.omo/evidence/release/1.1.0-beta.5/local-checks.md` (release commit 068f37c2, clean env, heavy slots).

| Command | Result |
| --- | --- |
| `bun run heavy test -- bun run test:all` (tsc + unit) | tsc pass; unit 5116 pass, 1 fail (bug 339) |
| `bun run heavy test -- bun run test:contract` | 286 pass, 1 skip, 0 fail; alone files 3/3 pass |
| `bun run heavy mutation -- bun run test:mutation` | 247 files: 240 pass, 7 fail, 0 timeout |
| `./bin/zigmini scan . --scope all` | exit 0, 0 findings |

Existing failures (8), each reproduced with the same seed on a clean origin/dev `fff25d1e`:

1. unit `attachment-api.test.ts` host-file capability: bug 339.
2. mutation `agent-collaboration-gaps-counterexample.test.ts` (seed 2001801284): bug 339.
3. mutation `agent-collaboration-gaps-engine.test.ts` (seed 3331396188): bug 339.
4. mutation `agent-collaboration-gaps-restart.test.ts` (seed 3819080453): bug 339.
5. mutation `harness-mcp-isolation.test.ts` (seed 1199578063): bug 339.
6. mutation `required-question-resume.test.ts` (no seed): bug 339.
7. mutation `agent-tool-aside.test.ts` (seed 104492461): bug 331 survivor.
8. mutation `agent-collaboration-web.test.ts` (seed 2145259927): bug 336 survivor.
