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

## Final gates (merged tree with origin/dev 82a81e16)

| Gate | Commit | Command | Result |
| --- | --- | --- | --- |
| test:all | 379e4eb8 | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all` | exit 0; unit 419 shared + 5 alone, contract 150 shared + 3 alone, failed=none; tree clean; 7628 pass, 0 fail |
| test:all (first round) | 2ee4f3f0 | same | exit 0; same counts |
| Android | 2ee4f3f0 | `bun run heavy android --clean-env -- ./android/build.sh test` | BUILD SUCCESSFUL; 912 tests, 0 failed, 11 skipped; debug APK built. 379e4eb8 changes no Android file. |
| Gateway mutation | 379e4eb8 | `bun run heavy mutation --clean-env -- bun run test:mutation` | seed 1442141257, 133 mutants, 0 survived; `pinRoute` `return OK;` deletion killed (`mutation/web-onboarding-login-task-4-seed1442141257.json`) |
| Gateway mutation (first round) | 2ee4f3f0 | same | seed 73703817, 132 mutants, 0 survived; it showed the one-line `pinRoute` gave no mutant, fixed in 5ff12e2c |
| Android mutation | 2ee4f3f0 | `bun run heavy mutation --clean-env -- ./android/build.sh mutation '' dev.zigmini.app.AccountsMutationTest` | seed 438643923377465, 40 of 186 candidates, 40 killed, 0 survived; `accountCanPin` and `accountPinName` mutants killed |

New tests: gateway guard `writes: a phone pins and unpins ...` (mutation group `writes`), contract phone pin/unpin with the engine store check, Android `guardPinName` and the pin cases of `guardAccountRows` (both run by `AccountsMutationTest`), `AccountsApiTest` pin test, `AccountsModelTest` pin test, `AccountsScreenTest` pin screen test. Mutation-watched: 3 of 7 (43%).
