# Large-frame transport regression verification

Date: 2026-09-30

## Result

The gateway bridge now distinguishes one accepted protocol frame from messages
queued behind it.

- A valid full-history native response no longer invokes `fail()`, ends the
  requester Unix socket, changes requester epoch, or clears retained private UI.
- A single accepted client WebSocket frame no longer counts as queued Unix
  backlog.
- Frames waiting behind either active frame remain bounded and fail explicitly.
- Private UI retention remains independently bounded and duplicate UI responses
  remain suppressed.
- `src/omo/client.ts` did not require a change.

## RED

Command:

```text
bun test --test-name-pattern 'large native history preserves requester epoch' test/contract/bridge-continuity.contract.test.ts
```

Unchanged bridge result:

```text
TRANSPORT_LARGE_HISTORY_RED {"reason":"gateway_upstream_frame_overflow","bridge":"omo bridge: requester d5e73b25-9dc7-4f6a-b62e-dc1a8555b768 lost: gateway_upstream_frame_overflow"}
0 pass
1 fail
RED_EXIT_CODE=1
```

Owned fixture cleanup:

```text
home=zgw-contract-transport-YQ2kBi
bridge_pid=95528
bridge_exit=0
removed=true
```

## GREEN large-frame evidence

The regression fixture used a real bridge -> `OmoClient` command path. Its
response contained 5,700 valid message entries and was written to the bridge in
64 KiB fixture chunks, with actual Unix partial-write/drain behavior.

Final full transport run:

```json
{
  "wireBytes": 12606321,
  "unixWriteCalls": 1539,
  "entries": 5700,
  "epoch": "b50ea0c0-5e3a-494c-8de3-925ede7e070a",
  "privateUiId": "large-history-private-ui",
  "nativeReplies": 1
}
```

The same requester then completed a separate barrier response, replied twice to
the retained private UI, and the deterministic Unix peer observed exactly one
`extension_ui_response`. A later `zgw_transport_info` returned the same epoch.
This count is a wire-level response command, not an actual native permission
receipt. The separate actual-native replay contract below proves that receipt.

One accepted client command also crossed the real WebSocket -> bridge -> Unix
fixture path:

```json
{
  "payloadBytes": 9437184,
  "epoch": "4597cb09-a789-47dd-8cbf-6528bab1639d",
  "subsequentCommandCompleted": true
}
```

## Remaining explicit limits

| Resource | Limit and behavior |
| --- | --- |
| Trusted native protocol frame | No bridge byte threshold. One newline-delimited frame is accumulated as chunks and joined once at the delimiter. Native upstream is trusted; available process memory is the remaining physical bound. |
| Accepted client WebSocket frame | Bun's existing inbound `maxPayloadLength` remains unchanged at its 16 MiB default. The bridge does not add a narrower per-frame queue check. |
| Client -> native later-frame backlog | 8 MiB. The active accepted frame is excluded; later frames exceeding the bound fail with `gateway_upstream_backpressure`. |
| Native -> frontend later-frame backlog | 8 MiB. Bun may retain one accepted frame and report `-1` until `drain`; later bridge frames exceeding the application backlog bound fail with `gateway_frontend_backpressure`. A Bun `0` send status remains an explicit dropped-frame failure. |
| Retained private UI | 1,024 frames and 8 MiB, unchanged. Overflow remains `gateway_pending_ui_overflow`. |
| Retained requester transports | 32, unchanged. |

Direct Bun 1.4.2 runtime measurement confirmed that a 12 MiB message with
`backpressureLimit: 8 MiB` and `closeOnBackpressureLimit: false` returns `-1`,
emits `drain`, and arrives as all 12,582,912 bytes. The bridge therefore keeps
the 8 MiB backlog boundary instead of replacing it with a larger history-size
guess.

Actual queued overload was separately forced by pausing the fixture's Unix
reader. Nine later 1 MiB frames produced:

```text
gateway_upstream_backpressure
BACKLOG_EXIT_CODE=0
```

No existing overflow or native-loss test was removed, skipped, or weakened.

## Verification commands

### Changed-file diagnostics

```text
bun run typecheck
exit 0

git diff --check
exit 0
```

The editor LSP adapter could not find `typescript-language-server` on its own
PATH even though the repository-local dependency exists. The repository's
actual TypeScript compiler completed cleanly; no global or project dependency
was changed to work around the adapter.

Changed-file placeholder/skip audit:

```text
rg 'TODO|FIXME|test\.(skip|only)|describe\.(skip|only)' <changed TypeScript files>
exit 1
```

Exit 1 means no matches.

### Full affected transport contract

Environment:

```text
ZGW_OMO_BIN=/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo
```

Command:

```text
bun test test/contract/bridge-continuity.contract.test.ts
```

Result:

```text
11 pass
0 fail
72 expect() calls
19.01s
TRANSPORT_CONTRACT_EXIT_CODE=0
```

This included both actual-native paths:

- pending native permission retained its exact private requester ID across
  frontend replacement, with two client responses and one native receipt;
- actual native host loss left permission/work unknown, delivered zero stale
  native responses, and preserved exactly one original prompt write.

### Typecheck and unit suite

```text
bun run typecheck
exit 0

bun test test/unit
313 pass
0 fail
1691 expect() calls
1.178s
exit 0
```

## Source hashes

Read-only installed/candidate sources:

```text
16bd3efe288f48e163f13b8692029287b23275067af4b20a111414c3f35e95cc  installed connection-handler.js
8e1395c5364e7750d2013a22da4a17fc7a494d01848625657b586dcf5f1e7c9f  installed session-manager.js
c3e26b5154fe283cf7d7e6d6e03a1ff7112467f3ef0094f89ea7a371523277fb  Task 7 candidate omo launcher
```

Final scoped files:

```text
a1c7caf66ba198f43c00d3d437a5a02bd6d392cffa8e66c2ec863930b6ca340c  host/omo-bridge/bridge.ts
aa3a8f294255154ecb7c0c1629500225b0dd988cb9d4a8502ff05bf1ce77c6f1  src/omo/client.ts (unchanged)
d3e03a10aa4db91dbd30bd3b8d27b42c44dfa4bfc51b82aee33d2da0a36631f5  test/contract/bridge-continuity.contract.test.ts
26a63db139ea5c0fed2500d2ea5f08bb9162da07d450f0cc37b7051de4e7f6c6  test/fixtures/bridge-native.ts
```

## Cleanup audit

Final audit:

```text
OWNED_TEMP_PREFIXES []
SCOPED_PROCESSES
<empty>
```

Every final fixture emitted `TRANSPORT_CLEANUP` with bridge exit `0` and
`removed:true`. Intermediate abnormal-run native PIDs `95694`, `95703`, and
`95847` were killed by exact fixture ownership and their roots removed. Evidence
archives under this directory were preserved.

No deployment, version change, commit, vendor edit, live-parent query/mutation,
Hub/WorkRouter/Android change, authentication/model/pin change, or broad native
E2E was performed.
