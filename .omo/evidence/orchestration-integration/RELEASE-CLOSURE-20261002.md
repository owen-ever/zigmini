# Publication and six-item closure receipt

Authority: work `e7b6891e-af1b-440b-92f4-7edf61b72c17`, command sequences
1-5. This operation did not repeat the completed runtime cutover.

## Publication and deployed identity

- Actual remote default branch: `origin/main`, confirmed with both
  `git ls-remote --symref origin HEAD` and `gh repo view`.
- Fast-forward publication:
  `4bdf1feacbaa564b5b930dbcd5ebfdba946ece17` ->
  `e74ac923199c76950baaa0f4d649ea7abf7ade8e`.
  Ancestry was checked again after fetching and before the non-force push.
- All deployed `src/` and `web/` file hashes, plus `package.json` and
  `bun.lock`, match the clean application source at `e74ac92`.
- Container `d8bb8f42b53f`, image
  `sha256:901a91df4dd88fdc0771655966e89c2759c9c2beea790f56d7b47299164d53f2`.
  No new image was built for the closure operation.
- The stored deployment-input digest
  `be8ce0be84491386cdeba29308ca3af6ab614574bfe343e2e1c5bd9da2f2fa40`
  differs from the current computed digest
  `bf6abe52f71fd2e853f115bb896e487094a1917fb7b99fbc6214dea45fd115e1`.
  The actual container file comparison, not that stale marker, establishes
  deployed application identity. The marker was not rewritten.
- `v0.7.0-beta.4` remains unchanged at `6731e01`; version beta.4/code 6
  remains unchanged. No beta.5 or replacement tag was created.
- CI: <https://github.com/owen-ever/zigmini-gateway/actions/runs/36893926288>.
  Unit/typecheck passed; contract finished **56 pass / 1 fail**.
  The failure is `additional frontend backlog remains bounded after one
  pending large frame`: `large history backpressure signal did not complete
  within 10000ms`, at the second backpressure wait in
  `test/contract/bridge-continuity.contract.test.ts`.
  The parent received the precise source-owner repair request. No CI rerun,
  test skip, timeout extension, or source-owner edit was performed here.

## Six authorized closures

The supported decision API exposes answer/recheck/resume, not administrative
closure. No old recheck submission was replayed and no broad API was added.

Only the existing gateway container was stopped. After Docker confirmed it
was stopped and no gateway service container was running, a one-off container
created `/data/backups/before-six-user-request-closures-20261002.sqlite`
using `VACUUM INTO`. Integrity check passed before mutation.
No process opened production SQLite alongside the running gateway.

`close-six-inbox.ts` atomically checked the exact IDs, titles, revisions,
main ownership, non-permission status, and user event 16368. It changed only
status, reason, revision and update time on these six rows, and appended six
`action.resolved` cancellation events. All existing answer, submission and
event history fields were retained.

| Decision | Title | Revision | Cancellation event |
| --- | --- | --- | --- |
| `dafdc349-bfbe-40aa-b299-a85a9c7f9a69` | 폰 연결 | 8 -> 9 | 16650 |
| `e2bcf071-b059-4088-a340-ed388854f5b6` | 화면 잠금 | 5 -> 6 | 16651 |
| `fb7a9826-4d10-4a1e-a3e7-708fedad72cf` | 앱 실기기 검증 | 5 -> 6 | 16652 |
| `c451290d-3f51-42ca-b452-3a6357c15861` | 복구 경로 | 5 -> 6 | 16653 |
| `ba626064-1b84-401f-9b02-8ae50aa367bd` | 계획 축소 | 5 -> 6 | 16654 |
| `e5df52b6-0b4d-4477-8f56-670d87c88f2c` | 두뇌 범위 | 5 -> 6 | 16655 |

Every status is `closed`, reason `user_request:userseq16368`. Cancellation
events have `receiptConfirmed: false`, `by: cancelled`, and explicit
`authority.userSeq: 16368`. These are not delivery receipts, new answers,
permission grants, or proof that the underlying requested work occurred.

After reopening, six detail HTTP GETs returned 200 and matched the expected
closed revisions. Their historical answers matched the pre-operation HTTP
snapshot. `/api/decisions` returned an empty list and all counters zero:
pending, submitted, needsReview, unresolved and required.

## Preservation and validation

- The same bridge/native PIDs `96426` / `96429`, with their original start
  times, survived. No native close, drain, restart or main-path change occurred.
