# One-time same-parent cutover controller

## Status and native-enforced legacy boundary

**Operational HOLD after failed run `20261001-b`. Do not execute the current
controller or reuse either saved run.** The new bridge failed with `EADDRINUSE`
after launchd respawned the legacy Submitted KeepAlive job. The gateway had
already stopped and the controller did not reach `start.sh`.

Read-only investigation also found that native socket disappearance is not a
process-exit barrier: native shutdown temporarily renames the socket before
restoring it and eventually exiting. The old 46-test suite passed despite this
defect. The local correction now uses identity-bound kernel process-exit events
with normal-exit status, captures the effective Submitted KeepAlive owner, and
retires that owner before continuing the bridge. This is not yet operational
approval: isolated Bun 1.4.2 bridge / Node v26.9.0 native lifecycle and
failure recovery now pass, while independent review and fresh live gates remain.
The reusable entry point is `bun test/runtime/continuity-cutover/run.ts`;
see `reusable-node-gate-delta/report.json` for the latest matrix and preserved logs.
The first independent gate rejected runtime-selection drift and a path-watcher
timeout leak. Both have local regression fixes and passing revalidation; a
fresh independent delta review is still required.

The user explicitly chose to keep the current conversation. The fixed target
below now names that current parent and its continuation Goal; the older parent,
paused Goal and saved plans remain untouched historical evidence. There is no
cross-parent rebinding or replay. Isolated lifecycle and failure-path
verification, independent review, and a fresh applicable plan are required
before another operation. See
`incident-20261001-b-investigation.md` and `incident-baseline-verification.md`.

Entry point: `cutover.ts`. This is a bounded
operational artifact, not a scheduler, worker, cross-parent handoff, or product
change. Root owns review, authorization, any product commit, execution, and the
final live-state check.

The initial controller could not execute because the legacy runtime lacks
`zgw.continuity_readiness`. Partial state and a successful reload veto still
do not prove zero hidden work. The revised path does **not** infer that proof:
it requires the installed native's advertised `generation_handoff` contract
and requests its SIGUSR1 drain. Native owns settling requests and its full
session-work barrier, parking retained sessions and preserving durable wakes.
The intended boundary is termination of an already native-empty legacy bridge,
without SIGTERM of an active native host. Socket disappearance is not used as
the exit barrier. The system-Python observer subscribes before gateway teardown
and reports `NOTE_EXIT` with `NOTE_EXITSTATUS`; nonzero or signal termination
is HOLD rather than permission to retire the bridge.

The new runtime must still return exact `unfinished_goal` readiness after its
initialized task/wake checks, and must refuse ordinary maintenance for that
unfinished Goal. There is no force option, fabricated readiness, Goal-file edit
or synthetic state restoration. Independent review of the revised controller
and actual live checks remain required.

The controller also refuses while the parent or a child is active. An operator
can use the supported public `/goal pause` command mid-turn: installed
`core/agent-session.js:2720` dispatches extension slash commands before the
streaming/work barrier. Pause does not mean the current turn or child has
finished. The controller pauses through the owning gateway, then waits for the
current turn to settle without interruption. Goal resume also uses the gateway,
not an observer-owned native prompt. No ordinary continuation prompt or approval
answer is used to drain work.

## Fixed target and reviewed inputs

- Main-only source: `60451b41063d5665320b1b1d12da5e6ced13b2b5`.
  Package version remains `0.2.3-beta`, not the inbox release.
- Source directory:
  `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance`.
- Durable UUID: `01a0f554-3f54-7e0d-a5b6-6acbad6ce47d`.
- Canonical JSONL:
  `/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20261001T023850Z.jsonl`.
- Goal: `cfdf3ef3-163f-4b80-ac40-81615089e8cf`.
- Goal file:
  `/Users/janos/.zigmini-gateway/omo-agent/sessions/extensions/goal/01a0f554-3f54-7e0d-a5b6-6acbad6ce47d.json`.
- Pin remains `5.0.1`, engine `2026.9.27`; model remains
  `chatgpt-subscription/gpt-6-astra`, thinking `high`, automatic compaction on.
- Native remains `/Users/janos/.hermes/node/bin/node` v26.9.0 and bridge Bun
  remains 1.4.2. The controller and future services explicitly select Node
  and put its directory first on PATH. Executable ownership, versions and
  protected binary hashes are checked; the replacement native is checked too.
