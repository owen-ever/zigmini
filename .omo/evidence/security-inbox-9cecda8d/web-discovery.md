# Web discovery: security confirmation, inbox and settings

Checkout: `~/Developer/zigmini-security-9cecda8d`, branch `feat/security-inbox-allowlist-9cecda8d`.
Read-only investigation. Only this report was written. Line numbers are from this checkout.
Gaps that I did not verify are marked **GAP**.

## 1. What exists today

### 1.1 Held card (chat)
- Backend: `MessageGuard` keeps held entries in memory only (`src/security-check.ts:145-147`). `hold()` makes one random `id` per held transmission and calls `onHold` (`:172-180`). `decide(id, send)` deletes the entry first, then runs `send` (`:193-201`). A second decide returns `null` (404).
- HTTP: `GET /api/security-check/held` lists entries; `POST /api/security-check/held/<id>` with `{send:boolean}` (`:220-241`). Send failure returns 502 `send_failed`. The entry is already deleted at that point (**gap: a failed send cannot be retried**; `:195-197`).
- Wiring: `src/main.ts:153-155` (event `security-check.held`), `:654-659` (event `security-check.resolved`, `conv:"*"`), `:660-664` (`security-check.updated`).
- Answers: `DecisionService` calls `guard.holdOrPass(owner,"answer",...)` (`src/decisions.ts:206`) and returns 422 with `held` in the body (`:649-651`). The original question stays unanswered because the decision is not changed.
- Web card: `showHeldCard` `web/app.js:2560-2590`. Builds title, value list (`o.label`, `o.value`, line/column), static question text (`:2574`), buttons `보내기` / `보내지 않기`, and `.security-status` (`:2582`). Card appends to the chat only if `held.conv === state.current` or `source === "answer"` (`:2586`).
- Decide: `decideHeld` `:2602-2618`. Buttons are disabled synchronously (`:2605`). Maps 404 -> `lost`, non-OK -> `failed`, network error -> buttons re-enabled with `연결 오류` text (**gap: this is the "unconfirmed" case; it re-enables Send, so a second POST can happen after a lost response**).
- Marking: `markHeld` `:2592-2600`. Outcomes: `sent`, `dropped`, `lost`, `failed`. There is no `processing`, `cancelled` label distinct from `dropped`, or `unconfirmed` state.
- Reconnect: `readHeld` `:2621-2631` marks missing cards `lost`; it is called from `ws.onopen` (`web/app.js:1673`).
- Live events: `web/app.js:1335-1340`.
- Cards live in `heldCards` Map (`:2558`). They are not in `inbox.state` (`web/decisions.js`).

### 1.2 Draft protection
- `restoreDraft` `web/app.js:2551-2556`: writes only when `state.current === conv` and `els.input.value === ""`. This is the existing "never overwrite a newer draft" rule for **message** holds.
- Called only for `outcome !== "sent" && source === "message"` (`:2599`). `HeldMessage.draft` is sent to the browser with the occurrence values (`src/security-check.ts:33,172-176`).
- Answer holds keep the typed answer in the inbox form: `web/app.js:3331-3334` (blocked branch deletes `inbox.state.drafts`, keeps `inbox.forms`, shows note, then `showHeldCard`).

### 1.3 Confirmation inbox (確認함)
- Markup: `web/index.html:71` (toggle + badge), `:109-119` (aside `#inbox`, `#inbox-status`, `#inbox-list`, `#inbox-more`).
- State/reducer: `web/decisions.js` (584 lines): `createInbox` (`:9-33`), `applyDecision/Detail/Update/Page` (`:63-153`), `sortedDecisions` (`:156`), `submitKey/beginSubmit/endSubmit/isSubmitting` (`:223-250`), `dropSocketSubmissions` (`:252`), `badgeCount`, `presentation`, `interpretAnswerResponse` (exports imported at `test/unit/decisions-web.test.ts:6-12`).
- Render: `renderInboxBadge` `web/app.js:2834`, `renderInboxStatus` `:2844`, `renderInboxList` `:2869-2897` (keyed nodes), `renderInboxItem` `:3119-3168`, `settleSubmit` `:3316-3360`, `onDecisionUpdated` `:3361`, `openInbox/closeInbox` `:3394/3405`.
- Counters come from the server (`DecisionCountersInfo`, `test/unit/decisions-web.test.ts:14`); `badgeCount` = pending + needsReview (`:752` test). A client-only held item would not count in the badge. **GAP**: backend must decide whether held entries enter counters.
- Item chips use `STATUS_LABELS` (`web/app.js:3135`). No `security` kind exists in `presentation`.

