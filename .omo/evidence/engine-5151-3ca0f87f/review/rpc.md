# RPC port audit: OMO 5.1.48-zgw.3 to 5.1.51

CONFIRMED: The 13 RPC manifest targets retain the gateway delta and the upstream 5.1.51 delta. None of these gateway additions is absorbed upstream. All 13 verdicts are PORTED. The built candidate is byte-identical to final stage s6 for these files. This is a source-comparison verdict, not a live-provider or runtime acceptance result. Evidence locations follow below.

## Sources and method

Paths below use these aliases. Each alias ends at the senpi `dist` directory:

- A = `~/Developer/zigmini-omo-check-3ca0f87f/port48/s0/@code-yeongyu/senpi/dist`
- B = `~/Developer/zigmini-omo-check-3ca0f87f/port48/s5/@code-yeongyu/senpi/dist`
- U = `~/Developer/zigmini-omo-check-3ca0f87f/port/s0/@code-yeongyu/senpi/dist`
- F = `~/Developer/zigmini-omo-check-3ca0f87f/port/s6/@code-yeongyu/senpi/dist`
- S = `~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.51/node_modules/@code-yeongyu/senpi/dist`
- C = `~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.51-zgw/node_modules/@code-yeongyu/senpi/dist`

`R/` means `modes/rpc/` under the named alias. Thus `F/R/connection-handler.js:1005` is a file:line citation, not a repository-relative source path.

CONFIRMED: For each row, I compared A to U, A to B, and U to F with `diff -u`. I also compared B to F. After removing diff headers and hunk coordinates, the ordered added/deleted source lines of A-to-B equal U-to-F for every row. The ordered added/deleted source lines of A-to-U equal B-to-F for every row. Thus the port neither dropped a gateway edit nor replaced an upstream edit in these targets. Seven files have upstream changes; the other six final files equal B byte-for-byte. `cmp -s` between F and C returned 0 for all 13 targets. The source locations that establish the edits are cited in each row.

CONFIRMED: The manifest includes `rpc-mutation-response-types.d.ts` in addition to the 12 explicitly named files, so it is included here. Source: `~/Developer/zigmini-gateway-wt/engine-5151-3ca0f87f/host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json`, final RPC file entries; its response declaration is `F/R/rpc-mutation-response-types.d.ts:58-68`.

Verdict vocabulary: PORTED means the gateway addition is still necessary and is preserved in the candidate. KEEP would mean an upstream implementation already supplies the required behavior without a gateway delta. DROP-NEEDED would mean a redundant or contradictory gateway delta must be removed. DEFECT means a required behavior or upstream change was lost.

## Per-file verdicts