- Existing Compose project is **`zigmini-gateway`**, read from the actual
  container labels and checked against this reviewed value.
  `compose.yaml` has no project name. Every Compose command and both future
  LaunchAgent environments preserve `COMPOSE_PROJECT_NAME=zigmini-gateway`.
- Current read-only observed container: `eb5bda37ca78`, name
  `zigmini-gateway-gateway-1`, image `zigmini-gateway:dev`.
  The source expectation is `54214ac`; the plan compares image source blobs,
  not an image tag or the worktree's current HEAD.
- Run b originally observed bridge/native PIDs `33796`/`33800`. They are not constants
  in the controller: listener ownership, parent-child relationship, complete
  process identity including start time, and native socket ownership must
  agree immediately before teardown.
- The parent's existing `start.sh` change calls `./deploy.sh`. It is read and
  matched exactly against that one-line replacement, not edited. The parent
  committed it in `1f3832f` and restored its executable mode in `cfbeda9`.
  Those commits and their startup tests are parent-owned. Product bytes and
  bundle hashes remain pinned to `60451b4`; the checkout HEAD need not equal
  that commit. The controller invokes the script with Bash.
- The verified bridge bundle is staged beside exact copies of its
  `model-control.ts` and `continuity-control.ts` dependencies. This is necessary
  because the bundle resolves the native extension relative to `import.meta.dir`.
  Future boots use the same verified source through maintenance `start.sh`.
- The separately built `zigmini-gateway:continuity-60451b4` image, reported
  manifest-list digest
  `2dc876308bdf67ecb9e3c7a8a9915448c656b06b04770f3e763d18ef63d70964`,
  only warms the build cache. This controller does not retag it or interpret
  it as activation. Actual replacement must use `start.sh` -> `deploy.sh`.

No original32/inbox code, APK, Task7 archive link, memo, production source,
auth/model setting, permission, native pin, or existing proof artifact is an
output of this task.

## Read-only review and check

Run from the maintenance worktree, as `janos`:

```sh
ART=.omo/evidence/session-continuity/maintenance-rollout
bun "$ART/cutover.ts" plan
bun "$ART/cutover.ts" check
```

`plan` emits the full command/stage plan, future service definitions, discovered
Compose/PID/image identities, source/config/controller digests, and exact
durable history/Goal/todo digests. `reviewSha256` binds the plan except the two
volatile history and Goal-usage hashes described below.
The SQLite binding query runs **inside the running container**, read-only.
It never opens the host's live SQLite.

`check` adds a nonattaching native observer and full parent checks.
It never sends `open_session`, `attach_session`, pause, resume, reload, prompts,
approval answers, notifications, maintenance acquisition, or launchd writes.
The observer has a new independent requester identity and is closed on both
success and failure. Exit `2` is HOLD; exit `0` is only
`CHECKED_NOT_EXECUTED`, never a cutover success claim.

Run the plan again only after intentionally changed preconditions are settled.
PID/start time, source, service, configuration, controller, Goal objective and
todo changes invalidate the review digest. History and Goal usage accounting
may append while the current turn finishes; they are not immutable approval
inputs. Their exact quiescent bytes are captured before teardown and compared
afterward, with no omitted preservation check.

## Execution prerequisites

All are requirements, not facts established by the isolated tests:

1. The reviewed native drain capability and exact process/socket identity must
   be present. Native drain completion is mandatory; missing capability,
   timeout or uncertainty means HOLD, never a termination fallback.
2. The same parent and Goal are quiescent, with no other registry entry,
   worker, task, DAG, unresolved native tool result, input queue,
   pending question, stream, compaction, bash or retry. Gateway ownership is
   exactly one attachment. Hidden legacy work is handled by native's drain
   contract, not guessed absent. New-runtime wake readiness remains mandatory.
3. Root has reviewed the fresh plan and its hash. No concurrent operator,
   source edit, device input, native requester, deployment, checker run, or
   launchd intervention may race the cutover. The old legacy runtime has no
   general admission fence; post-gateway-stop rechecks are mandatory.
4. Both existing LaunchAgents are idle. Docker is already running; voice
   services already listen on `8787`, `23244`, and `23245`, so `start.sh`
   need not start unrelated services. Their continued availability is an
   execution-window prerequisite.
