# Sweep for the defect kinds of bugs 791 (A), 794 (B) and 800 (C)

Base 98d0431b5. Read only; no test or reproduction was run. "Shown by code" means the order of events follows from the cited lines.
How often it happens is my estimate in every case. Sorted by harm.

## 1. B: recovery marks a command that was just sent as "unknown, gateway_restarted"

- Check: `src/work.ts:1890-1891` (status becomes ready, so `dispatch` works again).
- Await: `src/work.ts:1925` (`list_sessions`, up to READ_TIMEOUT_MS).
- Judgement: `src/work.ts:1928-1933` (every command that is `sending` now becomes `unknown`).
- Order: the engine connects; `list_sessions` is slow or times out (1926 logs the error and goes on); main sends an instruction
  (`src/work.ts:916` schedules it; `:1117` writes `sending`); the list returns; `:1931` marks that live command `unknown`.
- What a user sees: the instruction shows as unknown although it was just sent. A later accept repairs it. A refusal that should be
  retried is worse: `:1170` requires `sending`, so `:1171` stores `rejected` and the instruction is not sent again.
- Likelihood: low. It needs a `list_sessions` slower than the open and prompt of a work session, right after a (re)connect.
- Smallest fix: move the loop at 1928-1933 (with its `unsettledWorks()`) above the await at 1925, so it judges only what was there at connect.
- Shown by code. That the engine can answer the open before the list is assumed.

## 2. B: a Stop cancels dialogs that appeared after the Stop

- Check: `src/hub.ts:4074-4083` (what runs when Stop arrives).
- Await: `src/hub.ts:4097-4099` (`interruptCancelledCollaboration`, `stopSession`).
- Judgement: `src/hub.ts:4100` (`cancelScope` takes every dialog open now, `src/approvals.ts:76-79`).
- Order: the user presses Stop; before the engine answers the abort, a queued or new message starts a turn that raises a dialog;
  the abort answers; that new dialog is cancelled as "user stopped".
- What a user sees: a new permission or confirm card closes on its own.
- Likelihood: very low (the new turn must raise a dialog before the abort answers).
- Smallest fix: take `this.dialogs.listScope(scope)` before the first await and cancel only those ids.
- Order shown by code; that a new turn can start that fast is assumed.

## 3. A: a newer record hides "blocked by work X" on a scheduled run

- Check: `web/schedules.js:165-167` (looks at `recent[0]` only; used at `:548-549`). No await is involved.
- Newer records that do not look at the open work: `src/schedule/runs.ts:187-188` and `:213` (`missed`), `:197-198` and `:220`
  (`failed`, cwd_missing). The list is newest first (`src/store.ts:4388-4389`, sent by `src/schedule/api.ts:163`).
- Order: a scheduled work stays unfinished; a due time records `skipped_overlap` and the card names the blocking work; the gateway or
  Mac sleeps over a later due time (or the folder disappears); `missed` or `failed` becomes `recent[0]`.
- What a user sees: the "blocked by" line disappears while the old work still blocks every next run.
- Likelihood: medium-low (needs a stuck scheduled work and then a missed or failed due time). The next in-time skip shows it again.
- Smallest fix: let `view()` in `src/schedule/api.ts:162-164` send the blocking work id from the open occurrences, and show that.
- Shown by code.

## 4. C: a login that was cancelled or replaced while its session opens still starts in the engine

- Check: `src/accounts/service.ts:260-263` (one running login).
- Await: `src/accounts/service.ts:263` and `:271` (cancel, then open the accounts session).
- Judgement/act: `src/accounts/service.ts:272` sends `login_start` without asking whether `this.login` is still this login.
- Order (cancel): start login; session still opening; Cancel arrives from another tab or a reloaded page; `sendCancel` returns false
  because there is no session id yet (`:682-683`), and `cancelLogin` (`:307-311`) then does nothing; `login_start` is sent.
- Order (replace): the same, with a second start by the same owner; `cancelRunning` (`:556-558`) marks A cancelled, A still sends
  `login_start`. Two starts that both pass 261 with a running login also both continue.
- What a user sees: the cancelled sign-in goes on (link or dialog appears); with a replacement, two logins can run at once.
- Likelihood: very low. The same page disables its buttons while the start request runs (`web/accounts.js:298-302`).
- Smallest fix: after `session()`, return if `this.login !== login` or its phase is no longer running; in `cancelLogin`, finish the
  login as cancelled when `sendCancel` returns false.
