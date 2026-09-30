# Temporary production rotation protection

Applied through `COMPOSE_PROJECT_NAME=zigmini-gateway ./deploy.sh` from this
isolated d411950-based worktree. Only `compose.yaml` differs from the baseline:
session age and transcript size limits are set to Number.MAX_SAFE_INTEGER.
This is an explicit temporary suppression of automatic age/size replacement,
not completion of the permanent work-aware retirement policy.

Deployment monitor `mon_3A97DQVTGZTZ1R9R` exited 0.
Configured typecheck and all 99 baseline unit tests passed.
Container-local backup: `gateway-data/backups/predeploy-20261001-005331.sqlite`.
The official script rebuilt/recreated the gateway and passed its health gate.
No OMO bridge restart, runtime patch, model/auth/permission change, native
session close, current-session compaction, or unfinished inbox deployment.

Post-deployment observations:

```text
health: ok=true, omo=ready, busy=true
ZGW_SESSION_MAX_AGE_MS=9007199254740991
ZGW_SESSION_MAX_BYTES=9007199254740991
main.thread_id=redacted/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl
main.session_started_at=2026-09-30T11:53:59.236Z
```

The same parent path/start time remain. The parent continued executing tools
after reconnect. Worker records st_01a0f2e5, st_01a0f303 and st_01a0f302 were
running; the first was successfully steered after restart. Their next concrete
results remain the stronger confirmation of ongoing execution, not status
labels alone.

Limit: legacy overflow rotate/replay is NOT disabled by these two settings.
The separate verified protection patch in `session-continuity-protection`
must remove that path before comprehensive continuity is claimed.

Do not redeploy another checkout without carrying these settings or replacing
them with the verified permanent safe policy: doing so would restore the old
6-hour/8-MiB defaults. Keep this worktree until that replacement is confirmed.
