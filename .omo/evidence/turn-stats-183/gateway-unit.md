# Gateway statistics increment

- Base: a547f246ff9a787bee9795b173dc2700424f7930.
- Scope: `src/turn-stats.ts`, protocol types, Hub binding, Store persistence and
  corresponding unit/mutation tests. Engine/client integration remains pending.
- `bun test test/unit/turn-stats.test.ts test/unit/hub.test.ts`: 123 passed,
  zero failed, 474 assertions. Executed in the shared test slot.
- `bun test test/mutation/turn-stats.test.ts`: fresh seed 1400728116,
  12 of 12 source mutations killed. Evidence: `mutation/gateway-seed1400728116.json`.
- Fixed `test/unit/private-strings.test.ts`: 19 passed, zero failed. The existing
  tracked-file, all-ref, package and Android-source gates were not changed.
- `bun run typecheck`: exit 0 after fixing new test types. The configured LSP
  cannot initialize because the pinned TypeScript package has no `tsserver.js`;
  the repository's `tsc --noEmit` command provides type verification.
- Checks prove exact conversation/session/turn/timestamp matching, one stored
  event on replay, persistence through another isolated Store connection,
  exclusion of failed finals and separation from gateway-authored publications.
- These tests do not prove live-provider propagation or actual client rendering.
  Those gates remain open in `plan.md`.
- The unit and mutation runs used test-owned database/temp directories.
  Mutation supervision removed owned temporary roots. No production process,
  database, engine link or phone was changed.
