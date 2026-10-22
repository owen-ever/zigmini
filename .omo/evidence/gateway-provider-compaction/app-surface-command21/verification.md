# Command 21 verification: app prompt surface

Verdict: **CONFIRMED**. No needs-fix item.

Checkout: `~/Developer/zigmini-gateway-compaction-784504a7`, branch `feat/gateway-provider-compaction`, baseline `4d0f1b50cb78a951882c0cce052ebb19e9e72adc`. Nothing was committed, merged or pushed. This is a scoped verification, not the final plan gate review.

## 1. Gateway request contract (source compared with producer claims)

| Check | Evidence | Result |
| --- | --- | --- |
| Hub `open_session` sets app | `src/hub.ts` `Hub.openSession` params: `kind: "interactive"` is followed by one added line `promptSurface: "app"`. The reopen after a gateway restart uses the same method. | Confirmed |
| WorkRouter `open_session` sets app | `src/work.ts` (open call near line 477): `promptSurface: "app"` added next to `kind: "worker"`. The reopen path calls the same call site. | Confirmed |
| Model, path and ownership controls unchanged | The diff adds no other source lines. `sessionPath`, `cwd`, `permissionPreset`, `retain_on_disconnect`, `auto_title`, the saved-model spread (`provider`, `modelId`) and `context` (`zgw_conv`, `zgw_role`, `zgw_work`) are byte-identical outside the one added key per file. | Confirmed |
| Other `open_session` senders | `grep open_session src`: other senders are `src/omo/generations.ts` (generic pass-through of caller params) and `src/update/handoff-system.ts` (system handoff session, outside the scope of Hub and WorkRouter). Not changed. | Out of scope, unchanged |
| Tests | `test/unit/hub.test.ts`: the initial-open `toEqual` and the restart-reattach `toMatchObject` each gain `promptSurface: "app"`. `test/unit/work.test.ts`: the open `toMatchObject` gains it, and the reconnect test gains an assertion that both `open_session` calls carry `["app","app"]`. No case added or removed, no assertion removed or weakened. | Confirmed |
| Producer unit result | Reused, not rerun: exit 0, 198 pass, 0 fail, 961 expect() calls (`gateway.md`). The diff is consistent with that claim (6 insertions, 3 deletions across the 4 gateway files). | Reused |

## 2. Paired docs

`git diff` of `docs/manual.md`, `docs/manual.ko.md`, `docs/operator.md`, `docs/operator.ko.md`: one paragraph added to each, 2 lines per file. `git diff --check` exit 0.

- The operator pair names the `open_session` field `promptSurface: "app"` for main and work. The manual pair uses plain "app mode" wording. EN and KO state the same claims in all four files.
- They say: the engine builds the prompt for an app screen, not a terminal. No new setting. No model preset change (operator pair).
- They do not promise valid JSON or any other requested format.
- They say compaction failure recovery is unchanged. The operator pair also names explicit retry, provider isolation and setting precedence.
- The claims match the code. No behavior beyond the one added key is described.

## 3. Absence of preset or candidate edits

`git status --short`: modified files are exactly the 4 docs, `src/hub.ts`, `src/work.ts`, `test/unit/hub.test.ts`, `test/unit/work.test.ts`. Untracked: this evidence folder, the plan file and `node_modules`. Nothing under `src/engine/`, no preset file, no candidate `.6` bytes, no followup or expected-JSON fixture, no live-verifier file and no CHANGELOG change appears in the diff.

## 4. Runtime check (run once)

Harness isolation read before running: `test/fixtures/inbox-server.ts` creates an owned temp root with `mkdtempSync(tmpdir()/zgw-inbox-server-*)`. It sets `HOME`, `ZGW_HOME` and `ZIGMINI_HOME` to that root for the spawned gateway. Its `stop()` sends SIGTERM, then SIGKILL to the owned gateway, stops the harness and removes the root. The test calls `cleanupInbox` in `finally`. The model is the synthetic fixture `compaction-runtime-model.ts`, not a paid provider. No production DB path is used.

Command (from the owned checkout, background with a 600-second bound, completion by notification, no polling):

`env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun run --silent heavy test -- env ZGW_OMO_BIN=/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6/node_modules/.bin/omo bun test test/runtime/compaction-gateway.test.ts`

Result: exit 0. 5 pass, 0 fail, 753 expect() calls, 1 file, 22.26 s. The five cases are manual compaction in modes normal, refusal, timeout, partial and empty, each through a gateway restart. No threshold was changed. Unrelated contract, UI and Android tests were not rerun.

## 5. Cleanup

- After the run, `ps` showed no process matching the inbox server, the compaction test or the fixture model. The harness removed its own temp root.
- One older directory, `/tmp/zgw-inbox-server-*`, dated 2026-10-21 23:47, remains. Its date is before this run, so my run did not create it, and no process uses it. I did not remove it (not an owned resource of this unit). The parent can remove it if wanted.
- The runtime log `/tmp/zgw-command21-verify-runtime.log` is the owned temp file of this unit. It was kept only as the record of the result above.
- No service was restarted. No credential, real provider, package install or production DB was used. No file other than this report was written.

## 6. Residual notes

- Typecheck and LSP were not run by this verification (the producer also did not). The parent owns typecheck.
- This verification does not prove the real provider behavior with app mode. The parent owns that budgeted check.