- Main was high before maintenance. The known reopen behavior required the
  existing `restore-thinking-a.ts` helper after reopening; RPC verified
  `gpt-6-astra`, `high`, explicit selection. This is not the pending permanent
  high-preservation fix.
- Live HTTP health returned `ok: true`, `omo: ready`,
  `maintenanceHeld: false`. Native work remained active (`busy: true`).
- `bun run typecheck` passed. `bun test test/unit` passed in one run:
  **378 pass / 0 fail**, including six isolated closure regression cases.
  They cover retained answers/history, revision/title/permission/authority
  mismatches, atomic rejection, and replay rejection.
- Shell syntax and `git diff --check` passed. LSP could not initialize:
  workspace TypeScript 7.0.2 has no `tsserver.js`; bash-language-server is not
  installed. No tooling dependency was changed to conceal that limitation.
- Removed only the exited `com.zigmini.workrouter-activate` launchd job after
  inspecting its identity, state and `AbandonProcessGroup` setting. Its files
  remain. The one-off closure container removed itself. External relay and
  monitor processes, live bridge/native, and other containers were untouched.
- Dirty main and the five pre-existing task-record deletions in this
  integration checkout were untouched. Raw activation plans, logs, plist
  copies, protected snapshots and receipts remain untracked and retained.
  This receipt and the narrow closure code/tests contain no credentials,
  authentication values, raw session content, or historical answer bodies.

## Evidence supplied by parent and pending integration

Command sequence 2 supplied actual gateway-log observations:
`{conv: main, kind: full, entries: 2650}` followed by
`{conv: main, kind: since, entries: 16}`. The parent stopped its log watcher
after these events. This proves those two completed reads, not an exhaustive
absence of future recurrence. No duplicate production database queries ran.

Command sequence 3 supplied the preservation worker's completed audit:

- Exact 2,571-entry history prefix, 23,642,915 bytes, SHA-256
  `d081d4635e1eb70db8b229ece35d56aaf1d7d51571a2e981f397422d620fc7f2`.
- Goal: 2,263 bytes, SHA-256
  `6676fcf4af9220691f46085b07062fc264d6800916891667f1ef43b62c64db7a`.
- Prior saved todo phases/ask unchanged; only a normal seven-task phase
  appended at 16:36:45Z.

That parent-supplied audit closes the gap noted in `MANUAL-COMPLETION.md`;
this operator did not claim to repeat the audit.

Pending, not merged by this operation:

- Runtime-high owner `0adaf4d0-08e8-400d-a475-b641d68bfd27`: same-provider/model
  no-op avoids `setSessionModel` restoring remembered xhigh. Parent reports
  11 native contracts, 108 caller units, compiler/bundle passed; exact
  high/xhigh fixture, cleanup and final commit were still pending.
- UI owner `d0767af6-a34c-4922-9268-763a873e7f05`: the read-only candidate
  handoff now lists web `53521ce`, Android `009aadf`, and follow-up `7e9e7f7`
  retaining read-only questions without choices. Its report records Android
  red/green validation, 35 ScreensTest cases, and desktop/mobile browser QA.
  No duplicate build, browser, phone interaction or artifact packaging here.
  Parent reports old-provider PID 81936 cleaned up.
- A/backpressure repair is assigned by command sequence 4 to WorkRouter work
  `316c4f08-ec37-4d48-8320-4d5fd8777146`, in its own worktree. It owns Linux
  reproduction and the material fix. No duplicate investigation or CI rerun
  will occur before its verified commit. Publication is complete; the
  current CI result is not green.

Integration checkpoints:

1. Integrate the UI candidate onto the deployed lineage, never replace the
   integration branch with the candidate's older `55547fa` base. Wait for the
   parent's explicit final handoff before merging.
2. Runtime-high stays separate until its final exact high/xhigh verification
   and commit arrive. A source commit is not proof of live runtime activation.
3. Publish the next integration only after the material CI repair and the
   relevant checks. Watch every resulting main run. A next-release version
   requires the actual UI/runtime bundle, not merely these source refs.
4. Use `deploy.sh` for any later gateway deployment; do not use `start.sh`
   or `stop.sh` as an integration shortcut.
5. Command sequence 5 reserves `host/stt-server/server.py`,
   `host/tts-server/server.py`, STT port 8787 and TTS port 23245 exclusively
   for external OMO's `fix/mlx-idle-memory` lane. Do not edit, restart or run
   live voice QA against those services. Its brief voice downtime is not a
   gateway/native incident. Preserve the external relay and branch.
