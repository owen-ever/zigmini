# Todo 2 evidence: the gateway accounts service on a dedicated engine session

Plan: `.omo/plans/web-onboarding-login.md` todo 2 (and todo 14, section "Todo 14" below). Branch `feat/web-onboarding-login-8bd0f0d8-t2`,
base 9a474a0a. Engine under test: the contract engine of `test/fixtures/contract-engine.ts` (omo 5.1.79, build 5.1.79-zgw.17), read
from its cache outside the repository. `senpi/` below means `<engine>/node_modules/@code-yeongyu/senpi/dist/`.

## What was built

- `src/accounts/types.ts`: the shapes handed to routes, web and app (`LoginOwner`, `LoginView` with phases
  `starting|url|prompt|done|failed|interrupted`, `LoginPrompt` with `secret`, `AuthProvider`, `AccountRow`, `AccountsStatus`,
  `AccountsError {code, status, detail?}`).
- `src/accounts/service.ts`: `AccountsService` with `providers()`, `accounts(provider)`, `status()`, `startLogin(provider, {surface,
  deviceId, slotId?})`, `view(owner)`, `answer(owner, dialogId, value|{cancelled:true})`, `cancelLogin(owner)`, `setApiKey(owner,
  provider, key, region?)`, `logout`, `pin`, `remove`, `reset`, `order`, `test`, `onEvent(frame): boolean`, `onStatus(status)`,
  `quiesce(reason)`, `sessionOpen`. Account writes take the owner as the first argument because the `accounts_change` log line names
  the surface and device (plan G13); `answer` takes it because the view and its prompts belong only to the starter.
- `src/main.ts` (small, local): the service is built after the generation router; `if (accounts.onEvent(e)) return;` before
  `work.onEvent`; `accounts.onStatus(s)` first in `onStatus`; `accounts.quiesce("maintenance")` before an authenticated
  `/internal/maintenance` `acquire`; `accounts.quiesce("update")` inside the update `launch`; `accounts.quiesce("handoff")` before
  `omo.promote` in the runtime reload; `busy()` answers `maintenance` / `update` / `handoff` (writes then get 409 `accounts_busy`).

## Decisions taken from todo 1 and from the engine

| # | Rule | Source | Where |
| --- | --- | --- | --- |
| a | The accounts session is open only while an operation or a login runs, and is closed by quiesce before maintenance, update and handoff | todo 1 fact 1d; `src/maintenance.ts:185-191` | `release()`, `close()`, `quiesce()` |
| b | Every `input` and `editor` prompt is `secret: true` | todo 1 finding (dialogs carry no secret marker) | `dialog()` |
| c | A select is answered with its option label; an answer that is not one of the labels is 400 `invalid_answer` | `senpi/modes/rpc/login-prompts.js:38-43` | `answer()` |
| d | A re-login always passes `slotId`; a Claude-shaped name prompt during a slot re-login is answered with that name | todo 1 facts 3d, 3e; `CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX` | `startLogin()`, `dialog()` |
| e | One login gateway-wide; the starter switching provider sends `login_cancel` for the running one and waits for its end first | `connection-handler.js:942` aborts only the same provider | `startLogin()`, `cancelRunning()` |
| f | Only `https:` sign-in URLs; anything else ends `failed/unsafe_url` and sends `login_cancel` | plan todo 2 | `httpsUrl()`, `loginEvent()` |
| g | 15-minute deadline from the start, injectable `schedule`; cause written next to `LOGIN_DEADLINE_MS` | plan; `host/omo-bridge/bridge.ts:197`; pi-ai `chatgpt-subscription.js:31` | `expire()` |
| h | Who started the running login is kept in the settings store (`accounts.login`: provider, surface, device id; nothing secret); on ready a saved login is ended with `login_cancel` on the reopened session, reconciled with `get_auth_providers`, shown `interrupted` to its starter | plan; `bridge.ts:286-300` | `onStatus()`, `reconcile()` |
| i | Attention for all providers: `signIn: needs_sign_in`, `signedOut`, or a block with reason `auth_error` / `disabled`; usable = configured and not needing attention | `senpi/core/credential-accounts.js:24-31,83,119-126` | `needsAttention()`, `status()` |
| j | "Unknown command" from `get_auth_providers` gives `status().unsupported = true` | `connection-handler.js` default case | `status()` |
| k | Account rows keep only `name, pinned, source, blocked, blockedReason, signedOut, signIn, store, unused, route`; `email`, `orgName`, `displayName`, `subscriptionType` and `check` messages stay in the engine | `credential-accounts.js` `claudeCliSlotFields` | `accountView()` |
| l | Errors of requests that carry a secret (key, typed answer) have no engine message (`detail` unset); others get it through `sanitizeProviderError` | IS-8 | `engineError()` |
| m | `test` only for an `anthropic-subscription` account with `store: "claude-cli"`, else 409 `test_unsupported` | G24, `connection-handler.js` `test_provider_account` | `test()` |