### 1.4 Settings conventions
- Section markup: `<section class="settings-section ..." id aria-labelledby>` with `.section-label`, `.update-line`/`.update-note`, `.enroll-message role="status" aria-live="polite"` (`web/index.html:129-200`). Existing security section: `:180-184` (one toggle `#toggle-security`).
- Toggle JS: `web/app.js:2509-2548` (`security` state, GET/PUT `/api/settings/security-check`, event `security-check.updated`, reread on every connect `:1671`).
- Newer settings use a separate module with injected fetcher: `setupNotificationSettings` (`web/notifications.js`, `web/notifications.d.ts`, tests `test/unit/notification-web.guards.ts` with `wire()` fetcher fake at `:1-40` of the excerpt I read, `connect()` / `updated()` API at `web/app.js:1342-1344`). Same shape is the best model for the allowed-value list.
- Gap list for lists: `.gc-list` (`web/index.html:196-200`, `web/gc.js`, `test/unit/gc.test.ts`) is the existing per-row list + clear action pattern in settings.
- Trusted-port rule: PUT/mutations are refused with 403 on the untrusted port (`src/security-check.ts:213`). Reuse for allow-list mutations.

### 1.5 Repository security rules (must not change)
- `SecurityChecker` is built from repo files `scripts/secret-scan.rules.json` and `scripts/secret-scan.allow.json` (`src/security-check.ts:3,67-69,76`). `isAllowed` is from `scripts/secret-rules.ts:74`. `docs/security-check.md` says the allow json takes no unreasoned entries.
- The runtime allow list must be a **separate store** consulted only inside the gateway message path (`SecurityChecker.occurrences` at `src/security-check.ts:~100-106`). Do not write to `scripts/secret-scan.allow.json`, do not import it into `scripts/secret-scan.ts`, and keep `test/unit/security-check.test.ts` / `scripts/secret-scan.ts` unaffected.

## 2. Gaps against the plan requirements
1. No second state for processing/unconfirmed: `decideHeld` has only disabled-or-reenabled (`web/app.js:2605,2617`).
2. Held cards are not in the inbox; they appear in chat only (`:2586`), and only for the current conversation unless `source==="answer"`.
3. Card text does not state that approving remembers exact values; it says "원래 메시지를 그대로 엔진에 보냅니다" only (`:2574`). Nothing says cancel keeps the answered question open.
4. Cross-client resolution: `markHeld` is called from `security-check.resolved` with `outcome` only (`:1338`); no `reason`/actor, no `failed` event. **GAP**: other client sees `sent|dropped` only.
5. HTTP vs event ordering: card reconcile is only `readHeld` on connect; no per-card reread on 404 other than `lost`.
6. No list endpoint, state, or UI for runtime allowed values. Persist path convention: `runtimePaths().securityCheckFile` (`src/runtime/paths.ts:44,112`, env `ZGW_SECURITY_CHECK_FILE`, default `<data>/security-check`); there is a unit test for it (`test/unit/security-check.test.ts:14-17`).

## 3. Proposal

### 3.1 One approval identity
- Identity = `HeldMessage.id` (UUID per held transmission). Do not create a second decision id. Inbox item and chat card both key on `heldId` (`data-held-id` already at `web/app.js:2564`). A single `heldItems` store (extend `heldCards`) maps id -> `{held, state}`; chat card and inbox row render from it.
- Inbox records must not hold bodies: extend the list payload so `GET /api/security-check/held` returns `{id, conv, source, createdAt, findings(kind,count), ref}` for the inbox row, and the values only on an explicit detail GET / the existing event to the trusted screen. **GAP**: today `list()` returns `occurrences` and `draft` (`:188-190`); the generic inbox must not store them, so this needs a backend split (plan item 6).