| File | Upstream changed? | Gateway behavior absorbed upstream? | Port verdict | Evidence and judgment |
| --- | --- | --- | --- | --- |
| `connection-handler.js` | Yes | No | PORTED | CONFIRMED: Gateway finite-timeout guard, live session question capability, native permission metadata, input `required`, and atomic resume dispatch remain at `F/R/connection-handler.js:345`, `:380-398`, `:1005-1006`. Upstream record sinks, UI change callbacks, MCP binding, structured subscriptions, snapshot/history commands, answer-ledger settlement and cleanup remain at `F/R/connection-handler.js:204-225`, `:309-317`, `:637-638`, `:713-715`, `:783-786`, `:1126-1136`, `:1516-1517`, `:1728-1750`, `:1779-1797`. Upstream originals: `U/R/connection-handler.js:201-225`, `:306-317`, `:1107-1118`, `:1713-1734`. Neither delta contradicts the other. |
| `connection-question-bridge.js` | Yes | No | PORTED | CONFIRMED: Gateway skips timer creation for infinite required-question timeouts at `F/R/connection-question-bridge.js:83-88`; B has the same guard at `B/R/connection-question-bridge.js:79-84`. Upstream pending/settled observer records remain at `F/R/connection-question-bridge.js:46-50`, `:130`; originals are `U/R/connection-question-bridge.js:46-50`, `:128`. Answer validation, cancellation origin and resumed user-message delivery remain at `F/R/connection-question-bridge.js:107-126`. |
| `multi-session-host.js` | Yes | No | PORTED | CONFIRMED: Gateway flushes each parked connection before awaiting graceful socket finish at `F/R/multi-session-host.js:235-239`; `finish` uses `socket.end`, while fatal `close` still uses `socket.destroy`, at `:377-378`. Shutdown signals still call `markHostStopping` at `:592-598`. Upstream MCP presenter enablement, command interception, successor bootstrap and cleanup remain at `:65-66`, `:135-139`, `:259`, `:268-289`, `:399-401`; originals are `U/R/multi-session-host.js:65-66`, `:135-139`, `:259`, `:268-289`, `:398-400`. Graceful handoff finish does not replace fatal socket destruction. |
| `rpc-session-state.js` | Yes | No | PORTED | CONFIRMED: `clientInputIdentity`, `atomicQueuedResume`, and `queueEpoch` remain beside upstream lifecycle and pending UI state at `F/R/rpc-session-state.js:33-42`; B has the gateway fields at `B/R/rpc-session-state.js:37-39`. Upstream `answeredUiRequests` import/projection remains at `F/R/rpc-session-state.js:10`, `:33`, matching `U/R/rpc-session-state.js:10`, `:33`. |
| `rpc-session-command-types.d.ts` | Yes | No | PORTED | CONFIRMED: Gateway `clientInputId` and the `resume_queued_input` command with required epoch remain at `F/R/rpc-session-command-types.d.ts:19`, `:80-85`; B has them at the same locations. Upstream `get_snapshot` and backward history paging remain at `F/R/rpc-session-command-types.d.ts:191-197`, `:404-416`; originals are `U/R/rpc-session-command-types.d.ts:185-191`, `:398-410`. |
| `rpc-session-state-types.d.ts` | Yes | No | PORTED | CONFIRMED: Gateway identity/resume flags and epoch remain at `F/R/rpc-session-state-types.d.ts:77-79`. Upstream receipt import and optional receipt list remain at `:12`, `:65-66`, matching `U/R/rpc-session-state-types.d.ts:12`, `:65-66`. Neither field set replaces the other. |
| `rpc-question-types.d.ts` | Yes | No | PORTED | CONFIRMED: Gateway exact native permission tuple and input `required` remain at `F/R/rpc-question-types.d.ts:36`, `:56`; B has the same declarations. Upstream optional `answerId` remains at `F/R/rpc-question-types.d.ts:121`, from `U/R/rpc-question-types.d.ts:119`. Native permission correlation and UI answer replay identity are separate fields with separate consumers. |
| `session-router-open.js` | No | No | PORTED | CONFIRMED: F equals B. Gateway live capability lookup excludes released connections, checks attached sessions first, and falls back to registered live connections only when no connection is attached, at `F/R/session-router-open.js:7-22`. Binding receives the lookup at `:158`. Ownerless parked reopen opts into `releaseUnowned` at `:83-89`; retained-only detach uses the existing close claim at `:207-208`. Existing attach-order, relocation, held-session guard and rollback remain at `:98-99`, `:124-158`, `:230-247`. |
| `session-router-close.js` | No | No | PORTED | CONFIRMED: F equals B. Gateway host-stop marker and required-question interruption remain at `F/R/session-router-close.js:1-5`, `:98-100`, before binding disposal at `:105`. Close ownership, response reservation and finalizer ordering remain at `:49-85`, `:101-128`. The patch does not turn normal client close into a shutdown-preservation operation. |
| `session-command-router.js` | No | No | PORTED | CONFIRMED: F equals B. Gateway re-exports `markHostStopping` from the extracted close owner at `F/R/session-command-router.js:7`. Existing router delegation remains at `:8-43`; its host caller is `F/R/multi-session-host.js:32`, `:595`. |
| `client-input-handler.js` | No | No | PORTED | CONFIRMED: F equals B. Gateway normalizes the identity onto the command once before admission at `F/R/client-input-handler.js:11`. Response, async context, prompt and queued-input options then use that identity at `:24`, `:33`, `:42`, `:90-96`. The identity helper maps `clientInputId` to `clientMessageId` only when the latter is absent: `F/core/client-message-identity.js:8-14`. Existing admission and prompt preflight flow remains intact. |
| `rpc-input-validation.js` | No | No | PORTED | CONFIRMED: F equals B. Gateway validates prompt identity plus nonempty bounded resume input ID and epoch at `F/R/rpc-input-validation.js:77-90`; it preserves the existing tool-barrier and other command validation that follows at `:91-128`. Handler invokes payload validation before command dispatch at `F/R/connection-handler.js:1754-1761`. |
| `rpc-mutation-response-types.d.ts` | No | No | PORTED | CONFIRMED: F equals B. Gateway resume response still declares exactly `stale_epoch`, `not_queued`, `busy`, or `scheduled` at `F/R/rpc-mutation-response-types.d.ts:58-68`. Runtime immediate outcomes agree at `F/core/agent-session.js:6486-6494`. This file is part of the manifest, even though it was not in the initial explicit filename list. |

