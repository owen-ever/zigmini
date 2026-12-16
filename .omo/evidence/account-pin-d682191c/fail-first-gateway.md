# Fail-first check: phone pin route (work d682191c)

- Date: 2026-12-16 KST.
- Method: a scratch script loaded `test/unit/accounts-api.guards.ts` (this branch) against a copy of `src/` from origin/dev 848aef12 (before the change), then against this branch's `src/`. The scratch script and the copy were removed after the run.
- Before the change (origin/dev 848aef12):
  - `routing: every route x caller class x install kind ...` FAIL: `npm POST /api/app/accounts/pin as phone-tailscale: {"error":"not_found"}`.
  - `writes: a phone pins and unpins with its device owner and exact fields; its other writes stay refused` FAIL (the phone pin answered 404, so the service saw no pin).
- After the change (this branch): `bun test test/unit/accounts-api.test.ts` 20 pass, 0 fail (clean env).
