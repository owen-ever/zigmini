# Checks for improvement 254 (work 92195686)

- Tree: f953514e (feat/agent-rename-92195686 on origin/dev e99191db; origin/dev unchanged at the time).
- test:all: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG perl -e 'alarm shift; exec @ARGV' 1800 bun run heavy test -- env ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo bun run test:all`. Exit 0. tsc ok; unit 3313 pass 0 fail (includes the repository security checks); contract 198 pass 1 skip 0 fail.
- Earlier runs on this branch: run 1 unit 3311/2 fail (sorted expectations: agent.md now sorts before knowledge); run 2 unit 3313/0, contract 198/1 fail (sorted session roles: agent before main). Both fixed in db883599.
- Android: `bun run heavy android -- ./android/build.sh test` on f953514e: BUILD SUCCESSFUL (AgentConversation* tests pass).
- Web: owned headless Chrome over CDP with --mute-audio and fake media devices, isolated gateway (test/fixtures/inbox-server.ts), one agent created through /api/agents; English and Korean at 1280 and 390 widths. All four pass: no "persona"/"페르소나" in visible text, title, aria-label or placeholder; sidebar group, header button and dialog title say Agents/에이전트; the Zig profile says Default agent/기본 에이전트; no horizontal overflow. Files: web/. Aside (browser order 1) was not used because its tab cannot be muted; the main instruction asked for headless Chrome with --mute-audio. Temp Chrome profiles were moved to ~/.Trash.
- Remaining "persona"/"페르소나" in tracked files outside .omo, engine fixtures and src/engine (file count):
```
1 CHANGELOG.md
   6 docs/patch-notes-next.md
   1 src/omo-check.ts
   6 test/unit/agent-files.guards.ts
   5 test/unit/agent-store-columns.guards.ts
   1 test/unit/security-scan-cli-baseline.guards.ts
```
  CHANGELOG.md: the improvement 254 entry names the old feature. docs/patch-notes-next.md: improvement 254 entry (old names) and the operator's verbatim quote in improvement 251. test/unit/agent-files.guards.ts and agent-store-columns.guards.ts: the pre-rename test-install compatibility guards. None is user-visible in the product.
- Test-install compatibility: no migration. Old `persona_id` column and `~/.zigmini/personas` folder are left unused; Store opens such a database and AgentFileStore ignores the old folder (guards above).
