# web-onboarding-login - Work Plan

## TL;DR (For humans)
<!-- Fill this LAST, after the detailed plan below is written, so it summarizes the REAL plan. -->
<!-- Plain English for a non-engineer: NO file paths, NO todo numbers, NO wave/agent/tool names. -->

**Who this is for and what changes for them:** 터미널에 익숙하지 않은 새 사용자는 명령 하나만 치고, 나머지(언어, 권한 동의, 엔진 라이선스와 설치, 모델 로그인, Notion, 외부 접속, 폰 연결)는 맥 브라우저 화면에서 끝냅니다. 이미 쓰는 사용자는 로그인이 만료되거나 엔진 업데이트로 다시 로그인해야 할 때 웹이나 폰 앱의 알림과 버튼으로 다시 로그인합니다.

**What you'll get:** 첫 설치용 브라우저 화면, 웹 설정의 "모델 계정" 화면(Claude·ChatGPT를 위에, 나머지는 "기타"), 폰 앱의 계정 화면(폰에서 되는 방식만, 안 되는 이유는 도움말로 설명), 다시 로그인 알림, 웹에서 외부 접속 켜기, 바뀐 설치 문서와 설치 검사.

**Why this approach:** 엔진에 이미 로그인·계정 관리 명령이 있어서 엔진을 고치지 않고 화면만 연결합니다. 동의와 비밀 값 쓰기는 맥에서만 받고, 폰은 맥 주소가 필요 없는 방식만 엽니다.

**What it will NOT do:** 기기 코드 로그인은 이번에 열지 않습니다(엔진이 코드를 화면에 보내지 않음, 별도 작업 예정으로 기록). 원격 웹(Tailscale Serve 등)에서는 로그인하지 않고 상태만 봅니다. 자동 설치 옵션과 터미널 명령은 그대로 둡니다.

**Effort:** XL
**Risk:** High - 설치 첫 단계, 동의, 비밀 값, 엔진 세션을 함께 바꿉니다.
**Decisions to sanity-check:** 폰에서 계정 제거·순서·고정을 막는 것, LAN 연결에서 폰의 API 키 입력을 막는 것, 웹에서 외부 접속을 켜면 게이트웨이가 스스로 다시 시작하는 것.

Your next move: 계획을 확인한 뒤 구현을 시작하려면 `/ulw-execute web-onboarding-login`으로 실행합니다.

---

> TL;DR (machine): XL, High risk; browser bootstrap setup + accounts service over existing engine auth RPC + Mac-only owner guard + web/app accounts UI + re-login notices + web access app-port + fresh-install check; no engine patch (device code deferred).

## Scope
### Affected user and ideal state
**Affected user:**
- U1 first-time npm installer on their own Mac, not used to terminals. Today: `zigmini setup` asks 6+ terminal prompts (language, typed consent, license, global omo, a login loop with a long `omo` command, Notion token, external access). After: one command; a browser page opens and every step, consent and model login happens there.
- U2 the operator of an existing install (Claude and ChatGPT subscriptions, phone app). Today: re-login after an engine update needs a terminal (`/login anthropic-subscription`, improvement 423 at `docs/patch-notes-next.md:2775`). After: a notice in web and app, sign in again from the Mac web or the phone app.
- U3 the Android app user away from the Mac. Today: no account state in the app. After: account state and sign-in with methods that need no Mac-local callback; every phone limit explained by a tooltip or help line (D6).
- U4 automation and the update helper (`setup --non-interactive --engine-only`, `src/update/helper.ts:231`), `zigmini update` consent (`src/update/cli.ts`), `zigmini consent`, and the release gate `scripts/fresh-install-check.ts`. After: the same flags, the same stdin consent word, the same exit codes and the same `Engine:` line; two intentional changes in `--non-interactive` output: no global `omo` install (D4) and the gateway `/setup` URL printed instead of the `omo` + `/login` hint.
- U5 the implementer and tests: flows provable with fake providers, never touching production `~/.omo/agent/auth.json`, `~/.zigmini`, or the macOS Keychain.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | One terminal command (`zigmini setup`); then a browser page on the Mac opens by itself and finishes setup | U1 cannot use long env commands (bug 172 record `docs/patch-notes-next.md:2645`) |
| IS-2 | The browser shows engine readiness (download, license, check, ready) with progress and plain-language errors | Today only the terminal shows it (`src/cli/setup.ts:217-239`) |
| IS-3 | Every consent asked in the terminal today (permission notice, engine license) and the update permission/schema consents can be answered in the Mac web; consents are Mac-only | `src/main.ts:988-991` accepts any trusted caller, which Tailscale Serve also is |
| IS-4 | Model login in web: Claude subscription and ChatGPT subscription first, every other engine provider under "Other" from the engine's live list; methods that need a device user code are shown as "terminal only (planned)" with a tooltip | D1, D5 |
| IS-5 | Before a usable account exists the web and app say exactly what to do with one button; sending is never refused | Bug 172; consultant G32 |
| IS-6 | Any provider needing attention (Claude `needs_sign_in`, ChatGPT `signedOut`, rejected key) shows one notice with a re-login action in web and app, re-checked at every engine-ready transition and account change | Improvement 423; G21, G22 |
| IS-7 | Accounts: add, sign in again, remove (with shared-folder warning), pin, order in the Mac web; Test only for Claude accounts (it spends one short request) | Engine RPC; G24, G33 |
| IS-8 | No secret (key, token, pasted code) appears in logs, published events, session lists, API responses, the DB, or evidence; each account change writes one non-secret gateway.log line | Security rules; G13 |
| IS-9 | External access chosen in the web turns the app port on (gateway restarts itself) and leads to the phone QR | Improvements 170, 174; G18 |
| IS-10 | Existing installs keep working; accepted consents and accounts are not asked again; `--non-interactive` keeps its flags, stdin consent word, exit codes and `Engine:` line (intentional changes only: no global `omo` install, `/setup` URL instead of the `omo` hint); `--engine-only`, `zigmini consent`, `zigmini update` prompts and terminal `omo /login` behave as today | Migration; G15, G16 |
| IS-11 | Tests never touch the production home, auth.json or Keychain; fake providers prove the flows; Claude and ChatGPT get operator-run real checks; unverified providers are recorded as not verified | D1, rules; G25, G26 |
| IS-12 | Notion token can be set from the onboarding/settings as a Mac-only, write-only field | G19 |
| IS-13 | Phone app and gateway of different versions work: the app hides Accounts when the gateway lacks it | G31 |
| IS-14 | Accounts work on npm and checkout installs; page consent steps apply to npm installs | G35 (`src/consent/consent.ts:160`) |
| IS-15 | Phone scope (D6): view, sign in, sign in again, cancel own login; API key only over Tailscale or an https domain; every limit explained by a tooltip/help line | D6 |
| GAP-1 | Setup asks everything in the terminal; gateway and bridge refuse to start without consent (`src/consent/consent.ts:159-163`, `src/main.ts:106`, `host/omo-bridge/bridge.ts:23`), so the web cannot host consent | IS-1, IS-2, IS-3 |
| GAP-2 | No gateway code calls engine auth RPC; login only via terminal `omo` + `/login` (`src/cli/setup.ts:150-205`) | IS-4, IS-7 |
| GAP-3 | Web login notice is text only, counts signed-out entries as accounts (`src/model-accounts.ts:13-22`, `web/app.js:484`); app has no account state | IS-5, IS-13 |
| GAP-4 | No handling of signInRequired/signedOut/rejected keys; sign-in error text says "Run /login anthropic-subscription." (engine `anthropic-subscription/sign-in-again.js:11`) | IS-6 |
| GAP-5 | No Mac-only rule distinguishes the Mac from Tailscale Serve on the trusted listener | IS-3, IS-8 |
| GAP-6 | `/api/access` POST answers `app_port_off` when the app port is off (`src/cli/access.ts:182-185`); only `zigmini setup --access` turns it on | IS-9 |
| GAP-7 | Fresh-install release check drives setup only through stdin (`scripts/fresh-install-check.ts:849-881`) | IS-10, IS-11 |
| GAP-8 | The contract harness has only a static API-key provider (`test/contract/harness.ts:228`) | IS-11 |
| GAP-9 | Notion token has no web entry (`src/cli/setup.ts:241-262`) | IS-12 |
| GAP-10 | The app has no accounts screen and no capability check for it | IS-13, IS-15 |