### 3.2 Selectable inbox placement
The plan does not define "selectable". Smallest readings, ask Zig before building: (a) held row shown in the inbox, pinned above decisions, with the chat card as a mirror; (b) a user preference to show the card in chat, inbox, or both. I recommend (a) with the chat card retained: no new preference, fewer states. If (b) is wanted, store the choice server-side next to the allow list so web and Android agree. **Unverified**: no existing per-client placement setting was found.

### 3.3 States (single enum used by card and inbox row)
`pending` -> `processing` (set before `await fetch`, buttons `disabled` + `aria-busy`) -> `sent | cancelled | failed | unconfirmed`; `lost` retained for restart. Rules:
- `processing` set synchronously in the click handler before any await; ignore later clicks via `heldCards` state, not button disabled alone (mirrors `beginSubmit` in `web/decisions.js:231`).
- Network error with no response -> `unconfirmed`, not re-enabled; on next `readHeld`/event, resolve to `sent|cancelled|lost`.
- 502 `send_failed` -> `failed`; backend must define whether the allowed values were saved (see 4).
- `security-check.resolved` and HTTP response both settle the same state; first terminal wins, equal terminal is a no-op.
- Draft: for `source==="message"` restore only through `restoreDraft` (never overwrites). For `answer`, keep the inbox form; never clear a newer typed answer (`inbox.forms` at `:3331`).
- Copy before the choice: approve = "원래 값을 그대로 보내고, 이 값과 정확히 같은 값을 앞으로 허용합니다"; cancel = "이번 전송만 중단합니다. (답변이면 원래 질문은 답 없이 남습니다.)"

### 3.4 Exact-value list UI (settings)
Inside `#security-check` (`web/index.html:180-184`), below the toggle:
- `<ul class="gc-list-like" id="security-allowed">` rows: value (in `<code>`), type label (`KIND_LABELS`, `src/security-check.ts:53`), approved time + approving client, `제거` button.
- `전체 지우기` button with confirm text that says: "승인된 값 N개를 지웁니다. 같은 값이 다시 나오면 다시 보류합니다. 이미 보낸 메시지는 바뀌지 않습니다."
- States: loading, empty ("승인한 값이 없습니다."), error with retry (reuse `renderInboxStatus` pattern `:2844`), per-row busy, offline (disable mutate buttons like `inbox.online`).
- Use `role="status" aria-live="polite"` message element as other sections do.
- Module: new `web/security-allow.js` (+ `.d.ts`) with an injected `fetcher` and `connect()/updated()` like `web/notifications.js`; `web/app.js` only wires it (call `connect()` next to `readSecuritySetting` at `:1671`; handle new event next to `:1329`).

### 3.5 Backend contract the web needs (for the synthesis)
- `GET /api/security-check/allowed` -> `{values:[{id,kind,label,value,approvedAt,heldId?}]}`, `DELETE /api/security-check/allowed/<id>`, `DELETE /api/security-check/allowed` (clear). Mutations trusted port only (copy `:213`).
- `POST /api/security-check/held/<id>` body `{send, remember?}` unchanged shape; response `{id, outcome, remembered:n}`; outcome adds `failed` with `persisted: boolean` so web can show "허용 목록 저장 실패 / 전송 실패" separately. **Must be defined by backend**: order (persist before dispatch vs after) and what happens on mismatch; web treats an unknown outcome as `unconfirmed`.
- Events: `security-check.resolved` data `{id, outcome, remembered?}`; `security-check.allowed.updated` data `{count}` (or full list). Reread allowed list on connect.
- Persistence file next to `securityCheckFile` (`src/runtime/paths.ts:112`), installation-local, never in repo.

