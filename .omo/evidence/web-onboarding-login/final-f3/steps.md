# F3 manual QA steps log (web-onboarding-login, 27865df1)

Browser engine: Aside CLI `aside repl` (rank 1; `aside guide repl` read first, `aside help` never run). Rank 1 worked, so BrowserSkill and headless Chrome were not needed. Each `aside repl` call is a one-shot session that closes its tab at the end, so every step opened its own tab and closed it (recorded by the LEFT line after each call: only tabs of other origins stayed, none of this run). Phone width = page.setViewportSize 390x844 on the run's own tab, restored to 1440x900 and checked before close. Desktop = the tab's own 1440x900.

Isolated world: ~/Documents/zigmini-output/tmp/wol-8bd0f0d8/final/F3/world.ts in one heavy test slot (`bun run heavy test --clean-env`), root /tmp/zgw-f3-*, HOME and ZIGMINI_HOME inside it, free loopback ports, ZIGMINI_LAUNCHD_PREFIX=com.zigmini.qa-f3-1, closed registry, stock engine copied from the contract engine cache after consent, fake model + fake auth gate + agent folder loading test/fixtures/fake-oauth-provider.ts (same as test/e2e/web-onboarding.ts). The fake code and key reached the page only from a local vault server.

## Steps and observed results

