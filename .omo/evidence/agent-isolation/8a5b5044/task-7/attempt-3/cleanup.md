# Task 7 attempt 3: cleanup and home markers

- Home-marker diff (find -maxdepth 2 of ~/.zigmini and ~/.senpi, ~/.zigmini/data never opened), before the first run and after the last test/mutation run: ~/.zigmini added 0 removed 0; ~/.senpi added 0 removed 0.
- Moved to the Trash (absolute paths checked, no '..'): $TMPDIR/zgw-t07a3-scratch and 6 probe parents $TMPDIR/zgw-t07a3-probe-*. The roots made by repro/probe-chain.ts went to the Trash through the executor's own default trash (moveToTrash).
- One hung probe (my marker edit made perl exit with a syntax error, so the launch shell spun waiting for pg) was stopped by SIGKILL of exactly its two pids (the probe bun and its launch shell); that run is not used as evidence.
- After cleanup: temp folders zgw-t07a3-*/zgw-t07-guard-*/zgw-t07-engine-* left 0; processes matching the probes, chains, launch roots or guard sleeps 0; launchd labels 0.
- Guard temps of the unit runs are moved to the Trash by the unit file's afterAll (unchanged).
