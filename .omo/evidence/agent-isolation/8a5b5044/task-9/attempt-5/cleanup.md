# Todo 9 attempt 5: cleanup (narrow fix)

Processes of my runs left: 0 (ps for zgw-t09, zv4, zgw-agent-tool-provider). Queued or running commands: 0. Monitors: 0. Browser tabs: 0. Launchd test labels: 0.

Moved to the Trash (absolute paths checked, no '..'):
- $TMPDIR/scratch -> ~/.Trash/scratch-t09e5-5054388c-48a0-4bf8-a9af-50234b9c230f
- $TMPDIR/zgw-t09-engine-lNcp64 -> ~/.Trash/zgw-t09-engine-lNcp64-t09e5-6b9cc709-9a86-41e4-8509-9f6b387f1bab
- $TMPDIR/zgw-t09-engine-zm8ti4 -> ~/.Trash/zgw-t09-engine-zm8ti4-t09e5-e89d0a67-8095-462e-abb9-85c347815e72
- $TMPDIR/zgw-t09-runtime-OGH7eg -> ~/.Trash/zgw-t09-runtime-OGH7eg-t09e5-990cc9d4-32c1-47cb-9e40-f082e9b0003f
- $TMPDIR/zgw-t09-runtime-X8l9eL -> ~/.Trash/zgw-t09-runtime-X8l9eL-t09e5-28e6e1bd-6a63-47a1-b94b-1894e1dfaadc
- $TMPDIR/zgw-t09-runtime-iObqUU -> ~/.Trash/zgw-t09-runtime-iObqUU-t09e5-5149aec0-40c8-49c1-84b2-19b53a14de92
- $TMPDIR/zgw-t09-runtime-qlLqxp -> ~/.Trash/zgw-t09-runtime-qlLqxp-t09e5-4252c838-cf35-4d3d-baa9-b9ba81179656
- probe fixture roots zgw-t09-zv4-* (6 runs) and zgw-agent-tool-provider-process-* roots: moved by the tests themselves to ~/.Trash.

Kept for the D-1 step: the owned temp root $TMPDIR/zgw-t09e5.WKFp30 (engine clone 91/91, probe scripts); it goes to the Trash at the end of D-1 (d1/cleanup.md).
Two of the trashed folders (zgw-t09-engine-lNcp64, zgw-t09-runtime-iObqUU, created 2026-11-23 04:12) predate this attempt; the orchestrator assigned them to this executor (command_seq 101).

Restored from HEAD: .omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl (rewritten by the contract sweep). Attachment model-logs: the contract sweep wrote 9 untracked files under .omo/evidence/attachments-293/runtime/model-logs/ (the first scan flagged one ipv4 value there); the folder (untracked, 0 tracked files) was moved to ~/.Trash/zgw-t09e5-model-logs-c7a58f4a-f6d5-4a00-9704-46f6684b66b5.

Home check (find -newer <marker>, ~/.zigmini/data pruned and never opened, heavy-slots excluded): ~/.zigmini/logs/gateway.log, bridge-b.log,
housekeeping.jsonl (the production gateway's own logs) and ~/.zigmini/git-guard/state/pass (mtime 2026-11-23 20:53, before the contract sweep that runs
the git-guard contracts; inferred: the production git guard after a commit elsewhere on this Mac). ~/.senpi: none.

Shared engine: 91/91 patched hashes before and after; ZIGMINI-MODIFIED.md sha256 e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f unchanged.
Disk: df -k ~ before every heavy command; lowest 25.7 GiB free (no pause).
