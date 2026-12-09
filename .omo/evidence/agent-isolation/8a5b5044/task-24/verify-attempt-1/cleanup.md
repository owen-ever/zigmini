# Todo 24 verify attempt 1 - cleanup

- Scratch root ~/Developer/zigmini-gateway-wt/t24-verify1-root (made by this attempt; OWNER file): trees (finalg, headg, finp, headp, qag,
  scan copies), the node_modules APFS clone, own engines (e2r3 1.3 GB, zgw-contract-engine 1.3 GB, patches-r3), logs, notes, probes and
  mutation runs. Logs, notes, probes and mutation runs are copied here first (home path written as ~, the unit logs' email-shaped fixture
  literal replaced by a placeholder in my copies only). Then the root is removed with rm after an absolute-path check (the path must be
  exactly that folder and contain my OWNER file); the result is the last line of this file.
- Shared engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine: read only; digest (path, size, mtime of every entry)
  32ef3df833a50de8 / 70291 entries before, mid and after (logs/shared-engine-digest.txt). Own engines: content/size digest unchanged
  between 21:45 and 23:00 (logs/own-engine-digest.txt).
- Test temp folders: the probes remove their own zz-v24-* folders in afterAll; admissionWorld and withAgent remove theirs. Holder,
  legacy-lock and writer child processes are SIGKILLed or ended in finally blocks; the sleep children of L-fd are killed explicitly.
  After the last step `ps` shows no process of mine (the one heavy-slot process seen belongs to another work).
- logs/u-debug.log is a one-off diagnostic run (my probe's `??` bug: null keep shown as not_listed); its test file was removed after the run.
- Production: no write under ~/.zigmini except the slot launcher's ~/.zigmini/heavy-slots; ~/.zigmini/data never opened; no call to the
  production gateway except the scan's read-only revision check. No real ~/.Trash, /usr/bin/trash, network tool or tailscale CLI used
  (probe T-trash tripwire: never called).
- Worktree: product and test files untouched (19/19 sha256 equal to doneclaim.json before and after); only this folder and
  ../verify-attempt-1.json were added. Nothing committed or pushed.
- 2026-12-03T23:02:56Z: scan re-run on the final evidence (143 staged, 124 evidence): exit 0, didScan true, total 0, real index unchanged (logs/scan-2.log); then ~/Developer/zigmini-gateway-wt/t24-verify1-root removed after the path and OWNER check: removed.
