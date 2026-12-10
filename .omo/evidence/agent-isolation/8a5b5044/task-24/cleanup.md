# task-24 cleanup

Processes: no lock-holder, file-lock-holder, slot or test process of this work left (ps check after the gates). Every holder child in
the guards and in contract G is ended in its finally block (SIGKILL or stdin close, then awaited); contract G logs COLLAB_CLEANUP with
the gateway and writer exit codes (gates/g-planqa.log). Test temp roots are removed by their fixtures (admissionWorld close ->
removeOwnedTemp; withAgent; contract G removeOwnedTemp). No test used the real macOS Trash, /usr/bin/trash or Finder: product
cleanup moves into the root's own .collaboration/trash, and contract G checks that its fake Trash folder was never made.

Own folder ~/Developer/zigmini-gateway-wt/.t24-root (made by this work): after an absolute-path check (inside the real path of
.t24-root) these were removed with rm: qag (QA copy with the todo-16 probes), pristine (git archive of d7b96066), engines (own
rev-7 contract engine 5.1.79-a08207ad32a97e5e, own E2 revision-3 source 5.1.79-4bd5aba13b689e01 built from git archive 5a774c7f
patches, a clone of the shared e2port folder), r3-patches, runlogs, contract-engine-cache (empty), build-engine.ts and engine-key.ts
(copies kept here as *.ts.txt). The scan copy and the node_modules clone are removed after the scan, then the worktree's node_modules
link (see the end of this file).

Shared engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine: read only (copied with cp -cR, never written).

Production home: nothing written by this work except ~/.zigmini/heavy-slots (slot launcher). Files newer than the work start found
outside data/, logs/ and heavy-slots/ (data/ not opened): 3 node-compile-cache entries under ~/.zigmini/cache and 1 git-guard pass
record. The git-guard record belongs to the agent harness's guarded git calls; the compile-cache entries cannot be attributed (the
production gateway and bridge run meanwhile; every test of this work ran with isolated homes under env -i). Production gateway: no
call made by this work.

Environment notes: the first unit-suite run used the shared 5.1.79-zgw tree as AGENT_TOOL_ENGINE_SOURCE, which is not the revision-3
base the candidate manifest expects; 54 engine-candidate cases failed (gates/g-units-wrong-engine-source.log). That run is an
environment error, not a result; the gate was re-run on the revision-3 source (gates/g-units.log).

Scan re-run after doneclaim.json got its scan field: exit 0, didScan true, total 0 (same counts). Then the scan copy, the temporary index,
the node_modules clone and ~/Developer/zigmini-gateway-wt/.t24-root were removed with rm after the absolute-path check, and the
worktree's node_modules link was removed (it pointed at that clone). The worktree now holds only the changes listed in doneclaim.json and
the task-24 evidence.
