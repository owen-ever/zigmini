# Bug 444 evidence (work 3400566e)

## Reproduction before the fix

- `before-fix.txt`: `bun test test/unit/release-publish.test.ts` with the new guards on the old `scripts/release-publish.ts` (origin/dev `6f2a83e2`), clean environment.
- The guard "a publish the registry shows 13.5 minutes later" injects a clock that moves only when the script sleeps, and a registry that answers 404 until 13.5 minutes after the publish (PUT accepted, exit 0), then 200. The old code read 40 times, 15 s apart, and ended with exit code 1 and `registry_unavailable $`. No real npm publish and no real sleep.
- The other new guards also failed on the old code: no exit code 3, a registry read that throws ended the run (`TypeError: fetch failed`), and `--verify-published` did not exist.

## After the fix

- `after-fix.txt`: the same file passes, 25 pass, 0 fail. `tsc --noEmit` passed (exit 0).

## Mutation (local, before the dev merge)

New guards: 4 tests (13.5-minute publish, exit 3 pending, a throwing read, `--verify-published`) plus new `--verify-published` cases in the argument test. All of them are in `GUARDS` of `test/unit/release-publish.guards.ts`, which `test/mutation/release-publish.test.ts` uses as its sentinels (100% of the new tests).

| Seed | Mutants | Result | Note |
| --- | --- | --- | --- |
| 211795935 | 20 of 116 | 20/20 killed | First run after the fix. |
| 1066999955 | 40 of 115 | 39/40, failed | Survivor: the wait shown in the message was computed from the constants (`REGISTRY_TRIES - 1`), and `- 2` rounds to the same 20 minutes. Fixed by reporting the wait measured by the clock (`registry.waitedMs`) and checking the message against it. |
| 1107183296 | 40 of 114 | 40/40 killed | Final run on the code that is merged. |

`EQUIVALENT` got one entry: the JSON indentation of `verify.json` (the same reason as the existing `publish.json` entry). All 8 entries match a current candidate.