- Gateway order shown by code; that a second tab or surface gets there in time is assumed.

## 5. B: reconnect reconcile deletes the record of a login started after the signal

- Check: `src/accounts/service.ts:562-569` (reads the saved login when the engine becomes ready).
- Await: `src/accounts/service.ts:578-581`.
- Judgement: `src/accounts/service.ts:582` deletes whatever `LOGIN_SETTING` holds now.
- Order: engine ready; reconcile waits for the session; the user taps sign in again (`:267` saves the new record); reconcile ends
  and deletes the new record.
- What a user sees: nothing at once. If the gateway restarts during that login, it is not reported as interrupted and not cancelled.
- Likelihood: very low.
- Smallest fix: delete only if `this.deps.settings.get(LOGIN_SETTING) === raw`.
- Shown by code.

## 6. C: a queued agent request can be sent after the owner pressed Stop (behind the agent lock)

- Check: `src/hub.ts:1243` (`ownerStopStands`).
- Await: `src/hub.ts:1261-1265` (open session, state, runtime).
- Judgement: `src/hub.ts:1266-1268` uses `available()`, which does not ask `ownerStopStands` again; `:1276-1300` sends.
- Order: an agent is idle with a queued request; dispatch passes 1243; the owner presses Stop (`:4068`, `:4078-4081`, nothing to
  cut yet); the awaits return; the request is prompted.
- What a user sees: the agent starts work right after Stop.
- Likelihood: nearly none today. The agent feature is locked (`src/agent/lock.ts`, `AGENT_FEATURE_LOCKED = true`); only requests
  accepted before the lock still run. It matters when the feature reopens.
- Smallest fix: add `this.ownerStopStands(convId)` to the condition at 1266-1268.
- Gateway order shown by code; whether the engine's own hold then refuses the prompt is not checked (assumed not).

## Followed and found harmless (hand count, approximate)

A: 11. B: 14. C: 30.

## Not settled (no finding claimed)

- `src/omo/generations.ts:446-458` (`seed` judges owned sessions after `list_sessions`): harmful only if the engine reports a session
  opened meanwhile before it answers a list that omits it. Engine ordering not checked.
- `src/hub.ts:4955-5092` (recovery auto-continue while a new user message is stored but not yet in the turn): race not proven.

## Areas read (the relevant functions, not whole files)

- `src/accounts/service.ts`, `api.ts`; `src/voice/install.ts`, `voice-api.ts`; `src/formal-verification.ts`; `src/speech-summary.ts`
- `src/work.ts` (dispatch, ensure, reconcile, events, status change); `src/work-watch.ts` (no await in the file)
- `src/hub.ts` (admission, models, rotation, takeover, message line, recover, reconcile, settle, Stop, compaction, collaboration)
- `src/schedule/runs.ts`, `api.ts`, scheduled-run parts of `store.ts`; command, reconcile and close parts of `store.ts`
- `src/omo/generations.ts`, `main-move.ts`; `maintenance.ts`; `security-check.ts`; `attachments/service.ts`; `decisions.ts` (dispatch)
- `src/housekeeping/api.ts`, `auto-clean.ts`; `update/check.ts`, `update/cli.ts`; `engine/install.ts`; `cli/onboarding-server.ts`, `setup.ts`
- `src/main.ts` (engine hooks, release recovery, devices); `enroll.ts`; `agent/api.ts` (delete and file routes); notification modules
- `web/`: `schedules.js`, `outbox.js`, `accounts.js` (parts), `workstatus.js` (summary), send and upload paths of `app.js`

## Areas not read

- `src/heavy-*.ts`, `src/merge/`, `src/security/`, `src/keeper/`, `src/consent/`, `src/runtime/`, `src/housekeeping/collectors/`
- `src/update/helper.ts`, `handoff*.ts`, `engine-store.ts`; `src/engine/artifact*.ts`; `src/cli/migrate.ts`, `rotate-main.ts`, `doctor.ts`, `launchd.ts`
- `src/agent/` other than `api.ts` parts; `src/attachments/store.ts`, `host-selector.ts`; `src/usage.ts`, `consent`, `profile*`
- `web/decisions.js`, `security-inbox.js`, `agents.js`, `collaboration.js`, `gc.js`, `update.js`, and most of `app.js`; Android (out of scope)
