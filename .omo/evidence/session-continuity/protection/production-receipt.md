# Production protection receipt

At 2026-10-01 01:57 KST the coordinator deployed approved commit `54214ac`
through `COMPOSE_PROJECT_NAME=zigmini-gateway ./deploy.sh`.
Monitor `mon_0P6R5C10FGRTBTE0` exited 0. Deployment reran typecheck and all
101 unit tests, created container-local DB backup
`gateway-data/backups/predeploy-20261001-015742.sqlite`, recreated the gateway
and passed the official health gate.

Independent approval before deployment:
`final-gate/session-continuity-protection-gate-review.md`
(`st_01a0f336`, APPROVE).

Post-deployment:

```text
health.ok=true
health.omo=ready
health.busy=true
main.thread_id=/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl
main.session_started_at=2026-09-30T11:53:59.236Z
todo snapshot byte-for-byte unchanged
goal threadId unchanged: 01a0f25b-cbd7-7f75-b3ba-f236d81bf905
goal objective unchanged
goal status=active
```

Deployed source hashes match the approved files:

```text
50b49bc2a35156fe9b5a10f89871df7ea7b4ed56fb52d06b08667dccb001742f src/hub.ts
aec585aaa4074ef98d7bc4e64f40a05b664822720a01084219e571c0e4fb0239 src/config.ts
412dc13336f0380e2ea08c874915db3f7905b210b31ca6c6c44d6e6ad485da0e src/main.ts
```

The parent continued tool execution on that same goal/session after restart.
The final continuity verifier was successfully steered after restart; later
native acceptance results provide additional child-progress evidence.
No native bridge/runtime restart, pin/auth/model/permission change or unfinished
inbox deployment occurred. The commit was pushed to the dedicated
`fix/session-continuity-protection` branch.

This replaces the 00:53 giant-threshold configuration mitigation with code
that removes every unattended age/size/context-failure replacement and replay.
Manual explicit replacement is still available; final idle-only admission
and full native goal/todo/child compaction preservation are a separate ongoing
acceptance task. Do not report the whole continuity feature complete.
