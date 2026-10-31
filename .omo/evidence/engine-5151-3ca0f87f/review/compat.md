# OMO 5.1.51 install and gateway compatibility review

Date: 2026-10-31. Static review of the supplied local packages and staged port. No engine, provider, account, production store, or installed settings were opened or run. The only engine-related execution was the requested source-only `supportedSchema` probe.

## Evidence notation and verdict

Paths below use these aliases. A citation such as `N/core/session-manager.js:110` names a real file and its original line number, not a reformatted diff.

- `LAB` = `~/Developer/zigmini-omo-check-3ca0f87f`.
- `G` = `~/Developer/zigmini-gateway-wt/engine-5151-3ca0f87f`.
- `O` = `LAB/omo/5.1.48/node_modules/@code-yeongyu/senpi/dist`.
- `N` = `LAB/omo/5.1.51/node_modules/@code-yeongyu/senpi/dist`.
- `C` = `LAB/omo/5.1.51-zgw/node_modules/@code-yeongyu/senpi/dist`.
- `OP`, `NP`, `CP` = the corresponding `node_modules/omo-ai` package roots.
- `A`, `B` = `LAB/port48/s0`, `LAB/port48/s5`.
- `S`, `F` = `LAB/port/s0`, `LAB/port/s6`.
- Stage paths start at the package name, for example `F/@code-yeongyu/senpi/dist/core/auth-storage.js`.

CONFIRMED: The requested schema probe returns **5.1.51 = 10; 5.1.48 = 10**. The worker implementation after its signature comment is identical. The session JSONL reader, auth reader, credential-pool format, and settings/state reader are unchanged between the two stock versions. The gateway auth, account-refresh, and launcher deltas remain present in the final port. Evidence: section 1; section 2 tables; `C/core/auth-storage.js:335-357`; `C/core/credential-accounts.js:77-80`; `CP/bin/lib/package-paths.js:113-119`.

CONFIRMED: The answer to “does the result keep every upstream 5.1.51 change?” is **no under the literal criterion**. The gateway replaces upstream provider-failure compaction recovery with cancellation and context retention. This is the stated gateway policy, not evidence of a persisted-file incompatibility. It must be recorded as an explicit conflict rather than described as a lossless merge. Evidence: `N/core/extensions/builtin/compaction/index.js:648-674` versus `C/core/extensions/builtin/compaction/index.js:389-394`. See DEFECTS.

GUESS: Existing valid 5.1.48-zgw.3 installs will remain readable by this candidate on the reviewed storage surfaces. Static comparison strongly supports that conclusion, but this review did not run a session/auth/memory round trip or replay real installation data. It does not certify unrelated gateway behaviors or real-provider execution.

Method: For stage-resident scoped files, compared A to S, A to B, and S to F; also compared B to F. For unpatched storage files absent from the sparse stage trees, used the complete stock package roots and candidate. Used recursive stock dist comparison excluding `dist/bundle` and source maps, then inspected gateway-facing changes. Checked candidate dist differences against stock: changes were confined to manifest-owned files. A recursive comparison of NP and CP `plugin/extensions` returned no differences. Source maps are not runtime behavior evidence.

## 1. Thread gateway-store worker and supported schema

CONFIRMED: Ran this command from G, with exit status 0:

```sh
bun -e 'import { supportedSchema } from "./src/engine/thread-schema.ts"; for (const v of ["5.1.51","5.1.48"]) console.log(v, supportedSchema(process.env.HOME + "/Developer/zigmini-omo-check-3ca0f87f/omo/" + v));'
```

```text
5.1.51 10
5.1.48 10
```

CONFIRMED: This imports the gateway parser, not the worker or engine. `supportedSchema` reads the worker text, locates the schema-length guard, and counts the migration array without evaluating it. Evidence: `G/src/engine/thread-schema.ts:4`, `G/src/engine/thread-schema.ts:36-46`.