## 4. Editable files (web owner)
- `web/app.js` (held card `:2557-2631`, event switch `:1329-1340`, connect `:1671-1673`, blocked branch `:3331-3334`, inbox render `:2869,3119`)
- `web/index.html` (`:180-184`), `web/style.css` (existing `.security-*` rules; also `.inbox-item` `:326`)
- `web/decisions.js` / `.d.ts` only if held rows enter the shared inbox reducer
- new `web/security-allow.js` + `.d.ts`; optional new `web/held.js` for the state machine so it is unit-testable
- `web/DESIGN.md` if UI conventions need a note (read before styling)
- Tests: new `test/unit/security-allow-web.test.ts` (modeled on `test/unit/decisions-web.test.ts`, `test/unit/notification-web.guards.ts`); extend `test/unit/security-check.test.ts` only for string/route checks.
- Docs when behavior ships: `docs/security-check.md` (Korean), `docs/manual.md` + `docs/manual.ko.md` (**GAP**: not read; manual also served by `serveManual`, `src/main.ts:~666`), `CHANGELOG.md`, `docs/patch-notes-next.md`.
- Backend (not mine): `src/security-check.ts`, `src/main.ts:653-665`, `src/decisions.ts:206`, `src/protocol.ts`, `src/runtime/paths.ts`.

## 5. Tests and commands
Existing: `test/unit/security-check.test.ts` (guards), `test/unit/security-check.guards.ts` (GUARDS + `MUTATION_REGIONS` `:164-170`), `test/unit/decisions-web.test.ts` (1117 lines, pure reducer tests; no DOM), `test/contract/decision-routing.contract.test.ts` (mentions security-check).
There is **no existing test of the held card/`decideHeld`/`readHeld`** (grep for `heldCards` found only `web/app.js`). Web tests here are reducer/module tests or source-text checks (`test/unit/app-download-web.test.ts:25`); a DOM test for app.js does not exist. Put new logic in a module to test it.

Focused commands (light):
- `bun test test/unit/security-check.test.ts`
- `bun test test/unit/decisions-web.test.ts`
- `bun test test/unit/security-allow-web.test.ts` (new)
- `bun run typecheck`
Heavy (via slots, per plan): `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` (`package.json:61`, `host/heavy-slot.ts:6-7`).
Mutation: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation security-check`; hook = add anchors to `MUTATION_REGIONS` (`test/unit/security-check.guards.ts:164`) and put new guards in `GUARDS`; runner `test/mutation/security-check.test.ts:10-40` (`ZGW_MUTATION_SEED`, `ZGW_MUTATION_COUNT`, evidence dir `ZGW_MUTATION_EVIDENCE_DIR`, 60s budget). Web code is outside `src/`, so mutation of `web/*.js` is **not** supported by the current spec (`copy: ["src", ...]`, `:9`); web guards would need a runner extension or the logic placed in a `src` module. **GAP**.

## 6. Manual QA entry points
- Inbox display fixture, no gateway/OMO/provider: `INBOX_UI_PORT=0 bun test/fixtures/inbox-ui-server.ts` (header `test/fixtures/inbox-ui-server.ts:1-5`, port env `:130`, prints `{"url":"http://127.0.0.1:<port>"}` `:198`). It serves `web/` with in-memory decisions. It has **no** security-check endpoints; the owner must add `/api/security-check/held`, `/allowed`, `/api/settings/security-check` handlers and a way to push `security-check.held`. Previous use: `.omo/evidence/inbox-inline-detail/web/qa-log.md`.
- Real isolated gateway without providers: `test/fixtures/fake-model.ts` (`FAKE_MODEL_PORT`, `FAKE_MODEL_LOG`) plus `test/contract/harness.ts` (used by `test/contract/*.contract.test.ts`). Isolation env: `ZIGMINI_HOME` temp dir, `ZGW_PORT` (`src/runtime/paths.ts:130`), `ZGW_SECURITY_CHECK_FILE` (`:112`). **GAP**: exact startup arguments of `harness.ts` were not read; the synthesis owner must read it before choosing between this and the display fixture.
- Browser: Aside CLI first (`aside exec` / `aside repl`), owned background tabs only, desktop and mobile widths, light/dark. Never use the production gateway or `~/.zigmini`.
- Synthetic held values must be assembled at runtime (docs/security-check.md rule); do not commit literal key-shaped strings.

## 7. Risks
- Held `occurrences` and `draft` currently go over `GET /held` to any client (`src/security-check.ts:188`); the new generic inbox row must not persist them.
- `decide` deletes before sending (`:195-197`); processing/unconfirmed UI cannot recover a failed dispatch unless the backend keeps the entry until success.
- Exact-value approval needs a canonical value form identical to `SecurityChecker.occurrences` output (`:76-110`); web must display, not normalize.
