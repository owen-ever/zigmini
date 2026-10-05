# Gateway OMO patches

## Current production build

- The gateway runs `~/.zigmini-gateway/omo/current` -> `5.1.10-zgw`. Production
  startup does not set `ZGW_OMO_BIN`; the bridge resolves `omo/current`.
  `ZGW_OMO_BIN` is for tests only.
- `buildPatched` in `host/omo-check/check.ts` builds `5.1.10-zgw`:
  1. Copy the untouched stock install `~/.zigmini-gateway/omo/5.1.10` to
     `5.1.10-zgw.partial`.
  2. Check every original hash in `omo-5.1.10-gateway-port.manifest.json`.
  3. From `node_modules`, run `git apply --check`, then apply the patches
     listed in the manifest.
  4. Check every patched hash, then rename the copy to `5.1.10-zgw`.
  A failed build leaves no directory. The stock install is never modified.
- `check.ts` does this automatically for any version that has
  `omo-<version>-gateway-port.manifest.json`, then tests and pins the `-zgw`
  build. A version without a manifest is tested and pinned as stock.
- Build by hand from the repository root:
  `bun -e 'import { buildPatched } from "./host/omo-check/check.ts"; console.log(buildPatched("5.1.10"))'`
- The 2026-10-04 build is byte-identical to the earlier staged copy
  `zigmini-gateway-artifacts/omo-5.1.10-gateway-port` (`diff -r` is empty).

The sections below record why each patch exists.

## OMO 5.0.1 shared-auth correction (history; not in production)

`senpi-2026.9.27-shared-auth.patch` targets `@code-yeongyu/senpi`
2026.9.27 inside the gateway's OMO 5.0.1 **task7 staged runtime**. It is an
offline dependency patch, not a bridge extension, account alias, private auth
copy, or change to the user's credentials.

## Cause and correction

`AuthStorage.create()` reuses the process's shared file read state. On a matching
revision its constructor returns before populating its separate `data = {}`
snapshot. Native account commands use that empty synchronous snapshot, while
model authentication uses the populated asynchronous read state. Thus model
requests can work while `/gpt-account` reports no accounts.

The patch makes synchronous storage access use the same read state as async
credential resolution. Synchronous writes invalidate its file revision.
Account enumeration first refreshes metadata through `list()`, so external CLI
changes are visible without resolving API-key commands or exposing credentials.
The normal account implementation still validates IDs and atomically changes
only the requested pin.

## Exact tested artifact

The runtime used by the live native process was:

```text
~/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/
  .omo/runtime/omo-5.0.1-task7
```

Its `node_modules/omo-ai/bin/lib/package-paths.js` deliberately selects
`dist/cli.js`, **not** `dist/bundle/cli.js`. Relative RPC workers also load the
unbundled graph. The stock `~/.zigmini-gateway/omo/current` link pointed at
5.0.1 but was not the active executable override. Do not patch that unused copy
and claim activation.

SHA-256 under `node_modules/@code-yeongyu/senpi`:

| File | Original | Patched |
| --- | --- | --- |
| `dist/core/auth-storage.js` | `4c27638123474a1331e35ac8d1c2a068c11db20b6258f0898516c584bd8dfbb7` | `33fd2b866540625979033a685ff7512e21fb52aa940a5a1780d78ce40da94824` |
| `dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `bc42d034cd9b8290cae07b331881e647257a893adfd4750bb3f833714c9bb468` |

The patch's forward check passes against the original; its reverse check
passes against the tested candidate. No live package was modified.

## Integration and later activation

1. Merge the verified feature commit into current `dev`, then run
   `ZGW_OMO_BIN=<candidate>/node_modules/.bin/omo bun run test:all` there.
   Promote verified `dev` to `main` under the repository's normal policy.
2. Stage a new package-only copy of the **active task7 runtime**, preserving its
   existing gateway patches. Never overwrite the loaded runtime directory.
   Check the original hashes above. From the staged
   `node_modules/@code-yeongyu/senpi` directory, check and apply this patch:

   ```sh
   git apply --check /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   git apply /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   ```

   Check the patched hashes. Keep the tested unbundled launcher selection.
   A stock bundled package requires the equivalent upstream TypeScript fix
   and a rebuilt bundle; this two-file patch alone does not fix that bundle.
3. Run the complete contract suite with `ZGW_OMO_BIN` pointing explicitly at
   the staged executable. The runtime acceptance gate now includes
   `provider-accounts.contract.test.ts`, so an uncorrected candidate cannot
   silently pass the old account-blind acceptance check.
4. Activation is a separate, currently unauthorized operation owned by main
   orchestration. Use its guarded native maintenance procedure only after
   real quiescence. Restore the same conversation/session paths, Goal/history,
   Astra/high selection and peer sessions. Do not use `stop.sh`, a blind kill,
   or restart voice services. Deploy gateway code only through `deploy.sh`
   from the main checkout if a gateway replacement is needed.
5. A session-only extension reload cannot replace a cached core AuthStorage
   module. A guarded native replacement is required. Afterwards verify
   `/gpt-account` metadata without pinning anything merely to test it.

No push, merge, release, deployment, pin change, or native activation was
performed for this fix.

## Selection scope

`/gpt-account pin <id>` changes the provider's pin in shared global
`~/.omo/agent/auth.json`. It is **not session-local**. Other gateway sessions
and CLI processes using that file see the preference on subsequent account
resolution. The existing pool prefers an available pinned account over
session affinity; a blocked pin can still fall back according to pool policy.
An in-flight request is not interrupted by this metadata change.

Before any real production switch, explain that global impact and confirm the
desired existing ID. The isolated tests use synthetic credentials only; they
do not switch the user's account, log in, log out, reorder credentials, or
create/delete real accounts.


## OMO 5.1.10 gateway port (in production since 2026-10-04)

The patches were first staged on a `cp -a` copy of the stock
`~/.zigmini-gateway/omo/5.1.10` install. This is OMO 5.1.10 / senpi
2026.10.1-3. Production now runs the `5.1.10-zgw` build described above.

- `omo-5.1.10-task7.patch` ports all 15 task7 senpi/dependency files
  plus launcher selection. RPC state projection moved into
  `rpc-session-state.js`; continuation fencing lives in the new
  `_continueAgentAfterCurrentRun` admission helper. pi dependencies are
  hoisted in this prefix, not nested below senpi.
- `omo-5.1.10-shared-auth.patch` uses a shared synchronous getter/setter,
  invalidates revisions on writes, refreshes account enumeration with
  `list()`, and preserves loaded/busy-read bookkeeping.
- `omo-5.1.10-question-permission.patch` restores task7's preset-based
  question-tool authorization. Stock 5.1.10 bypasses permission checks for
  `ask_user`, `request_user_input`, and `ask_user_question`. The existing
  read-only question contracts wait for that authorization before answering
  the question. The fix removes only those exemptions, leaving all other
  new internal-tool policy intact. It does not grant permissions or weaken tests.

All patches apply **from the new prefix's node_modules root**, with standard
context and no fuzzy or zero-context flags. Check all original hashes against
`omo-5.1.10-gateway-port.manifest.json` before applying, then all patched hashes.
Never apply these patches inside a reference or loaded runtime.

`buildPatched` performs exactly these checks; do not apply the patches by hand.

The launcher always selects `dist/cli.js`. Unbundled RPC worker URLs remain
relative to `session-worker-client.js` and resolve to `session-worker.js`,
which imports the same patched graph. Bundles and source maps are deliberately
unchanged; debugging maps therefore do not describe the port's added lines.
Generated task7 Python caches and its convenience worker shell wrapper are not
package changes and are not copied.

`test/contract/compat.json` on `main` records OMO 5.1.10 / senpi 2026.10.1-3.

Production switched to this build with an ordinary bridge restart after `dev`
passed `bun run test:all` with it. The separate account-cutover path was removed
on 2026-10-04.

SHA-256 for every changed file (paths below are relative to node_modules):

| File | Original | Patched |
| --- | --- | --- |
| `@code-yeongyu/senpi/dist/core/agent-session.d.ts` | `f65188fdc14c304ef0740e4432547b512949b631c8bb94941e87a3e31faaf575` | `a683e054b452eaa4ef846f60814d17132ba97150f3cb11f51e3961086e01787a` |
| `@code-yeongyu/senpi/dist/core/agent-session.js` | `f558b54146a98c63b831023abca0bfa0f29f85b2fa09641cd5b6871152aa1d1b` | `e7c1459867832ac199f93a7881c3ff7c0f51de9fc7eadec64dc6f94db0fc59db` |
| `@code-yeongyu/senpi/dist/core/auth-storage.js` | `fc7de500c5cc5a0e25811c599ae969e5984aacb51549082e9309b3c8cce562b3` | `7d62b779dc67a86e925317cd5ff2aec56a62d977559e652373b32cc49b282b71` |
| `@code-yeongyu/senpi/dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `30e8dd21ed90902cf97f6d266ecca46834d36a28630f38b19fe3338268535f0d` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/events.d.ts` | `8fb12fba44abc0066360248855951833eca3684b0d340579db3409afe8a2c767` | `33b3c3f0257ffa9c1fb2158e533b59a3fab21e4dbfd10779e94f4f25d3589b10` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/events.js` | `0cb3728dc72f402fe22c3a5d6bfd2b0d04c6f19e5b34a4bbba5bfd30036df76d` | `481473e54efa40db7026b8f7e746da3bd83fd576c86567cab2c9c182c2f4c6d2` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/index.js` | `57ae490fddda45e2f7c08da571099833df098147908e7249f0a93469c6f4ee4d` | `130f2abaad5549c11d05759ee8e0c47d781736d89f4077bacc4f50ae9b2d153b` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/internal-tools.js` | `55e3bf1812cb479ea837fec6cf64b7c259c286ac33a3f9157b5f1c0720786728` | `e896a42e849d4ae162ee701e80defbf57dbd5ee0e55166589bd81a0c4fbe532b` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/prompt.js` | `11831dcdd2db49018d84796ae48d43e3d449aa975941778f44eded8ab54f824f` | `002810a6356d107fa8fec9ee8b3e593f312188ef5cc31fa95af7cf95d5693da9` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/service.js` | `15a0771182bd9fd80c3e20b00c8fd9795814d2556b5fbcf0a462823bfa4afd28` | `24571076a4a54266eb0a5905baf54f8f143b243ebfa75b7c1b1a2e854d905acf` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/types.d.ts` | `24c8767ff56e8134c8578a78e5363b850c44a02e90ac36080787aa343f43d4b5` | `3f0c0876cf8a3fe64e92ddf30f9aabd761573ee8bfc16a25a17fed55ce10c3ba` |
| `@code-yeongyu/senpi/dist/core/extensions/types.d.ts` | `1d7142683ed9636c2add09e57d7511aa287d478331f5c4b65686186e09d444d7` | `de1e102a2c089de1301c7774d94745af09d0e706f0b1e3672317a5aec843a1ad` |
| `@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js` | `39bc9c952b48ebe2903848acd62e117cde5da1d5ecb85f661211c31093c5ec2d` | `8baa2cf4139841e9dab09b2aa259c4c871d9da37df2ccbdd0cbe853efe8cc522` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-input-validation.js` | `1f40000b46a453957d56e3143c0b0c7274084c726795f4abc980287c8007c20f` | `6f273100ff7088593fd247b2e392ced3ee5d8dc52915942128fe0861e7edf3ed` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-session-state.js` | `270dfd11183a92adc6118c3cce1ccb0a774d37588d4b2b285b6003a9a4a2c360` | `93698fbc411792eee407bf3c4f071a9d850443afff311a74dd0f11c5a7932054` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-types.d.ts` | `efbbf500e99762ec80f9997918b8503e8eab744b68c76a054e933e73ac74f450` | `1786bc153211ca5992e8112b6da530d340a227a8073e0ed57e5b65c8c5654958` |
| `@earendil-works/pi-agent-core/dist/agent.d.ts` | `af6ade5767e8e4ee03e02f61a411e49908116308e43c2f9c88dc6951d2e83dae` | `2455a29e9012a1dc2b4a961cd903c2e3926539fc8a3727a15e6ce9d88c27b080` |
| `@earendil-works/pi-agent-core/dist/agent.js` | `f121bd1f4ed2ceadffa4c3b6ff8a3dca91e38f8e9a671eb2eddc96f7fc2291cd` | `e95efadcc2a0db8fb84a80c6318423b81a7487138044f017958e6f0a889a5a79` |
| `@earendil-works/pi-ai/dist/types.d.ts` | `9aadf90d4d891205c300497683b2421dc5c49def76b462017ece06056e5ef0ef` | `601ad2f2fa99857198a4fb7f9eb88166c3e59cefef26dbebb1df962487ef0391` |
| `omo-ai/bin/lib/package-paths.js` | `da57bd6016ab85a0f65f53cde53ca3b2e8606e2efc515bcb592d637c24401e67` | `5b04c53e97e45832793963762f2af6dfedff00fe28e46a8a87061d64cfd3afb9` |