### Must have
- Engine auth over the existing RPC of the pinned engine (`~/.zigmini/omo/5.1.79-zgw.12/node_modules/@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js:920-1012,1925-2060`): `get_auth_providers`, `login_start`, `login_cancel`, `login_api_key`, `verify_api_key`, `logout`, `get_provider_accounts`, `account_pin`, `account_remove`, `account_reset`, `account_order`, `test_provider_account`; events `auth_login_url`, `auth_login_progress`, `auth_login_end`; prompts as `extension_ui_request` dialogs on the calling session.
- A dedicated gateway accounts session; its dialogs never become inbox cards; login URLs, prompts and answers never go through `publish` (`src/main.ts:1241`), only through guarded polling by the surface that started the login.
- Provider list read live from `get_auth_providers`; fixed in the gateway only: the ordering of `anthropic-subscription` and `chatgpt-subscription`, and the device-code method ids (ChatGPT `Device code login (headless)` id in `bundle/chunks/chatgpt-subscription.js`, plus any device-code-only provider ids) derived by todo 1 and pinned by a test that re-derives them from the installed engine.
- Mac-only rule (`macOnly`): trusted listener AND loopback Host (`localhost`, `127.0.0.1`, `::1`) AND, when the request carries browser headers (Origin, Referer or Sec-Fetch-Site), the owner guard (`src/agent/tool-permissions.ts:1457-1521`). Header-less local callers (CLI, curl on the Mac) stay allowed, so `zigmini update` keeps working.
- Capability probe `auth_rpc` at install plus runtime detection of "Unknown command".
- `zigmini setup` interactive path = minimal terminal + browser bootstrap page; non-interactive and engine-only paths unchanged.
- No global `omo` install in new setups (D4).
- Tooltips/help lines for every phone limit (D6) and for "terminal only (planned)" device-code methods (D5).
- Docs in English and Korean pairs; after todo 13 the orchestrator writes the CHANGELOG line saying which providers were really verified and that device code is not yet supported.

