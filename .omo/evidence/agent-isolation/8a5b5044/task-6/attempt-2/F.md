# Task 6 attempt 2 - QA-T06-F (failure injection)

Command, tree and engine: see H.md (qa-final.log, exit 0).

## New in attempt 2: BC11 final publication release barrier
- Barrier point `publication_release` (FAILURE_POINTS in test/fixtures/agent-tool-engine.ts). It is the AttachmentService's own `beforeRelease` observation point: after managedRead/managedDocument read and authorized the bytes/text/image of one read, before the final revocation check `releaseRead` (src/attachments/service.ts managedRead, managedDocument). The registered fixture gateway serves the real /internal/attachment-read and /internal/attachment-document routes (releaseRoute -> AttachmentApi.internalRead/internalDocument) of the existing attachments world fixture.
- QA-T06-F/publication-release (contract, registered agent session bound with zgw.attachment_bind): crash at the barrier -> the tool result is `fixture_gateway_crash`, the attachment text is in neither the tool result nor any provider request (sentToModelAfterCrash 0), read route statuses [500]; the next read releases it once ([500, 200], sentToModelAfterRelease 1).
- Guard (no engine, mutation sentinel): the same barrier on the service directly: crash -> FixtureCrash, read freed; next read 200 with the text; revoke while held -> 410 attachment_revoked.
- The session release barrier of attempt 1 (`before_release`, restartEngine) is kept: QA-T06-F/release still passes (session kept, lock released by the next release).

## Failure barriers re-run on the final tree (counters from qa-final.log)
- initial_authority: crash before the first policy -> pending-deny write I/O 0, exposures 0, next open applied.
- resume_admission: crash after admission -> redelivery duplicate; started 1, results 1, resumes 1, finals 1, executions 1.
- provider_send: crash of the final provider send -> outcome resumed (known misleading success, see DoneClaim risks), redelivery duplicate, 1 provider send, finals 0, executions 1.
- before_release, before_cleanup: as in attempt 1 (cleanup crash receipt all zero).
- Startup refusals, each with temp roots left 0: engine_hash_mismatch (baseline), candidate_patch_missing, fixture_engine_capability_missing:agent_tool_authority_binding (in a child process), engine_clone_failed.

## Failing first (attempt 2)
Final tests against the attempt-1 fixture (snapshot attempt-2/attempt-1-fixture.ts.txt, sha256 db77ebcff84fe4be3d943ffc3a421a2e372060676f427dacc7c141c57ff27215, the exact file attempt 1 left), in an owned scratch APFS copy of the worktree, same command: exit 1, inner 18 pass / 4 fail (attempt-2/logs/failfirst-final.log):
- T06 guards: `f.homeGuardSpec is not a function`
- T06-A production home: child not killed (signal expected SIGKILL)
- T06-F publication release and T06-A publication release revoke: `files.share` undefined (no attachment routes, no barrier)
Boundary 9/0 and harness-cleanup 3/0 unchanged. An earlier fail-first of the first test draft is attempt-2/logs/failfirst-qa.log (7 fail). Scratch copy moved to the Trash afterwards.

## Shared-fixture consumers on the final tree
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-races.contract.test.ts test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-migration.contract.test.ts test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-collaboration-baseline.contract.test.ts test/contract/agent-collaboration-tool-permission.contract.test.ts` -> exit 0; inner races 17/0, resume 6/0, migration 3/0, outer 12/0 (attempt-2/logs/regression-final-2.log). They now run under the same home guard.

## Typecheck
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bunx tsc --noEmit --extendedDiagnostics` -> exit 0, Files 1709 (attempt-2/logs/tsc-final.log).
