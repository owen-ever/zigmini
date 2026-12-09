# Task 1 attempt 2: cleanup receipt

- Processes left: 0. Every engine started by the spike or the contract test was stopped and exited. `ps` on the temp root and on `zgw-agent-tool-registry-*` is empty, and the contract test asserts `processesLeft: 0` at teardown.
- launchd test labels left: 0. `launchctl list` shows only the production com.zigmini.gateway / com.zigmini.updater (and bridge); none were touched.
- Temp folders left: 0:
  - The executor temp root (engine clone, spike, marker) was moved to ~/.Trash/zgw-t01-a2-hu5cs1z1-e6f45f53.
  - Each contract run moved its own folder to ~/.Trash/zgw-agent-tool-registry-* (logged in AGENT_TOOL_REGISTRY_CLEANUP).
  - No zgw-t01-a2-* or zgw-agent-tool-registry-* folder remains in $TMPDIR.
- `find ~/.zigmini -newer <marker> -not -path '*/heavy-slots/*'` -> 3 paths: ~/.zigmini/heavy-slots (the slot folder itself), ~/.zigmini/logs/bridge.log, ~/.zigmini/data/gateway.sqlite-wal. The last two are written by the running production bridge and gateway: bridge.log has 0 lines naming this attempt's temp folders. This attempt caused 0 of them. Every engine run used an isolated HOME and agent dir. Nothing under ~/.zigmini/data was opened, and only bridge.log was grepped.
- No production gateway API was called. No model was called (no auth in the isolated agent dir).
- Untracked runner JSONs from attempt 1 under .omo/evidence/mutation/ were left as they were. Attempt-2 runner JSONs are under attempt-2/mutation-runs/.