### Found while testing (probe, engine behavior, then fixed in the service)

Probe `close-probe.test.ts` (kept with the lane logs, not committed) through the real bridge and engine, gateway-shaped link:

```
PROBE cycle1.open {"id":"rpc-1",...,"list":[{"id":"rpc-1","status":"open","attachments":1}]}
PROBE cycle1.afterClose {"list":[],"events":["session_opened","session_closed/client_close"]}
PROBE double.open {"a":"rpc-4","b":"rpc-4","attached":true,"list":[{"id":"rpc-4","status":"open","attachments":2}]}
PROBE double.afterFirstClose {"list":[{"id":"rpc-4","status":"open","attachments":1}]}
PROBE restart.afterStop {"list":[{"id":"rpc-5","status":"open","attachments":1}]}
PROBE restart.reopen {"old":"rpc-5","id":"rpc-5","attached":true,"pending":1,"replay":[{"sid":"rpc-5","id":"<dialog id>"}],"list":[{"id":"rpc-5","status":"open","attachments":2}]}
PROBE restart.afterClose {"list":[{"id":"rpc-5","status":"open","attachments":1}],...}
```

Confirmed by the probe and by the engine code (`senpi/modes/rpc/session-router-close.js` `close`: a close releases the caller's
attachment; only the last one finalizes, and then the answer comes after the registry removal):

1. After a gateway restart the bridge keeps the old link's attachment; reopening the path attaches again (`attached: true`, 2
   attachments), and one `close_session` leaves the session open, so `nativeMaintenanceBlocker` would answer
   `native_owner_unverified`. The service now reads the attachment count when an open answers `attached: true` and closes once per
   attachment (`attachments()`, `close()`). Only this gateway opens this path, so every attachment is its own.
2. An open sent while the previous close still finalized joined the closing session (contract run 3: a row left `closing`). The
   service now waits for a running close before it opens, and `sessionOpen` / `quiesce()` stay true / wait until the close finished.

## Fail-before

- Run 1 (`run1-fail-before.log`, before `src/accounts/service.ts` existed): all 26 unit guards fail with `Cannot find module
  '.../src/accounts/service.ts'`; the contract file fails to load. Exit 1.
