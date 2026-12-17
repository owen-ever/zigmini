# Task 2: default time zone follows the Mac's system zone (bug 621)

Plan: `.omo/plans/improvement-477-scheduled-runs.md` todo 2. Branch `feat/scheduled-runs-477-4bbda703-t2`, base `940f7f2e`.

## Change
- `src/config.ts`: new exported `timeZoneSetting()` = `ZGW_TIMEZONE` when non-empty, else `Intl.DateTimeFormat().resolvedOptions().timeZone`, else `UTC`. `loadConfig().timeZone` uses it.
- `host/schedule/cli.ts`: `TIME_ZONE = timeZoneSetting()` (same rule, one source) and the header comment. This also fixes an empty `ZGW_TIMEZONE` giving `""` in the CLI (old code used `??`).
- `test/unit/config-timezone.test.ts`: three cases in a child process with an explicit env (no inherited TZ or ZGW_TIMEZONE, no timing).
- `test/unit/schedule.test.ts`: not changed. Every `toNotionTime` case already passes `"Asia/Seoul"` explicitly (lines 119-122), and the file passed under TZ=America/New_York before the change (16/0).
- `docs/operator.md`, `docs/operator.ko.md`: there was no `ZGW_TIMEZONE` row, so one row was added to the environment variable table in each.

## Unit test command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR=<own mktemp -d> LANG=en_US.UTF-8 [TZ=America/New_York] bun test <files>`

## Before the fix (unchanged code), TZ=America/New_York, exit 1
```
error: expect(received).toBe(expected)
Expected: "America/New_York"
Received: "Asia/Seoul"
(fail) without ZGW_TIMEZONE the time zone is the Mac's system zone [9.36ms]
error: expect(received).toBe(expected)
Expected: "America/New_York"
Received: "Asia/Seoul"
(fail) an empty ZGW_TIMEZONE also falls back to the system zone [9.01ms]
(pass) ZGW_TIMEZONE wins over the system zone [8.85ms]
 1 pass
 2 fail
EXIT=1
```

Existing `test/unit/schedule.test.ts` on the unchanged code, TZ=America/New_York:
```
16 pass
 0 fail
 53 expect() calls
Ran 16 tests across 1 file. [126.00ms]
EXIT=0
```

## After the fix
config-timezone + schedule, TZ=America/New_York:
```
(pass) ZGW_TIMEZONE wins over the system zone [12.18ms]

 19 pass
 0 fail
 62 expect() calls
Ran 19 tests across 2 files. [179.00ms]
EXIT=0
```

config-timezone + schedule, no TZ:
```
(pass) ZGW_TIMEZONE wins over the system zone [12.05ms]

 19 pass
 0 fail
 62 expect() calls
Ran 19 tests across 2 files. [159.00ms]
EXIT=0
```

Other files that read the time zone or loadConfig (`git grep -n timeZone test`, `git grep -n loadConfig test/unit`): hub, transcript, usage-command, runtime-paths, voice-setting, TZ=America/New_York:
```
(pass) Hub security check (improvement 165) > held provider errors never copy sensitive exception text into general events [8.89ms]

 182 pass
 0 fail
 583 expect() calls
Ran 182 tests across 5 files. [1.83s]
EXIT=0
```

`bunx tsc --noEmit`: EXIT=0

## Manual QA (fresh `bun -e` process importing `src/config.ts`, `env -i`)
Before:
```
(a) TZ=America/New_York -> Asia/Seoul exit=0
(b) TZ=America/New_York ZGW_TIMEZONE=Europe/Berlin -> Europe/Berlin exit=0
(c) ZGW_TIMEZONE= (empty, no TZ, this Mac's system zone is Asia/Seoul) -> Asia/Seoul exit=0
(cli) TZ=America/New_York toNotionTime("2026-12-17 09:00") -> 2026-12-17T09:00:00+09:00 exit=0
```
After:
```
(a) TZ=America/New_York -> America/New_York exit=0
(b) TZ=America/New_York ZGW_TIMEZONE=Europe/Berlin -> Europe/Berlin exit=0
(c) ZGW_TIMEZONE= (empty, no TZ, this Mac's system zone is Asia/Seoul) -> Asia/Seoul exit=0
(cli) TZ=America/New_York toNotionTime("2026-12-17 09:00") -> 2026-12-17T09:00:00-05:00 exit=0
```

## Adversarial
- Malformed input: an empty `ZGW_TIMEZONE` falls back to the system zone (unit case 2 with TZ=America/New_York; QA (c)). An invalid zone name is not validated here, same as before (out of scope).
- Flaky tests: each case is a child process with an explicit env, awaited on exit. No sleeps or timing.
- Stale state: n/a (the value is read once per process at config load).

## Follow-up (not changed, per plan)
- `host/omo-check/check.ts` still uses a fixed `Asia/Seoul` for the engine check dev tool's log times. Leave it for the bug 621 record as a follow-up item.

## Cleanup
- Own TMPDIR (mktemp -d) removed after the runs. No long-running process was started; every test and QA process ran in the foreground and exited.
