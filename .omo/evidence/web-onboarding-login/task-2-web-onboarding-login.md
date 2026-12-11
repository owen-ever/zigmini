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

## Todo 14: the first account reaches already-open sessions

Main decision (work command_seq 17, option A): when the first usable account appears, the engine's existing model command reaches
only open main and work sessions whose model is unknown; sessions with a model are untouched; no engine patch, no session reopen.

### How the model is chosen (read from the existing code first)

- The gateway sets a session model only through its own extension request `zgw.set_model` (`host/omo-bridge/model-control.ts:25`:
  checks the session's available models and persists the choice in that session only, never in the shared CLI defaults); the hub
  uses it for main and global sessions (`src/hub.ts` `setModel`, open-time sync), so the handoff uses it too.
- Which model: the saved gateway choice (`omo.model`, the one hub and work sessions open with: `src/hub.ts` `openSession`,
  `src/work.ts` `ensure`) when that session offers it; otherwise the model the engine picks for a new session
  (`senpi/core/sdk.js` `findInitialModel`), read from the accounts session reopened with today's accounts (observed in contract run 3:
  a reopened accounts session showed `zgw-fake-key/fake-auth-1` after the key was set).
- Which sessions: `list_sessions` rows with `status: open` and `context.zgw_role` `main` or `work` whose `get_state` model is missing
  or `unknown`. Agent sessions are not touched (the decision names main and work).
- When: after a successful login (the view shows `done` only after the handoff, so a done login means the next turn answers), after
  a stored key (before `setApiKey` returns), and on every `auth_accounts_changed` event (sign-ins elsewhere). Handoffs run one at a
  time; a failed handoff is logged and never fails the login. Each model set writes one line
  `accounts_model_set {"role","provider","model"}` (no account data).
- Fact 1d (maintenance) is the todo 2 session lifetime above; todo 14 adds no open session.

### Fail-before and pass-after

| Run | Command (one slot each) | Result |
| --- | --- | --- |
| 9 (fail-before, service without the handoff) | `./test/contract/accounts-model-handoff.contract.test.ts` | 0/2: first main turn after the first fake OAuth account refused `prompt: No API key found for the selected model.`; second test: main still `unknown/unknown` |
| 10 | unit, handoff contract, accounts contract, maintenance-guard, generation-handoff, tsc | contracts 2/2, 6/6, 1/1, 1/1, tsc 0; unit 31/32 (a guard sent its end event with an empty session id; guard fixed) |
| 13 (final source) | `./test/unit/accounts-service.test.ts ./test/contract/accounts-model-handoff.contract.test.ts ./test/contract/accounts-service.contract.test.ts tsc` | 32 pass, 2 pass, 6 pass, tsc exit 0 |
| 15 (guards after the region split) | unit, tsc | 32 pass, tsc exit 0 |

Contract `accounts-model-handoff` (fresh `fakeAuth` harness, a main session and a work session opened the way `WorkRouter.ensure` opens
one, both `unknown/unknown`): after the first fake OAuth sign-in both next turns answer through the fake model (auth gate labels
`access-<n>`), both sessions now run `zgw-fake-oauth/fake-auth-1`, and no `session_opened` event names either session. After a second
account (the fake key) both keep `zgw-fake-oauth` and the next main turn sends no `key` credential.

### Mutation

| Seed | Mutants | Survivors | Note |
| --- | --- | --- | --- |
| 618347296 | 202 | 2 | dispatch: a frame on the open session while no login runs had no guard (added); pick: `return null` in `parseModel`'s catch was equivalent to the fall-through (removed by restructuring the function) |
| 497319118 | 202 | 0 | final source, before the region split |
| 1094314127 | 214 | 1 | after splitting `handoff` and `pick`: the "no usable model" log line was only guarded under `pick`; a `handoff` guard case was added |
| 299680462 | 214 | 0 | final; 18 regions, 0 EQUIVALENT; record `.omo/evidence/mutation/web-onboarding-login-task-2-seed299680462.json` |