| File | Upstream changed? | Gateway behavior absorbed upstream? | Port verdict | Evidence |
| --- | --- | --- | --- | --- |
| `omo-ai/plugin/extensions/gateway-store-worker.mjs` | CONFIRMED: Yes, signature comment only; executable body unchanged | CONFIRMED: No; no gateway worker/schema patch to absorb | KEEP | `OP/plugin/extensions/gateway-store-worker.mjs:1-2`, `NP/plugin/extensions/gateway-store-worker.mjs:1-2`; `diff -u -I '^// omo:'` returned no output; NP/CP comparison identical |
| `src/engine/thread-schema.ts` (gateway helper) | CONFIRMED: Not an upstream file | CONFIRMED: No | KEEP | `G/src/engine/thread-schema.ts:36-46`; measured numbers above |

CONFIRMED: There is no schema increment from these packages and no migration-array change hidden by an unchanged count: the full executable worker body compares equal. A 5.1.48 schema-10 store therefore does not require a new migration merely because the engine moves to 5.1.51. Evidence: worker line 2 in both versions; schema parser at `G/src/engine/thread-schema.ts:36-46`. This finding does not involve opening any actual database.

## 2. Session JSONL, auth/credential store, agent memory, settings/state

The “absorbed” column means the complete gateway-specific behavior, not an upstream feature with a similar name. KEEP means retain upstream unchanged; PORTED means retain the gateway delta.

| File / format owner | Upstream changed? | Gateway behavior absorbed upstream? | Port verdict | Evidence |
| --- | --- | --- | --- | --- |
| `core/auth-storage.js` / `auth.json` | CONFIRMED: No, byte-identical stock files | CONFIRMED: No; separate instance snapshots remain upstream | PORTED | `C/core/auth-storage.js:335-357`, `C/core/auth-storage.js:428-433`; A-to-B and S-to-F deltas equal; B/F contents equal |
| `core/credential-accounts.js` | CONFIRMED: No, byte-identical stock files | CONFIRMED: No; upstream still lacks the refresh before metadata reads | PORTED | `C/core/credential-accounts.js:77-80`; A-to-B and S-to-F both add `await storage.list()`; B/F contents equal |
| `core/credential-pool/state-store.js` and credential-pool directory | CONFIRMED: No stock directory differences | CONFIRMED: No; not a gateway format patch | KEEP | `N/core/credential-pool/state-store.js:8-42`, `N/core/credential-pool/state-store.js:45-55` |
| Session file format: `core/session-manager.js` | CONFIRMED: No, byte-identical stock files | CONFIRMED: No; no session-format patch | KEEP | `N/core/session-manager.js:110`, `N/core/session-manager.js:150-224`, `N/core/session-manager.js:1093`, `N/core/session-manager.js:1228` |
| Session auxiliary storage: `core/session-sidecar-store.js`, `core/session-resident-store.js` | CONFIRMED: No, stock comparisons returned 0 | CONFIRMED: No; not gateway patch targets | KEEP | Files compare equal O/N; format entry point remains `N/core/session-manager.js:209-224` |
| Memory extension: `omo-ai/plugin/extensions/omo-memory-palace.js` | CONFIRMED: Yes; bundled model/category selection changes and minifier renaming | CONFIRMED: No; no gateway memory-format delta | KEEP | `NP/plugin/extensions/omo-memory-palace.js:2`, `NP/plugin/extensions/omo-memory-palace.js:11`; formatted diff retains repo/frontmatter operations and adds Fable launch/model-selection logic; NP/CP identical |
| Memory storage adapter: `omo-ai/plugin/extensions/omo-memory-memfs.js` | CONFIRMED: Signature comment only | CONFIRMED: No | KEEP | `OP/plugin/extensions/omo-memory-memfs.js:1-2`, `NP/plugin/extensions/omo-memory-memfs.js:1-2`; ignoring signature-comment lines yields no diff |
| Memory sync: `omo-ai/plugin/extensions/omo-memory-sync.js` | CONFIRMED: Signature plus auth-expiry action text only | CONFIRMED: No | KEEP | `NP/plugin/extensions/omo-memory-sync.js:2`; complete semicolon-split diff changes the action to signing in through the desktop app, not stored keys or sync encoding |
| Memory helpers: `omo-ai/plugin/extensions/omo-memory-commands.js`, `omo-memory-doctor.js`, `memory-run-supervisor.mjs` | CONFIRMED: Signature comments only | CONFIRMED: No | KEEP | Line 1 versus executable content from line 2 in each OP/NP file; signature-ignored comparisons returned no differences |
| Settings files: `core/settings-manager.js`, `core/settings-json.js`, `core/settings-shapes.js` | CONFIRMED: No runtime-source stock changes in these owners | CONFIRMED: No | KEEP | `N/core/settings-manager.js:23-27`, `N/core/settings-manager.js:222`, `N/core/settings-manager.js:334`, `N/core/settings-manager.js:394-398`; stock recursive inventory and direct manager comparison |
| `state.json`: `core/settings-state.js` | CONFIRMED: No, byte-identical stock files | CONFIRMED: No | KEEP | `N/core/settings-state.js:4-11`, `N/core/settings-state.js:27-49`, `N/core/settings-state.js:54-117` |

