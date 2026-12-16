# Real check on an isolated gateway: phone pin and unpin (work d682191c)

- Run: 2026-12-16 23:59 KST, `bun run heavy test --clean-env -- ... bun test test/contract/accounts-api.contract.test.ts` (contract run 2).
- Setup (test/contract/harness.ts, option `fakeAuth`): a real isolated gateway (`bun src/main.ts`, isolated `ZGW_HOME`/`ZIGMINI_HOME` under the temp root), the real bridge, and the contract engine `5.1.79-zgw.18` (the production engine version) with the fake OAuth provider `zgw-fake-oauth`. The phone is a real enrolled test device on the app port. No production home, account or keychain was used.
- What the test checks after each call (all passed in this run, `accounts-api.contract.test.ts:255-267`):
  1. Before: the engine's own store (`auth.json` of the isolated agent dir) has no `pinned` for `zgw-fake-oauth`.
  2. `POST /api/app/accounts/pin {provider, name: "default"}` -> 200 `{"ok":true}`; the engine store now has `pinned: "default"`; the phone's listing shows `default` pinned.
  3. `POST /api/app/accounts/pin {provider, name: null}` -> 200; the engine store has no `pinned` again; the listing shows `default` not pinned.
  4. An unknown account -> 502 `engine_error` with the engine's reason; the store stays unpinned.
- Result of this run: 5 pass, 1 fail. The failing assertion was the test's own expected text for step 4: the engine's reason is `account_pin: Provider account not found: nobody` (the RPC client adds the command name), not the text the test first expected. The test now expects the real text; the final test:all runs it again.

## Phone requests and answers (from the run's transcript)

- `phone pin` POST /api/app/accounts/pin -> 200 {"ok":true}
- `phone pin` GET /api/app/accounts -> 200 {"zgw-fake-oauth accounts": [{"name": "default", "pinned": true, "source": "login", "blocked": false}]}
- `phone unpin` POST /api/app/accounts/pin -> 200 {"ok":true}
- `phone unpin` GET /api/app/accounts -> 200 {"zgw-fake-oauth accounts": [{"name": "default", "pinned": false, "source": "login", "blocked": false}]}
- `phone pin unknown` POST /api/app/accounts/pin -> 502 {"ok":false,"error":"engine_error","message":"account_pin: Provider account not found: nobody"}

## Gateway log lines (accounts_change, device = the enrolled test device)

- `accounts_change {"surface":"device","device":"dce495c5de5cd3df","provider":"zgw-fake-oauth","action":"pin","outcome":"ok"}`
- `accounts_change {"surface":"device","device":"dce495c5de5cd3df","provider":"zgw-fake-oauth","action":"pin","outcome":"ok"}`
- `accounts_change {"surface":"device","device":"dce495c5de5cd3df","provider":"zgw-fake-oauth","action":"pin","outcome":"engine_error"}`
