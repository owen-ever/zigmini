# Todo 9 attempt 4: cleanup

Processes left from my runs: 0 (ps for the temp root and the worktree path). Monitors and background waits: 0 (both monitors and one wait
loop were stopped; every heavy command ran to its exit). Browser tabs: 0 (none used). Launchd test labels: 0 (none created).

Moved to the macOS Trash (absolute paths checked, no '..', the Trash was not emptied):
- ~/.Trash/zgw-t09a4.qGajU8-b6bd2d3e-9ed5-4bf5-b5c9-1f4a4fe98406
- ~/.Trash/zgw-t09-runtime-tRzPtz-1b2df36b-7e3c-4983-914d-b7353994bcc8
- ~/.Trash/zgw-t09-runtime-sJiIOG-20325494-0125-4ed3-b307-bf4af474b7d5
- ~/.Trash/zgw-t09-runtime-07pnrB-1bd08c61-4469-476b-831a-881e364b0234
- ~/.Trash/zgw-t09-runtime-9tYSVO-091ee790-837e-4587-92c3-39322bcd372e
- ~/.Trash/zgw-t09-runtime-brKuKK-80ab4881-73f4-44d6-81ab-1b4025db6b51
- ~/.Trash/zgw-t09-runtime-xMbqEx-6eec26e7-76bc-4c51-829f-4c2da4d9dc1f
- ~/.Trash/zgw-t09-runtime-jw8vzw-965a6f3b-9be1-486b-95a2-a45aa5632919
- ~/.Trash/zgw-t09-engine-aZB5JM-eaf6908e-13fb-4613-a640-828910f7dfe1
  (the first is my temp root: engine clone, attempt-3 scratch tree, staging, logs, mutation JSONs; the others are 7 zgw-t09-runtime-*
  and 1 zgw-t09-engine-* folders my t09 unit/mutation runs left: an engine log/cache write after the guard's rmSync recreates them,
  inferred from their content logs/.fallback-log-v2 and agent/cache/extension-modules)
- ~/.Trash/zgw-t09a4-model-logs-94f80170-7ead-423e-9ae7-4227c669b46b (9 attachment model-logs from the sweep)
- The test fixtures moved their own roots (zgw-agent-tool-provider-process-*, zgw-agent-tool-policy-gate-*) to the Trash themselves.

Restored from HEAD: .omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl (git show HEAD:<path>, the index
untouched). Worktree status after the sweep then equals the pre-sweep snapshot; staged paths 0.

Temp roots left by my runs: 0. Socket folders: 0 (the ready signal is a loopback TCP port, no socket file).
Left, not mine: zgw-t09-engine-lNcp64 and zgw-t09-runtime-iObqUU (created 04:12-04:13, before this session), 2509 retired-zgw-agent-session-*
folders (accumulated by agent-session.contract.test.ts:366 across many runs), omo-host-warmup-*, omo-lsp-*, senpi-codemode-* (engine and
tool caches, not attributable).

Shared E2 folder after: 91/91 patched hashes match; ZIGMINI-MODIFIED.md sha256 e2d894921e30... and mtime 1795285185, unchanged.
Home: ~/.zigmini entries newer than my marker (data pruned, never opened; heavy-slots excluded): logs/gateway.log and logs/bridge-b.log
only (the production gateway's own logs). ~/.senpi: none.
