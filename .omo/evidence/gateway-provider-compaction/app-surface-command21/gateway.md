# Command 21 gateway lane: app prompt surface

Checkout: `~/Developer/zigmini-gateway-compaction-784504a7`, branch `feat/gateway-provider-compaction`, baseline `4d0f1b50cb78a951882c0cce052ebb19e9e72adc`. Nothing was committed, merged or pushed.

## Changed files

| File | Change |
| --- | --- |
| `src/hub.ts` | `Hub.openSession` `open_session` params now include `promptSurface: "app"` (main, `kind: "interactive"`). |
| `src/work.ts` | `WorkRouter` `open_session` params now include `promptSurface: "app"` (work, `kind: "worker"`). |
| `test/unit/hub.test.ts` | Existing initial-open `toEqual` adds `promptSurface: "app"`. Existing restart-reattach `toMatchObject` adds `promptSurface: "app"`. |
| `test/unit/work.test.ts` | Existing open `toMatchObject` adds `promptSurface: "app"`. Existing reconnect test (two `open_session` calls) gets one added assertion: both calls carry `"app"`. |

No test case was added or removed. No assertion was removed or weakened. The existing path, model, ownership, kind, permission and context assertions are unchanged.
`git diff --stat`: 4 files, 6 insertions, 3 deletions.

## Command and result

`env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run --silent heavy test -- bun test test/unit/hub.test.ts test/unit/work.test.ts`, run from the owned checkout with a 180-second kill bound.

Result: exit 0, 198 pass, 0 fail, 961 expect() calls, 2 files.
(A first attempt used the shell `timeout` binary, which does not exist on this host. It ran nothing. The second attempt used a 180-second kill bound in the runner.)

## Request-boundary proof

The tests capture the real `command("open_session", params)` parameters sent by the actual Hub and WorkRouter.

- Hub initial open: the exact params object includes `promptSurface: "app"` next to `kind: "interactive"`.
- Hub reconnect after restart: the `open_session` params include `promptSurface: "app"` and the same `sessionPath`.
- WorkRouter open: the params include `promptSurface: "app"` with `kind: "worker"`, the read-only preset and the work context.
- WorkRouter reconnect: both `open_session` calls for the same session path carry `"app"` and the same path.

## Cleanup

Test resources were test-owned fakes and in-memory stores that the tests dispose. No service, credential, provider, browser or package install was used. No temporary files were created.

## Residual findings

- Typecheck and LSP were not run here (TypeScript 7 provides no tsserver); the parent runs typecheck.
- `test:all`, mutation, runtime and real-provider checks were not run, as instructed. The parent plans the mutation guard for the changed lines.
- No new test cases were needed.
