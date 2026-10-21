# Web notification settings: manual QA

Date: 2026-10-21. Real worktree web client and gateway, fake native RPC, disposable
HOME/data, no paired real device and no external notifications.
Fixture: `qa-server.ts`, launched through the shared test heavy slot.

## Browser path

Aside official CLI was used first. `aside guide repl` was read.
Two task-owned pages exercised default, both saves and live synchronization.
Aside's exposed page API did not implement `setViewportSize`; its CDP member
was unavailable. The pages were closed and the REPL exited 0.

BrowserSkill was the next permitted path. Its ready attached engine created
an unfocused task-owned agent window. Only that window's tab was used.
Per-tab emulation used 1440 x 1000 desktop and 390 x 844 mobile with touch.
No user tabs, cookies, profile settings or foreground focus were modified.
The existing UI rendered in its dark appearance; a separate light theme is not
claimed. No Bun.WebView or WebKit was used.

## Results

| Scenario | Action and observed result | Verdict |
| --- | --- | --- |
| Existing-install default | Open settings on a fresh real gateway: exactly two options, inbox-only selected after GET | PASS |
| All replies save | Select all-replies in Aside, then inspect fresh snapshot: all-replies selected | PASS |
| Cross-client sync | Open a second page: all-replies loaded. Select inbox-only there; both page snapshots show inbox-only without reload | PASS |
| Mobile behavior | At 390 x 844 select all-replies. Saving temporarily disables the selector and retains confirmed inbox-only; completion shows all-replies | PASS |
| Persistence | Restart isolated gateway without replacing its data. GET returns `{mode:"all-replies"}` | PASS |
| Desktop behavior | Reload real client, open settings, save inbox-only; exact DOM completion state confirms enabled selector and inbox-only | PASS |
| Offline | Stop isolated gateway; selector retains inbox-only, is disabled and displays reconnect status | PASS |
| Layout | Inspect full viewport captures at both sizes: readable option/description, no clipped or overlapping notification controls | PASS |
| Console | No application JavaScript exception. Expected absent-APK endpoint 404 and browser-extension invalid-resource errors were present | PASS with fixture/browser-only errors noted |

Saved PNGs are unscaled crops of the actual notification section, excluding
the disposable enrollment QR and irrelevant session path. Full viewport images
were inspected before cropping, not committed. Pixel coordinates came from the
rendered section's bounding rectangle and devicePixelRatio. The macOS crop tool
rejected an exact bottom-edge crop silently; moving its origin up two pixels
produced the verified region. Invalid full-frame output was replaced.

- `web-desktop-inbox.png`: 876 x 288.
- `web-desktop-all.png`: 876 x 288.
- `web-mobile-inbox.png`: 780 x 288.
- `web-mobile-all.png`: 780 x 288.

The whole feature's delayed GET/PUT and failed-write behavior is additionally
covered by the deterministic controller guards. No actual failed PUT was
injected during this manual run.

## Cleanup

BrowserSkill emulation was cleared before stopping its session.
The isolated server printed `QA_CLEANED gateway rpc control temporary-home`
and exited 0. The `/stop` control connection closed before its JSON response
flushed; cleanup was verified by the process result, not that response.
Aside's two pages and REPL were already closed. Temporary raw captures are
removed separately; only cropped evidence remains in the repository.