- [2026-12-10T14:22:22.532Z] setup --no-open printed "Finish setup in the browser page: http://127.0.0.1:<port>/start?token=<redacted>"; home existed before consent: false
- [2026-12-10T14:22:22.532Z] Aside CLI repl opened the URL; address after load has no token (http://127.0.0.1:<port>/); steps shown: Language, Permission, License, Engine, Start
- [2026-12-10T14:22:40.665Z] Permission step: Agree disabled with 'agree', enabled with '동의'; Agree moved to Engine license; consent.json written in the isolated home
- [2026-12-10T14:23:05.590Z] Engine step: Install -> phases Download/License/Check/Ready; ended at Start (Engine checked)
- [2026-12-10T14:23:17.342Z] Start: setup exited 0; page moved to http://127.0.0.1:<web>/setup "Set up zigmini" Step 1 of 4, Next disabled, Skip for now shown; header shows "Sign in to a model account"; launchd labels com.zigmini.qa-f3-1.gateway and .bridge; /api/health omo ready, accounts.ready false, providers 0
- [2026-12-10T14:23:56.703Z] Fake OAuth: Sign in under Other providers -> auth URL https://example.com/fake-login?state=1, progress line, method select; view survived closing and reopening the tab; Paste code -> password field; submit -> 'Signed in.', account 'default' with Sign in again/Pin/Remove; field gone; Next enabled; /api/health accounts.ready true, providers 1
- [2026-12-10T14:24:14.533Z] Fake key: wrong key -> 'The provider rejected this key. Check it and enter it again.' and the field empty; right key -> 'Saved. The key ends in 3a91.', key not in page HTML
- [2026-12-10T14:25:23.167Z] Second fake OAuth account: 'Add an account' -> state=2 URL, method select, paste code, then the name prompt shown verbatim (input masked as password); typed 'work'; list then shows 'default' and 'login-2' with order arrows (↓/↑), Pin, Remove, Sign in again. The typed name is not the listed name (engine-side naming; see notes)
- [2026-12-10T14:25:41.038Z] Setup step 2 Notion: 'No token is set.', token field + Save, Back/Next; step 3: External access 'Now: not chosen' (Home Wi-Fi only / Tailscale / Your own domain), enrollment QR, 'No app (APK) is available' (screenshot with the QR deleted; retaken with QR blurred)
- [2026-12-10T14:26:25.055Z] Access step: domain https://front.example.net -> 'check failed: getaddrinfo ENOTFOUND front.example.net' with the Caddy example naming the app port; nothing saved (no access.json). Expected for a non-resolving fake domain; the existing domain check, not this change
- [2026-12-10T14:28:34.024Z] Done step: 'zigmini is ready. Press Start chatting.' -> / with the tour (skipped). Chat 'F3 check: say hello' answered by Zig: 'Hello from the fake model. Done.' A line 'A collaboration input could not be passed on (native_binding_unavailable).' shows above the turn (also seen by todo 11; not this change)
- [2026-12-10T14:29:18.350Z] Pin: login-2 -> 'Pinned', button 'Unpin'; /api/accounts pinned:true. Order: ↑ on login-2 -> list login-2, default; /api/accounts order matches
- [2026-12-10T14:29:32.766Z] Remove (phone 390x844): confirmation under 'default': 'This removes the sign-in from the engine's agent folder. OMO in the terminal that uses the same folder loses it too.' Remove/Keep; no sideways overflow; Keep kept both accounts; viewport restored to 1440x900
- [2026-12-10T14:29:49.120Z] Remove (desktop): confirmation shown, Remove -> 'default was removed.'; /api/accounts lists login-2 only. gateway.log accounts_change lines for login, key_rejected, key ok, login, pin, order, remove with surface/provider/action/outcome only
- [2026-12-10T14:30:24.495Z] Front Host (proxy giving Host front.example.net + X-Forwarded-For; access.json domain written directly because the web form's domain check needs real DNS): GET /api/health 200, GET /api/accounts/status 200, GET /api/accounts 403 mac_only; POST key/login/pin, PUT notion-token, POST update/consent, POST access all 403 mac_only. Page: 'Sign in on the Mac or in the phone app' + info tip, provider states only, 0 action buttons, 0 inputs/forms/links; phone 390x844 no overflow
- [2026-12-10T14:30:59.315Z] Attention: Claude CLI slot with signInRequired login_expired seeded into the isolated agent auth.json, `zigmini restart bridge` (isolated env) -> /api/health accounts.needsAttention true. Header: notice 'Needs a new sign-in: Anthropic Subscription (Claude Pro/Max)' + button 'Sign in again', input/Send enabled, not cut; phone 390x844 both visible, no overflow. Button opens Settings at Model accounts (Claude row at top 189px): summary 'An account needs a new sign-in. Press Sign in again on it.', account 'default' Needs a new sign-in with Sign in again, 'Test (uses one short request)', Pin, Remove
- [2026-12-10T14:32:56.090Z] Evidence note: my QR redaction pass blacked out the light-themed bootstrap screenshots 01-06 (white page background); deleted them; bootstrap screens retaken below in a second decline run (language, permission at desktop and phone); the Engine/Start states are recorded by the snapshot text above only
- [2026-12-10T14:33:12.911Z] Decline run (second empty HOME, prefix com.zigmini.qa-f3-2): Do not agree -> 'You did not agree. Nothing was installed. Close this page.'; setup exit 3; no install home; no launchd label; phone 390x844 no overflow
- [2026-12-10T14:33:29.977Z] Secrets: fake code, fake key, wrong key, fake access/refresh tokens found in none of: isolated home logs/data/sessions/run, setup stdout/stderr, GET /api/accounts, /api/accounts/status, /api/accounts/login, /api/health, /api/settings/notion-token

## Cleanup

- world: `zigmini stop --uninstall` exit 0 (both qa-f3-1 plists removed from the isolated HOME's LaunchAgents), launchd labels left 0, ports left 0, processes left 0, root removed; decline run root removed; no /tmp/zgw-f3* left.
- Before/after (before.txt, after.txt in this folder): ~/.zigmini names SAME, ~/Library/LaunchAgents SAME, com.zigmini launchd labels SAME, ~/.omo/agent/auth.json mtime SAME (1796892503). Production touched only by GET http://127.0.0.1:8700/api/health (200 before and after).
- Resources: free disk ~86.0 GB before and after; fseventsd RSS 12.4 MB -> 11.9 MB, CPU 0-2%.

## Screenshots

- 01-desktop-bootstrap-language.png
- 02-desktop-bootstrap-permission.png
- 03-phone-bootstrap-permission.png
- 04-phone-bootstrap-declined.png
- 07-desktop-gateway-setup-step1.png
- 08-desktop-oauth-method-select.png
- 09-desktop-oauth-paste-code.png
- 10-desktop-oauth-signed-in.png
- 11-desktop-key-rejected.png
- 12-desktop-key-saved.png
- 13-desktop-oauth-name-prompt.png
- 14-desktop-two-accounts.png
- 15-desktop-setup-notion.png
- 16-desktop-setup-access-domain.png
- 17-desktop-setup-access-changed.png
- 18-desktop-setup-done.png
- 19-desktop-chat-answered.png
- 20-desktop-settings-accounts-before.png
- 21-desktop-accounts-pinned.png
- 22-desktop-accounts-ordered.png
- 23-phone-remove-confirmation.png
- 24-desktop-remove-confirmation.png
- 25-desktop-account-removed.png
- 26-desktop-front-host-status-only.png
- 27-phone-front-host-status-only.png
- 28-desktop-header-attention.png
- 29-phone-header-attention.png
- 30-desktop-accounts-attention.png
- 31-phone-accounts-attention.png
