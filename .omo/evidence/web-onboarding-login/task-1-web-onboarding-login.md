# Todo 1 evidence: engine auth RPC through the bridge with fake providers

Plan: `.omo/plans/web-onboarding-login.md` todo 1. Branch `feat/web-onboarding-login-8bd0f0d8-t1`.

Engine under test: the contract engine of `test/fixtures/contract-engine.ts` (omo 5.1.79, build `5.1.79-zgw.17`, senpi 2026.11.18-3,
manifest revision 17), in the per-user cache folder outside the repository. Below, `senpi/` means
`<engine>/node_modules/@code-yeongyu/senpi/dist/` and `pi-ai/` means `<engine>/node_modules/@earendil-works/pi-ai/dist/`.
Nothing was read from `~/.zigmini/omo`.

Probe outputs (all values that could be secret are absent; temp paths shortened to `<os-T>` / `<os-C>`):

- `task-1-probe.ts`: the probe script (run as `bun run heavy test --clean-env -- bun .omo/evidence/web-onboarding-login/task-1-probe.ts`).
- `task-1-probe-output.txt`: second probe run (gateway-shaped accounts link, corrected prompt types). The fact table below cites it.
- `task-1-probe-first-run-output.txt`: first probe run. It found two things the second run then measured properly: the fake's
  `secret` prompts are refused over RPC, and the main session opened with no provider has no model.

## Facts

| # | Fact | Result | Evidence |
| --- | --- | --- | --- |
| 1a | `open_session` with an explicit empty `cwd` and `sessionPath` under `run/accounts`, no `zgw_conv`, is not tagged main | PASS | contract test "fact 1"; probe `fact1.list_sessions` (accounts row `role:null, conv:null`; main row `role:"main"`). Tagging only adds `zgw_role:"main"` when `zgw_conv` is present: `host/omo-bridge/bridge.ts:663-676` |
| 1b | The hub drops its frames | PASS | contract test "fact 1" feeds every accounts frame (url, progress, dialog, end) into a real `Hub`: nothing emitted, `ownsSession` false. Code: `src/hub.ts:3461-3463` (no conversation for the session id, return) |
| 1c | It does not appear in gateway session lists | PASS | gateway lists come from the hub's own conversations (`src/hub.ts:4579` is the only `sessionToConv.set`); the session is never added |
| 1d | It does not appear in housekeeping | FAIL (finding) | the engine lists it in `list_sessions` (interactive, no `zgw_role`), and `nativeMaintenanceBlocker` (`src/maintenance.ts:185-191`, called by `src/hub.ts:1307` before maintenance) answers `native_owner_unverified` while it is open; after `close_session` it answers `null`. Contract test "fact 1" and the last test pin both. Todo 2 must close the accounts session (not only cancel the login) before bridge maintenance and update, or teach the blocker this session |
| 2 | `get_auth_providers` rows `{id,name,authType,status,keyHint?,origin?}` include `anthropic-subscription`, `chatgpt-subscription`, `zgw-fake-oauth`, `zgw-fake-key` | PASS | contract test "fact 2" (both); `senpi/modes/rpc/connection-handler.js:1968-1986`. 52 rows; one row per auth type, so a provider can appear as `oauth` and `api_key`. `keyHint` is the last 4 characters of a stored literal key (`senpi/core/verify-api-key.js:85-95`). `origin` is `{kind:"builtin"}` or `{kind:"extension", extensionPath}` |
| 3a | `login_start` yields `auth_login_url`, `auth_login_progress`, then `extension_ui_request` dialogs on the calling session, answered with `extension_ui_response`, then `auth_login_end success:true` | PASS | contract test "fact 3"; order `auth_login_url, auth_login_progress, extension_ui_request/select, extension_ui_request/input, auth_accounts_changed, auth_login_end`. `login_start` answers at once (`connection-handler.js:1987-1994`); events from `startLogin` (`connection-handler.js:940-1016`); dialogs from `senpi/modes/rpc/login-prompts.js:19-44`. A select is answered with the option **label**, which the engine maps back to the id (`login-prompts.js:38-43`) |
| 3b | `login_cancel` yields `success:false` | PASS | contract test "QA cancel": `{success:false, error:"Login cancelled"}` at the select and at the paste prompt (`connection-handler.js:1995-1999`, `1006-1012`) |
| 3c | A second `login_start` of another provider does not abort the first | PASS | contract test "fact 3: a login of another provider ..." (ChatGPT started and cancelled at its route select while the fake login waits; the fake login then completes). The engine aborts only the same provider: `connection-handler.js:942` |
| 3d | Re-login with `slotId` (ChatGPT style) | PASS | contract test: `login_start {slotId:"default"}` asks the same dialogs and replaces that account (`connection-handler.js:964-994`; it calls `selectedOAuthAccount`, `senpi/core/credential-accounts.js:93-99`, which fails with `OAuth account not found: <name>` when no such account exists, first probe run `login3-slot`) |
| 3e | Claude-shaped name prompt on a later login | PASS (shape) | contract test: title starts `Name for this account (existing: default;`, placeholder `account-2`, same wording as `senpi/core/extensions/builtin/anthropic-subscription/oauth-login.js:42-57`. The fake's answer only names the fake's account; the engine's own slot naming for an extension provider adds `login-2`, `login-3` for logins without `slotId` (probe `accounts.after-wrong`). Claude's own refresh-by-name is inside the Claude extension and needs the operator-run check of todo 13 |
| 4 | A new key, a re-login and a removal each take effect on the next turn of an already-open main session, without restart or `open_session` | **FAIL (one case)** | see "Fact 4" below |
| 5 | ChatGPT browser flow accepts a pasted redirect URL as manual input | PASS (code + fake) | code: legacy route `pi-ai/auth/oauth/chatgpt-subscription.js:276-288` (prompt "Complete login in your browser, or paste the authorization code / redirect URL here:", `parseAuthorizationInput`, state checked); `siwc` route `pi-ai/auth/oauth/openai-chatgpt.js:416-423` (`manual_code` prompt, `authorizationResultFromManualInput` checks the state). Exercised with the fake's same callback shape: contract test "fact 5" (own state accepted; another login's state refused with `State mismatch`) |