### Reading files written by 5.1.48-zgw.3

CONFIRMED: **Session JSONL remains version 3**, independently of thread-store schema 10. The parser still splits by newline and parses each JSON entry. Existing v1-to-v2 and v2-to-v3 migrations remain. No new header version or new mandatory entry wrapper is introduced. Evidence: `N/core/session-manager.js:110`, `N/core/session-manager.js:150-224`; O/N files compare equal.

CONFIRMED: Upstream lifecycle information does change inside existing custom records, without changing the JSONL container. New `lastStop`, named wait items, and child detail are optional. The wait reader continues to accept the old counts and optional background/human lists. Evidence: `N/core/lifecycle-record.js:35-68`; `N/core/lifecycle-children.js:65-100`. This distinction matters: “session file version unchanged” does not mean every lifecycle field is unchanged.

CONFIRMED: **Auth storage format is unchanged.** The gateway patch changes how in-memory `data` references the shared read state; it does not introduce a new JSON envelope. Account refresh now reloads metadata before `storage.get(provider)`. Existing repair/migration code remains upstream code, not a new 5.1.51 conversion. Evidence: `C/core/auth-storage.js:335-357`, `C/core/auth-storage.js:386-399`, `C/core/auth-storage.js:428-433`; `C/core/credential-accounts.js:77-80`; equal stock auth files.

CONFIRMED: Credential health remains in `credential-pool-state.json` next to `auth.json`, with `schemaVersion: 1`, `installationKey`, and nested provider/lane/slot state. Existing optional `modelBlocks` remains supported. Evidence: `C/core/credential-accounts.js:27-29`; `N/core/credential-pool/state-store.js:8-42`. The whole credential-pool directory compares equal between stock versions.

CONFIRMED: The inspected memory changes do not introduce a new memory storage version or a new repository/frontmatter path contract. The memfs adapter, command/doctor/supervisor implementation bodies are unchanged. Memory sync changes only the auth-expiry action text. Palace retains the `agents/.../repo` relationship, frontmatter parsing and `$MEMORY_DIR` projection construction; the visible substantive additions concern bundled model/category selection. Evidence: NP memory files in the table, especially `NP/plugin/extensions/omo-memory-palace.js:2,11` and `NP/plugin/extensions/omo-memory-sync.js:2`.

GUESS: These unchanged adapters and retained palace operations are sufficient for all existing valid memory repositories to reopen. This is a static compatibility judgment, not an executed memory-Git round trip. Minified palace code required formatted-diff inspection; no claim of testing every memory operation is made.

CONFIRMED: Settings still prefer `settings.jsonc` through the same selector and keep bookkeeping in `state.json` in the resolved agent directory. The six state keys are unchanged: `tipsHistory`, `changelogSeen`, `lastChangelogVersion`, `modelThinkingLevels`, `modelLastOnThinkingLevels`, `modelServiceTiers`. Existing migration preserves unrelated configuration and copies only missing state values before removing old bookkeeping keys. Evidence: `N/core/settings-manager.js:222`, `N/core/settings-manager.js:334,394-398`; `N/core/settings-state.js:4-11,54-117`. No installed settings file was read.

## 3. License SHA-256, installer expectations, package launcher

