# Improvement 253 - integrate node handoff

Worktree `~/Developer/zigmini-gateway-wt/server-i18n-c9d7a5e6`. Inputs read: design.md and the six lane handoffs hub.md, update.md, commands.md, misc.md, settings.md, profile.md (all present). No commit was made by this node.

Note: while this node worked, another actor committed the lane work as 279d95ce (code) and 1ad49c85 (docs) at 20:21:33. That commit already contains this node's edits to src/main.ts, test/unit/web-i18n-c.test.ts, test/unit/enroll.test.ts and test/contract/persona-api.contract.test.ts (`git show --stat 279d95ce` lists them). After that commit, another worker wrote four guards files at 20:27:57 (see item 3). Those files are still uncommitted.

## 1. Fixes in src (real defects in the lanes' changes)

- src/main.ts:537 (`conversation.rotate` error): the hub lane changed `ROTATION_HELD_MESSAGE` to a `Text` object, but main.ts still sent the object as `message`, so the web would get `{en, ko}` instead of a string. It now sends `say(ROTATION_HELD_MESSAGE)`. CONFIRMED by hub.md item 6 and the source line.
- src/main.ts:782 (GET /api/update/state): `label` used `PHASE_LABELS[state.phase]` (Korean only), while the update watcher event (src/update/state.ts:140) already used `phaseLabel`. It now uses `phaseLabel(state.phase)`, and the import changed from `PHASE_LABELS` to `phaseLabel`. CONFIRMED by update.md item 6.

## 2. Test fallout fixed (assertions only, no weakening)

- test/unit/web-i18n-c.test.ts:58-61: tsc TS2769, because the `[lang, agent]` loop tuple was typed `string[]`. Added `as const`. The assertions are unchanged.
- test/unit/enroll.test.ts:162: `/api/gateway` `agentName` is now the English default "Zig" (profile lane: an unset agent name follows the language, and the language is English without a language file). The expectation changed from "지그" to "Zig". The second enroll failure (rate limit list at :212) cascaded from the first: the aborted test made one exchange fewer. It passes with no change.
- test/contract/persona-api.contract.test.ts:90: clone name "Coach 사본" -> "Coach copy". The misc lane made the suffix English, and contract gateways have no language file. The test is about cloning, not about Korean.
- test/unit/formal-verification.guards.ts:203,209: tsc TS2769 in lines that another worker added after the commit (`ok(cond, lines.at(-1))`, where the message can be undefined). Changed only the message argument to `lines.at(-1) ?? ""`. The condition is unchanged. This is not lane fallout; it was needed for the tsc gate.
- Already handled by another worker (no change by this node): scripts/docker-image-check.sh:98 accepts both "Gateway:" and "게이트웨이:" (commands.md item 6).

## 3. Commands and summaries

1. `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bunx tsc --noEmit`
   - First run: 4 errors, all in test/unit/web-i18n-c.test.ts:58-61. After the fix: exit 0, no output.
   - Final run on the current tree (after the 20:27:57 edits and the formal-verification.guards.ts fix): exit 0, no output.
2. `perl -e 'alarm shift; exec @ARGV' 1800 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i ... bun test test/unit`
   - First run: interrupted by SIGHUP from the monitor terminal (not a test failure). Before the interruption, 2 fails appeared, both in enroll.test.ts (see item 2).
   - Second run (persistent session), summary: `3381 pass / 0 fail / 8335 expect() calls / Ran 3381 tests across 205 files. [236.97s]`, exit 0.
   - The 20:27:57 edits came after this run. I re-ran only their runners: `env -i ... bun test test/unit/formal-verification.test.ts test/unit/update-handoff.test.ts test/unit/update-text.test.ts test/unit/usage-command.test.ts` -> `62 pass / 0 fail / Ran 62 tests across 4 files`.
3. `perl -e 'alarm shift; exec @ARGV' 2400 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i ... ZGW_OMO_BIN="$HOME/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo" bun test test/contract`
   - Summary: `198 pass / 1 skip / 0 fail / 3104 expect() calls / Ran 199 tests across 64 files. [469.83s]`, exit 0.
   - The skip is the existing input-gated `test.if(inputs.some(Boolean))` at test/contract/schema-update-handoff.contract.test.ts:199 (packaged beta7 live-old). The improvement 252 dev merge had the same 198/0, 1 skip.

## 4. Mutation

This node added no new tests, so it ran no mutation suite. The lane runs are in each lane handoff (hub 1044153418, update 723062197, commands 1834866726, misc 947597930, settings 215770048, profile 583773339; all 0 survivors). The four guards files edited at 20:27:57 are covered by no mutation run recorded here. Their author must run them.

## 5. Remaining Korean strings in the src files the lanes touched

I listed every Hangul line in the src files changed by 279d95ce. I skipped comments and `ko:` values. I reviewed the remaining 94 lines; each one belongs to a kept category:
- Terminal CLI output (design rule 4): src/cli/rotate-main.ts help, results, wait reasons and WebSocket errors (42-408); src/engine/schema-guard.ts `attemptRefusal` (210), `globalEngineWarning` (227-228) and `updateSchemaNotice` (240-243).
- Log lines (rule 4): schema-guard.ts:184-189; formal-verification.ts:333-350; update/handoff.ts, handoff-system.ts, helper.ts and strategy.ts `log`/`deps.log`/`ctx.log` lines.
- Engine-facing text (rule 3): hub.ts:226, 436, 1367, 1863, 1866, 1912-1915, 1957; work-watch.ts:264 (status request prompt).
- Continuation line of a multi-line `ko` value: schema-guard.ts:27.
- Machine value: usage.ts:212 `"기간"` is the internal window label; usage.ts:314 compares it and shows `say(USAGE_TEXT.period)` to the user.

## 6. For other areas

- The four guards files written at 20:27:57 (formal-verification, update-handoff, update-text, usage-command) are uncommitted, and their author has not reported on them. That author must commit them and run their mutation suites. This node changed only the tsc-breaking message argument in formal-verification.guards.ts.
- Not run by this node (outside unit/contract): test/runtime/session-continuity-protection.test.ts:295 and test/fixtures/persona-web-qa.ts:184 (hub.md item 6). The two files changed after 20:15 (see `find -newer`), so someone may already have updated them.
- web/i18n/gc.js still says "Archived persona folder" / "페르소나 보관 폴더" (settings.md item 6). The rename work owns that label.
