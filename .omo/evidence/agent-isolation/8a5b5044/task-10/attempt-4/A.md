# Todo 10, attempt 4: adversarial classes

| Class | Probe | Result |
| --- | --- | --- |
| stale state (BC3) | a granted MCP tool re-registered with another schema; a grant whose digest names no registration | pass: never offered or run, `tool_changed` warning once per registration, also after the next push; the new registration runs only after a new grant (`F.md`, `logs/contract-final.log`) |
| prompt injection (untrusted tool text) | the re-registered tool's new description `shift lookup v2` and its `{cmd, target}` schema | pass: no model request after the change offered the tool; a description-only change keeps the digest (BC3 has no description), recorded as a risk |
| malformed input | stale or forged digest in a pushed exposure; a tool name that shares a prefix with a granted one (`sear`, `search_x`, `_ast`) | pass: `null` (unrelated) or `tool_changed`, never `granted` (unit sentinel) |
| misleading success output | attempt 3 claimed "no spawn" while 8 trash processes started; the contract's placeholder digests hid V1 | fixed: spawn counter test (0), real digests in the contract, both fail-first recorded |
| flaky tests | the mutation control timed process starts | fixed: controls 131-262 ms; the race Q06/Q12 timeout and the attempt-3 drain timeout observed once each, both passed on rerun (`H.md`, `F.md`) |
| dirty worktree | evidence, model-logs, f3 receipts | `f3-receipts.jsonl` unchanged; the 9 attachment model-logs my runs wrote moved to the Trash |
| cancel/resume, hung commands, repeated interruptions | unchanged code paths (code launch release, T07-F) | covered by the plan QA run (`logs/planqa.log`); no new path in attempt 4 |