5. The external operator runs in `gui/501`, as `janos`, with PPID `1` and
   `XPC_SERVICE_NAME=com.zigmini.continuity-cutover`. Here “root” means the
   supervising task/operator, **not UID 0**. A tool-owned process/monitor
   cannot execute the controller. Before any pause, the controller verifies
   the effective loaded job's PID and exact reviewed invocation, requires
   `AbandonProcessGroup`, and rejects KeepAlive. File contents and `unref()`
   alone are not sufficient.
6. A temporary, independent monitoring session observes this one operation's
   journal and terminal receipt. It runs outside the retiring native host.
   The user clarified that this is a temporary monitoring request, not a
   standing requirement for the user to provide a terminal or SSH connection.
   The monitor reports HOLD without inventing an automatic retry or rollback.
7. The run name is new. `cutover-run-NAME` is created exclusively. An existing
   run is not resumable by invoking `execute` again.

## External one-shot invocation, for root only

**Not registered or run during this preparation.**

Controller invocation:

```text
/opt/homebrew/bin/bun ABSOLUTE_ARTIFACT_DIRECTORY/cutover.ts execute REVIEW_SHA256 UNIQUE_RUN_NAME
```

`REVIEW_SHA256` is the exact hash printed by the reviewed plan; the run name
contains only letters, numbers, underscore or hyphen. The following plist
construction is a reviewable example using shell variables set by root.
It writes only an operator definition in the artifact directory. It does not
bootstrap or start it.

```sh
ART=/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance/.omo/evidence/session-continuity/maintenance-rollout
# Set REVIEW to the reviewed plan hash and RUN to a fresh run name first.
: "${REVIEW:?Set reviewed plan hash}" "${RUN:?Set unique run name}"
OPERATOR="$ART/cutover-operator-$RUN.plist"
plutil -create xml1 "$OPERATOR"
plutil -insert Label -string com.zigmini.continuity-cutover "$OPERATOR"
plutil -insert ProgramArguments -json \
  "[\"/opt/homebrew/bin/bun\",\"$ART/cutover.ts\",\"execute\",\"$REVIEW\",\"$RUN\"]" "$OPERATOR"
plutil -insert WorkingDirectory -string /Users/janos "$OPERATOR"
plutil -insert EnvironmentVariables -json \
  '{"HOME":"/Users/janos","PATH":"/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"}' "$OPERATOR"
plutil -insert RunAtLoad -bool NO "$OPERATOR"
plutil -insert AbandonProcessGroup -bool YES "$OPERATOR"
plutil -insert StandardOutPath -string "$ART/operator-$RUN.stdout.log" "$OPERATOR"
plutil -insert StandardErrorPath -string "$ART/operator-$RUN.stderr.log" "$OPERATOR"
plutil -lint "$OPERATOR"
```

Only after separate actual cutover authorization and all prerequisites:

```sh
launchctl bootstrap gui/501 "$OPERATOR"
launchctl kickstart gui/501/com.zigmini.continuity-cutover
```

Do not use `-k`, force flags, a persistent schedule, or KeepAlive. The operator
must be removed after it exits, including on HOLD:

```sh
launchctl print gui/501/com.zigmini.continuity-cutover
# Confirm no running operator PID first. Then remove only this one-shot job.
launchctl bootout gui/501/com.zigmini.continuity-cutover
```

Retain operator logs, definition, journal, backups, and bridge staging.
On success the staged bridge is a live production dependency, not a disposable
fixture. Do not remove its files while it or its native extension uses them.
This task did not create any launchd job.

## Execution and failure boundaries

Every step is bounded. RPC/connect deadlines are 10-15 seconds, HTTP is
20 seconds, Goal/PID observations 30 seconds, current-turn/gateway settlement
and native drain 120 seconds, bridge startup 90 seconds, SQLite backup
60 seconds, and each `start.sh`/gateway boot observation 20 minutes.
Operational state observation uses an explicit deadline; the isolated tests
have no polling or sleeps.

1. **Preflight.** Verify reviewed source, all packaged container source blobs,
   bundle hashes, pin/global config hashes, services, project, PID/socket
   identities, durable header/Goal/todo and native drain capability. No mutation
   has happened when this fails.
2. **Pause and backup.** Use public `/goal pause` through the owning gateway if
   needed, then await the current native turn settling and the gateway's
   completion event/healthy idle state. Native idle precedes publication of
   `agent_settled`, so it must not stand in for gateway idle. Capture the
   exact paused Goal bytes, complete raw parent JSONL, native entries, todo,
   model/thinking/compaction state and old service definitions. Run
   `VACUUM INTO` and `integrity_check` inside the still-running container,
   before any gateway stop. Refuse an existing backup destination.
