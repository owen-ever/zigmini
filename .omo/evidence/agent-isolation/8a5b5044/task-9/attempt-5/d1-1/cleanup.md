# D1-1 cleanup

- Processes of my runs left: 0. Queued or running commands: 0. Monitors and background waits: 0. Browser tabs 0. Launchd test labels 0.
- Moved to the Trash (absolute paths checked, no '..'):
  - $TMPDIR/zgw-d11.YEDYS4 -> ~/.Trash/zgw-d11.YEDYS4-d11-3c2826fc-f937-4636-9bd7-6cc1efc7c7e4
  - $TMPDIR/zgw-t09-runtime-zHIAgH -> ~/.Trash/zgw-t09-runtime-zHIAgH-d11-183b17b7-88d5-4d92-9e36-2dcf390292c9
  (zgw-d11.*: owned scratch root with the engine clone, the pre-D1-1 copy, the probe and the all-mutant runner; zgw-t09-runtime-*: left by the t09 unit guard during the unit suite, known risk.)
- $TMPDIR zgw-d11*/zgw-t09* left: 0.
- Shared engine after all runs: 91/91 patched hashes; ZIGMINI-MODIFIED.md sha256 e2d894921e308d767e352bed881680b5b4cf06023afd8f387abc18806304a11f unchanged.
- f3-receipts.jsonl and attachments-293: unchanged against HEAD / nothing left.
- Home check against my marker (~/.zigmini/data pruned and never opened, heavy-slots excluded): ~/.zigmini/logs/{gateway.log,bridge-b.log,housekeeping.jsonl} (the production gateway's own logs). ~/.senpi: the existing ~/.senpi/agent/logs/config-reload.log was modified at 2026-11-24 19:53 (and its folder's mtime), during the unit suite; unit tests use isolated homes, and this log is written by live senpi hosts (this executor's own host included), so it is not attributed to a test (inferred) and was left in place. No new file was created by my runs.
- Final scan: in the executor's report (run after this file, the last edit).