Test count, todo 14: 4 new unit guards (`handoff` x3, `pick` x1) + 2 contract tests, 2 new sentinels (`handoff`, `pick`): 2 of 8 = 25%.
Lane total (todos 2 and 14): 32 unit guards + 8 contract tests, 18 sentinels: 18 of 58 = 31%.

### QA

| Scenario | Result |
| --- | --- |
| Fresh install: main and work open, first account signed in, next turn answers without restart or open_session | PASS (contract test 1) |
| A session that already has a model keeps it when another account appears | PASS (contract test 2; guard: `m2` with a model gets no `zgw.set_model`) |
| Saved gateway model wins where offered, else the engine's pick; nothing usable sets nothing | PASS (guard `pick: ...`) |
| Agent, closing and unnamed sessions untouched | PASS (guard `handoff: the first account ...`) |
| A failed handoff never fails the login; quiesce during a handoff keeps the login interrupted | PASS (guard `handoff: sessions that all have a model ...`) |

### Resource rule and isolation for the todo 14 runs

- Stopped once (BLOCKED) when fseventsd RSS passed the earlier 500 MB rule (497,024 KiB, then 539,216 KiB); resumed on main command_seq 24
  with the new limits (fseventsd RSS 1 GiB, load 14, fseventsd CPU 50%, free disk 15 GiB). Readings before and after each resumed run:
  fseventsd RSS up to 767,472 KiB, fseventsd CPU at most 20.5%, load average at most 5.26, free disk about 97.5 million KiB.
- `ls -A ~/.zigmini` (names) and the count of `zigmini` launchd agents: unchanged.
- Production `~/.omo/agent/auth.json` mtime: 1796817319 at the start and still at the block snapshot (07:23:44 local); 1796857652
  (08:07:32 local) at the end. Confirmed by timestamps: the change happened while this lane ran nothing (between the block snapshot
  and the first resumed command at 08:20:23); every test of this lane runs on an isolated agent folder. Presumed cause (not checked):
  the production engine refreshing a sign-in token. The file was only stat-ed, never read.
- After the runs: no `/tmp/zgw-test-t2-*`, no process of this lane.

## Verifier finding 1: the accounts session closed under a running login

Finding (independent verifier, `~/Documents/zigmini-output/tmp/wol-8bd0f0d8/waves/w2/v2-verdict.json`, probe
`~/Documents/zigmini-output/tmp/wol-8bd0f0d8/v2/probe-close-during-login.log`): `enginePick` closed the accounts session whenever no
operation was in flight, also while an OAuth login ran in it. A key set or an `auth_accounts_changed` event during that login, at the
first-account moment, closed the login's session and reopened another; the view still showed `url`/`prompt`, but later answers and
`login_cancel` (also the deadline cancel) went to the new session, which runs no login (engine `connection-handler.js:408,942,1958`).

