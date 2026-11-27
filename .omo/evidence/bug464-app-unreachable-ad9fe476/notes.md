# Android bug 464 verification

Baseline: `61a89523`. The baseline runs contain the new tests but not the product fix.

- `before.txt`: all 11 status cases failed. Each JUnit failure was `known status failure must replace Checking expected:<[Unreachable]> but was:<[Loading]>`.
- `before-websocket.txt`: all 4 WebSocket cases reached a failed connection state and then failed the Compose assertion for the missing connection-failure heading.
- `after-focused.txt`: 18 cases passed (13 model cases, 5 Compose cases).
- Robolectric renders `ZigApp` through a real `AppModel`, with deterministic HTTP and WebSocket response injection at the OkHttp boundary. No devices, emulator, or production gateway are used. Phone: 411 × 891 dp; tablet: 1280 × 800 dp. Each has separate English and Korean captures.
- `GatewayFailureMutationTest` uses the Android `CodeMutator` to modify compiled classifier instructions. Five independent instruction groups are watched. Logs record the run seed, selected mutant IDs, and any equivalent exclusions with reasons.
- `mutation.txt` and `android-gateway-failure-*.txt`: seed `1284103506085325`; 12 selected mutants killed, 0 survivors, 1 equivalent candidate excluded because 1 and 2 take the same zero-test branch. Mutation watches: 5 of 23 new tests (21.7%).
- The first full run on `357cf67c` found an interaction in the existing `GatewayIsolationTest`: its intentionally failed WebSocket could change the screen before the legacy HTTP enrollment assertions ran. The fixture now holds that unrelated WebSocket response until the assertions are done, keeping the original assertions intact.
- The follow-up also delivers socket failure callbacks outside the socket lock, avoiding lock inversion with the notification listener.

## Connection boundaries

| Owner | Consumer | Contract and verification |
| --- | --- | --- |
| `GatewayApi` | `AppModel` | Failed `/api/gateway` and `/api/device/status` checks do not manufacture a pairing answer or erase saved credentials. Exercise DNS, route, refusal, offline, TLS, timeout, HTTP 401/403/500/502, and unreadable status. |
| `GatewaySocket` | `AppModel`, notification connections | Failure metadata accompanies the existing state transitions. Existing notification listeners still receive the socket state. Exercise invalid upgrade, proxy failure, and both HTTP rejection codes. |
| `AppModel` | `ZigApp`, `StatusGatewayList` | Keep the last known failure visible until recovery; use the existing gateway selection target and saved credentials. Exercise one-tap switching, immediate retry, and automatic retry. |
