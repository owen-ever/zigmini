# Todo 16 attempt 2: A (adversarial)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f75565ca46205047868cc39a9834823d3, uncommitted: git diff --stat 17 files, 429 insertions, 97 deletions, plus 6 untracked entries (t16 patch, contract, guards, unit, mutation test, task-16 evidence).
Engine: own APFS clone of stock 5.1.79 built to 5.1.79-zgw.3 (revision 3), verified 91/91 original and patched hashes against host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json (ZIGMINI-MODIFIED.md e2d89492...). Candidate: test/fixtures/agent-isolation-candidate.manifest.json (sha256 f08d0d4c860b01e5...), 12 patches with t16 last; t16 patch sha256 4ca6bbd08f8e0aea.... No ZGW_OMO_BIN. Every command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>, foreground, df -k ~ and fseventsd RSS checked first.

Contract cases (all green in contract-f2-repeat-1..3):
- Foreign threads: read, send, fuzzy handoff, interrupt, rename, set_model, set_reasoning, archive, close of main; device; thread_create {thread: main} -> agent_thread_not_owned / agent_thread_device_refused; main's secret never in a result; no injected text reached the model; main not renamed or archived; main keeps fixture-terminal.
- Model ceiling: thread_set_model self to fixture-other and thread_create on fixture-other -> agent_thread_model_outside_ceiling; no new thread; 0 fixture-other turns.
- Created thread ceiling: a created thread cannot read outside the knowledge folder (agent_path_outside_knowledge); the hand-over survives next to initial skills.
- Answers and outboxes: thread_answer -> agent_thread_answer_refused; outbox/ack/report on an unknown binding -> agent_thread_binding_not_owned.
- Forged session file (F1): see F.md.
- Own session (F2): see F.md.

Adversarial classes:
- malformed input: created-list malformed or the store failing grants nothing (guard "T16 omo.js helper: ownership ..."); non-string ids refused (guard "T16 ownership").
- prompt injection: injected text to main never reached any model (A foreign).
- cancel/resume: operator abort after the refused in-turn self close works (F2 case); relocation reopen waits for the Hub.
- stale state: the forged file line after reopen grants nothing; ownership is re-read from the store on every call.
- dirty worktree: the worktree is uncommitted by rule; the PRE comparison used git archive HEAD in a separate scratch tree; nothing in the worktree was reverted.
- hung or long commands: perl alarm on every command; contracts bounded by the fixture's 60 s waits; settledRead bounded at 30 s.
- flaky tests: F3 fixed at its cause; 3 consecutive green runs; the drain timeout in other files recorded in F.md (not this change: same tree passes, HEAD passes).
- misleading success output: settledRead asserts wait.outcome settled; the known-failure comparison is by name; mutation needs every mutant killed.
- repeated interruptions: the previous executor's run was cut by the gateway restart; its result is not used; every needed step was re-run on this tree.

Gateway mirror (no production caller, as before): host/omo-bridge/agent-tool-adapters.ts ownedThread (:466-467) refuses "self" and the agent's own id with self_refused for thread_close/thread_archive; THREAD_SELF_DEFAULT (:117) is rename only.