Cause (confirmed by the guard below and by the verifier's probe): the todo 14 handoff needs the engine's pick from a reopened accounts
session, and its only check was `users === 0`; a running login holds the session without being an in-flight operation.

Fix: a handoff that would need the engine's pick while a login holds the session logs `accounts model handoff deferred: a login is
running` and stops; nothing closes or reopens the session. When the engine reports the login's success, `completeLogin` marks it
`ending` (it no longer needs the session) and runs the handoff again, so the pick happens at the login's end. The saved-model path
needs no session and is not deferred.

| Run | Command (one slot each) | Result |
| --- | --- | --- |
| 16 (fail-before, guard added, service unchanged) | `./test/unit/accounts-service.test.ts` | 32 pass, 1 fail: `close_session` sent for `acc-1` (the login's session) and `acc-2` while the login ran |
| 17 (pass-after) | `./test/unit/accounts-service.test.ts ./test/contract/accounts-model-handoff.contract.test.ts ./test/contract/accounts-service.contract.test.ts tsc` | 33 pass, 2 pass, 6 pass, tsc exit 0 |
| mutation 7 | `bun run heavy mutation --clean-env -- bun run test:mutation accounts-service` | seed 432409605, 225 mutants in 18 regions (`handoff` now includes `loginHoldsSession`), 0 survived, 0 EQUIVALENT; `.omo/evidence/mutation/web-onboarding-login-task-2-seed432409605.json` |

Guard `handoff: a key set or an account change during a running login never closes the login's session; the pick waits for the
login's end` (a sentinel of the `handoff` region): during a running login with a main session without a model, a key set and an
account change event send no `close_session`, open no second session, set no model and log the deferral twice; the later answer and
the deadline's `login_cancel` go to `acc-1`; in a second rig the login's success then sets the main session's model from the
reopened session and the view shows `done`.

Resources (rule of main command_seq 24): fseventsd RSS 803,120 to 861,328 KiB, load average at most 7.42, free disk about 97.5 million
KiB; one fseventsd CPU reading of 110.1% between runs 17 and 7, 0.1% after (a single sample, not sustained).

## Verifier finding 2: a deferred model pick ran only on success

Finding (re-verifier, `~/Documents/zigmini-output/tmp/wol-8bd0f0d8/waves/w2/v2b-verdict.json`; probes
`~/Documents/zigmini-output/tmp/wol-8bd0f0d8/v2b/run.log` and `run2.log`):

- v2b-1 (high): after b5d591a8 a pick deferred under a running login ran again only in `completeLogin`. A cancelled or failed end,
  the deadline, a provider switch, quiesce and a lost engine link never ran it, so main and work sessions opened before the first
  account kept no model.
- v2b-2 (low, presumed): `expire()` could fire during the success "ending" window and mark a succeeded login failed.

Cause (confirmed by the guards below): the deferral was not recorded anywhere, and the only re-run was in the success path;
for v2b-2, the deadline stayed armed until `finish()`, after the success handoff.

Fix:

- A deferral sets `pickDeferred`; every handoff clears it when it starts.
- `release()`, where every finished login gives up its session (end events, deadline, unsafe URL, success, a reconcile), runs the
  recorded pick once nothing holds the session. During a provider switch `startLogin` holds the session, so the pick waits for the
  second login's end and never closes a running login's session.
- Quiesce closes without it (maintenance, an update or a generation handoff follows, and reopening the session would block it).
  A lost engine link does not run it; engine ready runs it after the reconcile.
- v2b-2: `completeLogin` stops the deadline when the login enters `ending`.

| Run | Command (one slot each) | Result |
| --- | --- | --- |
| 18 (fail-before, guards added, service at b5d591a8) | `./test/unit/accounts-service.test.ts` | 33 pass, 4 fail: the cancel/failed/deadline guard, the provider-switch guard, the quiesce/disconnect guard (no model set), and the success guard at `timers[0].cancelled` (v2b-2 reproduced: the deadline stayed armed while the success handoff ran) |
| 19 (pass-after) | `./test/unit/accounts-service.test.ts ./test/contract/accounts-model-handoff.contract.test.ts ./test/contract/accounts-service.contract.test.ts tsc` | 37 pass, 2 pass, 6 pass, tsc exit 0 |
| mutation 8 | `bun run heavy mutation --clean-env -- bun run test:mutation accounts-service` | seed 758633855, 223 mutants in 18 regions (`handoff` now includes `runDeferredPick` and `release`), 0 survived, 0 EQUIVALENT; `.omo/evidence/mutation/web-onboarding-login-task-2-seed758633855.json` |

New guards (sentinels of the `handoff` region):

1. Key set during a running login, then a cancelled end, a failed end or the deadline. The main session gets the engine's pick from
   a session opened after the login's session closed. The answer and the deadline's `login_cancel` reach the login's session `acc-1`.
2. Provider switch: no close and no pick while the second login runs; its cancel goes to `acc-1`, and the pick runs at its end.
3. Success: the pick runs exactly once (two handoffs in total, one deferred and one at the end), and the deadline is cancelled
   when the login enters `ending`.
4. Quiesce and a lost engine link: no pick and no reopen; the next engine ready runs it.

Resources (rule of main command_seq 24): fseventsd RSS 888,400 to 911,744 KiB; load average at most 4.27; free disk about 96.4 million
KiB. One fseventsd CPU sample of 86.3% after run 19; seven samples over the next three minutes were 0.0 to 1.0%, so not sustained.
