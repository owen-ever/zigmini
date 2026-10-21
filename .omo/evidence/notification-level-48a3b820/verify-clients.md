# Notification client verification

Date: 2026-10-21.
Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.

## Wire values

`investigate-contract.md` specifies `inbox-only` and `all-replies`.
Both client implementations use those exact values:

- Web: `web/notifications.js` accepts these two strings in
  `notificationMode`.
- Android: `android/core/src/main/kotlin/dev/zigmini/core/NotificationSettings.kt`
  maps these strings to `INBOX_ONLY` and `ALL_REPLIES`.
- Shared TypeScript protocol: `src/protocol.ts` declares
  `NotificationMode = "inbox-only" | "all-replies"`.

Result: **PASS**, the wire values agree across the contract, Web, Android and
shared protocol.

## Android focused-test evidence

`implement-android.md` records an existing focused core/app invocation:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- bash android/build.sh notification-test
```

The report records exit 0 and 83 tests passing, with no failures, errors or
skipped cases. It also states that a final-source app-only rerun was still in
progress after a subsequent UI edit. This verification did not rerun Android.

Result: **EVIDENCE PRESENT** for the focused run; the report does not establish
completion of the later app-only rerun.

## Focused Web test

Command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/notification-web.test.ts
```

The heavy test slot was initially occupied. The monitored command completed
within the 180-second bound with exit code 0:

```text
bun test v1.4.2
test/unit/notification-web.test.ts:
23 pass
0 fail
Ran 23 tests across 1 file. [28.00ms]
watcher completed (exit code 0)
```

Result: **PASS**, 23 passed and 0 failed.
