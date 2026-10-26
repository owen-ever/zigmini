# Final combined notification QA

- Date: 2026-10-26 KST; work command 8.
- Delivered dev input: `2daf3218506bf33146653e5d3bc8d58bacc51b5f`.
- Existing notification commits and verified preceding combination are retained:
  `ff7f4dcb`, `5b400a46`, `70a6e8f5`.
- Final APK: `zigmini-integration-ui-debug.apk`.
- SHA-256: `5f554a932d1abc1f0a701794ec93c8e9eddec123a414a210fafa2cf6e4d87a99`.
- Final Android command: `./android/build.sh test`, shared Android slot,
  monitor `mon_48YAE933E91K22NM`, session `bash_101`, exit 0.
- Build duration: 3m 22s. XML: 85 suites, 593 cases, zero failures/errors,
  one existing separate-live-fixture skip (`GatewayLiveTest`).
- Final typecheck plus affected web guards: monitor `mon_PNMBYWJ5RSHC3GGE`,
  session `bash_100`, exit 0; 77 cases across three files, zero failures.
- The earlier combined full gateway run and fresh mutation samples are in
  `integration-checks-df09d999.json`. Git comparison confirmed no change to
  backend source, contracts, native fixture and notification/security mutation
  inputs when UI delivery was added. Only those unchanged results are reused.

## Actual app, not a rendered mock

The parent installed this exact APK with `adb install -r` only on its owned
API 36 arm64 emulator. Normal display: 1080x2340, density 440, font scale 1.
Narrow display: 960x2100, density 480 (320dp), font scale 1.5.
The SDK was reused read-only, with a newly owned AVD and Android home.
ADB server 15096 used a non-phone USB selector. No real phone was installed.

The real gateway, bridge and pinned native engine ran with a synthetic provider
and a completed 68 MiB JSONL history through
`test/fixtures/notification-settings-ui.ts`. Enrollment used the normal app
address/token form. A trusted websocket subscribed to `device.list` before
the registration tap. The token stayed in memory and was not captured.

| Scenario | Observation | Evidence |
| --- | --- | --- |
| Initial default | API returned inbox-only before any selection | Parent API observation; unchanged default/authorization contracts in the full gateway run |
| App selects all replies | Registered notification event before tap; app selection and web GET became all-replies | `integration-all-replies-normal.png` |
| App selects inbox only | Registered event before tap; app selection and web GET became inbox-only | `integration-inbox-only-normal.png` |
| Settings close/reopen | Closed the screen, changed to 320dp/150% and reopened the existing settings screen; inbox-only remained selected | `integration-inbox-reopen-font150.png` |
| Web-to-app sync | Trusted PUT returned HTTP 200; event and actual app changed to all-replies | `integration-web-sync-font150-bottom.png` |
| Narrow app saves | Tapped inbox-only and then all-replies at 150% font; each emitted the expected event and final API returned all-replies | `integration-inbox-only-font150-bottom.png` |
| Gateway/app restart | Restarted only the owned fixture and emulator app; API and reopened app retained all-replies | `integration-all-replies-restarted-font150.png`, `integration-all-replies-restarted-bottom.png` |
| Work-status absence | Actual status XML contains neither notification choice nor security allowed-values control | `integration-status-font150.png` |
| Adjacent controls | Both choices precede Manual; security allowed values follows Manual; Close is reachable by scrolling | Normal and bottom settings captures above |
| No historical wake/model call | Fixture status returned `historicalOpens: 0`, `modelRequests: 0` after toggles and restart | Parent status endpoint observation; native contract in the full gateway run asserts the same boundary |

The parent opened all eight PNGs directly. The intermediate reopen and restart
captures show a partially scrolled viewport. The corresponding bottom captures
show complete controls, including Close; partial viewport edges are not
described as glyph clipping or a complete-screen capture.

All images contain synthetic fixture content only. The emulator NAT address is
not the operator's host address. No token or credential appears in the captures.
The emulator emitted one color-buffer-handle warning; the inspected frames are
complete and the warning is not used as evidence of a product defect.

The status image still shows the separately documented bug 198 user-card
subtitle clipping. This repair does not change that card. UI 184 remains
unconfirmed and 202 record-only. The final header retains the delivered model
control reservation/ellipsis rather than reverting UI 199.

## Scope and cleanup

No browser was used for this native APK verification. The incoming web margin
and diagram-specific gutter are unchanged from the delivered UI source and
remain covered by its prior real web captures plus the final affected guards.

The parent closed its websocket and sent SIGTERM only to the confirmed fixture
Bun process, allowing `finally` cleanup. It stopped only emulator 5592 through
its console and stopped only ADB 15096. Final clean-marker/process/port evidence
is recorded in the integration result. Source, all APKs and captures stay.

The first API lookup used a wrong settings URL and received a non-JSON
not-found response. The parent read `src/main.ts`, corrected the route to
`/api/settings/notifications` and reused the already open socket. This was a QA
invocation error, not the original HTTP 500 defect and not a product failure.
