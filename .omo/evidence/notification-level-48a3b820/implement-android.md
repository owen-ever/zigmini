# Android notification levels implementation

Date: 2026-10-21.
Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
Scope: Android only, plus this requested report. No commits, version changes,
production access, phone/emulator installation or real notification delivery.
Concurrent server, web and parent documentation changes were preserved.

## Implementation

- Core defines exactly `inbox-only` and `all-replies`. GET and PUT use
  `/api/settings/notifications` and existing approved-app authentication.
  Unknown modes, non-string modes, extra keys and malformed/error responses
  fail; the phone never substitutes a successful local default.
- AppModel loads on connection/reconnection and applies `notifications.updated`.
  A request generation invalidates earlier reads and writes. Requests capture
  their gateway session and API. Gateway activation resets the entire settings
  state and cancels the previous session. One local write runs at a time.
  An update event during PUT causes a fresh GET instead of applying a stale
  response. Confirmed state remains visible on failed writes.
- The status screen shows exactly `확인함 알림만` and `모든 답장 알림`,
  including with one gateway. Loading, saving, errors and retry are visible.
  The improvement 173 gateway picker remains outside this control and keeps its
  existing single-gateway hiding and active-gateway no-op behavior.
- Reply parsing requires nonblank string identity, conversation, title and
  text, with an optional nonblank string work ID. ACK is
  `reply.notification.ack` with `{id}`. ConnectionService remains the single
  notification posting owner; AppModel chat frames never post notifications.
- Replies reuse the existing per-gateway silent, vibrating question channel,
  have a separate notification kind ID, and open chat on their source gateway.
  Explicit reminders, questions, channel preferences and presence remain
  unchanged.
- Per-gateway SharedPreferences handled receipts are committed synchronously
  before posting and before ACK. A handled replay re-ACKs without posting,
  including after dismissal and a new notifier instance. Gateway removal clears
  that gateway's receipts. The process-wide reply lock serializes receipt/post
  handling. Blocked channels do not reserve receipts or ACK new occurrences.

### Crash boundary

The platform notification post and receipt commit are not atomic. Reserving the
receipt first prevents a repeated alert after restart. A process crash between
that commit and the platform post can lose one alert; replay then re-ACKs it.
A rejected platform post removes its reservation and does not ACK. This is not
an absolute exactly-once notification guarantee.

## Owned changed files

Production:

- `android/core/src/main/kotlin/dev/zigmini/core/NotificationSettings.kt`
- `android/core/src/main/kotlin/dev/zigmini/core/ReplyNotifications.kt`
- `android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/ReminderNotifier.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/ui/NotificationSettings.kt`

Tests and focused runner:

- `android/core/src/test/kotlin/dev/zigmini/core/NotificationSettingsApiTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/NotificationSettingsModelTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/NotificationSettingsScreenTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/NotificationSettingsGuardTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/NotificationSettingsMutationTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/ReminderNotifierTest.kt`
- `android/build.sh`

The runner adds `notification-test` because the existing wrapper could run
filtered app tests but had no focused combined core/app invocation. The new
command runs the new cases and neighboring question/reminder, gateway isolation,
notify connection/routing and improvement 173 cases. It does not build an APK
or run mutation tests. Mutation also accepts an optional third argument for
a focused class filter. The full `test` and unfiltered `mutation` commands are
unchanged.

## Regression and guard coverage

New ordinary/guard cases: 39 (3 core API, 6 model, 16 rendered UI cases across
two widths, 5 notifier, 9 guard cases). Nine of 39 are mutation guards: 23.1%.
Including the separate mutation runner case gives nine of 40: 22.5%.

Model regressions use explicit deferred results and main-looper draining,
without sleeps. They cover late GET/event ordering, reconnect, serialized
writes, event/PUT reconciliation, failures, malformed events and both read and
write results from a cancelled gateway session. Noncancellable deferred
responses exercise the explicit session check rather than cancellation alone.

Notifier regressions cover main/work replies, identical text with distinct IDs,
gateway isolation, chat tap routing, silent vibration, lost ACK plus dismissal
and notifier recreation, blocked-channel/no-receipt/no-ACK, chat-frame ignoring
and receipt cleanup.

Nine guard cases exercise both modes, strict object/value validation, main/work
payload preservation, required identity/content fields, malformed/foreign
envelopes and ACK shape/escaping. The existing CodeMutator mutates the shipped
core parser/ACK bytecode. A fresh random seed chooses at most 12 mutants, with a
two-second bound per mutant. The runner records the seed, candidates,
exclusions, killed mutants and survivors in
`android/app/build/mutation/notification-settings.txt`. Existing literal-null
return replacements and existing framework-proven equivalent mutations have
explicit exclusion reasons.

