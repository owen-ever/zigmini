# Todo 16 attempt 2: H (happy paths on the real engine)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f75565ca46205047868cc39a9834823d3, uncommitted: git diff --stat 17 files, 429 insertions, 97 deletions, plus 6 untracked entries (t16 patch, contract, guards, unit, mutation test, task-16 evidence).
Engine: own APFS clone of stock 5.1.79 built to 5.1.79-zgw.3 (revision 3), verified 91/91 original and patched hashes against host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json (ZIGMINI-MODIFIED.md e2d89492...). Candidate: test/fixtures/agent-isolation-candidate.manifest.json (sha256 f08d0d4c860b01e5...), 12 patches with t16 last; t16 patch sha256 4ca6bbd08f8e0aea.... No ZGW_OMO_BIN. Every command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>, foreground, df -k ~ and fseventsd RSS checked first.

Command: bun test test/contract/agent-thread-ownership.contract.test.ts, 3 runs in a row after the last product change: logs/contract-f2-repeat-1.log, -2.log, -3.log, each exit 0, 13 pass / 0 fail (55-56 s).

| Case | Observed (T16_CONTRACT_EVIDENCE) |
| --- | --- |
| T16-H own thread | create, list, read, send, interrupt, rename, archive, close of a created thread all ran; list shows only self and the created thread; thread_send delivery started, the transcript read after the turn settled holds the message once (sentInTranscript 1; wait.outcome settled); models: fixture-terminal only |
| T16-H owned binding and handoff (F7) | own binding (engine CLI bind): thread_report ran (cursor 1), thread_outbox shows the row, thread_outbox_ack acked_cursor 1; own thread_handoff ran and the target's settled transcript holds it once; the same three calls on main's binding: agent_thread_binding_not_owned x3 |
| T16-A own session (operator decision 3755c9bf) | own archive and own close of a created thread ran (closed true); self rename ran |
| T16-H/A relocation | lists only t16-dest; moves to t16-dest (scheduled); the reopened session waits for the Hub, then keeps its model and created threads |
| T16-A main/work | the ungoverned session lists and reads the agent's session (unchanged) |

F3 root cause (confirmed by engine code, agent-session.js in the clone: message_end persistence runs on _agentEventQueue, :476-483 and :819-825, and Agent.emit does not await it, :1764-1766): a model request carrying the sent text could leave before the transcript held it, so the read right after received() could see 0. Fix: settledRead() reads with thread_read wait_ms 30000, which waits for the thread's agent_settled event (omo.js waitSettled); the case asserts wait.outcome === "settled". No sleep, no poll.

Plan QA from a scratch copy under home (the TMPDIR-tree failures of two inproc suites are a location artifact, see verify-attempt-1): bun test test/unit/agent-tool-adapters.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts -> logs/plan-qa-home-2.log exit 0, 65 pass / 0 fail (scratch identical to the worktree: diff -rq without node_modules/.git empty).
