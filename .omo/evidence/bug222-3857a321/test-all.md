# Bug 222: bun run test:all before the dev merge (work 3857a321, 2026-10-29)

Tree: branch `fix/bug222-publish-metadata` at f515854b (origin/dev 9e11f865 + this fix; origin/dev had no newer commit).

## Run 1: inherited work-session environment, default Git scope (not used as the gate)

`bun run heavy test -- bun run test:all`: 2778 pass, 2 fail, EXIT=1.

- `bridge without a pinned omo stops with the cause and never runs the omo on PATH` (known bug 164): fails only with the
  work session's inherited `ZGW_RUNTIME_SLOT`; with a clean environment it passes. This change does not touch the bridge.
- `every commit, tag and file reachable from the refs ...`: 4 findings, rule `credential-assignment`, all in one blob of
  `test/fixtures/request-rules-provider-mock.ts` reachable only from the local, unmerged branch
  `docs/shared-writing-d7b6cc2e` (commit 6ff50fd3, not on origin, not reachable from origin/dev). No ref was changed or deleted.

## Run 2: the gate (clean environment, Git scope = remote mirror + this branch)

Form of `.omo/evidence/engine-5144-resume9/security-scope-audit.md` (section 3):

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i \
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" \
  ZIGMINI_PRIVATE_STRINGS="$HOME/.zigmini-release/private-strings" \
  ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.48-zgw.2/node_modules/.bin/omo" \
  ZGW_PRIVATE_SCAN_GIT_DIR="<temp mirror: git clone --mirror of origin, 156 refs incl. refs/heads/fix/bug222-publish-metadata = f515854b>" \
  bun run test:all
```

Result: EXIT=0. tsc pass. Unit 2780 pass, 0 fail (166 files). Contract 161 pass, 0 fail (162 tests, 51 files).
Security check: `every file git tracks ...` pass, `every commit, tag and file reachable from the refs ...` pass (0 findings).
The real USER/LOGNAME and the private string list were present.
