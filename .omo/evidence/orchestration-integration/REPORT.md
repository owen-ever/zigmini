# Unified beta.4 source handoff

## Outcome and changed authorization

The source merge is complete at
`8971f504e6eb1212a76aaf11ff36e0b58fe10128`, on
`feat/orchestration-integration-20261001`, in
`/Users/janos/Developer/zigmini-gateway-wt/orchestration-integration-20261001`.
The original WorkRouter/inbox feature remains 32/32 complete.

The user explicitly cancelled integration verification and requested direct
deployment. This session therefore did not run compiler/build, unit,
contract, native-worker, browser, Android, or independent-review validation.
This is an **unverified integration candidate**, not a newly validated build.
Parent owns deployment/publication and the remaining runtime application.
No production action, tag, push, global setting change, or host live-DB
access occurred.

## Actual ancestry

1. `5c0b3ecf3170d7d14ba3fb9d811be0f4bec8200f` merges app/continuity
   `2cb8e4eb5ecc5944facdd895c21f187829987791` and accepted WorkRouter
   `8bc4683b3e881b3bcacfcec7efeb0669bc9c1b26`.
2. `8971f504e6eb1212a76aaf11ff36e0b58fe10128` merges that result and
   verified notifier increment `dc327d7e0448e76a2c17e82e92b1fdfcb9ade224`.

Remote `origin` advertises `refs/heads/main` as its default branch,
at `8520a6f24f7ec46fb6c0eb689d9ca21f4fbf76a7`. All four feature/base/main
commits above passed `git merge-base --is-ancestor <commit> HEAD`.
The occupied `/Users/janos/Developer/zigmini-gateway` main worktree is dirty
and behind remote; it was inspected read-only, never updated or cleaned.

Server `package.json` and Android manifest both say `0.7.0-beta.4`;
Android code is `6`. Remote beta.4 tag was absent in both inspections.
Published beta.2 and beta.3 tags were not changed.

## Source and contract preservation

`source-manifest.json` records exact source SHA-256 values and ancestry.

| Feature | Preserved source / integration |
| --- | --- |
| Durable project workers | `src/work.ts` is byte-identical to acceptance; work commands, reports, uncertain delivery and reconnect reconciliation are imported, not rewritten. |
| Durable inbox and approval ownership | `src/decisions.ts` and `web/decisions.js` are byte-identical to acceptance. Store/protocol/Hub integrate scoped owner binding, revision checks, late answers, required-decision completion gates, report publication and speech selection. |
| Main continuity | Native automatic compaction remains enabled on attach. Current overflow feedback, same-parent goal/todo ownership, source/durable identity checks, retirement latch and confirmed-close registry checks are retained. |
| Single retirement authority | Existing `continuity-control.ts` stays loaded through model-control. Its accounted tool set gains accepted `zgw_work_*` tools. The imported task extension does not register a competing readiness handler. Unaccounted native activity still holds retirement. |
| Maintenance | Current `src/maintenance.ts`, bridge maintenance and checker are retained; work/decision/admission holds are integrated. Worker terminal reports are not proof of native cleanup. |
| Memo images | Current memo schema migration, API parsing, web memo module and Android images remain. `src/memo-images.ts` is byte-identical to the app base. |
| Question notifications | `src/question-notifications.ts` is byte-identical to the app base. Worker scoped UI goes through Hub publication; shared publication feeds question notifications. Recovery sync occurs after main and work ownership recovery. Web visibility, device acknowledgement and notify-only socket behavior remain. |
| Android inbox and app improvements | Android source/build inputs match the supplied notifier commit exactly. It already contains accepted inbox/report speech, slash commands, memo images, busy animation and question notification support. No client reimplementation or Android build was performed. |

Wire contracts retained include local authenticated `POST /internal/work`,
`GET /api/decisions`, `GET /api/decisions/:id`,
`POST /api/decisions/:id/answer`, scoped action IDs, `decision.updated`,
`turn.completed.report_event_seq`, memo image lists, `web.presence`,
`question.notification` and `question.notification.ack`.

## Exact dispatch/control API

The bridge loads `host/omo-bridge/task-control.ts` with `-e`.
Interactive sessions with `context.zgw_role="main"` and `zgw_conv` receive:

- `zgw_work_start(title, goal, cwd, instructions)`
- `zgw_work_send(work_id, instructions?, retry_command_id?, supersedes_command_id?)`
- `zgw_work_list(filter?)`, `zgw_work_get(work_id)`
- `zgw_work_cancel(work_id, reason, mode?)`
- `zgw_work_publish(update_ids, text)`
- Restricted `zgw_work_report` for main-owned replacement questions.

Workers receive `zgw_work_report(kind, command_seq, summary, details)`.
The main system instruction explicitly routes project implementation to a
worker with its intended absolute project cwd; main keeps orchestration.

The extension calls local `POST /internal/work` with bridge bearer token,
no Origin, and:

```json
{
  "operation": "start",
  "requestKey": "[\"<source-session-path>\",\"<tool-call-id>\"]",
  "sourceSessionPath": "<source-session-path>",
  "payload": {
    "title": "<title>",
    "goal": "<goal>",
    "cwd": "<absolute-project-cwd>",
    "instructions": "<instructions>"
  }
}
```