- Run 2 (first implementation): 25/26 guards; contract 1/6, because the contract link never called `resumeUi()` (the bridge holds a
  link's dialog frames until then, as `src/main.ts` does at ready; test fixed) and a guard caught the interrupted log outcome
  (`update` instead of `interrupted`; code fixed). `tsc`: `PromiseWithResolvers` not in the lib (code fixed).
- Runs 3-4: contract 3/6: the attachment and closing-race defects above (code fixed); the restart test expected `["default"]` after
  a fresh login without `slotId`, but the engine adds `login-2` for such a login (todo 1 fact 3e), so that expectation was wrong and
  now says `["default", "login-2"]`.
- Run 7: the guard for a failed reconcile found that the log line lost the engine message (`engine_error`); `text()` now uses the
  sanitized detail of an `AccountsError`.
- Mutation run 1 (seed 336091865): 23 of 170 mutants survived, all guard gaps (no `changed()` assertion in some regions, busy only
  checked in the `start` region, record deletion in `finish`, reconcile and close failure logs, read error detail, dialog dispatch,
  the cancelled/failed end mapping, a configured row before an unconfigured one) plus one equivalent pair in `attachments()`
  (`count > 1 ? count : 1` vs `count >= 1 ? count : 1`). Guards were added for each; the equivalent form was removed by writing
  `Math.max(1, count)` instead of adding an exclusion. Record `.omo/evidence/mutation/web-onboarding-login-task-2-seed336091865.json`.

## Verification (pass-after)

Every run: `bun run heavy test --clean-env -- <lane>/check.sh <worktree> <files...>`; the script runs each file with `bun test` and
`bunx tsc --noEmit`, and exits 1 when any part fails.

| Run | Files | Result |
| --- | --- | --- |
| 2 | `./test/contract/maintenance-guard.contract.test.ts`, `./test/contract/generation-handoff.contract.test.ts` (gateway processes over the changed `src/main.ts` maintenance and handoff paths) | 1 pass / 1 pass |
| 8 | `./test/unit/accounts-service.test.ts`, `./test/contract/accounts-service.contract.test.ts`, `tsc` | 28 pass, 6 pass, tsc exit 0 |
| mutation 2 | `bun run heavy mutation --clean-env -- bun run test:mutation accounts-service` | seed 1342548100, 168 mutants in 16 regions, 0 survived, 0 EQUIVALENT; `.omo/evidence/mutation/web-onboarding-login-task-2-seed1342548100.json` |

Test count (todo 2): 28 unit guards + 6 contract tests + 16 mutation sentinels: 16 of 50 = 32%.

## QA scenarios

| Scenario | Result | Evidence |
| --- | --- | --- |
| Happy: fake OAuth login reaches `done`; accounts list shows it | PASS | contract "a fake OAuth login reaches done through the service": url `https://example.com/fake-login?state=<n>`, progress, select (not secret), paste input `secret: true`, `done`, `accounts()` = `["default"]`, `status().ready` true, Claude and ChatGPT first |
| Happy: the starting surface switches provider; the first login is cancelled | PASS | contract "the starter switching provider ...": engine `auth_login_end {success:false, error:"Login cancelled"}` for the fake login, then the ChatGPT route select in the view; guard `start: the starter switching provider ...` pins the order `login_cancel` before the second `login_start` on one session |
| Happy: a key set | PASS | contract "a key set ...": wrong key 400 `key_rejected` and not stored; right key answers only `{keyHint: "a91"}` (last four characters); log lines without the key |
| Failure: a login from another surface while one runs | PASS | 409 `login_in_progress` (contract and guard; another phone device too) |
| Failure: non-https URL | PASS | guard `login: a non-https or unreadable URL ...`: `http:`, `javascript:`, unparsable and non-string URLs give `failed/unsafe_url`, `login_cancel` sent, URL never shown. Not run against the engine: the fake provider only sends https and the engine is not patched (D5) |
| Failure: fake clock past 15 minutes | PASS | guard `deadline: ...`: the injected `schedule` got 900000 ms; firing it gives `failed/deadline` and `login_cancel`; a finished login ignores it |
| Failure: gateway restart mid-prompt, then a fresh login | PASS | contract "a gateway restart mid-prompt ...": a new link with the same requester id and a new service: starter sees `interrupted/gateway_restarted`, the other surface sees nothing, the saved login record is cleared, no accounts session is left, `nativeMaintenanceBlocker` answers null, then a fresh login reaches `done` |
| Maintenance is not blocked after a finished or a cancelled login | PASS | contract tests 1, 3 and 5: no accounts session in `list_sessions`, `nativeMaintenanceBlocker(...)` null with an open main session |
| Claude re-login name answered on the exact prompt text | PASS | contract "a Claude-shaped name prompt ...": the wire prompt starts with `CLAUDE_ACCOUNT_NAME_PROMPT_PREFIX` + `default;` (the prefix is re-derived from the engine by `test/unit/engine-auth-methods.guards.ts`), the service answered it, no view ever showed it, accounts stay `["default"]` |
| Secret sentinels absent | PASS | contract last test: `zgw-test-secret-7f3a91`, `zgw-test-code-55aa` and every fake token absent from the service log lines, every view snapshot, every engine frame on the gateway link, `harness.processLog()` and the isolated gateway DB files; guards check views, logs and thrown errors |

## Adversarial checks

- Foreign surface: another surface or device can neither start (409), answer (409 `prompt_gone`), cancel (409) nor see (`view` null) a login.
- Stale or forged dialog ids: 409 `prompt_gone`; a select answer outside the offered labels: 400 `invalid_answer`.
- Secrets in engine text: progress lines and failure messages go through `sanitize`; key and answer errors carry no message at all.
- Busy: every write (start, answer, key, logout, pin, remove, reset, order, test) answers 409 `accounts_busy` and sends nothing.
- Engine without auth RPC: `status()` answers `unsupported: true` instead of failing.
- Corrupt saved login record: ignored and removed, nothing sent.

## Isolation and cleanup

- `ls -A ~/.zigmini` (names), `stat -f %m ~/.omo/agent/auth.json` and the count of `zigmini` launchd agents in `~/Library/LaunchAgents`:
  identical before the first run and after the last todo 2 run (only the disk-free and fseventsd lines differ). No launchd agent was
  started (the harness starts a bridge, the engine and fake servers only).
- Disk free stayed between 94,529,992 and 96,472,040 KiB, fseventsd RSS between 9,536 and 20,272 KiB.
- After the runs: no `/tmp/zgw-test-t2-*` folder (the slot script removes its own), no process of `check.sh`, the probe or these tests.
- Production: no call to port 8700, no read of `~/.zigmini/data`, `~/.omo/agent/auth.json` contents, `~/.omo/agent/settings.json` or the
  Keychain; no real provider login.