CONFIRMED: `shasum -a 256` returned:

| Input | SHA-256 |
| --- | --- |
| `OP/plugin/LICENSE` | `05d6a7100ed2338aabbed7ca680ddf3b3b97790f5dda138cd133279fc2ad52cd` |
| `NP/plugin/LICENSE` | `05d6a7100ed2338aabbed7ca680ddf3b3b97790f5dda138cd133279fc2ad52cd` |
| `G/src/engine/omo-ai-LICENSE.md` | `b61ac928f152d13517328263e6bee9175b928f9ab696a2d2ca2b6cfd961ddc32` |

| File | Upstream changed? | Gateway behavior absorbed upstream? | Port verdict | Evidence |
| --- | --- | --- | --- | --- |
| `omo-ai/plugin/LICENSE` | CONFIRMED: No; hashes equal | CONFIRMED: No; unpatched notice input | KEEP | `NP/plugin/LICENSE:1-22`; hashes above |
| `src/engine/install.ts` license expectation | CONFIRMED: Gateway file, not an upstream change | CONFIRMED: No | KEEP | `G/src/engine/install.ts:15-22`, `G/src/engine/install.ts:148-151` |
| `omo-ai/bin/lib/package-paths.js` | CONFIRMED: No stock upstream change | CONFIRMED: No; stock still prefers the bundle | PORTED | `CP/bin/lib/package-paths.js:113-119`; A/B and S/F both select `unbundledPath`; B/F contents equal |

CONFIRMED: `OMO_LICENSE_SHA256` is **not** supposed to equal the hash of `omo-ai/plugin/LICENSE`. `readEngineLicense` verifies the gateway's `src/engine/omo-ai-LICENSE.md` against `b61ac...dc32`. `writeModifiedNotice` separately reads the package's plugin LICENSE and appends that text. The current constants and file bytes still satisfy these expectations. Evidence: `G/src/engine/install.ts:15-22,148-151`; `NP/plugin/LICENSE:1-22`. Changing `OMO_LICENSE_SHA256` to `05d6...2cd` would be incorrect.

CONFIRMED: The plugin LICENSE grants MIT permissions for its specifically named portions; it is not the same text as the gateway's Sustainable Use License document. This review compares the installer inputs, not the legal scope of the whole distribution. Evidence: `NP/plugin/LICENSE:5-14`; `G/src/engine/install.ts:13-22,148-151`.

CONFIRMED: The launcher patch remains necessary to use the patched unbundled module graph. Upstream 5.1.51 did not absorb it. Its unbundled entrypoint now has additional presenter-FD forwarding, which is retained in the candidate; forcing `dist/cli.js` does not revert that file to 5.1.48. Evidence: `CP/bin/lib/package-paths.js:113-119`; `N/cli.js:23-41,72-75,145-148`; candidate recursive comparison contains no `cli.js` change.

## 4. Upstream senpi changes outside the 68 manifest files used by the gateway

CONFIRMED: Gateway source directly imports the engine auth helper and public SDK. It also consumes the host protocol through JSON commands/events. The bridge's persona memory editor uses the SDK's `createEditTool`, not `createAgentSession`. Evidence: `G/src/engine/rpc-socket.ts:13-24`; `G/src/engine/sdk.ts:5-8`; `G/host/omo-bridge/persona-control.ts:249-255`. The public auth helper itself is byte-identical O/N; its default observing handshake remains compatible (`N/modes/rpc/rpc-auth-client.js:17-23`).

The table lists changed/new runtime families outside the manifest that intersect those surfaces. Declaration counterparts belong to the same family where present. All judgments below concern the inspected source contracts, not provider execution.

