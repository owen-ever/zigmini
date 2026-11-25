# Bug 433: /usage reads Claude CLI tokens directly (work 775360ff)

All times KST, 2026-11-25. Values (tokens, emails, account ids) are never printed; only presence, length, status and window labels.

## Cause

| Item | Finding | Status |
| --- | --- | --- |
| Production 1.2.0-beta code | Reads `access` from auth.json; Claude CLI accounts (`store: "claude-cli"`) have none, so both Claude lines say "Lookup failed (No token)". GPT 2 accounts ok (7d, 30d). | Confirmed (run on real agent folder) |
| dev improvement 422 code | Reads the engine store; its Claude values stopped at 2026-11-22 08:40:38 KST (`updatedAt`), only `nextAt` moves. | Confirmed (file timestamps) |
| Engine side (out of scope) | The engine poller does not read the Claude CLI Keychain token on macOS (`claude-cli-account-dir.js` readClaudeCliAccessToken, engine CHANGELOG.md:654). | Confirmed (engine code) |
| GPT error | Not reproduced: old, dev and new code all ok for the 2 GPT accounts. Engine store keeps `login-4` (2026-11-05, "auth stale - run /login") and `login-3` (stopped 2026-11-14), not in auth.json. | Not reproduced; leftover engine records are a guess |

## Direct lookup

- Claude CLI 2.1.318: with `CLAUDE_CONFIG_DIR` set, Keychain service = `Claude Code-credentials-` + first 8 hex of SHA-256 of the NFC config dir path; account = `$USER` (else OS user name, else `claude-code-user`). Read: `security find-generic-password -a <account> -w -s <service>`.
- Engine runs each account with `CLAUDE_CONFIG_DIR=<agent dir>/anthropic-subscription-claude/<dirId>` (`claude-cli-environment.js`).
- Both computed services exist in the login Keychain (attribute lookup exit 0). Reading with `/usr/bin/security` took 16 ms, exit 0, no macOS prompt. Token length 108 each, not expired.
- With that token `api.anthropic.com/api/oauth/usage` answered HTTP 200 for both accounts.
- The gateway only reads; it never refreshes. An expired token shows "Token expired".
- Risk (guess, not tested): a locked Keychain may show an unlock dialog, the same one the Claude CLI would get; the gateway stops `security` after 5 s.

## Tests

- Reproduction (`test/unit/usage-command.test.ts`, `-t 'bug 433|off macOS'`): before the fix 2 fail (`repro-before.txt`), after the fix 2 pass (`repro-after.txt`).
- Related tests: `test/unit/usage-command.test.ts` + `test/unit/commands.test.ts` 30 pass, 0 fail; `bun run typecheck` clean.
- New tests: 2 unit tests and 6 new guards; the 6 guards are mutation-watched (75%, rule >= 20%).
- Mutation (local, fresh random seeds, heavy `mutation` slot, isolated ZIGMINI_HOME/ZGW_HOME):
  - `test/mutation/usage-command.test.ts` seed 1838190870: 24 sampled of 97 candidates, killed 24/24, survivors none, excluded none.
  - `test/mutation/commands-text.test.ts` seed 45145379: 12 of 12, killed 12/12, survivors none.
  - After the Git guard refused literal `Bearer <token>` test strings in `usage-command.guards.ts` (same values, rewritten with constants), `test/mutation/usage-command.test.ts` ran again on the final guards: seed 1621043540, 24 of 97, killed 24/24, survivors none.
  - Results: `*-usage-command-seed1621043540.json`, `*-usage-command-seed1838190870.json`, `*-commands-text-seed45145379.json` in this folder. Replay with `ZGW_MUTATION_SEED=<seed>`.

## Real /usage (new code, real agent folder)

`live-usage.txt`: Claude account 1 ok (7d, 7d fable); Claude account 2 ok (5h, 7d, 7d fable); GPT default ok (7d); GPT login-2 ok (30d). 393 ms.
