# Orchestration integration evidence

Owner: this integration session, 2026-10-01.
Branch: `feat/orchestration-integration-20261001`.
Base: `2cb8e4eb5ecc5944facdd895c21f187829987791`.
Feature source: `8bc4683b3e881b3bcacfcec7efeb0669bc9c1b26`.

The original feature remains 32/32 complete. This is a separate source
integration and release-prerequisite check, not a restart of that plan.

## Boundaries

Only this new worktree is writable. Production source/runtime, the app
worktree, global authentication/model/runtime pins, and the live database
are outside this task. The parent authorized a unified ancestry-preserving
merge including Android and reserved beta.4/code 6, but owns all deployment,
tagging, publishing and operational application.

The latest user instruction cancels integration verification and requests
direct deployment by the parent. No test, build, native QA or review run was
started by this session. Source merge inspection is not integration testing.

## Import decisions

Import the accepted WorkRouter, decision service/store/protocol, extension,
web inbox and tests. Preserve current continuity control as the single
readiness authority, same-parent automatic compaction, retirement latch,
source identity/close confirmation, maintenance fence, memo images and
web-absence question notifications.

The extension dispatch API is `zgw_work_start` and its companion
send/list/get/cancel/report/publish tools, not the generic task tool.
It calls authenticated, Origin-free local `POST /internal/work`.

## Runtime provenance

Installed OMO 5.0.1 matches all 16 base hashes in the accepted
`test/runtime/omo-5.0.1-task7.json` manifest (no installed `omo-worker`).
The preserved candidate at
`/Users/janos/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7`
matches all 17 patched hashes. No runtime files were changed.

That candidate is approved for isolated verification only. Its exact
input/permission correlation and atomic retained-queue resume are not
assumed present in the installed runtime.

## Owned runtime inventory

No test gateways, native/RPC children, test containers, fixture roots or
sockets were created. No cleanup targets exist. Production and other
owners' processes were never signalled. Prior feature evidence is retained.
