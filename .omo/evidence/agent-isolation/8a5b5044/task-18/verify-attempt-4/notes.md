# verify-attempt-4 working notes (final summary in ../verify-attempt-4.json)
- 33 claimed files hash-equal. Changed since attempt 3: src/hub.ts, t18 patch, candidate manifest, agent-stop-evidence contract, t18 guards.
- PRE = attempt-3 bytes rebuilt by probes/a3-rebuild.py.txt: hub.ts 660f5c0c..., t18 patch 1eca0e11..., manifest re-derives 3a2edc58... (all equal to attempt 3).
- POST manifest re-derives 161fdba5... = worktree manifest.
- Item 2 by code: settleCancelledInputs (src/hub.ts 3100) marks only inputs of the stopped conversation's open main turn whose input_id is in the
  engine answer's cancelledInputs and not already consumed; engine fills cancelledInputs only from holdForUserStop() = clearQueue().ordered
  (client ids), synchronously before the turn stops, only for background "session"; one call site (stopSession), one dispatch, no timer.
- PRE F-STRAND (my V18C-6 restart, V18C-7 no restart): turn open after Stop, told 0, peer queued after the owner, prompts ['owner'].
- PRE executor contracts "T18-F (attempt 4)" with and without restart: both FAIL (fail-first).
- POST (agent-stop-evidence + work-stop-evidence + my bypass probes) 18/0. V18C-6 (restart) and V18C-7: turn closed after Stop, C told 1, after the
  owner: told 1, request completed, prompts ['owner','collaboration'], steer calls 0, owner once. V18C-5: racing input 1 call, after-Stop input 1 call.
  V18B-1: 0 turns after Stop, steer 0, forged inputs all refused; the restart leg now completes.
- POST: work probes 3/0 (0 turns after a quiet work Stop; instruct behind a cancel reached the model); rev7-t18 9/0; F-ABORT rev7 6/0, candidate 6/0; restore 0.05 claims/s, 1 wake; restore x10 10/0. Remaining gates in scratch logs/SUMMARY.txt (chain.sh).
- POST units 213 files 3924/0; decision-reconcile 9/0.
- contracts aa 51/0
- F-PROVIDER: failed in contracts batch ab (1 of 1 run this sweep)
- contracts ab 94/1 (the 1 = F-PROVIDER)
- contracts ac 30/0; reopened-rotation 2/0; update-restart-continuity 2/0
- ts work-routing 13/0, agent-research 2/0
- known 11/19 same 19 names
- ownership x3 48/0; plan QA 169/0
