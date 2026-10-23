# Security confirmation and runtime allowed values

## Scope and completion

Command 1 authorizes implementation, verified commits, one integration into latest
dev, and normal dev push. Base: 55fd077a29e5084f84123f5c6cd498918d93a984.
Checkout: `~/Developer/zigmini-security-9cecda8d`.
Branch: `feat/security-inbox-allowlist-9cecda8d`.
Command 3 assigns this work bug 203 and improvement 204. Items 200-202 belong
to other work. Earlier reports retain their original numbering as history.
Completion requires the remote dev SHA, passing required gates, real isolated
client evidence, independent gate review, and owned-resource cleanup.

No release, version, main, production, real-phone, live-provider, NAS, DNS,
history cleanup, legacy PR cleanup, or Support actions are authorized.

## Requirement ledger

1. Expose gateway security approval in the existing confirmation inbox on web
   and Android. One held transmission has one approval identity. Do not submit
   unapproved originals to the model to generate the question.
2. Lock controls synchronously while processing. Reconcile HTTP and events,
   reconnects, and other-client resolutions. Distinguish pending, processing,
   sent, cancelled, failed, and unconfirmed results. Dispatch at most once.
3. Explain before selection: approval sends original detected values and
   remembers those exact values; cancel stops this transmission only. For a
   held answer the original question remains unanswered. Describe each client's
   actual draft behavior and never overwrite a newer draft.
4. Explicit approval registers complete canonical detected values in a private
   installation-local runtime list. Deduplicate exact values. Do not register
   cancellations, retroactively approve held messages, seed real data, or
   expand values to substrings, ranges, or categories. New unapproved findings
   still hold transmission. Specify persistence-versus-dispatch failure outcomes.
5. Persist across restarts. Both settings surfaces show value, type, approval
   metadata, individual removal, and clear-all with consequences. Android
   placement is the settings screen containing Manual, not work status.
6. Preserve detectors, authorization, and sensitive-payload protection. Generic
   inbox records contain opaque references, not original sensitive bodies.
   Runtime allowlisting must not affect repository/release security checking.
7. Command 2: gateway and Android updates are separate. A legacy request with
   only `{send:true}` sends once and MUST NOT register values. New clients
   disclose sending plus remembering and carry explicit remember intent in
   the request. Absence of that intent preserves send-only behavior. Test both
   contracts. Keep one combined new approval action, not an additional question.

## Dependency phases and ownership

Preparation: parallel backend, web, and Android read-only investigations produce
bounded reports; one contract synthesis reads all three and fixes exact API,
state, ownership, verification commands, and partial-failure behavior.

Implementation: separate backend (`src`, backend tests), web (`web`, web tests),
and Android (`android`) producers consume the same contract. Shared mutation
runner and documentation files have one owner after producers finish.
Each producer implements and proves its own behavior. A verification node reads
all producer reports and runs the integrated type check. The orchestrator owns
cross-component fixes, final suite, manual QA, and integration.

Verification: latest-dev integration tree -> automated gates and local mutation
run -> real isolated web and emulator QA -> one independent gate reviewer.
The user explicitly requests one gate reviewer; do not add a review panel.

Delivery: stage inspected files, verify security coverage, commit verified
increment(s), integrate once into latest dev, normal push, verify remote SHA.

## Planned evidence and commands

All fixtures are synthetic and assembled where repository security rules require
it. Tests use event/state signals with bounded timeouts, not sleep-based luck.

| Gate | Target and prerequisites | Command or action | Pass evidence |
| --- | --- | --- | --- |
| Focused backend | Isolated home/store; existing unit and contract harness | Existing security/decision test commands fixed by investigation | Exact approval; repeats; mixed new hits; cancellation; original question pending; concurrent requests; failure semantics; restart and installation isolation; list/delete/clear |
| Focused clients | Existing web and Android tests | Commands fixed by investigation | Immediate lock; HTTP/event reconciliation; error/unconfirmed; reconnect; newer draft protection; settings placement |
| Final gateway | Latest-dev integrated tree; installed locked dependencies | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` | Exit 0, type/unit/contract totals, security input scope and findings |
| Final Android | Same tree; SDK/JDK from existing build procedure | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test` | Exit 0 for core/app unit tests and debug assembly |
| Mutation | At least 20% of new cases designated guards; existing runner | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation <affected suites>` | Fresh seed, bounded mutants/time, zero unexplained survivors, evidence retained |
| Repository security | All changed/staged files, evidence, package inputs and established ref scope | Existing fixed commands from repository documentation | Zero findings on required current inputs; legacy PR failures reported separately without changing criteria |
| Web QA | Synthetic isolated gateway; no live provider; owned tabs | Aside CLI first; desktop and mobile, light/dark; inbox and settings; success/cancel/error/cross-client/draft scenarios | Screenshots and action/result matrix; owned tabs closed |
| Android QA | Owned emulator; isolated gateway; synthetic data | Existing emulator tooling; inbox and Manual settings screen | Captures and action/result matrix; emulator and fixture processes stopped |
| Review | Final diff and same-tree QA/gate evidence | One independent gate reviewer | APPROVE with no unresolved required row |
| Remote | All required gates pass; latest remote dev rechecked | Normal dev push and remote SHA query | Remote SHA equals verified integration commit |

## Resource and privacy discipline

Use shared heavy slots, maximum two total, Android/mutation one each.
Run long commands through bounded background monitors. Observe disk, large
process memory and fseventsd before and after heavy work. Preserve USER/LOGNAME.
Never open production SQLite. Keep private local values out of Git, npm,
screenshots and evidence. Use `~` in persisted paths and reports.

Cleanup includes owned test gateways, bridges, engines, emulators, browser tabs,
watchers, and throwaway fixture directories. Preserve source and evidence.
The preserved legacy PR capture is a separate deferred issue, not a new source
leak. Do not waive or narrow an established merge gate.