The extension supplies source identity and request key, not the model.
WorkRouter checks `list_sessions(include_workers:true)` and
`extension_request(name:"zgw.work_identity")` against durable ownership.
`start` returns durable submission, not completion. It opens the fixed work
session path with requested `cwd`, `kind:"worker"`, current permission
preset, `retain_on_disconnect:true`, `auto_title:false`, and
`context:{zgw_role:"work",zgw_work:<id>,zgw_conv:<owner>}`.
Commands use `ZGW_WORK_COMMAND` envelopes and steer; reports are persisted
as native `zgw.work_report` entries and reconciled without uncertain replay.
Generic task-tool children are not substituted for this mechanism.

Production source `b3ef732` has neither WorkRouter nor `/internal/work`;
its bridge loads model-control only. Merely choosing a higher gateway
version or opening a normal task child cannot activate this API.

## Runtime prerequisite, not applied

Installed `/Users/janos/.zigmini-gateway/omo/5.0.1` matches all 16 base
hashes in `test/runtime/omo-5.0.1-task7.json`. It has no candidate wrapper.
The preserved candidate at
`/Users/janos/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7`
matches all 17 patched hashes, including its unbundled launcher.

The full accepted receipt/retained-input contract requires that exact
patched candidate: client input identity through transformation/queue,
atomic idempotent `resume_queued_input` with queue epoch, and correlated
native permission ask/reply metadata. The unchanged installed runtime is
not claimed to supply these capabilities. Gateway fallback observation is
not a substitute for the complete accepted contract.

The bridge supports an explicit `ZGW_OMO_BIN` path. Selecting the candidate
for the operational bridge, loading this branch's task extension, and
reopening the existing session paths requires parent-owned runtime
promotion/controlled activation. Approval recorded in the historical
artifact was for isolated testing, not a blanket global pin change.
The user's latest deployment instruction and the parent's operational
decision govern that promotion; this worker did not apply it.

`./deploy.sh` replaces only the gateway container. It does not update an
already running bridge's extensions or engine. `open_session` reattachment
does not retrofit an existing extension instance's role/tools. Preserve
existing native sessions, goal/todo ownership and protected maintenance
boundaries; do not claim WorkRouter active solely from container health.
No arbitrary 5.1.4 upgrade is needed or asserted.

## APK reuse

Final `android/app` tree:
`0fee3768fa539ec2693acb6bf3cc3cde41d18551`.
Final `android/core` tree:
`f575efde70dab79438492c465710449bc53cbed7`.
Both equal `dc327d7`; the only whole-Android diff is README prose.
Thus all Android build inputs match the supplied built increment.

Existing APK:
`/Users/janos/Developer/zigmini-gateway-wt/app-experience-20261001/android/dist/zigmini-debug.apk`

SHA-256, independently hashed here:
`ebf0b7c68560d7d28b9f0f71034acc992c7eb2e308277dd7ff54b2ada2d037bf`.
Parent supplied size 12,149,790 bytes, package `dev.zigmini.app`,
beta.4/code 6, eight passing notifier tests and Docker build success.
Those are prior increment results, not fresh integration results.
The new worktree does not contain that ignored APK; parent must use/copy
the identified artifact rather than assume it was rebuilt here.

## Safe parent promotion commands

These are instructions for the parent, not actions performed by this session.
Use the unified branch/worktree; do not touch the dirty occupied main checkout.
The report/manifest follow-up commit may advance this branch without changing
the source commit or APK inputs.

```sh
W=/Users/janos/Developer/zigmini-gateway-wt/orchestration-integration-20261001
git -C "$W" fetch origin main
git -C "$W" merge-base --is-ancestor origin/main HEAD
```

If that ancestry check fails because remote main moved, merge `origin/main`
into this integration branch and resolve its actual changes before publishing;
never overwrite the remote or discard the occupied checkout's dirty work.
After the parent's gate/operational decision:

```sh
git -C "$W" push origin HEAD:refs/heads/main
git -C "$W" ls-remote --tags origin refs/tags/v0.7.0-beta.4
```

Only if the tag is still absent, parent may create/push `v0.7.0-beta.4`
on the chosen final unified commit. A collision is a stop, never an overwrite.
The normal main push is fast-forward-only and rejects a competing remote move.
Deploy from this same unified source:

```sh
cd /Users/janos/Developer/zigmini-gateway-wt/orchestration-integration-20261001
./deploy.sh
```

The script retains its mandatory typecheck/unit tests, container-internal DB
backup, image build, health check and rollback. It has no `--skip-test` option.
No bypass was added. The worker's cancelled integration suite does not
disable those deployment checks. A source merge without a fresh compile is
not a promise that this mandatory preflight will pass.

## Cleanup and residual evidence

No owned test gateways, RPC/native test children, sockets, throwaway fixture
roots, browsers or containers were created. There was nothing to kill or
remove. Production container/bridge/native processes and other owners'
processes were never signalled. No source, APK or earlier evidence was deleted.

Merge markers were removed and `git diff --check` was clean before the
source commits. These are source hygiene facts only. Automatic LSP attempts
reported missing TypeScript/Biome/Kotlin/YAML adapters; none were installed
and no diagnostics pass is claimed. All new integration execution evidence
is absent by explicit user override.