### Must NOT have (guardrails, anti-slop, scope boundaries)
- No engine patch in this plan (D5). The device-code user-code patch is a separate patch-note item.
- No copied provider catalog; no reading of `auth.json` for sign-in state (only `providerCount` stays for `/api/health.providers`).
- No login, key, account change, consent, license, Notion or access write from the remote web front host (Tailscale Serve name or the owner's domain); front host gets `GET /api/accounts/status` only.
- No account remove/pin/order from the phone (D6); no API key from the phone over LAN http (D6).
- No OmO service account sign-in (closed in omo-ai 5.1.79: `omo-ai/bin/lib/service-auth.generated.js:133,236`).
- No write under the install home before consent (G1): before consent the CLI only reads package files, binds a loopback port and runs `open`.
- No reading or writing of production `~/.omo/agent/auth.json`, `~/.zigmini/data`, or the macOS Keychain by tests or QA; no real `claude auth` run by automated tests; no real-account login by agents.
- No change to the flags `--non-interactive`, `--engine-only`, `--accept-license`, `--access`, `--domain`, `--agent-dir`, `--notion-token-file`, `--lang`; no change to the `--non-interactive` stdin consent word, exit codes or `Engine:` line; no change to `--engine-only` output or to the `zigmini consent` and `zigmini update` prompts. The only intentional `--non-interactive` output changes are: no global `omo` install (D4) and the gateway `/setup` URL instead of the `omo` + `/login` hint.
- No uninstall or overwrite of an existing global `omo`.
- No new timeout, retry or cap without its evidenced cause written next to it (the only new one: the 15-minute gateway login deadline, cause: an abandoned prompt blocks bridge maintenance `host/omo-bridge/bridge.ts:197`; equals the longest engine deadline, ChatGPT 15 minutes).
- No deletion of existing guard tests to go green; replace them with guards for the new behavior.
- No changes to Git security guard rules, scan baselines or allowlists; no permission-notice text change (G34).
- No version bump, release, npm publish or production update.

## Verification strategy
> Zero human intervention - all acceptance criteria are agent-executed. The operator-run real-account checks (todo 13) are listed separately as operator steps, as D1 requires; they are not acceptance criteria of any implementation todo.
- Test decision: TDD for server and CLI logic (guards, login state machine, routes, setup branching, attention rule): write the failing test first and keep its failing run in evidence; tests-after with guard tests for UI rendering. Framework: `bun test` (unit `test/unit/*.test.ts` + `*.guards.ts`, contract `test/contract/*.contract.test.ts` via `test/contract/harness.ts`), e2e `test/e2e`, mutation `test/mutation/*.test.ts` via `bun run test:mutation` (`scripts/mutation-run.ts`), Android `./android/build.sh test`.
- Mutation rule: at least 20% of new test cases in each todo are mutation sentinels with a fresh random seed per run; record seed, mutants, survivors and EQUIVALENT reasons in `.omo/evidence/web-onboarding-login/`. Targets: bootstrap page server, Mac-only guard, accounts login state machine, attention rule, accounts routes, web accounts view, Android accounts view. Not in CI.
- Heavy commands only via `bun run heavy <kind> --clean-env -- <cmd>` (kinds test, mutation, android), detached with a completion monitor; measure disk and fseventsd before and after.
- Isolation: temp `ZIGMINI_HOME`/`ZGW_HOME`, isolated `ZGW_PORT`, an isolated launchd label prefix `ZIGMINI_LAUNCHD_PREFIX=com.zigmini.qa-<id>` for every step that starts launchd agents (todo 6 QA, todo 12, todo 13; default `com.zigmini` would replace the production agents, `src/runtime/paths.ts:14,139`; precedent `scripts/fresh-install-check.ts:286,306`; record `~/Library/LaunchAgents` before/after), isolated agent dir (harness `test/contract/harness.ts:175`); the harness drops provider credential environment variables for account tests; fake provider ids only. Before/after each run record that nothing new appeared under `~/.zigmini` (except `~/.zigmini/heavy-slots`) and that production `~/.omo/agent/auth.json` mtime is unchanged.
- Secret sentinels: fake key `zgw-test-secret-7f3a91` and fake code `zgw-test-code-55aa` must not appear in gateway.log, `harness.processLog()`, any API response body, any published event, or the isolated DB.
- Timeouts and deadlines: injected clocks only; no sleeps.
- Browser QA order: 1) Aside CLI (`aside exec` / `aside repl`; never `aside help`), 2) BrowserSkill (`bsk`), 3) an owned headless Chrome with `--mute-audio` and a fresh profile. Own background tabs only; close them; record the engine used and why a higher rank failed. No Bun.WebView/WebKit. Desktop and phone widths.
- Docs: checked by reading against behavior; only machine-read values (for example the `Engine:` line parsed by `scripts/fresh-install-check.ts:880-881`) are pinned by tests.
- Evidence: `.omo/evidence/web-onboarding-login/task-<N>-web-onboarding-login.<ext>` (outside ulw-loop).
- Pre-dev-merge gate: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`, `bun run heavy mutation --clean-env -- bun run test:mutation`, `bun run heavy android --clean-env -- ./android/build.sh test`, and `zigmini scan` exit 0 with `SECURITY_SCAN_SUMMARY didScan:true total 0`.

## Execution strategy
### Parallel execution waves
- Wave 1: todo 1 (engine diagnosis + fake providers), todo 3 (Mac-only guard), todo 5 (capability probe). Disjoint files.
- Wave 2: todo 2 (accounts service; needs 1), todo 6 (bootstrap page; needs 3 for the guard helpers and 5 because both edit `src/engine/install.ts`).
- Wave 3: todo 4 (routes; needs 2, 3), todo 8 (attention notices; needs 2; edits `src/hub.ts`, `src/protocol.ts`).
- Wave 4: todo 12 (web access turns on the app port; needs 3, and 4 because both edit `src/main.ts`), todo 9 (Android; needs 4, 8).
- Wave 5: todo 7 (web UI; needs 4, 6, 8, 12).
- Wave 6: todo 10 (docs; needs 7, 9, 12), todo 11 (fresh-install check + e2e; needs 6, 7).
- Wave 7: todo 13 (operator real-account check; needs 11).

### Dependency matrix
| Todo | Writes (files, shared state) | Depends on (reason) | Blocks |
| --- | --- | --- | --- |
| 1 | `test/fixtures/fake-oauth-provider.ts`, `test/contract/harness.ts` (option `fakeAuth`, credential env drop), `test/contract/accounts-rpc.contract.test.ts`, `src/accounts/engine-methods.ts`, `test/unit/engine-auth-methods.guards.ts`, evidence | - | 2, 4, 7, 9 |
| 2 | `src/accounts/service.ts`, `src/accounts/types.ts`, `src/main.ts` (event tap, maintenance/update hooks), tests | 1 (session behavior, prompt shapes) | 4, 8 |
| 3 | `src/owner-guard.ts`, `src/agent/tool-permissions.ts` (public `ownerRefusal`), `src/main.ts` (update consent, confirmSchema, access guard), `web/app.js` (owner headers on the schema request, consent card and access form), tests | - | 4, 6, 7, 12 |
| 4 | `src/accounts/api.ts`, `src/main.ts` (routes, health), `src/model-accounts.ts`, tests | 2, 3 | 7, 9 |
| 5 | `src/engine/compat.json`, `src/engine/install.ts` (probe), tests | - | 6 |
| 6 | `src/cli/setup.ts`, `src/cli/onboarding-server.ts`, `src/cli/messages.ts`, `src/cli/doctor.ts`, `src/consent/consent.ts`, `src/engine/install.ts` (`onPhase`, abort), `web/onboarding-bootstrap/*`, tests | 3 (guard helpers), 5 (same file) | 7, 11 |
| 7 | `web/index.html`, `web/app.js`, `web/accounts.js`, `web/onboarding.js`, `web/i18n/accounts.js`, `web/style.css`, `src/main.ts` (`/setup`, notion route), tests | 4, 6, 8, 12 | 10, 11 |
| 8 | `src/hub.ts`, `src/protocol.ts`, tests | 2 | 7, 9 |
| 9 | `android/app/.../ui/AccountsSettings.kt`, `ui/Screens.kt`, `AppModel.kt`, `android/core/.../strings/*`, tests | 4, 8, 1 (method ids) | 10 |
| 10 | README/operator/manual/second-mac-check/android README (+ `.ko.md`), `src/cli/messages.ts:11` text if it names terminal login | 7, 9, 12 | F1-F4 |
| 11 | `scripts/fresh-install-check.ts`, `test/e2e/web-onboarding.*`, evidence | 6, 7 | 13 |
| 12 | `src/cli/access.ts`, `src/cli/launchd.ts`, `src/cli/messages.ts`, `web/app.js` (access form), `src/main.ts` (restart hook passed to `handleAccessApi`, `src/main.ts:866`), tests | 3 (`macOnly` guards the access route first), 4 (same file `src/main.ts`) | 7, 10 |
| 13 | evidence only | 11 | F1-F4 |

## Todos
> Implementation + Test = ONE todo. Never separate.
<!-- APPEND TASK BATCHES BELOW THIS LINE WITH edit/apply_patch - never rewrite the headers above. -->
- [x] 1. Prove engine auth RPC behavior with fake providers and record the method facts
  Recommended task executor category: deep-low - reads engine code and settles facts by running the isolated harness.
  What to do / Must NOT do:
  - Add `test/fixtures/fake-oauth-provider.ts`, an engine extension loaded through the harness `extensions` option (`test/contract/harness.ts:80,207-224`; precedent of an extension OAuth provider: engine `core/extensions/builtin/cursor-cli-oauth/oauth-login.js:137`). It registers `zgw-fake-oauth` whose login (a) emits an auth URL `https://example.com/fake-login?state=<n>`, (b) one progress line, (c) a `select` prompt with `browser` and `manual`, (d) for `manual` an `input` prompt for a pasted code, (e) a name prompt on re-login shaped like Claude's (engine `anthropic-subscription/oauth-login.js:41-57`), (f) supports `slotId` re-login like ChatGPT (`connection-handler.js:964-994`), and (g) stores a credential only when the pasted code equals `zgw-test-code-55aa`. Add `zgw-fake-key` whose verification accepts only `zgw-test-secret-7f3a91`. Harness option `fakeAuth: true` loads it and starts with no usable provider at all (no `FAKE_PROVIDER` key either; write empty providers and auth as the existing `q03` branch does, `test/contract/harness.ts:228`); both `zgw-fake-*` providers serve the fake model that answers chat turns once signed in; and drops provider credential environment variables from the bridge environment (`test/contract/harness.ts:105-110`, `test/fixtures/production-env.ts:7-12`). If an extension cannot emit these shapes, build the same behavior as a harness-only engine fixture and record why.
  - Add `test/contract/accounts-rpc.contract.test.ts` proving through the real bridge and the pinned engine: 1. `open_session` with an explicit empty `cwd` and `sessionPath` under the harness `run/accounts` and no `zgw_conv` is not tagged main (`host/omo-bridge/bridge.ts:661-684`), is dropped by the hub (`src/hub.ts:3462-3463`), and does not appear in gateway session lists or housekeeping; 2. `get_auth_providers` rows `{id,name,authType,status,keyHint?,origin?}` include `anthropic-subscription`, `chatgpt-subscription`, `zgw-fake-oauth`, `zgw-fake-key`; 3. `login_start` for `zgw-fake-oauth` yields `auth_login_url`, `auth_login_progress`, then `extension_ui_request` dialogs on that session (methods per engine `modes/rpc/login-prompts.js:26,38`) answerable with `extension_ui_response`, then `auth_login_end success:true`; `login_cancel` yields `success:false`; a second `login_start` of another provider does not abort the first (`connection-handler.js:408,942`); 4. Propagation on an already-open main session (G6): first key for a new provider, re-login, and removal each take effect on the next main turn without restart or `open_session`; 5. ChatGPT browser flow accepts a pasted redirect URL as manual input (engine `@earendil-works/pi-ai/dist/auth/oauth/chatgpt-subscription.js:277`), read from code and, where possible, exercised with the fake provider's same callback shape.
  - Add `test/unit/engine-auth-methods.guards.ts` that reads the installed pinned engine files and derives: the ChatGPT method ids and labels ("Browser login (default)", "Device code login (headless)"), the Claude method ids (`browser` and "Copy code login (headless)", `anthropic-subscription/oauth-login.js:15-21,135-142`), and every provider whose only login path emits `onDeviceCode` (pi-ai oauth providers, for example `github-copilot.js:298`, `xai.js:96`, `radius.js:174`). Export the derived ids from a small module `src/accounts/engine-methods.ts` consumed by todos 2, 4, 7, 9; the guard fails when the installed engine changes them.
  - Write `.omo/evidence/web-onboarding-login/task-1-web-onboarding-login.md` with every fact, PASS/FAIL, and engine file:line.
  - If fact 4 fails for any case: record the engine file:line that keeps per-session credentials, implement nothing further, and report to main; the plan's gateway-side fix choice (refresh the main session's registry through an existing RPC versus reopening) is then an operator decision. Do not patch the engine (D5).
  - Must NOT log in to any real provider; must NOT read production `auth.json` or the Keychain.
  Closes: GAP-2, GAP-8
  Parallelization: Wave 1 | Blocked by: - | Blocks: 2, 4, 7, 9
  References: `test/contract/harness.ts:79-80,105-110,171-247,495`; `test/fixtures/production-env.ts:7-12`; engine `modes/rpc/connection-handler.js:325-328,404-408,920-1012,1925-2060`, `modes/rpc/login-prompts.js:26-38`, `modes/rpc/method-classes.js:1-30`, `core/auth-storage.js:101,391-393,954-970`, `core/extensions/builtin/anthropic-subscription/account-events.js:1-16`; `host/omo-bridge/bridge.ts:113,286-300,396-403,661-684`; `src/hub.ts:1196,3459-3463`; `src/main.ts:366-369`.
  Acceptance criteria: `bun run heavy test --clean-env -- bun test test/contract/accounts-rpc.contract.test.ts test/unit/engine-auth-methods.guards.ts` passes; the evidence file lists facts 1-5 with PASS and file:line; mutation sentinels `test/mutation/accounts-rpc.test.ts` >= 20% of new cases, fresh seed, zero survivors.
  QA scenarios: happy - fake OAuth login completes, an already-open main session answers with the newly keyed fake provider; failure - pasted code `wrong` yields `auth_login_end success:false` and no credential; cancel mid-dialog releases the dialog and the bridge reports zero retained dialogs. Evidence `.omo/evidence/web-onboarding-login/task-1-web-onboarding-login.md`.
  Commit: Y | test(accounts): prove engine auth RPC through the bridge with fake providers

- [x] 2. Add the gateway accounts service on a dedicated engine session
  Recommended task executor category: unspecified-high - multi-file server feature with a state machine.
  What to do / Must NOT do:
  - New `src/accounts/service.ts` (+ `src/accounts/types.ts`): `AccountsService` with `providers()`, `accounts(provider)`, `status()`, `startLogin(provider, {slotId?, surface: "mac"|"device", deviceId?})`, `view(surface, deviceId?)`, `answer(dialogId, value|{cancelled:true})`, `cancelLogin()`, `setApiKey(provider, key, region?)` (`verify_api_key` then `login_api_key`; returns only `keyHint`), `logout`, `pin`, `remove`, `reset`, `order`, `test` (Claude CLI accounts only, G24), and `onEvent(frame): boolean` consuming the accounts session's frames (`auth_login_*`, its `extension_ui_request`, account change events from todo 1).
  - One login at a time gateway-wide (prompts carry no provider marker): the surface (and device id) that started the running login may start another provider, which first calls `login_cancel` for the running one explicitly (engine aborts only the same provider, `connection-handler.js:942`); any other caller gets 409 `login_in_progress`.
  - Login view phases `starting|url|prompt|done|failed|interrupted`; only `https:` URLs (else `failed/unsafe_url`); prompts shown verbatim (engine English) with a `secret: true` marker for every input; view visible only to the surface (and device id) that started it.
  - Re-login: Claude - answer the engine's name prompt with the existing account name automatically, matched on the exact prompt text pinned by a contract test (G23); ChatGPT - `login_start {slotId}`.
  - Deadline 15 minutes from `startLogin` with an injectable clock (cause: an abandoned prompt blocks bridge maintenance, `host/omo-bridge/bridge.ts:197`; equals the longest engine deadline `pi-ai/.../chatgpt-subscription.js:31`); call `cancelLogin()` before bridge maintenance, update start and generation handoff (`src/update/request.ts:172`), and answer account writes 409 `accounts_busy` during those.
  - Session: open lazily `open_session {cwd: <home>/run/accounts<slot suffix>/, sessionPath: <home>/run/accounts<slot suffix>/session.jsonl}` (slot suffix rule `src/runtime/paths.ts:130`), no `zgw_conv`. Wire `if (accounts.onEvent(e)) return;` before `work.onEvent` (`src/main.ts:366-367`).
  - Restart mid-login: reopen the same `sessionPath`, accept replayed dialogs (`host/omo-bridge/bridge.ts:286-300`), phase `interrupted`, reconcile with `get_auth_providers`.
  - Attention rule for all providers (G21): `needs_attention` when `get_provider_accounts` reports `signIn: "needs_sign_in"`, `signedOut`, or an auth block (`auth_error`, disabled) (engine `core/credential-accounts.js:24-31,83`). Usable = provider configured and not needing attention (G32).
  - Runtime detection (G17): an "Unknown command" answer to `get_auth_providers` sets `status().unsupported = true`.
  - Account change log: one `gateway.log` line `accounts_change {surface, device?, provider, action, outcome}` without names, keys or emails (G13).
  - Must NOT put keys, pasted codes, tokens, emails or org names in logs, events, errors or the view; must NOT create inbox cards for accounts-session dialogs; must NOT read `auth.json`.
  Closes: GAP-2, GAP-4 (state)
  Parallelization: Wave 2 | Blocked by: 1 | Blocks: 4, 8
  References: todo 1 evidence and `src/accounts/engine-methods.ts`; `src/main.ts:366-369`; `src/hub.ts:154-168` (redaction helper), `src/hub.ts:3459-3463,3689`; `src/model-accounts.ts:8-25`; `src/omo/client.ts`; `src/update/request.ts:117-172`; `host/omo-bridge/maintenance.ts:31-37`; engine `anthropic-subscription/oauth-login.js:41-57,139-142,295-300`, `claude-cli-auth.js:4`.
  Acceptance criteria: `test/unit/accounts-service.test.ts` + `.guards.ts` cover every phase, 409 rules, provider switch cancel, https-only, deadline with fake clock, maintenance cancel, restart `interrupted`, attention rule table, unsupported engine, Claude re-login name answer, secret sentinels absent from captured logs/events; contract test with `fakeAuth` drives a full login and a key set; mutation sentinels `test/mutation/accounts-service.test.ts` >= 20%, zero survivors.
  QA scenarios: happy - fake OAuth login reaches `done`, accounts list shows it; the starting surface switches provider and the first login is cancelled; failure - a login from another surface while one runs -> 409, non-https URL `failed/unsafe_url`, fake clock past 15 minutes -> `failed/deadline` and `login_cancel` sent, gateway restart mid-prompt -> `interrupted` then a fresh login works. Evidence `.omo/evidence/web-onboarding-login/task-2-web-onboarding-login.md`.
  Commit: Y | feat(accounts): drive engine login and accounts from a dedicated session

- [x] 3. Add the Mac-only rule on top of the existing owner guard
  Recommended task executor category: deep-low - security boundary added at the route layer without moving existing guard code.
  What to do / Must NOT do:
  - Keep the owner checks where they are (`src/agent/tool-permissions.ts:1457-1521`, private `webRefusal` and `AgentToolClients.principal`; `src/attachments/api.ts:20-94` untouched) so their mutation anchors (`test/unit/agent-tool-client-origin.guards.ts:13`) stay valid. Add one public method `AgentToolClients.ownerRefusal(req, context)` that returns the existing `webRefusal` result or the `principal` failure, without changing either.
  - New `src/owner-guard.ts` with `macOnly(req, trusted, clients)`: trusted listener AND Host name in the loopback set (`localhost`, `127.0.0.1`, `::1`) using `hostName` from `src/gateway-hosts.ts`; if the request has Origin, Referer or Sec-Fetch-Site, it must also pass `clients.ownerRefusal`; header-less local callers pass; a request carrying a proxy header (`X-Forwarded-For`, `X-Forwarded-Host`, `Forwarded`, or any `Tailscale-User-*`) is refused even with a loopback Host, because Tailscale Serve forwards the client's Host header. Refusal 403 `mac_only` with a bilingual message.
  - Apply `macOnly` in `src/main.ts` before the handlers: `POST /api/update/consent` (`src/main.ts:988-991`), `POST /api/update` when the body has `confirmSchema: true` (`src/main.ts:983-987`, `src/update/request.ts:123`; the app port then gets 403 `mac_only` and the app shows the server message), and `POST /api/access` before `handleAccessApi` (`src/cli/access.ts` and its `foreignOrigin`, `:159-164`, stay unchanged, so `test/unit/cli-access.guards.ts:220-233,358` stay valid).
  - Make the three browser callers pass the owner guard by sending the owner client header, cookie and page nonce through the existing issuance (`web/app.js:1256-1267`): the update request with `confirmSchema` from `requestUpdate()` (`web/app.js:5147-5148`, re-called by the schema branch `:5163-5166`), the update consent card (`web/app.js:5157`) and the access form (`web/app.js:5240`).
  - Must NOT change any other existing route's response.
  Closes: GAP-5
  Parallelization: Wave 1 | Blocked by: - | Blocks: 4, 6, 7, 12
  References: `src/agent/tool-permissions.ts:1457-1521`; `test/unit/agent-tool-client-origin.guards.ts:13`; `test/unit/cli-access.guards.ts:220-233,358`; `web/app.js:1256-1267,5143-5170,5240`; `src/gateway-hosts.ts` (`hostName`, `gatewayHostNames`); `src/main.ts:495-500,831` (`maintenanceAuth` precedent), `988-991,1230-1238`; `src/cli/access.ts:155-185`; `src/update/cli.ts`; `docs/operator.md:705`.
  Acceptance criteria: existing tool-permission, attachment, access and update tests (including `test/unit/cli-access.guards.ts` and `test/unit/agent-tool-client-origin.guards.ts`) green unedited; web unit test with a fake fetch asserts the owner header is sent on the `confirmSchema` update request, the consent card and the access form; new `test/unit/owner-guard.test.ts` table: loopback Host + owner headers -> allow; loopback Host header-less -> allow; Tailscale front Host with browser headers on the trusted listener -> 403 `mac_only`; loopback Host with `X-Forwarded-For` or `Tailscale-User-Login` and no browser headers -> 403 `mac_only`; app listener -> 403; foreign Origin -> 403; contract check that `zigmini update` with stdin `동의\n` still reaches HTTP 202; `confirmSchema` from the front host -> 403; mutation sentinels `test/mutation/owner-guard.test.ts` >= 20%.
  QA scenarios: happy - curl `POST /api/update/consent` with `Host: 127.0.0.1:<port>` and no browser headers on an isolated gateway is accepted; real browser (Aside -> bsk -> headless Chrome) on `http://127.0.0.1:<port>` submits the update consent card and the access form successfully; on an isolated gateway with a stub update source that needs a schema confirmation, the Mac web schema "Continue" request is not refused by `macOnly` (status is not 403 `mac_only`) and the update proceeds to `started`; failure - same requests with `Host: front.example.net` and `Origin: https://front.example.net` -> 403 `mac_only` (`front.example.net` stands for the Tailscale Serve name). Evidence `.omo/evidence/web-onboarding-login/task-3-web-onboarding-login.txt`.
  Commit: Y | feat(security): add the Mac-only rule for consent and access writes

- [x] 4. Add accounts routes for the Mac web, approved phones and remote status
  Recommended task executor category: unspecified-high - route layer over the service with three caller classes.
  What to do / Must NOT do:
  - New `src/accounts/api.ts`, routed from `routeApi` (`src/main.ts:1038`):
    - Mac web (`macOnly`): `GET /api/accounts`, `POST /api/accounts/login {provider, slotId?}`, `GET /api/accounts/login`, `POST /api/accounts/login/answer {dialogId, value|cancelled}`, `POST /api/accounts/login/cancel`, `POST /api/accounts/key {provider, key, region?}`, `POST /api/accounts/{logout,pin,remove,reset,order,test}`.
    - Approved phones on the app listener (`appPortGate`, `src/enroll.ts`): `GET /api/app/accounts`, `POST /api/app/accounts/login`, `GET /api/app/accounts/login`, `POST /api/app/accounts/login/answer`, `POST /api/app/accounts/login/cancel`, `POST /api/app/accounts/key`. Phone logins use only phone-safe methods from `src/accounts/engine-methods.ts`: Claude "Copy code login (headless)" and ChatGPT browser flow finished by pasting the redirect address; the server answers the method `select` with the phone-safe option; a provider with no phone-safe method returns 409 `mac_only_method`. `POST /api/app/accounts/key` returns 409 `key_needs_secure_link` unless the saved access is `tailscale` or an `https` domain (`src/cli/access.ts:67,73`). No remove/pin/order/reset/test routes for phones (D6).
    - Device-code-only providers (todo 1 list) on any surface: 409 `device_code_unsupported`; the UI shows "terminal only (planned)".
    - Everyone the host guard admits, including the front host: `GET /api/accounts/status` -> `{ready, unsupported, providers:[{id, name, state: "ok"|"needs_attention"|"none"}]}`; no URLs, codes, emails or keys.
  - Every POST body read once; `Cache-Control: no-store`; keys never echoed (only `keyHint`); `/api/health` gains `accounts: {ready, needsAttention}` next to `providers` (`src/main.ts:1058`), `providers` unchanged.
  - Accounts routes work on every install kind (npm and checkout, G35).
  - Must NOT expose any write route to the front host or unapproved devices.
  Closes: GAP-2, GAP-3, GAP-5
  Parallelization: Wave 3 | Blocked by: 2, 3 | Blocks: 7, 9
  References: `src/main.ts:798-1002,1038-1070,1241`; `src/enroll.ts` (`appPortGate`); `src/devices.ts:63-77`; `src/cli/access.ts:60-80`; `src/model-accounts.ts:13-27`; todo 1 evidence.
  Acceptance criteria: `test/unit/accounts-api.test.ts` route table (each route x {Mac loopback, Mac header-less, front host, approved phone on tailscale, approved phone on lan, unapproved device, foreign Origin} x install kind {npm, checkout}) with exact status codes; contract test logs in `zgw-fake-oauth` via Mac routes and via phone routes (manual method), sets `zgw-fake-key` via Mac and via phone-on-tailscale, refuses phone-on-lan with 409 `key_needs_secure_link`; secret sentinels absent from every captured body and event; mutation sentinels >= 20%.
  QA scenarios: happy - curl Mac full login; phone manual login; on two `zgw-fake-oauth` accounts run pin, order, reset and remove, re-reading `GET /api/accounts` after each and checking the change; `test` on a non-Claude account answers 409 `test_unsupported`; failure - front host POST `/api/accounts/login` -> 403, phone DELETE-style `remove` -> 404 (no route), device-code-only provider -> 409 `device_code_unsupported`. Evidence `.omo/evidence/web-onboarding-login/task-4-web-onboarding-login.txt`.
  Commit: Y | feat(accounts): add account routes for Mac web, phone app and status

- [x] 5. Add the auth_rpc engine capability probe
  Recommended task executor category: quick - one probe following the existing pattern.
  What to do / Must NOT do:
  - Add `"auth_rpc"` to `capabilities` in `src/engine/compat.json` and a probe in `CAPABILITY_PROBES` (`src/engine/install.ts:204-250`): `get_auth_providers` on the smoke session returns an array `providers`; `login_cancel {provider: "zgw-probe-none"}` succeeds (`connection-handler.js:1958-1961`). Never call `login_start`.
  - Must NOT bump the pinned engine version.
  Closes: GAP-2 (install guard)
  Parallelization: Wave 1 | Blocked by: - | Blocks: 6
  References: `src/engine/install.ts:204-260,376-402`; `src/engine/compat.json`; `src/update/helper.ts:229` (probe runs only on engine change; runtime detection is in todo 2).
  Acceptance criteria: unit tests with a fake command: true on the expected shape, false on a missing array or a failed command; existing engine-install tests green; one mutation sentinel per branch.
  QA scenarios: happy - `smokeEngine` against the pinned engine in an isolated home passes with `auth_rpc`; failure - fake command without `providers` -> `engine_capability_missing:auth_rpc`. Evidence `.omo/evidence/web-onboarding-login/task-5-web-onboarding-login.txt`.
  Commit: Y | feat(engine): require the auth RPC capability at install

- [x] 6. Replace the interactive terminal wizard with a browser bootstrap page
  Recommended task executor category: deep-low - CLI flow, consent and install sequencing.
  What to do / Must NOT do:
  - Interactive `zigmini setup` (no `--non-interactive`, no `--engine-only`): after the platform check (`src/cli/setup.ts:319-323`), if consent is valid, the license receipt exists and the engine is installed, skip the page and go to the gateway `/setup`. Otherwise start `src/cli/onboarding-server.ts`: `Bun.serve` on `127.0.0.1` port 0 (never the web port), one setup at a time via a pid lock in the OS temp dir (the home is off limits before consent, G1/G2), a random one-time token in the opened URL exchanged for an HttpOnly SameSite=Strict cookie named `zgw_setup` (different from the gateway's), every request checked with exact loopback Host, Origin, Sec-Fetch-Site and a custom header (owner-guard helpers from todo 3). Print the URL; run macOS `open <url>` unless `--no-open` (new flag) or `open` fails; when `SSH_CONNECTION` is set or `open` fails also print `ssh -L <port>:127.0.0.1:<port>` and the `--non-interactive` alternative (G5).
  - Page `web/onboarding-bootstrap/`: language (kept in memory until consent, G1), permission notice in the chosen language via `localize` (`src/cli/messages.ts:146-148`) with the typed word `동의` as in the update card (`web/app.js:5154-5157`, `src/update/request.ts:214`) writing the same record as `zigmini consent` (`src/consent/consent.ts:94,102,199`); engine license accept writing the same receipt (`src/engine/install.ts:181`); engine install with progress from a new `onPhase(phase)` callback and an `AbortSignal` on `installEngine` (`src/engine/install.ts:376`). Decline -> exit 3 (`src/consent/consent.ts:13`), nothing written.
  - After consent and install the CLI runs the remaining steps without prompts: dirs/secrets, token, config.env merge (`ZGW_OMO_PERMISSION_PRESET=full-access`), voice off, `startCommand` and ready wait; the page polls its own server then navigates to `http://127.0.0.1:<web port>/setup`; the CLI exits 0.
  - SIGINT/SIGTERM (G4): abort the install, remove `.smoke-*` and `*-install-*` under `<home>/omo`, close the server, print what was done, exit 130; the page shows "setup stopped, run `zigmini setup` again".
  - On the browser-page path only (interactive `--engine-only` keeps its prompts), remove interactive terminal prompts: language (`setup.ts:310-318`; `--lang` stays), license (`--accept-license` stays), global omo install and the login loop (`setup.ts:161-205`, D4; `loginHint` with the pinned engine, `setup.ts:150`, stays only as the terminal alternative shown by `zigmini doctor`, not by setup), Notion (`--notion-token-file` stays), access (`--access/--domain` stay).
  - `--non-interactive` stays exactly as today (consent word from stdin, same exit codes `src/cli/setup.ts:31-32`, same `Engine:` line parsed by `scripts/fresh-install-check.ts:880-881`), and prints the gateway `/setup` URL for login. `--engine-only` never serves a page or opens a browser (G16).
  - `gateMessage` (`src/consent/consent.ts:151-153`) names `zigmini setup` (opens the page) and keeps `zigmini consent`; `zigmini doctor`/`status` login hints point to the web accounts page (G20).
  - Install kinds (G35): the page's consent step applies to npm installs; a checkout install (where `startRefusal` returns null, `src/consent/consent.ts:160`) skips it.
  - Replace `test/unit/setup-wizard.*`, `cli-setup.*`, `setup-hint.*` guards for the removed prompts and the exact `gateMessage` guard (`test/unit/consent.guards.ts:108-109`) with guards for the new behavior; `test/unit/consent.test.ts:110-117,157-163` stay green unedited.
  - Must NOT touch `src/update/helper.ts:231` or the `zigmini consent` / `zigmini update` prompts.
  Closes: GAP-1, GAP-7 (CLI side), GAP-9 (no terminal Notion prompt)
  Parallelization: Wave 2 | Blocked by: 3, 5 | Blocks: 7, 11
  References: `src/cli/setup.ts:31-32,77-402,511`; `src/cli/messages.ts:8-64,146-148`; `src/consent/consent.ts:7-8,13,94-229`; `src/engine/install.ts:181-186,266,376-402`; `src/cli/launchd.ts` (`startCommand`, `finishReady`); `src/cli/doctor.ts`; `src/cli/migrate.ts:510`; `test/unit/consent.test.ts`, `test/unit/cli-setup.test.ts`, `test/unit/setup-wizard.test.ts`, `test/unit/setup-hint.test.ts`.
  Acceptance criteria: unit tests for the page server (token, cookie, loopback Host, Origin, custom header; consent record byte-equal to `zigmini consent`'s; license receipt equal; progress phases; skip when valid; pid lock); `curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$P/api/setup/consent" -H 'Origin: http://evil.example' -d '{"answer":"동의"}'` prints `403` and `test ! -e "$ZIGMINI_HOME"` exits 0; `printf '동의\n' | zigmini setup --non-interactive --accept-license --access lan` exits 0 with stdout matching `/^(엔진|Engine):/m` and the page server never constructed; SIGINT during a fake install -> exit 130 and `ls -A "$ZIGMINI_HOME/omo" | grep -Ec '^\.(smoke|.*-install)-'` prints `0`; npm kind shows the consent step and checkout kind skips it; `--non-interactive` stdout has no global omo install line and contains the `/setup` URL; mutation sentinels >= 20% (`test/mutation/onboarding-server.test.ts`).
  QA scenarios: happy - isolated home, `zigmini setup --no-open`, drive the page by curl (language, `동의`, license, stub install, start) -> `/api/health` omo ready; failure - missing token -> 403, Host `example.com` -> 403, decline -> exit 3 and no home. Evidence `.omo/evidence/web-onboarding-login/task-6-web-onboarding-login.txt`.
  Commit: Y | feat(setup): finish setup in a browser page instead of terminal prompts

- [x] 7. Build the web onboarding steps and the model accounts screen
  Recommended task executor category: visual-engineering - web UI in the existing settings patterns.
  What to do / Must NOT do:
  - `/setup` route (`src/main.ts`) serves the web app in onboarding mode with steps: "Model accounts" (at least one usable account or an explicit "Skip for now"), "Notion" (optional; Mac-only write-only `PUT /api/settings/notion-token` writing `<home>/secrets/notion-token` 0600 via `src/runtime/paths.ts:126-127`; GET returns only `{set: boolean}`), "Phone and external access" (the existing `#enroll` / `#access-form` section, now able to turn the app port on via todo 12, then the QR), "Done".
  - New settings section `#accounts` in `web/index.html` after `#update`: providers from `GET /api/accounts`, Claude and ChatGPT first, "Other" expandable; per provider sign in (OAuth: URL as a visible link, progress, prompts verbatim with Korean helper lines for the two primary providers only, G36; API key: password field + verify; device-code-only or device-code option: shown disabled as "terminal only (planned)" with a tooltip naming `omo` + `/login` in the terminal); per account: sign in again, remove (confirmation naming the shared effect on terminal OMO using the same folder and a warning on the last usable account; environment accounts read-only, G33), pin, order, Test only on Claude accounts labelled "uses one short request" (G24).
  - Poll `GET /api/accounts/login` while a login runs; clear secret fields after submit; never store secrets in `localStorage` or the DOM.
  - Header: replace the text notice (`web/index.html:71`, `web/app.js:484`) with a button opening `#accounts` when `accounts.ready` is false or `needsAttention` is true; show the todo 8 notice with the same button. Sending is never blocked.
  - Front host (remote web): status only with "Sign in on the Mac or in the phone app" and a tooltip explaining why (D6).
  - Unsupported engine (`status.unsupported`): the section explains the engine lacks it and shows the terminal hint.
  - i18n keys in `web/i18n/accounts.js` (en, ko); labels match the code dictionaries.
  Closes: GAP-3, GAP-6 (UI), GAP-9, IS-4/5/7/9/12 UI
  Parallelization: Wave 5 | Blocked by: 4, 6, 8, 12 | Blocks: 10, 11
  References: `web/index.html:71,140-200`; `web/app.js:484,3365-3395,5132-5170`; `web/update.js`; `web/tour.js:17,44-49`; `web/i18n/main.js:86,356-370`; `web/DESIGN.md:214`; `src/runtime/paths.ts:104-153`.
  Acceptance criteria: unit/guard tests for `web/accounts.js` and `web/onboarding.js` (ordering, Other list, disabled device-code rows with tooltip text keys, Test only on Claude, remove confirmation, secret fields cleared, front-host status-only); route tests for `PUT /api/settings/notion-token`: Mac-only (front host 403), file mode 0600, GET returns only `{set}`, the sentinel token never in any response, event or gateway.log; mutation sentinels >= 20% (`test/mutation/accounts-web.test.ts`); visual QA screenshots at desktop and phone widths.
  QA scenarios: happy - isolated gateway with `fakeAuth`; browser (Aside -> bsk -> headless Chrome) completes fake OAuth (manual code) and fake key from `/setup`, sets a sentinel Notion token (status shows set, value never shown), removes one account through the confirmation that names the shared-folder effect, then a chat turn is answered; before any account the header shows the sign-in button that opens `#accounts`; with a fake provider needing attention the header shows the `accounts.attention` notice and its re-login button opens `#accounts`; failure - page opened with a front Host shows status only and no sign-in buttons; wrong key shows the error and the field is empty. Evidence `.omo/evidence/web-onboarding-login/task-7-web-onboarding-login/` (screenshots without secrets).
  Commit: Y | feat(web): onboarding steps and model accounts settings

- [x] 8. Turn sign-in problems into one re-login notice
  Recommended task executor category: unspecified-high - hub error mapping and protocol event.
  What to do / Must NOT do:
  - Adopt improvement 423 candidates 2 and 3 (G22): `src/hub.ts` re-reads `AccountsService.status()` at every engine-ready transition and every account change event, and publishes `accounts.attention {providers:[{id,name,state}]}` (new type in `src/protocol.ts`) once; repeats update the same notice; one push to the app; automatic turns are not held.
  - A turn error containing `authentication_failed: Claude sign-in ` (engine `anthropic-subscription/sign-in-again.js:3,11,25`) or the existing `auth_missing`/`auth_expired` mapping (`src/hub.ts:123-124`) shows gateway guidance ("Sign in again in Settings > Model accounts") with the re-login button instead of the terminal command text.
  - Candidate 1 goes into the release note (orchestrator CHANGELOG step after todo 13); candidate 4 is dropped (the old version cannot know what a new engine retires).
  - Must NOT include tokens, emails or org names.
  Closes: GAP-4
  Parallelization: Wave 3 | Blocked by: 2 | Blocks: 7, 9
  References: `src/hub.ts:123-124,154-168`; `src/protocol.ts`; engine `anthropic-subscription/sign-in-again.js:3-58`, `core/credential-accounts.js:24-31,83`; `docs/patch-notes-next.md:2775` (improvement 423).
  Acceptance criteria: unit tests: exact engine error text -> guidance + one notice; two failed turns -> exactly one notice event; status ok -> notice cleared; seeded isolated auth.json with a `claude-cli` slot `default` carrying `signInRequired` -> status marks it `needs_attention` at start; mutation sentinels >= 20%.
  QA scenarios: happy - contract harness with a fake provider needing attention publishes the notice when a screen reads the status after engine ready (`GET /api/accounts/status`), and engine ready alone opens no accounts session (changed by operator decision C3 option R, main command_seq 55, 2026-12-11: background reads never open the accounts session); failure - an unrelated provider error publishes nothing. Evidence `.omo/evidence/web-onboarding-login/task-8-web-onboarding-login.txt`.
  Commit: Y | feat(accounts): notify when a model account needs to sign in again

- [x] 9. Add account state and phone-safe sign-in to the Android app
  Recommended task executor category: visual-engineering - Compose screens in existing settings.
  What to do / Must NOT do:
  - New `ui/AccountsSettings.kt` wired in `ui/Screens.kt:544-549` next to notification and security settings, test tag `settings-accounts`: list from `GET /api/app/accounts`; per provider only phone-safe methods (Claude copy-code: open the sign-in URL with `openInBrowser` `AppModel.kt:2567`, then a paste field; ChatGPT: open the sign-in URL, then paste the address the browser ends on; API key field only when the gateway allows it). Every limit has a visible help line or tooltip (D6): "Remove, order and pin are on the Mac", "API keys need Tailscale or an https address; enter it on the Mac on a home Wi-Fi link", "This method needs the Mac", "Device code sign-in is planned".
  - Show the `accounts.attention` notice in the chat header with a button to this screen; when `/api/app/accounts` reports `ready:false` show a header banner "Sign in to a model account" with the same button (IS-5); sending is never blocked.
  - Hide the section when `/api/app/accounts` answers 404 (older gateway, G31).
  - Strings in `android/core/.../strings/` (en, ko).
  - Must NOT store keys or codes after submit; no `adb` actions.
  Closes: GAP-10, GAP-4 (app)
  Parallelization: Wave 4 | Blocked by: 4, 8, 1 | Blocks: 10
  References: `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:544-549`; `ui/SecuritySettings.kt:92-215`; `ui/NotificationSettings.kt:25`; `AppModel.kt:2550-2568`; `android/core/src/main/kotlin/dev/zigmini/core/Protocol.kt:435`; todo 1 evidence.
  Acceptance criteria: `bun run heavy android --clean-env -- ./android/build.sh test` green; tests: with a fake gateway answering 404 no `settings-accounts` tag; with the endpoint the tag exists; phone-safe rendering per provider; key field hidden with help line on `lan`; `ready:false` shows the banner and `ready:true` hides it; mutation test class >= 20% sentinels, fresh seed, zero survivors.
  QA scenarios: happy - unit test drives the copy-code view and key submit against a fake server; an `accounts.attention` event shows the chat header notice whose button opens the accounts screen; failure - provider without a phone-safe method renders "This method needs the Mac"; `lan` access hides the key field and shows the help line; a fake gateway answering 404 for `/api/app/accounts` shows no `settings-accounts` section. Evidence `.omo/evidence/web-onboarding-login/task-9-web-onboarding-login.txt`.
  Commit: Y | feat(android): show model accounts and phone-safe sign-in

- [x] 10. Update user and operator documents in both languages
  Recommended task executor category: writing - bilingual docs.
  What to do / Must NOT do:
  - Each with its `.ko.md` in the same commit: `README.md:16,19,26,34,114-158,181,192,286,348-354` (one command, the browser page, steps, automation flags, remove global `omo` steps, terminal login as alternative); `docs/operator.md:247,336,705,717` (accounts routes, Mac-only rule, front host status-only, `zigmini consent`/`--non-interactive` alternatives, remote web can no longer answer update consent); `docs/manual.md:638,651` ("Model accounts", re-login notice, phone limits); `docs/second-mac-check.md:164-198,281` (new install check); `android/README.md:5,11,124` (app accounts screen). `src/cli/messages.ts:11` if it names terminal login. English docs use English UI labels only; Korean docs Korean labels.
  - Must NOT write home absolute paths or personal values; use `~`.
  Closes: IS-1, IS-10 (documented)
  Parallelization: Wave 6 | Blocked by: 7, 9, 12 | Blocks: F1-F4
  References: the files and lines above; `CHANGELOG.md:5`.
  Acceptance criteria: each English file and its Korean pair changed in the same commit; `zigmini scan` exit 0 with `didScan:true total 0`; labels match `web/i18n/accounts.js` and Android strings.
  QA scenarios: happy - todo 11 follows the README steps in its isolated run; failure - reading finds a leftover `bun add -g omo-ai` step or a terminal `/login` instruction presented as the main path -> fix before commit. Evidence `.omo/evidence/web-onboarding-login/task-10-web-onboarding-login.txt`.
  Commit: Y | docs: web onboarding and model accounts

- [x] 11. Extend the fresh-install release check and run the end-to-end onboarding QA
  Recommended task executor category: unspecified-high - isolated install harness and browser QA.
  What to do / Must NOT do:
  - `scripts/fresh-install-check.ts`: keep the stdin path (`:849-881`) unchanged and add a page path beside it, using an isolated agent folder without the pre-written `fake` key (`:387-389`) and loading `test/fixtures/fake-oauth-provider.ts` through that folder's `settings.json` `extensions`, so `/api/health` `accounts.ready` is false until sign-in: `zigmini setup --no-open`, read the printed URL, drive consent decline (exit 3, no home), then agree, license, install, start, gateway `/setup`; sign in `zgw-fake-key` through `/api/accounts/key`; assert `/api/health` `accounts.ready`. `--release-gate` runs both paths.
  - Add `test/e2e/web-onboarding.*`: browser (Aside -> bsk -> owned headless Chrome `--mute-audio`) through the bootstrap page and `/setup` with the fake OAuth provider (manual code), ending in a chat turn answered by the fake model.
  - Record before/after listings: nothing new under `~/.zigmini` (except heavy-slots), production `~/.omo/agent/auth.json` mtime unchanged, no new Keychain item created by tests (fake providers never call `claude`).
  Closes: GAP-7, IS-11
  Parallelization: Wave 6 | Blocked by: 6, 7 | Blocks: 13
  References: `scripts/fresh-install-check.ts:1-19,849-881`; `scripts/release-publish.ts`; `package.json:61-64`.
  Acceptance criteria: `bun scripts/fresh-install-check.ts` exit 0 in its isolated root with both paths; e2e run passes; cleanup clean.
  QA scenarios: happy - full install to the first answered chat through the page; failure - decline leaves no home and exit 3. Evidence `.omo/evidence/web-onboarding-login/task-11-web-onboarding-login/`.
  Commit: Y | test(release): drive fresh install through the web onboarding

- [x] 12. Let the web turn on the app port when external access is chosen
  Recommended task executor category: unspecified-high - launchd restart path shared with the updater pattern.
  What to do / Must NOT do:
  - `POST /api/access` (now `macOnly`, todo 3) when the app port is off: write the app-port keys into `config.env` (same keys `appPortEnv` writes, `src/cli/access.ts:114-120`, `src/cli/setup.ts:376`), save the choice, answer 202 `{restarting:true}`, then restart only the gateway through a detached one-shot launchd job like the updater (`src/cli/launchd.ts:524-545` `launchUpdater` pattern); the job rewrites the gateway plist first, because `ZGW_LAN_PORT` lives in its `EnvironmentVariables` (`src/cli/launchd.ts:161,217`), then boots it out and in. The bridge keeps running (its pid file unchanged); running OMO work is not interrupted.
  - Web form (`web/app.js:5198-5199,5211-5216`): stop disabling `#access-form` when GET `/api/access` reports `appPort` 0; on 202 `{restarting:true}` show "restarting", wait for `/api/health` with a bounded poll (no fixed sleep), then reload `/api/access` and renew the QR.
  - Remove the `app_port_off` 409 path and its terminal pointer message (`src/cli/access.ts:182-185`, `src/cli/messages.ts:81`); replace (not delete) any guard in `test/unit/cli-access.guards.ts` that expects `app_port_off` with a guard for the 202 restart path; keep `foreignOrigin` and its guards. Build the access URL from the configured app port written to `config.env`, not `deps.appPort` (0 or less while the port is off). Pass the restart hook into the `handleAccessApi` call at `src/main.ts:866`.
  - Must NOT restart the bridge or stop OMO sessions.
  Closes: GAP-6
  Parallelization: Wave 4 | Blocked by: 3, 4 | Blocks: 7, 10
  References: `src/cli/access.ts:60-120,155-200`; `src/cli/setup.ts:370-380`; `src/cli/launchd.ts:524-545`; `docs/patch-notes-next.md` improvement 170.
  Acceptance criteria: on an isolated install started without access, `POST /api/access {"choice":"lan"}` returns 202; within 60 s (polling `/api/health` with a bounded loop, no fixed sleep) `nc -z 127.0.0.1 $APP_PORT` exits 0 and the bridge pid file is unchanged; unit tests for config.env merge and job spec; mutation sentinels >= 20%.
  QA scenarios: happy - isolated install started without access; in a real browser (Aside -> bsk -> headless Chrome) on the Mac web the access form is enabled, choosing lan shows "restarting", then the app port opens and the QR appears; failure - invalid choice -> 400 and no restart; front host POST -> 403. Evidence `.omo/evidence/web-onboarding-login/task-12-web-onboarding-login.txt`.
  Commit: Y | feat(access): turn on the app port from the web

- [ ] 13. Operator real-account check for Claude and ChatGPT (operator-run, not an acceptance criterion)
  Recommended task executor category: quick - prepares an isolated instance and records the operator's results.
  What to do / Must NOT do:
  - Install the branch build as an isolated npm-kind install (temp `ZIGMINI_HOME`, isolated `ZGW_PORT`, its own agent folder), never production `~/.omo/agent`. Ask the operator through main to sign in on that instance: Claude browser (Mac web), ChatGPT browser (Mac web), Claude copy-code (phone app), ChatGPT paste-address (phone app); then remove each account in the Mac web so the isolated Claude CLI Keychain entries are signed out (engine logout signs out Claude CLI accounts, `connection-handler.js` `logout`).
  - Record per method pass/fail with time and isolated port; redact emails, org names, account names and key hints (G26). Other providers: "not verified: operator has no account". Device code: "not supported in this version (D5)".
  - Stop the isolated instance and move its folder to the Trash after removal.
  Closes: IS-11 (real-account part per D1)
  Parallelization: Wave 7 | Blocked by: 11 | Blocks: F1-F4
  References: D1, D5, D6 (draft); todos 4, 7, 9.
  Acceptance criteria: operator results recorded for the four methods; cleanup listing shows the isolated folder gone and production auth.json mtime unchanged.
  QA scenarios: happy - each method reaches `done` and a chat turn uses that model; failure - a method fails -> engine error text (no secrets) recorded and a new fix todo appended. Evidence `.omo/evidence/web-onboarding-login/task-13-web-onboarding-login.md`.
  Commit: Y | test(accounts): record operator real-account checks

- [x] 14. Follow-up from todo 1 (main decision, work command_seq 17): first usable account reaches already-open sessions, and the accounts session never blocks maintenance
  Recommended task executor category: unspecified-high - done in the todo 2 lane (same files).
  What to do / Must NOT do:
  - Fact 4 (first-key case FAIL, `task-1-web-onboarding-login.md` "Fact 4"): when the first usable account appears, send the engine's existing `set_model` only to open main and work sessions whose model is unknown; sessions with a model are untouched; no engine patch, no session reopen (option A, main decision).
  - Fact 1d (FAIL): an open accounts session makes `nativeMaintenanceBlocker` (`src/maintenance.ts:185-191`) answer `native_owner_unverified`; close the accounts session when no login runs and before maintenance and update.
  Acceptance criteria: contract test fails before (first account, next turn refused "No API key found for the selected model.") and passes after for a main and a work session; a session with a model keeps it; maintenance is not blocked after a finished or cancelled login.
  Parallelization: Wave 2 (inside todo 2) | Blocked by: 1 | Blocks: 4, 8

- [x] 15. Follow-up from the todo 2 verifier (v2c-1): run a deferred model pick when a maintenance hold or an update ends without an engine restart
  Recommended task executor category: unspecified-high - done in the todo 4 lane (it owns `src/main.ts` in wave 3).
  What to do / Must NOT do:
  - `quiesce()` closes the accounts session without running a deferred pick and relies on engine ready or a later release. The omo-check accept path (`host/omo-check/check.ts:140-145`) and an update that rolls back without restarting (`src/update/helper.ts:47` NOT_RESTARTED) end without an engine ready status, so main and work sessions without a model wait for the next accounts call.
  - Run the deferred pick when the maintenance hold is released and when an update or generation handoff ends without a restart; keep the rule that the accounts session is never reopened during a hold.
  Acceptance criteria: a guard that fails before and passes after: key set during a running login, quiesce for maintenance, hold released without an engine restart -> the main session gets exactly one pick; mutation sentinel; no pick while the hold is active.
  Parallelization: Wave 3 (inside todo 4) | Blocked by: 2 | Blocks: -

- [x] 16. Follow-up from the todo 8 verifier: wire the attention notice into the running gateway and re-read it after the gateway's own account changes
  Recommended task executor category: unspecified-high - done in the todo 12 lane (it owns `src/main.ts` in wave 4).
  What to do / Must NOT do:
  - Nothing calls `hub.attachAccounts(accounts)` in `src/main.ts` (near the AccountsService construction), so the production gateway never publishes `accounts.attention` (IS-6). Wire it before the engine link starts.
  - The engine's `auth_accounts_changed` after a gateway key set reached the link about 60 s late (todo 8 evidence `run3-contract.log` ATTN_TRACE; cause not proven). Find the cause from code flow; if the gateway's own account writes do not reach the hub promptly, re-read the attention state from the service's change hook as well, at the cause, without a timer.
  Acceptance criteria: an integrated contract on the real `src/main.ts` path (isolated gateway with `fakeAuth`) that fails before and passes after: a fake provider needing attention publishes one `accounts.attention` when a screen reads the status after engine ready (engine ready alone opens no accounts session; operator decision C3 option R, main command_seq 55), and a key set through `POST /api/accounts/key` updates the notice without waiting for a late engine event; mutation sentinel.
  Parallelization: Wave 4 (inside todo 12) | Blocked by: 2, 4, 8 | Blocks: 7, 9

- [x] 17. Follow-up from the todo 12 verifier: the web access change must not make a later `zigmini start` restart the bridge
  Recommended task executor category: unspecified-high - launchd service environment and plist comparison.
  What to do / Must NOT do:
  - After the web writes the app-port keys into `config.env`, `serviceEnvironment` merges them into every service env (`src/cli/launchd.ts:162`), so the bridge plist content differs; the next `zigmini start` sees `changed=true` (`:414`) and boots the bridge out and in (`:425`), which stops running OMO work at a later user command. Find the right fix at the cause (for example the gateway restart job also writes the bridge plist without reloading it, or the LAN keys stay out of the bridge environment if the bridge never reads them) and keep the todo 12 rule that the web restart never restarts the bridge.
  - `restartNoAgent` puts the full plist path with the home folder into the 500 `restart_failed` message (`src/cli/launchd.ts:573`, `src/cli/messages.ts:82`): show it with `~` or the label only.
  - `test/contract/accounts-attention-gateway.contract.test.ts:122` asserts `notices.length <= 1`: assert the exact delivery (one `accounts.attention` event, or the documented snapshot path) so a missing notice fails.
  Acceptance criteria: a guard that fails before and passes after: web access change, then `zigmini start` in an isolated install -> bridge pid unchanged and no bootout of the bridge label; message guard for `~`; tightened contract fails when the notice is missing; mutation sentinel.
  Parallelization: Wave 5 (parallel to todo 7; disjoint files) | Blocked by: 12 | Blocks: 11

- [x] 18. Follow-up from the todo 7 verifier: remove the unused i18n key `head.loginNotice` from `web/i18n/main.js` (its only user `#login-notice` was removed by todo 7)
  Recommended task executor category: unspecified-high - done in the todo 11 lane.
  Acceptance criteria: no reference to the key remains (grep), settings-i18n-web and web i18n tests stay green.
  Parallelization: Wave 6 (inside todo 11) | Blocked by: 7 | Blocks: -

- [x] 19. Follow-up from the pre-dev-merge gate mutation run: the owner-guard survivor (deletion of `return false;` in `proxied`, dead code removed) and the engine-install license mutation region re-anchored after todo 6 (commits 180aa232, ac6f45ba; verifier confirmed).

- [x] 20. Follow-up from the pre-dev-merge contract gate: the accounts session must not change the agent, maintenance and probe contracts of origin/dev. C1 closes an opening accounts session before a maintenance hold, C2 ends a replaced test service's login, C3 (operator decision option R, main command_seq 55) keeps background status reads (engine ready, auth_accounts_changed, sign-in error turn, /api/health) from opening the accounts session; explicit reads and user operations still open it (commits b0e278f7, 4e764b52; six origin/dev contract files 44/14 before, 58/0 after, unchanged; verifier confirmed).

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
- [x] F1. Plan compliance audit
- [x] F2. Code quality review
- [x] F3. Real manual QA
- [x] F4. Ideal-state fidelity

## Commit strategy
- One unit branch from latest `dev` (`feat/web-onboarding-login-<id>`), one commit per todo as listed, author and committer owen-ever, no Co-authored-by trailers. Sub-task worktrees do not edit `CHANGELOG.md` or `docs/patch-notes-next.md`; the orchestrator writes the CHANGELOG `## Unreleased` line and moves the patch-note item status.
- Before the dev merge: merge latest `origin/dev`, run the pre-dev-merge gate, `zgw_merge` announce/claim/release.
- After todo 13, the orchestrator (not a sub-task) writes the CHANGELOG `## Unreleased` line: new feature (web onboarding and model accounts), Claude and ChatGPT methods verified by the operator per todo 13 evidence, other providers not verified (no operator account), device code not supported yet (separate patch-note item), improvement 423 candidate 1 wording for engine updates that sign accounts out.
- No version bump, release, publish or production update.

## Success criteria
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 6, 7, 11 | todo 11 happy (one command to first answered chat) | `.omo/evidence/web-onboarding-login/task-11-web-onboarding-login/` |
| IS-2 | 5, 6 | todo 6 happy (progress phases to omo ready) | `task-6-web-onboarding-login.txt` |
| IS-3 | 3, 6 | todo 3 happy (browser consent card and access form on loopback) and failure (front host 403 incl. confirmSchema), todo 6 happy (consent record equal) | `task-3-...txt`, `task-6-...txt` |
| IS-4 | 1, 2, 4, 7 | todo 7 happy (fake OAuth + key from /setup) | `task-7-web-onboarding-login/` |
| IS-5 | 4, 7, 9 | todo 7 happy (sign-in button before any account, chat answered); todo 9 acceptance (`ready:false` banner) | `task-7-web-onboarding-login/`, `task-9-...txt` |
| IS-6 | 2, 8, 7, 9 | todo 8 happy (one notice when a screen reads the status after engine ready, or when a key is set; C3 option R); todo 7 happy (web header notice + re-login button); todo 9 happy (app header notice) | `task-8-...txt`, `task-7-web-onboarding-login/`, `task-9-...txt` |
| IS-7 | 2, 4, 7 | todo 4 happy (login, pin, order, reset, remove, test refusal); todo 7 happy (remove confirmation with shared-folder warning) | `task-4-...txt` |
| IS-8 | 2, 3, 4, 7, 9 | todo 2 guard (secret sentinels absent, `accounts_change` log line without secrets) + todo 4 table | `task-2-...md`, `task-4-...txt` |
| IS-9 | 12, 7 | todo 12 happy (browser: enabled form, lan, restart, QR) | `task-12-...txt` |
| IS-10 | 3, 6, 11 | todo 6 `--non-interactive` check, todo 3 `zigmini update` 202 | `task-6-...txt`, `task-3-...txt` |
| IS-11 | 1, 11, 13 | todo 11 isolation listing; todo 13 operator record | `task-11-.../`, `task-13-...md` |
| IS-12 | 7 | todo 7 acceptance (Notion route 0600, `{set}` only, front host 403) and happy (sentinel token set, never shown) | `task-7-web-onboarding-login/` |
| IS-13 | 9 | todo 9 failure (404 shows no accounts section) | `task-9-...txt` |
| IS-14 | 4, 6 | todo 4 route table install-kind axis; todo 6 npm shows / checkout skips the consent step | `task-4-...txt`, `task-6-...txt` |
| IS-15 | 4, 7, 9 | todo 4 failure (phone remove 404, lan key 409); todo 9 help lines | `task-4-...txt`, `task-9-...txt` |
