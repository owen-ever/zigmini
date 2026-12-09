# Todo 23 QA-T23-F (failure and race paths): 0 wrong resumes or publishes

All rows are executable guards or contract cases on the final bytes (t23 guards 42/0; contract cases in g-planqa-23 9/0).
"Before" = the same input on HEAD 39973947 (+ D1/D3 bytes for Q1/Q2), see fail-first.md and fail-first-units-head.txt.

| case | where | observed (final) | before |
| --- | --- | --- | --- |
| duplicate owner answer (294) | Q07-T3, T23-D1, T23-Q1 resume | one continuation (CAS key permission-dispatch) | same (already CAS) |
| duplicate stage answer (identical replay) | T23-H stage | 200 with the same sealed artifact, one stage input | 409 (code flow: stored "ready" receipt re-ran the claim) |
| duplicate stage dispatch | T23-Q2 queued once / execution once | same continuation returned, one intent event | n/a (no dispatcher) |
| open asking turn | T23-Q2 execution waits; Q07-T4 | null until the asking run settles, then one owner_answer activation | n/a |
| owner turn still open (steer) | T23-Q1 conversation_busy | continuation stays queued, request waiting_owner | refused for good (permission_outcome_conflict, head of line) |
| steer before the stage allow | T23-Q2 steer | stage invalidated, allow refused (transfer_scope_changed), nothing queued | same |
| steer with an independent request before (Q1/D1) | T23-Q1 resume, T23-P | owner turn first, then one resume | stuck or interrupted |
| deny not parked | T23-Q1 deny continues, Q07-T5 | one continuation with outcome denied; request not ended | same |
| deny while parked | T23-Q1 parked deny | request interrupted (permission_denied), requester told once, replay no-op | interrupted at the owner input |
| revoke-all after allow (dispatch time) | T23-Q1 revoke-all | definite refusal ends that request only, requester woken, nothing queued | request stuck waiting_owner |
| epoch change after queue (admission) | T23-Q1 epoch | refusal code is definite -> request ends, queue head free | permission_outcome_conflict kept the continuation queued |
| rotation / lifecycle change (294) | T23-D1 rotation, lifecycle | refused, request ends, requester told once | binding_conflict, stuck |
| revoke / epoch / lifecycle (stage) | T23-Q2 authority | agent_access_blocked / authority_epoch_mismatch / lifecycle_conflict, no intent, no activation | n/a |
| decision tamper (revision, submission, reopened) | T23-Q2 decision re-read | transfer_scope_changed, nothing queued | n/a |
| request ended before the stage continuation | T23-Q2 ended request | transfer_scope_changed | n/a |
| ACK loss / unknown delivery | existing markUncertainAgentDeliveries + T23-Q2 "never queued again" | admitted stage input is never queued again (its binding replaced the source); activation inputs go unknown, never replayed | same |
| already released read | existing F3/J04 guards | second release refused | same |
| digest/epoch swap at release (read) | existing assertArtifactHold | refused | same |
| epoch change during the run, at final publish (D3) | T23-D3 | no result; request interrupted; requester told once | result published |
| access blocked at final publish (D3) | T23-D3 | definite refusal, no throw out of the settle | agent_access_blocked thrown out of finalize |
| non-authority commit refusal (binding race) | T23-D3 binding race | binding_conflict surfaces, request stays result_preparing | same |
| Stop while parked | T23-Q1 Stop | request stays parked, card open; allow queues one continuation (todo-18 Stop semantics unchanged) | request already ended by the owner input |