### Fact 4

Observed in `task-1-probe-output.txt` (main session on the harness link, accounts session on the gateway-shaped link):

| Case | Next main turn without restart or `open_session` | Probe lines |
| --- | --- | --- |
| Removal of an API key (`logout zgw-fake-key`) | takes effect: `No API key found for zgw-fake-key.` | `t11` uses `key`, `t12` refused |
| Removal of an OAuth login (`logout zgw-fake-oauth`) | takes effect: `No API key found for zgw-fake-oauth.` | `t9` uses `access-3`, `t10` refused |
| Re-login of the same account with `slotId` | takes effect: the turn sends the new token | `t5` `access-1`, after slot re-login `t6` `access-3` |
| Re-login without `slotId` | adds an account; the main session keeps using the first account | `t5`, `t7`, `t8` keep the `default` account's token |
| New provider while main already runs another one | key is visible at once; main uses it after `set_model` (no restart, no `open_session`) | `set_model.oauth` ok, `t4` `access-1` |
| **First key while main has no usable provider (fresh install)** | **does not take effect**: main keeps model `unknown/unknown`, the turn is refused with `No API key found for the selected model.` | `main.open.model`, `s0`, `t2`, `s2` |
| ... the same, followed by `set_model` | takes effect | `main.available` lists `zgw-fake-key/fake-auth-1`, `set_model.key` ok, `t3` uses `key` |

