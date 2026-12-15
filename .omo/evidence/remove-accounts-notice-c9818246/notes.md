# Work c9818246: remove the fixed sign-in row from the chat header (web and app)

## Where the row came from

- App: `AccountsNoticeBar` in `android/app/src/main/kotlin/dev/zigmini/app/ui/AccountsSettings.kt`, called under the chat header
  in `Screens.kt`. Added by 01ff7a8b (2026-12-10, "feat(android): show model accounts and phone-safe sign-in", web-onboarding-login
  todo 9). Its commit message: "The chat header shows the gateway's accounts.attention notice, or 'Sign in to a model account'
  while the gateway reports ready:false, each with a button to the screen."
- Web: `#accounts-attention` and `#accounts-open` in the chat header of `web/index.html`, driven by `mountAccountsHead` and
  `headView` in `web/accounts.js`. Added by 0839abd8 (2026-12-10, "feat(web): onboarding steps and model accounts settings",
  todo 7). Both shipped in 2.5.0-beta.

## Web before and after (isolated gateway, Aside CLI REPL)

Script: `web-qa.ts` in this folder. Isolated gateway from this checkout (temp HOME, ZIGMINI_HOME, ZGW_HOME, free loopback
port) over the contract harness engine, with a seeded Claude CLI slot that must sign in again. One Aside tab, opened and closed
by its id (`tabs_left` 0), no emulation, window width 1440 px. Run in the heavy test slot.

| Run | Accounts status | Header notice | Header button | Header height | Settings summary |
| --- | --- | --- | --- | --- | --- |
| before (origin/dev e0e5f94b) | ready false, Claude needs_attention | shown: "Needs a new sign-in: Anthropic Subscription (Claude Pro/Max)" | shown: "Sign in again" | 106 px | "An account needs a new sign-in. Press Sign in again on it." |
| after (this branch) | ready false, Claude needs_attention | no element | no element | 74 px | same line, same account row |

Screens: `before-header.png`, `before-settings.png`, `after-header.png`, `after-settings.png`. Raw results: `before.json`,
`after.json`.

## Check 5: was "Sign in again: Claude" right?

Read only: production `GET /api/health` and the engine's account state (counts, block reasons and times only; no account
values or names). Production `accounts` was `ready: false, needsAttention: true`. The engine had two Claude accounts; one had a
Claude CLI `auth_error` verdict with a 15-minute timed block (23:12 to 23:27 KST), the other had no block and a passed check.
The gateway marks a provider `needs_attention` when any one account needs the user (`src/accounts/service.ts:104-107,213`) and
`ready` only when some provider is `ok` (`:216`). So the notice named all of Claude while the other Claude account answered.
Recorded as bug 609 in `docs/patch-notes-next.md`; not fixed in this work.
