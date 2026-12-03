# Work 92b79da8: heavy slot marks on the work status cards (improvement 371)

## Operator decisions (2026-12-03, question card of this work)
- Display: a heavy-slot mark on the work card ("작업 카드에 헤비슬롯 마크를 하나 만들어서 붙이는 방식"). App included.
- Commands outside works: the question was unclear and got no answer. Default taken and reported: a command whose session matches no work and no conversation (typed in a terminal) shows on no card. Main's commands show under Zig (the hub is the main session; the 140x34 card is the user card).

## Design
- `host/heavy-slot.ts` writes `info.json` (`v`, `kind`, `command` shortened with the home folder as `~`, `startedAt`, `session` = basename of `PI_SESSION_FILE`) into the private claim directory before the atomic rename. A waiter writes `.wait-<pid>.json` (dot name: older copies of the tool skip it, bug 505) and removes it on acquire or on exception; `reap` removes markers of dead PIDs.
- `src/heavy-slots.ts` (shipped) reads the slot folder read only; `HeavySlotWatch` re-reads it every 2 s and schedules `work.status` only on change. `src/work-status.ts` puts `heavy: { holding, waiting }` on the work item whose session file name matches and on the conversation item whose `threadId` file name matches. No pid and no path in the frame; no field without use, so a normal install's frame is unchanged.
- No new setting, file or environment variable: work shells already carry `PI_SESSION_FILE` (the gateway's own `work.sessionPath`).

## Tests
- Focused unit run (clean env): `heavy-slot`, `heavy-slots`, `work-status`, `work-status-web`: 69 pass, 0 fail.
- New test cases and mutation guards, as reported by the sub-tasks: host/gateway 11 unit cases, 9 of them guards; web 10 cases, 8 guards; Android 8 cases, 2 guards.
- Android `./android/build.sh test` on the branch tree: pass (`BUILD SUCCESSFUL`). Two earlier runs failed and were fixed: a test source compile error (`DpRect.width` without its import) and a screen test that long-pressed the hub mark while a work bubble covered it.

## Mutation (fresh random seeds, local, `bun run heavy mutation`)
| Target | Seed | Result | File |
|---|---|---|---|
| `host/heavy-slot.ts` | 2036692065 | 16/16 killed (115 candidates, 4 excluded) | `mutation/2026-12-03T061015.837Z-heavy-slot-seed2036692065.json` |
| `src/heavy-slots.ts` | 344551672 | 8/8 killed (15 candidates) | `mutation/heavy-slots-seed344551672.json` |
| `src/heavy-slots.ts` (rerun after the guard's test data moved off a home-like path for the commit security check) | 327040569 | 8/8 killed (15 candidates) | `mutation/heavy-slots-seed327040569.json` |
| `web/workstatus.js` heavy mark | 802752542 | 24/24 killed (51 candidates, 0 excluded) | `mutation/2026-12-03T061019.478Z-work-heavy-web-seed802752542.json` |
| Android `heavySlotMark` | 1809851938198384 | 8/8 killed | `mutation/android-heavy-slot-20261203-151041-seed1809851938198384.txt` |

## Final gate (merged tree 6e9103f6: this branch + origin/dev b536e956 + e3b254bf c1cacb78)
- `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`: exit 0. Unit 5867 tests across 362 files, 0 fail, plus the files run alone; contract 328 tests across 111 files, 0 fail, plus 3 files run alone.
- `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test`: BUILD SUCCESSFUL, exit 0.

## Web QA (isolated gateway, real slot commands)
- Fixture `test/fixtures/heavy-slot-web-qa.ts`: temp home and ports, the test engine and fake model, four works. It runs the real `host/heavy-slot.ts` against the gateway's own slot folder with `PI_SESSION_FILE` of those sessions: work A holds test, work B holds android, work C waits for mutation, main waits for test, and one command without a session waits. The production slot folder was not touched.
- `/api/work-status` (HSQ_READY): A, B holding; C waiting; main waiting; D none; the command without a session on no item.
- Browser: Aside CLI `aside repl`, one own tab per run, closed at the end (no tab left). Screenshots in `web/*.png` (local only, `.gitignore` keeps `.omo/**/*.png` out of git): `desktop-board`, `desktop-tip-work-holding`, `desktop-tip-work-waiting`, `desktop-tip-main` (1440x900) and `phone-board`, `phone-tip-work-holding`, `phone-tip-main` (390x844). The UI language of the fixture is English.
- Cleanup: fixture printed HSQ_CLEANED; no slot command, gateway or engine process left.