Cause (engine, confirmed by reading and by the probe): credentials are shared live between sessions of one host process (one read
state per `auth.json`: `senpi/core/auth-storage.js:390-394`; the main session's `get_available_models` lists the new key at once),
but a session picks its model only when it is created: `senpi/core/sdk.js:166-186` (`findInitialModel` when nothing is restored). A
main session opened before any credential exists has no model (`provider: "unknown"`, message from `senpi/core/auth-guidance.js:17-19`)
and keeps it until `set_model`.

Result: fact 4 FAILS for the first-key case. Per the plan this is an operator decision (refresh through an existing RPC, here
`set_model` / `zgw.set_model` on the main session after the first usable credential, versus reopening). Nothing was patched; no fact 4
test is committed. The probe script and its output above are the record.

## Method facts derived for later todos (`src/accounts/engine-methods.ts`)

Each value is re-derived from the contract engine by `test/unit/engine-auth-methods.guards.ts`:

- Claude (`anthropic-subscription`): `browser` "Browser login (default)", `copy_code` "Copy code login (headless)"
  (`oauth-login.js:15-21`); name prompt prefix `Name for this account (existing: ` (`oauth-login.js:53`).
- ChatGPT (`chatgpt-subscription`): route select "Sign in to ChatGPT Subscription:" with `siwc` "Continue with ChatGPT" and `legacy`
  "Legacy sign-in (existing users)" (`pi-ai/providers/chatgpt-subscription.js:35-54`; a `slotId` login skips it and reuses the stored
  route, `:36-39`); legacy methods `browser` "Browser login (default)" and `device_code` "Device code login (headless)"
  (`pi-ai/auth/oauth/chatgpt-subscription.js:32-33,304-323`). Live over RPC: contract test sees the route select labels.
- Device-code-only providers (every flow notifies `device_code`, never `auth_url`): `github-copilot`, `kimi-coding`, `meta`, `xai`
  (`pi-ai/auth/oauth/load.js` loader map, `pi-ai/providers/*.js`). The engine sends only the verification URL for a device code
  (`connection-handler.js:955-957`), so these stay "terminal only (planned)" (plan D5). `radius` also has a device-code method but
  offers a browser method too.

## Other findings for todos 2, 4, 7, 9

- Login prompts of type `secret` are refused to RPC clients without secret input: `auth_login_end {success:false, error:"This client
  cannot collect a secret; use the TUI or the host's settings route."}` (`senpi/core/extensions/secret-input.js:4`; first probe run).
  No built-in OAuth flow uses that type: Claude sends untyped prompts, ChatGPT and Devin `manual_code`, GitHub Copilot `text`. Dialogs
  arrive without a `secret` field, so the gateway must mark every input secret itself (plan todo 2 already says so).
- Dialogs are retained by the bridge only on identity links (`x-zgw-connection-id`). After `login_cancel` the engine has no pending
  dialog (`get_state.pendingDialogs` is `[]`) and the bridge refuses a late answer with `unknown_extension_ui_request`
  (`host/omo-bridge/bridge.ts:644-658`): no retained dialog.
- `verify_api_key` probes `<baseUrl>/models` with the key and with a made-up control key; it says `ok:true` only when the key is
  accepted and the control is refused (`verify-api-key.js:30-80`). Wrong key: `{ok:false, reason:"rejected", status:401}`.
- `login_api_key` and `logout` answer with no data for the fake providers; `auth_accounts_changed` is published with the provider id.

## QA scenarios (todo 1)

| Scenario | Result | Evidence |
| --- | --- | --- |
| Happy: fake OAuth login completes; an already-open main session answers with the newly keyed fake provider | PASS with `set_model` (see fact 4) | contract test "fact 3" (login ends `success:true`, account `default`); probe `t3` (main answers through the fake model with the stored key after `set_model`, gate label `key`) and `t4` (`access-1`) |
| Failure: pasted code `wrong` | PASS | contract test "QA failure": `{success:false, error:"The pasted code was not accepted"}`, no `auth_accounts_changed`, account list unchanged |
| Cancel mid-dialog releases the dialog; zero retained dialogs | PASS | contract test "QA cancel": at select and at paste, `Login cancelled`, engine `pendingDialogs` `[]`, bridge refuses a late answer with `unknown_extension_ui_request` |

## Adversarial checks

- Secrets: the fake key `zgw-test-secret-7f3a91`, the fake code `zgw-test-code-55aa` and every fake access/refresh token are absent
  from `harness.processLog()`, the harness and gateway-link events, the auth gate log, and the session files of the accounts and main
  sessions (last contract test; probe `secrets`). The gate logs labels only. There is no gateway DB or `gateway.log` in this harness
  (bridge and engine only), so those two sinks are not applicable to todo 1; todo 2 checks them.
- Inherited credentials: the harness ran with `OPENAI_API_KEY` and `CLAUDE_CODE_OAUTH_TOKEN_2` set; no provider is configured at start
  (contract test "fact 2") and the value appears nowhere. The drop list is the engine's own `providerCredentialEnvNames()`
  (`pi-ai/env-api-keys.js:138`) plus numbered slots and `CLAUDE_CODE_OAUTH_TOKEN*` (guard "env").
- State mismatch: a redirect URL from another login is refused (contract test "fact 5", guard "paste").

## Verification runs

Filtered output: `task-1-runs.md`. Every run went through `bun run heavy <kind> --clean-env -- ...`.

| Run | Command | Result |
| --- | --- | --- |
| Existing harness contracts before the harness change (HEAD tree) | `bun test ./test/contract/engine-rpc-auth.contract.test.ts ./test/contract/provider-accounts.contract.test.ts` (one uses the default fake provider, one `agentDirMode: "default"`) | 7 pass, 0 fail |
| Same files after the harness change (lane worktree, same slot script) | same | 7 pass, 0 fail |
| Fail-before A (new tests + fixture, no harness option, no method module) | guards; contract | guards 0/7 pass (module missing); contract fails to load |
| Fail-before B (all new files except the harness change) | guards; contract | guards 7/8 pass, `env` fails; contract 0/11 (no `fakeAuth`) |
| After (lane worktree) | `bun test ./test/contract/accounts-rpc.contract.test.ts ./test/unit/engine-auth-methods.test.ts` | 18 pass, 0 fail (run 4) |
| Type check | `bunx tsc --noEmit` | exit 0 (run 4; run 3 found 2 errors in the new contract test, fixed) |
| Mutation | `bun run heavy mutation --clean-env -- bun run test:mutation accounts-rpc` | seed 816353901: 26 mutants in 5 regions (methods 6, gate 5, paste 5, login 8, env 2), 26 killed, 0 survived, 0 EQUIVALENT; record `.omo/evidence/mutation/web-onboarding-login-task-1-seed816353901.json`. An earlier run (seed 1282105827, 18 mutants, 0 survived) predates the `login` region; its record stays |

Test count: 18 new cases (10 contract, 8 guards) and 5 mutation sentinels: 5 of 23 = 22%.

## Isolation and cleanup

- `ls -A ~/.zigmini` (names) and `stat -f %m ~/.omo/agent/auth.json` and `ls ~/Library/LaunchAgents`: identical before (2026-12-09T12:01Z)
  and after all runs (`diff` empty). No launchd agent was started (the harness starts a bridge process only, no launchd).
- Disk free (KiB) / fseventsd RSS (KiB) before and after each heavy command stayed between 99,305,800 and 100,720,364 KiB free and
  7,056 to 16,576 KiB RSS (limits: 28 GiB free to start, 500 MB RSS).
- After the last run: no process matching `fake-oauth-provider`, `task-1-probe`, the stage scripts or `accounts-rpc`; no `/tmp/zgw-t1-*`
  folder (each stage script removed its own after checking the prefix); no heavy-slot command of this lane running. The harness
  stops its bridge, engine, fake model and auth gate and removes its temp root on `stop()` (probe output ends with `stopped true`).
- Production: only the contract engine cache and the heavy slot folder were used; no call to port 8700, no real provider login,
  no read of `~/.omo/agent/auth.json` contents, `~/.zigmini/data` or the Keychain.