Parent-owned final mutation command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- bash android/build.sh mutation
```

`ZGW_MUTATION_SEED=<recorded seed>` replays a run. Mutation remains outside the
normal test task and CI. This owner did not run the final mutation suite.
The owner queued this focused sample, using a freshly generated seed:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- bash android/build.sh mutation 1271646894 'dev.zigmini.app.NotificationSettingsMutationTest'
```

The original run has no recoverable completion result. Its monitor was
`mon_S24C1WCF2BKSKE57` (original session handle `bash_10`), with recorded
process PID 59378. That process no longer exists. The original terminal state
records the monitor as suspended; the current terminal registry cannot resolve
its monitor ID. Neither the mutation output directory nor a copied
notification-settings mutation evidence file exists. No mutation pass, failure
or exit code can therefore be established. This run was not relaunched.
The parent still owns the final mutation gate.

## Verification results

- Kotlin diagnostics were attempted. `kotlin-lsp` is not installed.
  Bash LSP is also unavailable. No language-server dependency was installed.
  TS7 startup was unavailable in the parent context; this track contains no
  TypeScript source changes.
- `bash -n android/build.sh`: exit 0.
- `git diff --check -- android`: exit 0.
- Initial heavy-slot invocation with `./android/build.sh notification-test`:
  exit 1, `EACCES: permission denied, posix_spawn './android/build.sh'`.
  This checkout's wrapper is not executable. The actual test invocation uses
  `bash android/build.sh` and does not change file permissions.
- First focused core/app run: exit 0, `BUILD SUCCESSFUL in 2m 51s`.
  All 83 tests passed; zero failures, errors or skipped cases.
  The original passing run was monitor `mon_F9CY8ZFPVS84YYCS`, original
  session handle `bash_5`; its transcript records exit code 0.
- The final-source app-only rerun was queued because the accessibility
  live-region and retry tag edit occurred after the first main compilation.
  Its original monitor was `mon_VQKH4RWBCXPD05QE`, original session handle
  `bash_9`, with recorded process PID 59374. That process no longer exists.
  The original terminal state records the monitor as suspended; its monitor
  ID is absent from the current terminal registry. No final exit code or
  completed rerun output is recoverable. Existing screen-test XML is stamped
  `2026-10-21T06:25:16.012Z`, before this rerun was queued at 06:25:52Z;
  it must not be presented as evidence for the rerun.
- During replacement-owner recovery, a duplicate focused invocation was
  started as `mon_0YKCJVBD1AXM4CT1` / `bash_12`. It was immediately stopped
  when the parent instructed collection only. Its actual terminal result is
  `killed`, exit code 1, before test results. It provides no passing evidence.
  No additional build, test or mutation invocation followed that instruction.
- Current `bash_9` and `bash_10` handles refer to unrelated read-only probes
  in the replacement session. Their exit codes are not the original app or
  mutation outcomes. Original monitor IDs, not reused numeric handles,
  identify the lost runs.
- At collection time, no Android build, Gradle container, notification
  mutation command or original monitor process remained. The parent's
  isolated QA server was left running and untouched.

| Suite | Passing cases |
| --- | ---: |
| Core NotificationSettingsApiTest | 3 |
| Core QuestionNotificationsTest | 3 |
| Core ReminderTest | 4 |
| App GatewayIsolationTest | 5 |
| App NotificationSettingsGuardTest | 9 |
| App NotificationSettingsModelTest | 6 |
| App NotificationSettingsNarrowScreenTest | 8 |
| App NotificationSettingsScreenTest | 8 |
| App NotifyConnectionsTest | 6 |
| App NotifyRoutingGuardTest | 8 |
| App ReminderNotifierTest | 16 |
| App StatusGatewaysGuardTest | 3 |
| App StatusGatewaysScreenTest | 4 |

Actual focused invocation, from the worktree:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- bash android/build.sh notification-test
```

The command runs through a background monitor with a 1,800-second deadline.
Before execution the data volume had 63 GiB available. Resource checks did not
read production data.

## Screenshot evidence

The Compose/Robolectric tests render the real `ZigApp` status surface, not
synthetic screenshots. All eight outputs were generated by the passing run:

- `android/app/build/screenshots/notifications-inbox-only-single-390.png`
- `android/app/build/screenshots/notifications-all-replies-single-390.png`
- `android/app/build/screenshots/notifications-inbox-only-multi-390.png`
- `android/app/build/screenshots/notifications-all-replies-multi-390.png`
- `android/app/build/screenshots/notifications-inbox-only-single-320.png`
- `android/app/build/screenshots/notifications-all-replies-single-320.png`
- `android/app/build/screenshots/notifications-inbox-only-multi-320.png`
- `android/app/build/screenshots/notifications-all-replies-multi-320.png`

The parent owns visual inspection, final full Android tests, final mutation,
security checks, independent review and Git integration.