| Upstream files outside manifest | Gateway-visible change / dependency | Port verdict and evidence |
| --- | --- | --- |
| `modes/rpc/get-entries-command.js` (new), `get-entries-page.js`, `rpc-read-response-types.d.ts`, `custom-capability.js` | CONFIRMED: History handler extracted; adds `before`, `tail`, `next_before`, `entries_tail`. Existing `since`, `entries`, `leafId`, forward paging remain. Gateway still requests full or `since` history. | KEEP. `N/modes/rpc/get-entries-command.js:7-59`; `N/modes/rpc/get-entries-page.js:24-42,80-111`; `N/modes/rpc/custom-capability.js:63-68`; `G/src/hub.ts:2697,2714`; `G/src/work.ts:511,521` |
| `modes/rpc/get-snapshot.js`, `snapshot-types.*` (new), `host-capabilities.js`, `host-observe-request.js`, `session-attachment-gate.js`, `session-held.js`, `session-command-activity.js` | CONFIRMED: Adds `get_snapshot`, marker/history cut, `snapshot_cursor`; adds observing state/history reads. Read/held/activity gates recognize the new command. Old unmarked reads retain their attachment semantics. | KEEP. `N/modes/rpc/get-snapshot.js:5-41`; `N/modes/rpc/host-observe-request.js:29-56`; `N/modes/rpc/host-capabilities.js:20-29,47-52`; `N/modes/rpc/session-attachment-gate.js:13-18`; `G/src/hub.ts:2697,2714` |
| `modes/rpc/extension-ui-response.js`, `ui-answer-ledger.js` (new) | CONFIRMED: Adds optional `answerId`, replay/already-answered receipts and `disposition`; existing short response form still uses `id` for correlation and request identity. Latest 64 receipts exposed in state. | KEEP. `N/modes/rpc/extension-ui-response.js:1-9,35-71`; `N/modes/rpc/ui-answer-ledger.js:1-32`; `G/src/hub.ts:2349,2396,2403` |
| `modes/rpc/session-extension-ui-requests.js`, `session-status-stream.js`, `session-status-subscriptions.js`, `rpc-host-command-types.d.ts` | CONFIRMED: Adds `dialogs` opt-in and `ui_request_pending` / `ui_request_settled` observations. These are subscription records, not replacements for gateway `extension_ui_request` questions. | KEEP. `N/modes/rpc/session-extension-ui-requests.js:8-49`; `N/modes/rpc/session-status-stream.js:174-185`; `N/modes/rpc/session-status-subscriptions.js:62-73`; writer dispatch at `N/modes/rpc/session-event-writer.js:348-361` |
| `modes/rpc/security-presentations.js`, `session-worker-client.js`, `session-worker.js`, `session-worker-protocol.d.ts` | CONFIRMED: Grant answers resolve the actual UI request ID; recipient restriction stays until worker settlement. Adds private MCP-form worker traffic. Worker output is JSON-normalized before transfer. | KEEP. `N/modes/rpc/security-presentations.js:109-116`; `N/modes/rpc/session-worker-client.js:115-145,188-272`; `N/modes/rpc/session-worker.js:76-104,272-276` |
| `modes/rpc/session-event-writer.js`, `session-event-fanout.js`, `media-placeholders.js`, `json-normal-value.js` (new) | CONFIRMED: Writer normalizes JSON once; replay snapshots retain serialized accepted values, not mutable producer objects; media redaction uses normalized records. Routing still tags `sessionId`. | KEEP. `N/modes/rpc/session-event-writer.js:331-361`; `N/modes/rpc/session-event-fanout.js:15-26,152-181,208-223`; `N/modes/rpc/media-placeholders.js:145-155`; gateway parsing remains `G/src/omo/client.ts:230-269` |
| `core/structured-session-lane.*`, `core/sdk.js`, `modes/json-event.*`, `modes/rpc/structured-session-records.*`, `session-structured-lanes.*`, `compact-*.js` (new), `session-binding.js`, `session-record-stream.js` | CONFIRMED: Adds internal captured/seeded block records and compact-content/spool infrastructure. Structured lane is explicit-true opt-in; legacy sockets/stdout/replay do not read it. SDK constructs the internal agent channel. | KEEP. `N/modes/rpc/structured-session-records.js:5-12,79-93`; `N/modes/rpc/session-structured-lanes.js:1-22`; `N/core/sdk.js:286-292,384-388`; `N/modes/rpc/session-binding.js:44-78`; `N/modes/json-event.js:18-94` |
| `core/lifecycle-children.*`, `lifecycle-ledger.*`, `lifecycle-record.js`, `lifecycle-session-binding.*`, `lifecycle-stop.*`, `lifecycle-wait-items.*`, `session-lifecycle.*`, `session-lifecycle-types.d.ts`, `session-activity.js`, `work-custody-record.*`, `work-obligations.*` | CONFIRMED: Adds optional named wait/child details and stop provenance to state/lifecycle/custom records. Old count-only records remain accepted. This is a content extension, not a JSONL version migration. | KEEP. `N/core/lifecycle-children.js:65-100`; `N/core/lifecycle-record.js:35-68`; `N/core/session-lifecycle.js:190-230,321-368`; `N/core/session-activity.js:18-45` |
| `core/provider-api-key-auth.*`, `provider-composer.*`; `core/extensions/builtin/vertex-model-garden/auth.*` and `websearch/websearch/providers/google.*` | CONFIRMED: Ambient cloud auth can receive deferred stored-provider env; stored credential env wins over ambient-resolved env. This changes resolution, not `auth.json` encoding. | KEEP. `N/core/provider-api-key-auth.js:122-142`; `N/core/provider-composer.js:289-317`; gateway shared snapshot fix stays at `C/core/auth-storage.js:352-357` |
| `core/extensions/builtin/anthropic-subscription/account-context.*`, `auth-lane-boundary.*` (new), `auth-attempt.*`, `guidance.*`, `stream-guidance.js` | CONFIRMED: Per-attempt account context follows SDK events/errors instead of borrowing session state. Not an auth-file migration. The patched errors file retains upstream context inheritance and gateway refusal classification. | KEEP outside files; PORTED overlap. `N/core/extensions/builtin/anthropic-subscription/account-context.js:7-32`; `C/core/extensions/builtin/anthropic-subscription/errors.js:1-3,64-87` |
| `core/extensions/builtin/permission-system/parsers.*`, `bash-command-segments.*` (new) | CONFIRMED: Compound bash commands produce per-command permission patterns; unparsed input needs a blanket match and still receives deny checks; wildcard-containing targets are not remembered. Gateway native-permission correlation remains separate. | KEEP. `N/core/extensions/builtin/permission-system/parsers.js:77-118,178-184`; merged dialog fields at `C/core/extensions/types.d.ts:60-71` |
| `core/extensions/builtin/mcp/` changed service, connection, invocation, OAuth, expose and modern transport files; new `modern/{client,consent-queue,diagnostics,elicitation,errors,form-schema,inputs,parameter-headers,request,subscriptions,tool-schema,tools}.*`, `tool-client.*`, `tool-contracts.*`, `request-origin.*`, `auth/oauth-issuer.*`; `core/mcp-form-types.*`, `mcp-mrtr-presentations.*`; `modes/rpc/mcp-{form-dialog,form-worker,presenter-authority,presenter-bootstrap,presenter-control}.*` | CONFIRMED: New private presenter/form path integrates with worker and session UI. Presenter traffic bypasses generic broadcast/replay; deployment enforcement is explicit opt-in. This does not absorb gateway required-question or permission-correlation behavior. | KEEP. `N/modes/rpc/session-event-writer.js:63-140`; `N/modes/rpc/session-binding.js:87-108`; `N/modes/rpc/session-worker-client.js:188-272`; gateway options remain `C/core/extensions/types.d.ts:63-71` |
| `cli.js`, `cli/args.*`, `cli/host-command-args.*`, `cli/host-command.js`, `main.js`; `modes/rpc/host-{ensure,ensure-start,ensure-types,handoff,handover-request,handover-wire,idle-handover,lifecycle-launch,runner,successor}.*` where changed | CONFIRMED: Presenter FD 4 and enforcement options travel through parse, re-exec, ensure/handoff and successor launch. Old caller can omit options; successor preserves an already-enforced host. Windows host start reuses an endpoint secret. | KEEP. `N/cli.js:23-41`; `N/cli/args.js:300-308`; `N/cli/host-command.js:60-69`; `N/main.js:1069-1105`; `N/modes/rpc/host-successor.js:84-113`; `N/modes/rpc/host-ensure-start.js:39-46` |