## Behavior and outside-file dependency audit

### Queued input identity and atomic resume

CONFIRMED: Upstream 5.1.51 has no occurrence of `clientInputId`, `queueEpoch`, `atomicQueuedResume`, `resume_queued_input`, `nativePermission`, or `sessionHasCapability` in the searched non-bundle senpi dist. The search excluded `**/bundle/**`. Direct stock owners also lack those additions: `U/R/rpc-session-state.js:30-40`, `U/R/rpc-session-command-types.d.ts:14-23`, `:77-85`, and `U/R/rpc-question-types.d.ts:33-59`. Upstream durable message admission is not an equivalent replacement for the gateway input/epoch contract.

CONFIRMED: The port keeps the two resume boundaries. Admission checks the supplied epoch, queued identity and busy state before scheduling at `F/core/agent-session.js:6486-6494`. Execution rechecks the epoch after awaiting idle and admission revalidation, then calls `agent.continueQueuedInput` with the requested identity and emits `queued_input_resume`, at `F/core/agent-session.js:9021-9061`. RPC dispatch passes both values unchanged at `F/R/connection-handler.js:1005-1006`. Thus the RPC addition still reaches the intended core operation rather than a generic prompt or queue drain.

CONFIRMED: Upstream changed session binding to pass record objects directly, and added the structured record lane. The port retains both: `S/R/session-binding.js:48-77`, `:90-98`; `F/R/connection-handler.js:204-225`, `:780-786`. The shared correlation subscriber forwards non-special events, including `queued_input_resume`, through `correlatedEvents.accept(event)` at `S/R/session-record-stream.js:57`. Queue updates preserve outer fields while mapping each identity at `S/R/session-record-stream.js:22-25`. C's `session-binding.js` and `session-record-stream.js` equal S byte-for-byte.

CONFIRMED: The new upstream snapshot calls the patched state builder, so it includes gateway flags and epoch as well as upstream answer receipts: `S/R/get-snapshot.js:4`, `:13`, `:31-38`; `F/R/rpc-session-state.js:33-42`. The attachment, held-session and activity changes add `get_snapshot`, not a replacement resume command: `S/R/session-attachment-gate.js:16`, `S/R/session-held.js:12`, `S/R/session-command-activity.js:5`.

### Native permissions and required questions

CONFIRMED: Native permission metadata comes from the actual permission request, not the generic UI frame ID: `C/core/extensions/builtin/permission-system/prompt.js:17-23`. RPC copies that tuple at `F/R/connection-handler.js:383-390`, and the declaration preserves the exact three fields at `F/R/rpc-question-types.d.ts:36`. Upstream's new `answerId` only controls answer receipt replay at `S/R/extension-ui-response.js:35-53`; it neither supplies nor overrides native permission correlation.

CONFIRMED: Upstream changed bash permission parsing to analyze command segments and restrict remembered wildcard targets, at `S/core/extensions/builtin/permission-system/parsers.js:77-118`, `:181`. That file is unchanged in C. The gateway metadata wrapper receives the resulting request without reverting the upstream parser: `C/core/extensions/builtin/permission-system/prompt.js:1-23`.

CONFIRMED: Required waiting questions remain unbounded in the ask-user layer at `C/core/extensions/builtin/ask-user/schema.js:102-105`, with no finite hard cap at `C/core/extensions/builtin/ask-user/pending.js:42-43`. Both native question and degraded dialog timers guard against Infinity at `F/R/connection-question-bridge.js:83-88` and `F/R/connection-handler.js:344-350`. Shutdown records and detaches waiting questions before disposal at `F/R/session-router-close.js:98-105` and `C/core/extensions/builtin/ask-user/resume.js:120-127`; resume still starts reconstructed questions through the existing resumed delivery path at `C/core/extensions/builtin/ask-user/resume.js:129-153`.

CONFIRMED: Upstream's new pending/settled notifications and answer ledger coexist with that lifetime policy. Question settlement still deletes the pending request and emits the upstream notification at `F/R/connection-question-bridge.js:43-50`, and generic dialogs do the same at `S/R/session-extension-ui-requests.js:21-34`. The ledger records accepted answers and distinguishes replay from a different answer at `S/R/ui-answer-ledger.js:5-22`; RPC supplies it at `F/R/connection-handler.js:1741-1748`. C's settlement, dialog-map and ledger files equal S byte-for-byte.