3. **Gateway stop.** Signal only the exact Compose gateway with SIGTERM.
   Observe it stopped. Recheck the same paused parent with zero attachments,
   visible idle/veto checks and unchanged protected state. If this fails,
   leave the native host alive. Root may restore the gateway through a
   separately reviewed `start.sh`/`deploy.sh` using the captured project;
   never use `stop.sh` or direct Compose up.
4. **Native drain / bootstrap.** Subscribe to both exact process incarnations
   before gateway teardown. Revalidate identities, freeze only the bridge with
   SIGSTOP, verify it is stopped, and request native SIGUSR1 drain. Require the
   native's normal execution exit from the kernel observer, not a filesystem
   event or eventual reaping. Recheck the effective bridge service owner and
   remove that exact Submitted job before sending TERM then CONT to the
   identity-checked bridge. Require normal bridge exit, absent job, absent old
   process group and vacant replacement endpoints.
   Once drain was requested, an uncertain failure does not automatically
   continue the frozen bridge: that could start an unreviewed native generation.
   Keep the external recovery boundary and inspect the recorded stage.
   Never SIGKILL or replace a timed-out native drain.
   Start the verified new bridge bundle and use maintenance `start.sh`, which
   calls `deploy.sh`. Never restore fabricated state or automatically restore
   the SQLite/JSONL backup.
5. **Preservation.** The new gateway opens/owns the canonical parent through
   `/api/model` **before** the nonattaching observer. Compare durable UUID and
   path, exact paused Goal and todo, full model and thinking selection,
   autocompaction, parsed entries and complete raw history prefix. Verify new
   image source/project, old PIDs gone and unchanged pin/config.
6. **New guard.** Exercise the real gateway maintenance acquisition. Require
   HTTP `409`, `native_unfinished_goal`, and `held:false`, followed by healthy
   unfenced state. Unexpected HOLD/lease state remains untouched for root.
   A paused unfinished Goal is never made ordinary-maintenance eligible.
7. **Future boots.** Only after that guard proof, repoint the existing gateway
   and checker service files to maintenance source. Preserve project,
   environment, 04:00 schedule and all other keys; add guarded `--nightly`.
   The source's 06:30 cutoff is unchanged. Wait for gateway RunAtLoad's
   `start.sh` to finish successfully before resume, avoiding a deploy/resume
   race. Do not invoke the checker during cutover.
8. **Resume attempt.** Journal first, then create an exclusive
   `resume-attempt.json` marker before one gateway-owned public `/goal resume`.
   Observe the same Goal active or complete. Response loss is uncertain,
   not permission to resend. After this point no catch/finally path kills,
   pauses, deploys, restores services/state, or retries resume.

`HOLD.json` identifies the last attempted stage and recovery boundary. No
automatic rollback is safe across an uncertain bootstrap or resume. Root
must inspect PID/socket/container/Goal/journal state before a separately
authorized restoration. `deploy.sh` itself retains its already-reviewed
health-check/image-rollback behavior; a failed invocation may therefore have
restored the previous gateway image. The controller treats any nonzero
result as uncertain and does not follow it with teardown or another deploy.

## Validation scope

The revised local checks pass 76 tests / 132 assertions, strict TypeScript
checking, Python type/lint checks and builds. `reusable-node-gate-delta/report.json`
records the actual legacy Bun bridge and pinned Node native: normal retirement,
EADDRINUSE orphan recovery, exact preservation, one continuation without replay,
and survival after external operator exit and stopped-job removal. Independent
timeout and early-observer-failure regressions require natural process exit.
`launchd-fixture/RESULTS.md` remains historical Python-model evidence.

See `gate-delta-verification.json` and `gate-delta-qa.md` for current commands,
outputs, cleanup and limits. Tests cover parsing, HOLD boundaries, preservation,
Compose ownership, generated service settings, execution admission, and
exactly-once public resume through the gateway WebSocket protocol against an
owned ephemeral fixture. They do **not** execute Docker replacement,
signals against production, launchd registration, Goal pause/resume in the
real parent, or the complete live cutover.

The existing independent reviewer approval (`st_01a0f47c`, 172 tests /
620 assertions, compiler, three bundles, installed-5.0.1 proof) and sibling
OP1/OP2 evidence remain separate prior evidence. In particular, the prior
36-entry bootstrap history and one continuation/one native write were an
isolated experiment, not this live parent's history length or a live rollout.
