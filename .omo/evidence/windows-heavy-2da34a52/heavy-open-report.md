# Windows gets the heavy command queue: the entry points (base 24ef278d1, uncommitted)

## Files changed and why
- src/runtime/platform.ts: the `heavy` line of WINDOWS_UNSUPPORTED is gone, so `PlatformFeature` no longer has it.
- src/cli/main.ts: `heavy` left WINDOWS_LEFT_OUT; the comment of runEntry no longer names a heavy slot. `migrate` and `migrate-run` stay refused.
- src/cli/messages.ts: LEFT_OUT_ON_WINDOWS drops only the migrate lines.
- src/agent-rules.ts: rule 22 and its sub-task part stay on Windows. HEAVY_RULE_ID, the import and the `platform` parameter had no other use and are gone. The one caller that is not a test (host/omo-bridge/task-control.ts) never passed a platform, so it is unchanged.
- src/cli/doctor.ts: `heavySlots` is there on every platform, beside `windowsChecks`.
- host/omo-bridge/bridge.ts: ZGW_HEAVY_SLOTS_DIR is passed on every platform.
- Guards changed: windows-unsupported, windows-doctor, agent-rules-ids, agent-rules (borrows the renamed guard); server-text.test.ts; mutation files windows-unsupported and windows-doctor.
- New: test/unit/bridge-heavy-slots.{guards,test}.ts and test/mutation/bridge-heavy-slots.test.ts. They start the real bridge with a fake engine, with and without the win32 preload. The fake engine is a shell script, so this is a file of its own and not in test/windows-tests.json: `windows-*.test.ts` also runs on a real PC.

## Windows help
The Mac help is unchanged. The heavy line needed no Windows wording: it names no Mac part. Full texts: help-windows.en.txt and help-windows.ko.txt beside this report. A search of both for launchd, plist, migrate, Docker, Mac and 맥 finds nothing. The added lines:
```
  heavy <kind> [--clean-env] [--limit <minutes>] -- <command...>  Run a heavy command (test, build, mutation, android, omo-check) in a heavy slot; heavy cancel [<pid>] stops one
  heavy <종류> [--clean-env] [--limit <분>] -- <명령...>  무거운 명령(test, build, mutation, android, omo-check)을 헤비슬롯에서 실행합니다. heavy cancel [<pid>]는 하나를 멈춥니다
```

## Expected values changed (the requirement changed them)
- windows-unsupported: `heavy` moved from the refused commands to those that go on; the help check no longer forbids "heavy", expects only migrate and migrate-run to be missing, compares the heavy line with the Mac's, and now also forbids "Mac".
- agent-rules-ids: "the heavy rule is left out on Windows" became "the shipped rules are the same on Windows, with rule 22 and its sub-task part".
- server-text: the removed heavy sentence left the list of Mac-only texts.

## Checks (all through `bun run heavy ... --clean-env`)
- `bun run typecheck`: exit 0.
- Unit tests, 22 files (agent-rules, agent-rules-ids, platform, server-text, windows-unsupported, windows-doctor, windows-setup, windows-start, windows-web, cli-doctor, bridge-heavy-slots, compile-cache, sub-task-rules, formal-verification, voice-install, scheduled-runs-*): `425 pass, 0 fail`, exit 0.
- Old code: the six changed or new guards ran against an export of 24ef278d1 and against this tree. All six FAIL on the old source and PASS on the new one (command goes on, help, no refusal, doctor item, rule text, bridge folder with windows=true).
- Mutation, fresh seeds, no survivor, EQUIVALENT empty in the new file and unchanged in the others:

| file | seed | killed/total |
|---|---|---|
| windows-unsupported | 1179555696 | 12/12 |
| windows-doctor | 968155900 | 16/16 |
| bridge-heavy-slots | 1819664296 | 2/2 |
| agent-rules-ids | 68650707 | 20/20 |
| agent-rules | 1971024427 | 16/16 |

- The samples are random, so a second run took only the six mutants that bring the old Windows behavior back or break the Mac side (ZGW_MUTATION_ID): windows-unsupported 1541841340 2/2, windows-doctor 32561030 2/2, bridge-heavy-slots 1994264733 2/2. Records: mutation/ beside this report.
- `git grep 'unsupportedFeature("heavy'`: nothing (exit 1). HEAVY_RULE_ID: nothing in src, host and test.
- Not run: test:all, and nothing ran on a real Windows PC. win32 was simulated on a Mac.

## How the engine reads the folder (slow-command-reminder.patch)
Nothing there depends on the platform. The engine takes ZGW_HEAVY_SLOTS_DIR, checks it with existsSync and reads `join(dir, ".switch")`; the text is trimmed, so CRLF is harmless. No folder means the plain reminder; a folder without `.switch` means on. The patch also lets the variable through to a daemon host by its exact, upper-case name, which is how the bridge writes it.

## Findings outside my scope
1. bin/zigmini refuses every system but an arm64 Mac (`uname -s` must be Darwin) with exit 2. engineSearchPath (src/engine/omo-ai.ts) puts that bin folder last on the engine's PATH. On Windows an agent's `zigmini heavy` in Git Bash therefore works only when the `zigmini` command of the account's command folder is earlier on the PATH the bridge inherited; otherwise it reaches this script and is refused. Read from the code, not tried on a PC. Until now no rule told a Windows agent to run it, so this now matters: check it on the PC.
2. src/heavy-capacity-publisher.ts start(): publishes only on "darwin". On Windows it logs "no capacity publisher", so the total stays at the default 2 and the new doctor item is always a warning ("기본값 2 사용") while the switch is on. The work order is not published either.
3. src/runtime/tree-use.ts processReader(): null on every platform but darwin, so nothing is measured on Windows. test/unit/heavy-use.guards.ts line 252 pins null for win32 and must change with it.
4. test/windows-tests.json, the exclude entry of heavy-switch.test.ts: "heavy slots are not in the Windows version" is no longer true (the path separator reason still is). Left as asked. Other heavy tests (heavy-slot, heavy-use, heavy-order, cli-heavy) are not in its file list.
5. Comments that speak of "the Mac": src/heavy-capacity.ts lines 7, 38 and 68, src/heavy-capacity-publisher.ts line 11, src/heavy-slot.ts line 902.
6. The web texts and the switch of heavy slots name no Mac and are not hidden on Windows: nothing to change.

## What the documents should say
- CHANGELOG and patch notes: Windows has `zigmini heavy`, rule 22, the doctor item and the engine's reminder. docs/patch-notes-next.md line 5458 says rule 22 is left out on Windows; that is no longer true.
- docs/manual, docs/operator and README (both languages): the heavy slot parts speak only of "the Mac" / "this Mac" (README line 38, manual section "Heavy slots", operator "Shared total" and "Memory"). They should include a Windows PC, and say what differs there if findings 2 and 3 stay open.
