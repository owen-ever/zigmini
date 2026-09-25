# verify-omo-session-import
Claim: omo sessions are portable JSONL: a session file copied into another session dir (simulated new Mac via OMO_CODING_AGENT_SESSION_DIR, different cwd) is listable and resumable by app-server.
Method: (1) fresh thread/start without a turn -> no .jsonl written (lazy persistence; only -artifacts dir) -> empty threads are not exportable (expected). (2) copied one existing real session jsonl (581202 bytes) into a fresh dir; app-server with OMO_CODING_AGENT_SESSION_DIR=<fresh dir>, different cwd; thread/list + thread/resume.
Output: {"src_size": 581202, "sid": "01a0d22c-d681-7e1f-a13b-cd2bc8035858", "src_cwd": "redacted/Documents", "listed": true, "n_listed": 1, "resume_ok": true, "resume_path": "/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/jarvis-port2-mie3mq2n/macC/sessions/2026-09-24T06-49-08-993Z_01a0d22c-d681-7e1f-a13b-cd2bc8035858.jsonl", "resume_err": null}
Verdict: CONFIRMED (omo 5.0.0-0.beta.90). Original untouched (copy only); temp dir removed.
