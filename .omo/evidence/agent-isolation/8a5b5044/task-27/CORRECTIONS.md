# Todo 27 evidence corrections (orchestrator, from verify-attempt-1)

These override statements in progress.md, H.md and cleanup.md of this folder.

1. Fail-first count on the final tests against d9c36fbc is 15/36, not 14/36 (the executor's log predates a later guard).
2. A real "completed" state IS reachable on the real surface. The F3 live driver fails on agent-isolation trees only because the drivers use the shipped engine manifest (revision 10), which lacks the t02 capability agent_tool_authority_binding; the gateway logs "collaboration dispatch failed: agent_authority_unsupported" to stderr. With the agent-isolation candidate engine the driver passes, and verify-attempt-1 reached completed (QA 26/26). Not a product defect of todo 27; release gate: the integration branch must not reach dev before todo 30 ships the patches.
3. The two node-compile-cache entries under ~/.zigmini/cache seen during the run belong to another lane (gfix2 probes), not to todo 27.
