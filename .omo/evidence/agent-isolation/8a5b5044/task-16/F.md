# Task 16 F (failure): QA-T16-F and root cause

Same worktree, engine, path and command as H.md.

## Root cause (confirmed)

- Confirmed by run (probe on the real engine, then fail-first with the test inputs): a registered agent granted the omo-ai thread tools reached every session of its
  host. `thread_list` with all_scope listed the ungoverned main session; `thread_read` of main returned its transcript (the main secret reached the agent);
  `thread_rename` renamed main (`t16-hijack`); `thread_set_model` moved main and the agent itself to `fixture-other` (outside the agent's model, bypassing the 348
  designation); `thread_answer`, `thread_outbox` and `thread_outbox_ack` ran against the store (`invalid_arguments`, `not_found`, not a refusal).
- Code path: the omo-ai thread tools (`omo.js` `h(...)` receipt wrapper, `obe` target resolution, `i_e` create, `d_e` set_model, `_be` report/outbox/answer) resolve
  any thread of the host by id, name or alias and never ask the session's external authority. The permission system's policy authority matches a grant by tool name
  only (dispatch.js `policyGrantMatches`), so a grant of a thread tool covered every thread.
- Confirmed by run: a thread the agent created opened as an ordinary session on the shared host (`open_session` with no authority), ran on the engine's default model
  (`gpt-6.2-astra`) and read a file outside the knowledge folder (`CHILD_DONE:t16-outside-secret`). The thread client's `openSession` also replaced any `context`
  with the initial-skills context, so nothing could carry the authority.
- Code path: relocation (`relocate-session/index.js`) asked the offering app for any target; no destination was checked against the grant.
- Code path (gateway): `policyExclusion` kept thread_close/thread_archive grants out of the policy (`adapter_pending`) and the adapters denied owned_thread and
  relocation_target with `adapter_not_ready`; nothing enforced ownership.

## QA-T16-F cases (logs/contract-2.log)

| Case | Observed after | Before (fail-first) |
|---|---|---|
| T16-F same message (re-delivery) | two thread_send calls under one idempotency key to an owned thread: both `kind ok`, the second `deduplicated true`, the message is in the thread's transcript once | the same (no fence needed); the fail-first run failed only on the old model-based delivery check |
| T16-F destination unavailable | world without a thread host: thread_create `host_unavailable`, the agent's list is only itself, 0 model turns | same (preserved) |
| T16-F authority not handed over (ACK lost) | world whose authority channel cannot start (`SENPI_AGENT_AUTHORITY_DIR` is a file): thread_create refused `scope_denied` reason `agent_thread_authority_unavailable`, 0 new sessions on the host, 0 model turns | an ungoverned thread was created (1 new session) and prompted (1 model turn) |
| T16-H/A relocation (stale binding) | after the host restart the moved session is refused (`blocked`) until the Hub binds it again; owned threads are kept in the session file (`zgw-agent-thread` entries) and still owned after the rebind; main still `agent_thread_not_owned` | relocation was not reached (the host's request carried `sessionId`; see progress.md) |

An unconfirmed new thread (open succeeded, transfer never confirmed, e.g. a host without the t16 engine): the parent closes its side of the transfer, the thread gets
no prompt and is not recorded as owned (patch hunk in i_e), so the agent cannot reach it; the idle session itself stays open on that host. This branch is covered by
code reading only (no fixture opens a session on an engine that ignores the transfer); recorded as a risk.
