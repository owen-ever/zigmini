# Task 11 - F (failure paths)

Engine, worktree and command form as in H.md.

| Case | Where | Observed (after the fix) | Before the fix |
| --- | --- | --- | --- |
| Grant revoked | QA-T11-F | A managed policy granting `memory` (real Store grant, production pushSessionPolicy over the engine's RPC) lets the write run; after `revokeGrant` and a new push the same tool is `blocked` (held for consent), and no memory store (agent roots, shared root, engine home) holds the text | n/a (policy authority of todos 1/2; the case proves the memory tool is routed through it) |
| Root missing | QA-T11-F, guard 't11 engine F: ... without a trusted memory root' | No `memory` tool (`unknown_tool`) for a missing, relative or not normalized root or an empty agent id; nothing written anywhere, no `~/.omo/memory` under the engine home | the agent kept `memory` and wrote into the shared operator store |
| Writer conflict | QA-T11-F | Two sessions of agent-a create the same path at once: exactly one `written`, one `refused`; the file holds one writer's whole text; nothing in the shared root | n/a (engine lock; now inside the agent root) |
| Legacy binding | QA-T11-F, guard 't11 engine F: after a restart ...' | A session first bound as an unmanaged session (identity `knowledge-<hash>` in the operator store) is reopened after an engine restart with the agent context: its writes go to the agent's own repo, never the operator store, and the old binding is neither reused nor a conflict | the agent session stayed bound to the operator store |
| Size over cap | RETAIN, todo 4 | MEMORY.md (the gateway's knowledge MEMORY) cap at the effect: 'T04 A: MEMORY that grew after the size preview is never written past its cap' and 'agent_memory_busy' in test/unit/agent-isolation-t04.test.ts (qa-units run, pass). The engine memory store has no byte cap of its own; nothing in todo 11 adds one. | - |

QA_T11_F output: {"revoked":"blocked","rootless":"unknown_tool","race":["refused","written"],"legacy":"own_root"}.

Adversarial classes: malformed input (relative, not normalized, empty agent id: refused, see table); stale state (legacy binding, restart); cancel/resume (restart reopens the same session file); hung commands (every wait bounded, 60 s per RPC step); misleading success output (each case checks files on disk, not tool text only); dirty worktree / flaky tests / repeated interruptions: not applicable beyond the clean `env -i` runs (each test file passed in one run).
