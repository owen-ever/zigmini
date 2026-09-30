# Missing todo readiness correction

The independent full gate rejected C3: a newer todo custom entry without data,
or todo tool result without details, set the local variable to undefined.
The previous test then interpreted this as "no todo ever existed" and allowed
retirement despite canonical unfinished todo state.

The parent added three direct regressions for custom, todo and todowrite
payloads. Monitor `mon_ZE0EX18ASAERFB34` exited 1 with all three failing.
`durableReadiness` now tracks whether any todo state carrier was encountered
separately from its payload. An encountered missing/invalid payload returns
`todo_state_unknown`; an actually absent todo remains distinct. A subsequent
valid explicit empty phase list still permits idle retirement.

Final monitor `mon_0XG2SKRZRRWJ2ABF` exited 0:

```text
bun test test/unit/continuity.test.ts
bun run typecheck
bun test test/unit
ZGW_OMO_BIN=/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo bun test test/contract/session-continuity.contract.test.ts
```

- Focused readiness tests: 9 pass, zero failures.
- Full unit suite: 311 pass, zero failures.
- TypeScript compilation passed; LSP discovery remains unavailable.
- Installed native automatic compaction: 1 pass, zero failures; same native
  session `01a0f356-1418-705d-bd70-eb408fa7ae5b`, same file and all 22 user
  entries preserved after the actual compaction lifecycle.
- Owned fixture teardown completed within the successful test run.

This final delta needs independent acceptance. It changes no vendor code,
production configuration or native host. Production stays on safe subset
`54214ac`; the new per-session readiness extension still cannot be added to
already active native parents through a Docker gateway restart alone.
