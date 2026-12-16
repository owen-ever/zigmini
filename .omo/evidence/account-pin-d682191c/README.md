# Work d682191c: pin and unpin model accounts from the app (improvement 619)

## Engine support (production engine 5.1.79-zgw.18, read from code)

| Provider | Engine pin/unpin | Command | Account choice reads the stored pin |
| --- | --- | --- | --- |
| Claude (`anthropic-subscription`) | yes | `/claude-account pin <id>` / `unpin` (`core/extensions/builtin/anthropic-subscription/account-command.js:51-77`) | own lane: `auth-lane.js:66` `settings.pinnedAccount ?? stored.pinned` |
| ChatGPT (`chatgpt-subscription`) | yes | `/gpt-account pin <id>` / `unpin` (`gpt-account.js:181-187`) | shared pool: `credential-pool/session-slot.js:24-27` |
| Cursor (`cursor-cli-oauth`) | yes | `/cursor-account pin <name>` / `unpin` (`cursor-cli-oauth/account-command.js:70-75`) | own lane: `cursor-cli-oauth/failover.js:84` |
| Every other provider | yes | `/account <provider> pin <id>` / `unpin` (`builtin/account/index.js:46-53`) | shared pool: `model-runtime.js:803-821`, `session-slot.js:24-27` |

All of them write the same stored value. The gateway calls the engine RPC `account_pin` (`modes/rpc/connection-handler.js:2044-2047`, `name: null` clears it), which runs `pinCredentialAccount` (`core/credential-accounts.js:324-358`). No engine patch is needed. For Claude and Cursor, a `pinnedAccount` in the engine settings wins over the stored pin.

## Files in this folder

- `fail-first-gateway.md`: the new gateway guards fail on origin/dev 848aef12 and pass on this branch.
- `isolated-gateway-pin.md`: a real isolated gateway and engine; the phone's pin and unpin change the engine's stored pin.
- Screen captures (Robolectric, 390 dp; `AccountsScreenTest.everyAccountShowsItsPinAndPinsOrUnpinsFromThePhone`): `accounts-pin-before-390.png`, `accounts-pin-after-390.png`, `accounts-pin-korean-390.png`. The repository keeps PNG files under `.omo` out of git (`.gitignore` `.omo/**/*.png`), so they are kept in the main checkout at `~/Developer/zigmini-gateway/.omo/evidence/account-pin-d682191c/screens/`. `./android/build.sh screens` makes them again in `android/app/build/screenshots/`.
