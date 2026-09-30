# Maintenance fixture readiness correction

Published `v0.7.0-beta.1` at `8e09994` exposed a setup race in both CI runs:

- tag: https://github.com/owen-ever/zigmini-gateway/actions/runs/36789036327
- branch: https://github.com/owen-ever/zigmini-gateway/actions/runs/36789034650
- failure: `guard:409:{"error":"maintenance_admission_pending","held":false}`
  at `maintenance-guard.contract.test.ts:134`, the first acquire of the restart
  case. Tag run: 59 passed, 1 failed.

The fixture awaited the public transport-ready event, which precedes completion
of main/work owner reconciliation. The real gateway correctly kept admission
reserved and rejected premature maintenance.

`maintenance-gateway.ts` imports the actual entrypoint and observes the first
real `Hub.admitWorkRequest` return, after its `finally` has released admission.
Only then does the fixture expose its ready boundary. The original method,
entrypoint, HTTP fence and native wire peer still execute. No sleep, polling,
retry, production change or weakened assertion was added.

Verification: `bun run typecheck && bun test
test/contract/maintenance-guard.contract.test.ts && git diff --check`,
`mon_RFTND2ZV7N7C0AAC` / `bash_193`, exit 0:
**5 pass, 0 fail, 52 assertions**. All five cleanup audits reported
removed roots and zero errors. LSP adapter remains unavailable.

The published beta.1 tag is retained, including its failed CI history.
A correctly versioned beta.2 artifact is being prepared; it is not the old APK
under a new label. Correction commit `67ff164` passed the Linux branch CI:
https://github.com/owen-ever/zigmini-gateway/actions/runs/36789895763
(`mon_88W3D5NP1DF8E2QD` / `bash_195`, exit 0). The beta.2 release/tag CI and
artifact handoff remain pending.
