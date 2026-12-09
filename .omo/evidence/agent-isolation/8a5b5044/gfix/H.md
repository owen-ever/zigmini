# gfix H: what the fix holds (gateway work 8a5b5044, wave 5)

Base 474dcca5 (waves 1-4 + todo 25), branch feat/agent-isolation-8a5b5044-w5-gfix. Tests only; no product file, engine patch, deploy manifest or src/engine/compat.json changed.

## N4: t05 mutation survivors

Cause (confirmed by code flow): todo 19 (3d7344f8) added code inside three whole-function regions of the t05 spec (`skillReferences`, `bindSkill`, `bindFrom` in host/omo-bridge/agent-control.ts). The t05 spec runs only the t05 guard module. The rules those lines enforce were guarded only in agent-isolation-t19.guards.ts, which the t05 spec never loads, so no t05 guard could observe them. The engine survivor (t05 patch line 156) had no guard for a managed turn whose registry lists no skill. None of the lines is dead or wrong; the new guards pass on the real code.

| Line(s) | Rule the line enforces | Guard (test/unit/agent-isolation-t05.guards.ts) |
| --- | --- | --- |
| 161 | a skill-root script path is resolved from the package root (link false), even when named in a nested markdown file | `QA-T05/T19 a skill-root path in a nested file is bound from the package root, ...` |
| 201, 231 | a bound script's relative imports are read as script imports (`script: true`) and resolved from the script's own folder (link true) | same guard: scripts/lib.mjs bound, nothing missing |
| 198 | type annotation only | EQUIVALENT (see below) |
| 975 (`final = false`), 978 (equality-flip #0, negation-removal), 980 (logical-flip), 988 (equality-flip) | session_start and report reads do not issue the workspace before every allowed skill is registered; the first turn rebinds once for a late registration and issues the workspace from that binding | `QA-T05/T19 an allowed skill that registers only by the first turn is bound then, ...` |
| 978 (equality-flip #1, logical-flip #1, logical-flip #2), 980 (negation-removal) | a first turn without a late registration issues the workspace without a rebind; a registration after the workspace was issued never rebinds | `QA-T05/T19 a first turn without a late registration issues the workspace without rebinding, ...` |
| 988 (logical-flip) | a session_start registry that names every allowed skill issues the workspace before the first turn | `QA-T05/T19 a session_start registry that names every allowed skill issues the workspace before the first turn` |
| patch:156 (negation-removal) | a managed (bound) session's non-preview turn with no bound skill resets the revealable skills | ENGINE_GUARDS `QA-T05-A a managed session's turn with no bound skill leaves none of an earlier turn's skills revealable` (with a positive control that the reveal path works) |

EQUIVALENT (test/mutation/agent-isolation-t05.test.ts): line 198 boolean-flip changes only the queue's type annotation `script?: true` to `script?: false`. Bun erases type annotations when it transpiles, so the code that runs is byte-identical and the pushed `script: true` values are unchanged; no input can observe it. The key is the full mutant id as `enumerateMutants` builds it (verified: the spec prints `candidates=120 excluded=2`).

Result: exhaustive run of every t05 candidate on the final bytes: gateway 121 candidates, 1 survivor = line 198 (the probe excludes only the pre-existing EQUIVALENT entry, so 198 shows by design); engine 39 candidates, 0 survivors. Two fresh seeds of `bun scripts/mutation-run.ts agent-isolation-t05`: gateway 12/12 and 12/12, engine 8/8 and 8/8 (mutation.md).

New cases: 5 (4 gateway GUARDS, 1 ENGINE_GUARDS), all run by the t05 mutation spec = 5/5 mutation guards (100%, >= 20%).

## N9: provider-process contract

Cause (confirmed by reproduction with a tracing copy, logs/n9-trace-2.log and n9-trace-3.log): the extra "main" send with an empty tool list is not part of the RPC session's turn. It is a turn of another engine session of the same process: the OMO memory facts session (omo-ai plugin, system prompt from facts-persona.md) that the engine runs after some turns, at no fixed time, on the session's current model (fixture-sdk). Its agent loop marks its stream `main` like every agent loop (pi-agent-core agent-loop.js, the only `streamKind: "main"` producer). Its `options.sessionId` differs from the RPC session's id (trace: `sameSession:false` on every facts send, `true` on every turn send). It does not pass through the RPC session's late payload hooks (it went out `dontAsk` while the RPC session's probe hook was `bypass`), so it is not the turn's request.

The test classified sends only by `streamKind` and assumed every background request is non-main. The engine does not guarantee that, so whichever read window the facts send fell into (the granted `search` turn, the next `bypass` turn, or the `host-allowed` turn) failed; when it fell outside every read window the run passed. The product's turn path has no ordering bug: in every failing run the turn's own sends were exactly as asserted.

Fix (test only): the probe records which session sent each payload (`own` = this RPC session's id, `other` = another session's id, `unknown` = no session id). The turn's sends are main-stream sends that are not `other`; a send naming no session still counts as the turn's, so no turn send can be hidden. Other-session sends are kept in `auxiliarySdkSends` and printed in the evidence line. No assertion changed.

Before: verifier 2 fail / 3 on final and 2/3 on pristine; my tracing copy 2/3 fail (n9-trace-2) and 2/3 fail (n9-trace-3). After: 10/10 pass in one `--rerun-each 10` run (logs/g-provider-x10.log); the facts session's send landed in a read window in 4 of the 10 runs and was classified `other` each time.

Finding for main (estimated, not verified, not changed): the facts session is a separate engine session of a governed agent's process; the probe's late hooks did not run on it, and nothing in this test shows whether the gateway governs or disables it for managed agent sessions. Question candidate for main: should managed agent sessions' OMO memory background sessions (facts/reflection) fall under the todo 9 provider fence or be disabled for agents?
