# Parent manual QA: actual Android APK

- Date: 2026-10-23 KST.
- Parent work: `2d405bc1`, command 1.
- Exact APK and source hashes: `android-final.md`.
- Runtime: Android 35 ARM64, emulator 37.2.12, task-owned `emulator-5580`.
- Normal display: 1080 x 2340, density 440, font scale 1.
- Narrow display: 960 x 2100, density 480 (320dp), font scale 1.5.
- Only the task-owned emulator received the APK. No phone was installed.
- The fixture was `test/fixtures/notification-settings-ui.ts`: real gateway,
  real bridge, immutable native engine, a completed synthetic 68 MiB history,
  and a synthetic provider. The app used normal one-use-token enrollment.
- The parent drove the actual installed APK through adb input, captured it
  with Android `screencap`, and directly opened all seven PNGs below.
- No browser was used. Browser fallback rules do not apply to native APK QA.

## Results

| Scenario | Action and observed result | Verdict | Artifact |
| --- | --- | --- | --- |
| Default | Fresh owned gateway returned `inbox-only` before any selection. | PASS | Parent API observation; native/server contract receipt in `backend-implementation.md` |
| All replies from approved app | Subscribed to the web socket update before tapping. Received `notifications.updated` with `all-replies`; web GET returned the same mode. | PASS | `app-all-replies-normal.png` |
| Inbox only from approved app | Subscribed before tapping. Received the update with `inbox-only`; web GET returned the same mode. | PASS | `app-inbox-only-normal.png` |
| Web-to-app synchronization | PUT on the owned trusted web endpoint returned HTTP 200 and `all-replies`. The actual app changed its selection. | PASS | `app-web-sync-normal.png` |
| Narrow enlarged settings | Both complete choice labels, Manual and Close fit after scrolling. No choice overlaps or clipped choice glyphs. | PASS | `app-all-replies-narrow-font150.png` |
| Close and reopen settings | Saved inbox-only in the actual app, closed settings, reopened it, and inspected the retained selection. | PASS | `app-inbox-reopen-narrow-font150.png` |
| Gateway and app restart | Saved all-replies in the app, restarted the owned gateway, force-stopped/reopened only the emulator app, confirmed its connected header, and reopened settings. GET and the app retained all-replies. | PASS | `app-all-replies-reconnected-font150.png` |
| Status-screen removal | Opened the actual status screen. Neither choice appeared in its XML tree or screenshot. | PASS | `app-status-narrow-font150.png` |
| No old-work activation/model use | The owning RPC observer reported `historicalOpens: 0`; the synthetic provider log count was `modelRequests: 0` after all toggles and restarts. | PASS | Parent `/status` observation; actual native contract also asserts these counts |
| History/ACK/ownership edge cases | Existing server contracts plus the extended actual-native test cover no old backfill, same-text distinct IDs, terminal downtime tail, ACK replay/suppression, rejected credentials and shared settings. Android model guards cover gateway ownership and stale responses. | PASS for focused runs | `backend-implementation.md`, `ui-implementation.md` |

Each screenshot shows only synthetic fixture content. The standard Android
emulator NAT address is not an owner's network address. No enrollment token,
device credential or production transcript appears in the captures.

The status screenshot also shows a pre-existing enlarged-text clipping issue in
the user card subtitle. The notification move did not modify that card. It is
recorded separately as bug 198 and is not repaired in this task.

## Cleanup and resource receipts

- Fixture process monitor: `mon_GPBSSDNNM1ZEFTTW`; shutdown was requested with
  Ctrl+C. The wrapper exited 130 rather than emitting the fixture's clean marker.
  This alone was not treated as cleanup proof.
- The parent identified the remaining fixture roots by creation time
  18:29:45 KST, the unique completed-notification-ui history file, and the
  fixture access record matching its owned app port.
- Canonical `test/fixtures/owned-processes.py --stop` returned `remaining: []`
  and `stopped: []` for both `zgw-contract-Z2YUH8` and
  `zgw-inbox-server-71vSrJ`. Both disposable roots were then removed.
- Emulator monitor: `mon_3Z5BW9M0AY29J7YR`, exit 0 after its own `emu kill`.
- Isolated ADB port 5041 was stopped. No listeners remained on the fixture
  gateway/control or emulator/ADB ports.
- Cleanup monitor: `mon_PJ8GXT4KTX2H14KQ`, exit 0. The temporary downloaded SDK,
  system image and AVD were removed. Free disk returned to 44 GiB.
- The exact APK, seven captures, source, branches and failure receipts remain.
