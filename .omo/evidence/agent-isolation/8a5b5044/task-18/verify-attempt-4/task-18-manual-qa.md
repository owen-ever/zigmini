# Todo 18 verify-attempt-4: manual QA matrix (last attempt, F-STRAND)

PRE = attempt-3 bytes (hub.ts 660f5c0c, t18 patch 1eca0e11, manifest 3a2edc58; probes/a3-rebuild.py.txt). POST = byte copy of the worktree (14285/14285).

## surfaceEvidence
| id | criterion | surface | invocation | PRE | POST | artifactRefs |
|---|---|---|---|---|---|---|
| S1 | F-STRAND with restart | real Hub, bridge, candidate engine | probe V18C-6 (probes/v18b-bypass.contract.test.ts.txt) | turn open, told 0, request stays queued after the owner | turn closed, told 1, steer 0 calls, owner once, request completed once | out/bypass6-*.json, logs/pre-strand.log, logs/post-t18.log |
| S2 | F-STRAND without restart | same | probe V18C-7 | same failure | same pass | out/bypass7-*.json |
| S3 | executor contracts T18-F (attempt 4), with/without restart | same | bun test test/contract/agent-stop-evidence.contract.test.ts | FAIL both | PASS | logs/pre-strand.log, logs/post-t18.log |

## adversarialCases
| id | class | expected | POST | artifactRefs |
|---|---|---|---|---|
| A1 | input sent after the Stop (racing / right after) | never dropped | each answered once | out/bypass5-post.json |
| A2 | forged/foreign id, other conversation, peer input | not settled | code: only this conversation's open main inputs whose id is in this Stop's engine answer; peers never queued into an owner turn | src/hub.ts settleCancelledInputs |
| A3 | non-owner prompt/steer/follow_up, forged receipt, expectedTurnId | refused | refused, 0 turns | out/bypass1-post.json, bypass3 |
| A4 | pre-Stop steer (B3) | never reaches the model | steer 0 calls, 0 turns after Stop | out/bypass1-post.json |
| A5 | quiet work Stop (B2) | 0 turns | 0 turns | logs/post-work.log |

Gates: see ../verify-attempt-4.json gates. Working notes: notes.md.
