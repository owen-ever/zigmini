# Notification levels: implementation and verification plan

Baseline: origin/dev `fad5f03b`. Worktree: `~/Developer/zigmini-gateway-wt/notification-level-48a3b820`.
Owner: work 48a3b820, command 1. Improvement 175.

## Contract

- Exactly `inbox-only` (missing-setting default) and `all-replies`.
- Shared gateway storage; GET/PUT `/api/settings/notifications`, `{mode}`, event `notifications.updated`.
- Trusted web and approved app clients can read and write. Invalid values fail without a change.
- Preserve existing confirmation notification delivery, web-presence policy, explicit notices, schedules and vibration-only policy.
- Count each completed assistant message, including main and work, not streaming pieces or entire turns.
- Use durable source identity, not text equality. Replayed delivery must keep its identity; Android must not alert again after acknowledgement loss.
- Switching modes does not backfill old chat. Switching gateways must discard stale settings requests.
- Explicit main work-result publication is a complete chat reply. Its stored event sequence admits one occurrence atomically with publication; retry is not another reply. Progress precomments are not completed replies.
- API/wire names will be checked against the investigation synthesis before implementation.

## Ownership and order

1. Independent server, web and Android investigations feed one contract cross-check.
2. Server owns `src/`, server unit/contracts and new notification mutation suites. Web owns `web/` and named web unit tests. Android owns `android/`. No overlapping writes.
3. Parent owns documentation, integrated checks, real-surface QA, cleanup and Git integration.
4. One separate reviewer audits the completed diff after actual UI inspection.

## Planned minimum checks

All runs use this worktree, installed `bun.lock` dependencies and isolated fixtures.
No real phone, production DB, production process changes or external notifications.
Before and after heavy runs inspect disk space, fseventsd and large Bun/Node RSS.
Use `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <kind> -- <command>`.
Each long command starts through a monitor, with a 30-minute upper bound or a tighter runner limit.

| Check | Command or surface | Criteria and evidence |
| --- | --- | --- |
| Focused behavior | Existing neighboring unit/contract commands plus new notification suites | Defaults, two modes, each reply once, same-text distinct messages, replay, restart, settings validation, unchanged explicit notifications; passing output |
| Full server and security | `bun run test:all` in a test slot, after staging new files | Typecheck, unit and contract exit 0; fixed tracked-file and Git-object security tests report zero findings, including evidence |
| Android | `./android/build.sh test` in an android slot | Core tests, app Robolectric tests and debug build exit 0; use existing Docker toolchain, no APK installation |
| Gateway code mutation | `bun run test:mutation notification` in a mutation slot | New random seed; at least 20% of new cases are guards; bounded sampled code mutants, no unexplained survivors; record seed and mutations |
| Android code mutation | `bash android/build.sh mutation <seed> dev.zigmini.app.NotificationSettingsMutationTest` in a mutation slot | Fresh random seed, bounded mutations and captured outcome; retain wrapper's Gradle serialization |
| Web surface | Isolated real gateway with fake RPC; Aside CLI first | Desktop/mobile, both modes, live second-client update, reload, error state, no clipping or console exceptions; screenshots and action record |
| App surface | Actual Compose/Robolectric PNGs from Android tests | Both modes, one/multiple gateways, switching isolation, readable controls, preserved gateway picker; inspect images |
| Final review | One independent gate reviewer after QA | No unresolved findings; reviewer references final diff and captured evidence |
| Integration | Latest origin/dev merged into task tree, then authorized dev integration/push | Revalidate changed inputs only; remote dev SHA confirms the integration; root local main/dev untouched |

Async tests subscribe to exact state/events before triggering actions. No fixed sleeps.
Use existing mutation framework, not random input tests. Keep mutation separate from CI.
The old mutation runner's internal legacy lock is existing behavior; use the mandated outer heavy slot and do not create a new manual legacy lock.

## Cleanup

Close only owned browser tabs and reset their emulation. Stop owned isolated gateway,
fake RPC, sockets and child processes; remove temporary homes/profiles on success or failure.
Keep code, build artifacts and redacted evidence. Never record home absolute paths or secrets.

## Status

Planning evidence only. Implementation, tests, visual QA, review and dev integration are pending.
