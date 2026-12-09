# gfix2 cleanup (gateway work 8a5b5044, wave 5)

- Processes: every heavy command was started by this executor's kernel and waited for in the foreground until it exited (exit codes in each log). At the end no process of this work was running (`ps` check for .gfix2-root, w5-gfix, zgw-matrix, zgw-t11-engine: none).
- Removed with `rm -rf` after an absolute-path check (each path is the exact folder this work created under ~/Developer/zigmini-gateway-wt, not a link):
  - ~/Developer/zigmini-gateway-wt/.gfix2-root (4.5 GB: own engines e2r3 5.1.79-zgw.3 and contract 5.1.79-zgw.10, the pristine and hand-mutant trees, scratch probes and raw logs). Probe copies are in probes/; the logs used as evidence were copied to logs/ first, with the home folder written as ~ and temp paths as <tmp>.
  - ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix/node_modules (the APFS clone of the int worktree's node_modules; git-ignored).
- Disk: free space was 72-75 GiB during the work and 70.8 GiB after removal (`df -k ~`); fseventsd stayed under 25 MB RSS.
- Shared engine ~/.zigmini/omo/5.1.79 (read only): digest c45e90bd6e9cfb8096d83ee4c2848b79f47944bd3c601373ea88de63978f0e04 before and after the engine builds.
- Not removed, because they are not provably this work's: $TMPDIR/zgw-contract-xUTVXk and $TMPDIR/zgw-inbox-server-RvvUqO (created today while another lane also ran contract tests), and older zgw-* folders from earlier days.
- Production: no write under ~/.zigmini apart from the heavy-slot files the slot launcher manages; ~/.zigmini/data was never opened; no production API was called (the scan's revision check is the only gateway request, see F.md).
- Worktree: only the 3 changed test files and this evidence folder differ from HEAD 7e677267; nothing committed or pushed; no hook, CHANGELOG, patch note, manifest or compat.json change.