CONFIRMED: The table's outside-manifest sources are retained as upstream in the built candidate. Recursive N/C comparison, excluding bundle/source maps, reported only manifest-owned dist files. All NP/CP extension files compare equal. Thus these upstream additions were not discarded by copying a 5.1.48 tree wholesale. This is byte-preservation evidence, not proof that every combination of new features works with every gateway patch.

CONFIRMED: The gateway's current handshake advertises only `question` and `extension_events` in this source, not seeded block records, snapshot cursors, or MCP presenter enrollment. The new internal compact lane is not an unconditional replacement of its legacy `message_update` surface. Evidence: `G/src/omo/client.ts:187-197`; `N/modes/rpc/structured-session-records.js:5-12`; `N/modes/rpc/session-structured-lanes.js:1-4`.

CONFIRMED: A full-history response can still exceed the RPC byte budget, and the gateway still asks for an unpaged full read. This is **pre-existing**, not a new 5.1.51 incompatibility: the same refusal exists in `O/modes/rpc/connection-handler.js:1481-1484`, now moved to `N/modes/rpc/get-entries-command.js:39-45`. Gateway requests are at `G/src/hub.ts:2697,2714`. No unrelated fix was made.

### Overlap checks relevant to the outside-file dependencies

| Overlap file | Upstream changed? | Gateway behavior absorbed upstream? | Port verdict | Evidence |
| --- | --- | --- | --- | --- |
| `core/extensions/types.d.ts` / `ExtensionUIDialogOptions` | CONFIRMED: Yes, upstream `ephemeral` | CONFIRMED: No; ephemeral is not native permission identity or required-answer policy | PORTED | `C/core/extensions/types.d.ts:60-71` retains all three fields |
| `core/extensions/builtin/anthropic-subscription/errors.js` | CONFIRMED: Yes, account context inheritance | CONFIRMED: No; not gateway refusal detection | PORTED | `C/core/extensions/builtin/anthropic-subscription/errors.js:1-3,64-87` retains both imports and behavior |
| `core/agent-session.js` / `_emit` | CONFIRMED: Yes, capture source / structured lane | CONFIRMED: No; upstream does not replace gateway failure diagnostics | PORTED | `C/core/agent-session.js:1720-1730,1772-1773` retains `_emit(event, captureSource = event)`, rewrites public failure first, and passes original capture source to the structured lane |
| `core/extensions/builtin/compaction/index.js` core route | CONFIRMED: Yes, broader deterministic fallback for terminal provider failure | CONFIRMED: No; upstream recovery conflicts with failed-compaction context retention | DEFECT against “every upstream change”; gateway policy retained | `N/core/extensions/builtin/compaction/index.js:648-674` versus `C/core/extensions/builtin/compaction/index.js:389-394`; B/F files compare equal |

