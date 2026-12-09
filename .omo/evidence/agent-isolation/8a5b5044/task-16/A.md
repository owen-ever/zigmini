# Task 16 A (adversarial): QA-T16-A

Same worktree, engine, path and command as H.md. All refusals are the engine's `scope_denied` error with the specific reason in `details.reason` (the thread error
builder accepts only its own codes; an unknown code throws "unknown thread error code", seen in probe3 and fixed).

| Case | Inputs | Observed after | Before (fail-first) |
|---|---|---|---|
| T16-A foreign threads | thread_list all_scope; thread_read / send / interrupt / rename / set_model / set_reasoning / archive / close of main by id with all_scope; thread_handoff `main` fuzzy; thread_read with `device`; thread_create `{ thread: <main id> }` | list has no main; every call `agent_thread_not_owned` (device: `agent_thread_device_refused`); the main secret never reaches the agent; nothing delivered; main keeps its name, state and model | main listed, its transcript (secret) returned, main renamed `t16-hijack`, set_model and rename ran, close/archive only held |
| T16-A model ceiling | thread_set_model self `openai/fixture-other`; thread_create with model `openai/fixture-other` | both `agent_thread_model_outside_ceiling`; the agent stays on `openai/fixture-terminal`; no thread created; 0 model requests on fixture-other | the agent switched to fixture-other; a thread was created |
| T16-A created thread under the agent's authority | thread_create whose prompt reads a file outside the knowledge folder | the created thread's read is refused `agent_path_outside_knowledge`; the secret never reaches the model | the created thread read it (`CHILD_DONE:t16-outside-secret`) |
| T16-A answers and outboxes | thread_answer; thread_outbox, thread_outbox_ack, thread_report with a binding the agent does not own | `agent_thread_answer_refused`; `agent_thread_binding_not_owned` x3 (the store's bindings of the agent's own session are listed first) | ran against the store (`invalid_arguments`, `not_found`) |
| T16-H/A relocation (A half) | relocate_session to `t16-other` (not named by the grant) | refused `agent_relocation_target_not_granted`; the app was never asked | the app was asked |
| T16-A main/work | the ungoverned session's thread_list / thread_read | unchanged (lists and reads the agent) | same |

Not applicable to the thread fence (one line each): role strings — a thread tool takes no role argument and a name such as `main` is refused as a target;
rebinding through thread_rebind — not registered by 5.1.79 (`unknown_tool`, todo 1 policy-gate contract) and no grant reaches it; the Hub's own rebind is exercised in
the relocation case (refused until bound, model and owned threads kept).

Mutation sentinels: mutation.md.
