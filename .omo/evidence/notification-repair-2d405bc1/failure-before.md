# Notification activation failure before the fix

- Date: 2026-10-23 KST.
- Base: origin/dev `55fd077a29e5084f84123f5c6cd498918d93a984`.
- Branch: `fix/notification-settings-2d405bc1`.
- Engine: installed immutable `5.1.35-zgw.8`, read/executed without modification.
- Test: `test/contract/notification-activation-native.contract.test.ts`.
- Invocation: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR"
  ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo"
  bun test test/contract/notification-activation-native.contract.test.ts`.
- Terminal subscription: `mon_S466MTHBSS94DMVV`.
- Exit: 1. Result: 0 passed, 1 failed, 1 assertion. Duration: 3.06 seconds.

## Actual boundary

The existing `startInboxServer` fixture starts the real gateway, real bridge,
and installed native engine with an isolated synthetic provider configuration.
The fixture enrolls an approved synthetic Android device. Before gateway
startup, the test seeds a completed work and its synthetic 68 MiB custom-entry
history. The approved device sends `PUT /api/settings/notifications` with
`{"mode":"all-replies"}`. No production request or model prompt is sent.

```json
{"scenario":"completed-large-history-activation","status":500,"overflow":"socket event queue overflow: 0 queued + 71313609 incoming > 67108864","openedHistorical":1,"fakeProviderRequests":0}
```

The assertion expecting HTTP 200 failed. The same test also requires no
`open_session` for completed history and no model requests. Those later
assertions were not reached because the HTTP assertion failed.

The fixture's `finally` block completed gateway, bridge, native-child and
temporary-directory teardown. The command exited without cleanup errors.

## Incident correlation

Current service file-descriptor inspection identified the actual log files.
`~/.zigmini/logs/gateway.log:6946,6989` reports the same setting PUT failure
after `omo_disconnected`. `~/.zigmini/logs/bridge.log:4421,4441` reports
`get_entries` responses of 70,260,461 and 70,261,003 bytes exceeding 67,108,864
bytes. The disconnections occurred on 2026-10-23 at 17:38:19.318 and
17:38:28.307 KST.

No private transcript, device credential, internal hostname or raw production
record is copied into this receipt. The exact app-visible proxy wording is
not yet captured. No NAS or external proxy defect is inferred.