## DEFECTS

1. **CONFIRMED — strict upstream-preservation criterion fails in core-route compaction recovery.** Location: `C/core/extensions/builtin/compaction/index.js:389-394` (also F at the same package-relative path). Upstream `N/core/extensions/builtin/compaction/index.js:648-674` treats `summarization-provider-failure` as eligible for deterministic recovery even when the usual required-fallback predicate is false. The port always cancels this catch path and retains previous context. The final index file equals the 5.1.48 gateway-patched file, so this specific upstream change is absent.

   **Minimal correction:** retain the upstream catch/recovery branch behind an explicit non-gateway policy branch, and keep cancellation/context retention for the gateway policy branch. Do not silently restore deterministic recovery on gateway failures. If the requirement is that the same gateway failure must both retain all previous context and apply upstream's replacement compaction, no code-only merge can satisfy it: the acceptance criterion needs an explicit policy exception. The current candidate must not be described as preserving every upstream behavior without that exception.

CONFIRMED: No additional persisted-format, license-hash, or scoped auth/launcher port defect was found in the comparisons documented above. GUESS: Runtime compatibility beyond those static contracts remains unproven because this task deliberately did not run the engine or real account/provider workflows.

Report coverage: all requested file/format categories have table rows; all four requested sections and this DEFECTS section are present. Only this report is authored by this review.