## OMO 5.1.19 gateway port (candidate for 0.7.0-beta.9)

Stock `~/.zigmini-gateway/omo/5.1.19` is OMO 5.1.19 / senpi 2026.10.10.
`buildPatched("5.1.19")` builds `5.1.19-zgw` from it with
`omo-5.1.19-gateway-port.manifest.json` (23 files, original and patched
SHA-256 for each). Production keeps `5.1.10-zgw` until the beta.9 switch.

Why the nightly check blocked 5.1.17: no 5.1.17 manifest existed, so the check
tested the stock install. Stock 5.1.17 and stock 5.1.19 both fail the same four
contract tests: the three `provider-accounts` shared-auth tests and the
`ask_user_question` replay to a new connection.

- `omo-5.1.19-shared-auth.patch`: same content as the 5.1.10 patch; it applies
  unchanged. Still required: stock 5.1.19 fails the three shared-auth tests.
- `omo-5.1.19-question-permission.patch`: same content as the 5.1.10 patch.
  Still required: stock `internal-tools.js` still exempts `ask_user`,
  `request_user_input` and `ask_user_question` from permission checks.
- `omo-5.1.19-task7.patch`: the 5.1.10 patch fails on nine files. The port
  starts from the 5.1.12 port (`feat/omo-5112-rollout-09740f57`, `912c484`),
  which also maps `clientInputId` into upstream `clientMessageIdentity`.
  On 5.1.19 that port fails six hunks; they were moved by hand:
  - `connection-handler.js`: `select` and `input` keep upstream
    `dialogCall(opts)` (`toolCallId`) and add `nativePermission` / `required`.
  - `permission-system/prompt.js`: the dialog options keep the upstream
    tool-call identity and add `nativePermission`; the feedback input is
    `required: false`; a feedback denial returns its `choice`.
  - `permission-system/service.js`: reply and cascade replies carry
    `correlationId` and `source`; `permission-system/index.js` imports
    `randomUUID`.
  - `rpc-session-state.js` / `rpc-types.d.ts`: `clientInputIdentity`,
    `atomicQueuedResume` and `queueEpoch` next to upstream
    `pendingModelSwitch`.
  Still required: senpi 2026.10.10 has no `resume_queued_input`, `queueEpoch`,
  `atomicQueuedResume`, `clientInputIdentity` or `nativePermission`
  correlation, and the gateway uses all of them (`src/hub.ts`, `src/work.ts`,
  `src/decisions.ts`, `host/omo-bridge/bridge.ts`). Upstream
  `clientMessageId` and permission `toolCallId` are different contracts.

The launcher still selects `dist/cli.js`, as for 5.1.10.

Two gateway changes ship with this port; both also pass with 5.1.10-zgw:

- `src/work.ts`: senpi 2026.10.6 (#2567) publishes `agent_settled` with
  `reason: "session_closed"` before it seals a session closed or parked
  mid-turn. The work router no longer reconciles on that event; it read the
  closing session and got `get_entries: unknown_session`.
- `test/contract/session-reload.contract.test.ts`: senpi 2026.10.5 (#1960)
  adds `memory` heap sizes to `list_sessions` rows. The test compares the rows
  without that field.

`test/contract/compat.json` stays at 5.1.10 until the beta.9 release commit:
local tests without `ZGW_OMO_BIN` use `omo/current` (5.1.10-zgw), and the
`versions` contract test compares it with `compat.json`.
