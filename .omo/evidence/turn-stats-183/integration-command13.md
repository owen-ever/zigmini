# TPS final integration: command 13

This continues the existing completed implementation, not a new task.
Original plan: `plan.md`. Completed engine/web/Android nodes and their evidence
remain valid within their recorded inputs.

## Accepted input

- TPS source before integration: `f8f1dde4c29ff44f375527f989dc87e74ec0f124`.
- Verified compaction dev: `bc724db581ddd2c7827c7dcd5f7bc4dabaa7bf99`.
- Dev tree: `7be512e2b1bc66872a57f516da175dbf86d06b9e`.
- Compaction candidate: `5.1.35-zgw.7`, retained unchanged under
  `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.7`.
- Main assigned TPS-only final candidate `5.1.35-zgw.8`.
  Check the owned output path before building. Never overwrite different bytes.
- The completed remote-dev and follow-up-command watches exited 0.
- No TPS test gateway, browser, emulator or provider process was running at resume.

The local feature merge retains both sides of CHANGELOG and patch notes.
The uncommitted native preparation files are preserved, including the explicit
inherited environment option in the shared inbox fixture. The feature merge
does not constitute final dev integration.

## Remaining components and dependency order

1. Package the existing TPS patch after the complete revision-7 chain; update
   only machine-consumed revision/hash expectations and bind an actual immutable
   revision-8 candidate. A dependent read-only verifier checks the emitted
   provenance and focused package tests. This is a two-node mass-ulw phase:
   `package -> verify`. Packaging uses deep-low because builder, launcher and
   patch-chain provenance cross modules; verification uses unspecified-low for
   the bounded source/evidence comparison.
2. In parallel with packaging, the parent prepares the existing native contract
   and bounded live probe. The parent owns these files and all provider calls.
   After the candidate handoff, run real native RPC/HTTP/WS statistics checks.
3. Run the original final combined-tree gates: type/unit/contracts, Android build,
   fresh full bounded mutations, fixed submitted-file/history/package/APK
   security, and one independent final review. Reuse unchanged renderer captures
   and describe their scope rather than claiming a new capture.
4. Commit verified increments, perform one final dev integration and push, then
   record exact source/candidate/remote identities and owned-resource cleanup.

The package node may write only the engine manifest, its patch README, existing
engine packaging/revision fixture expectations and its own receipt directory.
The parent owns native/live files, gateway conflict resolution and public
CHANGELOG/patch notes. No concurrent writers share these scopes.

## Live budget and target

The original plan allows **three calls total**, each at most **120 seconds and
512 output tokens**. Used before command 13: **zero**. Record each attempt before
dispatch, including failures/cancellations. Stop when the required evidence is
obtained; unused allowance is not a reason for another call. No metered fallback
or real-user conversation. Main/work generation and reopen paths explicitly use
the existing app prompt surface.

## Execution and cleanup

Use existing heavy slots with runtime-home variables unset, total 2;
test 2, Android 1, mutation 1 and omo-check 1. Candidate build/native probes
have 10-minute outer bounds; full suites retain the existing 30-minute bound.
Use monitor completion rather than polling. Check memory/disk before heavy work.
All owned runtime processes and temporary homes must stop on success or failure.
Keep code, candidates and sanitized evidence. Never open the operational DB.

No public version, tag, CI, main merge, npm publication, installed-engine change,
gateway update or phone installation is authorized.