CONFIRMED: The resolved extension option conflict keeps upstream `ephemeral` and gateway `nativePermission`/`required` together at `C/core/extensions/types.d.ts:61-75`. Upstream MCP presentation inheritance also remains in the patched UI wrapper, and the wrapper still forwards dialog options unchanged: `C/core/extensions/runner.js:592-607`. The declaration's `ephemeral` is explicitly not an RPC wire field; it does not replace gateway question requirements.

### Live question capability and handoff reopen/close

CONFIRMED: The gateway capability callback remains bound to live host attachment/capability maps, not only the original opener: `F/R/session-router-open.js:7-22`, `:145-160`, and the handler fallback at `F/R/connection-handler.js:380-382`. Upstream's session-binding wrapper spreads `options.clientInfo`, preserving this callback while overriding only its connection-specific `hasCapability`: `S/R/session-binding.js:91-98`.

CONFIRMED: Ownerless retained reopen still releases exactly its implicit attachment using the existing detach claim; it does not drain real client attachments: `F/R/session-router-open.js:83-89`, `:207-208`; `F/R/session-router-close.js:24-37`. This preserves the gateway phantom-attachment correction.

CONFIRMED: Upstream added MCP presenter bootstrap and enforcement to handoff. They remain on the actual call chain at `F/R/multi-session-host.js:258-265`, `S/R/host-handover-wire.js:128-133`, and `S/R/host-successor.js:85-92`, `:105-113`, `:151`. The gateway socket-finish change is downstream of the parked-connection flush, at `F/R/multi-session-host.js:235-239`, and leaves those successor arguments intact. C's handover-wire and successor files equal S byte-for-byte.

CONFIRMED: Worker transport now JSON-normalizes output and uses the normalized answered request ID for grant checks, at `S/R/session-worker.js:78-80`, `:99-103`, and `S/R/session-worker-client.js:128-139`. Upstream grant authorization remains pending until the worker reports settlement at `S/R/security-presentations.js:109-115`. C's two worker files equal S byte-for-byte. These changes do not substitute native permission evidence or remove gateway input fields.

### Runtime compatibility and new lifecycle/event infrastructure

CONFIRMED: Runtime-compat cwd forwarding still passes the session context cwd to auxiliary summary requests at `F/core/extensions/builtin/compaction/speculative-summary.js:127`; the patch source is `~/Developer/zigmini-gateway-wt/engine-5151-3ca0f87f/host/omo-check/patches/omo-5.1.51-runtime-compat.patch:3-11`. Socket finish remains separate from cwd forwarding and from fatal close at `F/R/multi-session-host.js:235-239`, `:377-378`.

CONFIRMED: Upstream's new agent-end run binding, guarded turn-end lifecycle call and deadline-stop capture remain at `F/core/agent-session.js:619`, `:3147-3149`, `:3582-3600`. The port keeps `_emit(event, captureSource = event)` and passes captureSource to the structured lane at `F/core/agent-session.js:1720`, `:1772-1773`; the upstream original is `S/core/agent-session.js:1710`, `:1753-1754`. Gateway compaction terminal rewriting therefore does not delete the upstream raw-capture parameter.

CONFIRMED: The new record writer normalizes a record before delivery and treats UI observer records separately from ordinary attached-session records at `S/R/session-event-writer.js:331-362`. The handler retained upstream `writeRecord` handling rather than sending through the shared binding's prohibited raw-write path: `F/R/connection-handler.js:204-225`; `S/R/session-binding.js:69-74`. C's writer equals S byte-for-byte.

## Scope boundary and verification

CONFIRMED: A blanket assertion that the entire candidate preserves every upstream 5.1.51 behavior would be false. Outside this RPC file group, stock compaction adds `summarization-provider-failure` to deterministic fallback eligibility at `S/core/extensions/builtin/compaction/index.js:655-658`. The candidate instead retains the gateway failure/context-retention policy at `C/core/extensions/builtin/compaction/index.js:330-331`, `:391-392`. This is the explicitly supplied compaction policy conflict, not a lost RPC merge hunk. The RPC verdict does not approve that separate policy resolution.

CONFIRMED: Verification used static diffs, source/caller inspection, whole-stock non-bundle symbol search, and candidate byte comparisons. No engine, provider, account, production service, or production data store was opened or run. Runtime timing, transport execution and real-provider acceptance were not tested in this audit.

CONFIRMED: The report includes all 12 explicitly requested files plus the remaining RPC manifest response declaration. Each has a table row, an absorption decision, a verdict and file:line evidence. The only authored file is this report.

## DEFECTS

DEFECTS: none

CONFIRMED: No RPC port correction is required by the examined source changes. The separate compaction fallback policy exception above prevents extending this result into an all-engine upstream-preservation claim.
