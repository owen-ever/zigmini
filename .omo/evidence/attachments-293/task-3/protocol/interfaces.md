# T3 native protocol consumer freeze

Status: producer evidence, pending independent confirmation. Date: 2026-11-06.
Scope: only `host/document-reader/Protocol.swift`, its focused codec tests, fixtures and this evidence directory. No handler execution, filesystem selection, PDF parsing, authorization or sandbox implementation is claimed.

## Source and authority

- Producer source: `host/document-reader/Protocol.swift`.
- Approved design SHA256: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
- Frozen T1 source: `test/fixtures/attachments/contracts/contracts.ts`, SHA256 `d2bb435a026b0a1c9ff97bdea2a5da3bc292c6fb5b89660864a5981c8fb19d51`.
- T1 prose: `~/Developer/zigmini-gateway-wt/attachments293-wave0-441e6fd3/.omo/evidence/attachments-293/task-1/contracts/interfaces.md`.
- Exact hashes for the final implementation, fixtures, evidence and deliberately changed mutant sources are in `done-claim.json` and `mutation-plan.json`.
- Actual execution environment: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`. No model call was made by this unit.

## Concrete Swift seam

All declarations have module-internal visibility. Compile this source with the selected native entrypoint and its own operation module. The document executable must not link or invoke selector execution as a fallback.

```swift
enum HelperPrivilege { case selector, document }
enum HelperRequest {
    case selector(SelectorRequest)
    case document(DocumentRequest)
}
enum SelectorOperation: String, Codable {
    case list = "selector.list", snapshot = "selector.snapshot"
}
enum SelectorRoot: String, Codable { case home, computer, downloads }
struct SelectorRequest: Codable {
    let version: Int
    let requestId: String
    let operation: SelectorOperation
    let root: SelectorRoot
    let segments: [String]
    let showHidden: Bool?
    let query: String?
    let afterName: String?
    let expectedIdentity: NativeIdentity?
}
enum DocumentOperation: String, Codable {
    case inspect = "document.inspect", text = "document.text"
    case pages = "document.pages", ocr = "document.ocr"
}
struct DocumentRequest: Codable {
    let version: Int
    let requestId: String
    let operation: DocumentOperation
    let originalBase64: String
    let options: DocumentOptions
    func originalBytes() throws -> Data
}
struct DocumentOptions: Codable {
    let format: DocumentFormat
    let encoding: DocumentEncoding?
    let firstPage: Int?
    let pageLimit: Int?
    let lineLimit: Int?
}
enum DocumentFormat: String, Codable { case html, md, txt, pdf }
enum DocumentEncoding: String, Codable {
    case utf8 = "utf-8", utf16le = "utf-16le", utf16be = "utf-16be"
    case eucKR = "euc-kr", cp949
}
struct NativeIdentity: Codable, Equatable {
    let device: String
    let inode: String
    let size: Int
    let mtimeNs: String
    let ctimeNs: String
    let nlink: Int
    func validate() throws
    static func nanoseconds(seconds: Int64, nanoseconds: Int) throws -> String
}
```

The following handler signatures remain the T1 names. They are **required consumer implementation signatures**, not stub functions supplied by this unit:

```swift
HostSelector.handle(_ request: SelectorRequest,
                    emit: (HelperFrame) throws -> Void) throws
DocumentRead.handle(_ request: DocumentRequest,
                    emit: (HelperFrame) throws -> Void) throws
```

Use exactly one of these codec entrypoints:

```swift
HelperCodec.readRequest(from input: FileHandle,
                        privilege: HelperPrivilege) throws -> HelperRequest
HelperCodec.decodeRequest(_ data: Data,
                          privilege: HelperPrivilege) throws -> HelperRequest
HelperCodec.encodeRequest(_ request: HelperRequest) throws -> Data
HelperCodec.readFrames(from input: FileHandle, request: HelperRequest,
                       emit: (HelperFrame) throws -> Void) throws
HelperCodec.decodeFrame(_ data: Data) throws -> HelperFrame
HelperCodec.encodeFrame(_ frame: HelperFrame) throws -> Data

HelperFrameWriter.init(request: HelperRequest, output: FileHandle) throws
HelperFrameWriter.emit(_ frame: HelperFrame) throws
HelperFrameWriter.finish() throws

HelperFrameState.init(request: HelperRequest) throws
HelperFrameState.accept(_ frame: HelperFrame) throws  // mutating
HelperFrameState.finish() throws
```

`readRequest` consumes UTF-8 JSON through EOF. `readFrames` consumes LF-terminated NDJSON through EOF. `encodeFrame` includes the trailing LF; `encodeRequest` does not. Blank lines, partial final lines, invalid UTF-8, trailing garbage and unknown fields fail. Direct `JSONDecoder` on an individual DTO is not the validation entrypoint: use `HelperCodec`.

The entrypoint selects its own privilege before reading stdin. `.document` refuses all selector operations; `.selector` refuses all document operations. For a sandboxed document executable, establish the sandbox before untrusted input; this file does not establish one. After dispatch, call `finish()` and require the operation-specific success terminal plus normal helper process exit before committing success. An `error` frame is a valid protocol terminal but is never operation success; codec acceptance does not reinterpret it. An emitted terminal followed by garbage or another frame invalidates the whole exchange. Chunks are provisional until a verified success terminal and successful EOF/exit.

## Frame constructors

```swift
enum HelperFrame {
    case listed(SelectorListed)
    case chunk(SnapshotChunk)
    case snapshotComplete(SnapshotComplete)
    case documentComplete(DocumentComplete)
    case error(HelperFailure)
}
SelectorListed(requestId: String, entries: [NativeEntry], nextName: String?)
NativeEntry(name: String, kind: NativeEntryKind, identity: NativeIdentity?,
            selectable: Bool, reason: String?)
SnapshotChunk(requestId: String, index: Int, base64: String)
SnapshotComplete(requestId: String, before: NativeIdentity, after: NativeIdentity,
                 bytes: Int, sha256: String)
DocumentComplete(requestId: String, originalSha256: String,
                 representationSha256: String, coverage: DocumentCoverage,
                 content: [HelperContent])
DocumentCoverage(totalPages: Int, pages: [PageCoverage])
PageCoverage(page: Int, representation: PageRepresentation)
HelperImage(data: String, mimeType: ImageMIME)
HelperFailure(requestId: String, code: HelperFailureCode)
enum HelperContent { case text(String), image(HelperImage) }
enum NativeEntryKind { case directory, file, disabled }
enum ImageMIME: String { case jpeg = "image/jpeg", png = "image/png" }
enum PageRepresentation: String {
    case nativeText = "native-text", renderedImage = "rendered-image"
    case ocrText = "ocr-text", verifiedBlank = "verified-blank"
}
enum HelperFailureCode: String {
    case hostAccessDenied = "host_access_denied", fileChanged = "file_changed"
    case invalidPDF = "invalid_pdf", passwordRequired = "password_required"
    case encodingRequired = "encoding_required", unsupportedEncoding = "unsupported_encoding"
    case ocrFailed = "ocr_failed", processingLimit = "processing_limit"
}
```

Associated payloads are flat on the wire. No extra enum wrapper or new discriminator is emitted. Optional initializer arguments are explicit `nil` when absent. `HelperProtocolError` is a local thrown error, not a new `helperFrame.code` vocabulary. Invalid protocol input must terminate unsuccessfully; consumers must not fabricate a successful document/selector result.

## Runtime bounds and identity

- Decoded original: 1 through 10 MiB. Canonical Base64 only; no ignored whitespace or partial decoding.
- Request envelope: 13,981,016 Base64 bytes plus 65,536 envelope bytes.
- Individual NDJSON JSON line: at most 16 MiB. Whole stream including LF: at most 16 MiB. These transport limits cover the frozen maximum two 4 MiB images plus 48 KiB text and the 10 MiB original snapshot. Selector producers should use 64 KiB binary chunks, not one-byte frames that exhaust framing overhead.
- Directory list: at most 50 entries. Components: at most 256; no empty, dot, dotdot, slash or NUL component. Query: at most 200 Unicode scalars.
- Document options: page 1 through 300, pageLimit 1 through 2, lineLimit 1 through 2000. Document frame: at most 300 coverage records and 2000 content blocks, 48 KiB aggregate UTF-8 text and two images, each decoded at most 4 MiB. Text line count across blocks must respect the requested lineLimit (default 2000). A trailing LF terminates the last line, not a phantom extra line.
- `document.pages` coverage must lie inside `[firstPage, firstPage + pageLimit)`, with defaults 1 and 2. Repeated ordered content is preserved, not deduplicated.
- Device: canonical Int32 decimal string. Inode: canonical UInt64 decimal string. Timespec total nanos: canonical signed decimal from `-9223372036854775808000000000` through `9223372036854775807999999999`. No floating-point conversion or Int64 nanosecond multiplication.
- Snapshot chunks start at index 0 and increment by one. Completion requires a nonempty stream, exact byte count, expected/before/after identity equality and SHA256 of the actual accumulated chunk bytes.
- Document completion verifies original SHA256 against the request's actual decoded bytes. Representation digest syntax is verified; its derivation, page/image content and real parser coverage are T4 obligations.

## Remaining semantic seams

CONFIRMED: the frozen `document.text` request has no cursor/offset and `document.complete` has no nextCursor field (`test/fixtures/attachments/contracts/contracts.ts:139-141,147`, exact source hash above). C3 requires continued reads inside a giant line and a prepared text cap of 20 MiB. This unit enforces the requested 48 KiB/line output bounds and rejects unknown cursor fields rather than inventing a wire extension. T4/parent must settle how bounded preparation/paging consumes this seam, or coordinate a frozen-contract amendment. This observation does not claim T4 implementation failure; T4 has not been executed here.

The protocol does not prove authentication, descriptor/no-follow semantics, PDF page existence, image dimensions/magic, actual OCR, sandbox denial, cancellation/RSS/time supervision, representation digest correctness or provider/model reading. These remain the named selector/document/supervisor consumers' work.

## Interface matrix

Every row uses approved plan SHA256 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f` and implementation source SHA256 `15e0d41252ddc9c894c492ddd64f4b5cd9aaee645729173c917b48d3e761a950`. There is no implementation commit; all changes are uncommitted.

| Provider -> consumer | Exact data/API boundary | Compatibility and owner | Verification |
| --- | --- | --- | --- |
| T1 frozen schemas -> T3 codec | `helperRequest` / `helperFrame`, flat discriminators | Vocabulary preserved; T3 owns this source | All six request operations and terminal/chunk frames cross actual stdin/NDJSON and revalidate against T1 |
| T3 codec -> T3 selector | `.selector`, `SelectorRequest`, `HelperFrameWriter` | Consumer not implemented here; selector owns no-follow I/O and entrypoint | Wrong-privilege refusal, path-component, native-identity and snapshot digest/order tests |
| T3 codec -> T4 document | `.document`, `DocumentRequest`, `DocumentComplete` | Consumer not implemented here; document owns sandbox/parser/OCR | Wrong-privilege refusal, unknown path fields, bytes/page/line bounds, original digest and ordered-content tests |
| Frozen document wire -> T4 continued text reads | No cursor/offset/nextCursor field | Unresolved design/consumer seam; parent coordinates any amendment | Exact schema lines above; no invented field or claimed continuation proof |
| T3 codec -> entrypoint/supervisor | Valid success/error terminal, EOF, normal process exit | Consumer must distinguish typed error from success and own kill/reap | Duplicate/missing terminal, post-error frame, mismatched request, trailing garbage and real child exit tests |

## Primary API evidence

Retrieved on 2026-11-06 from Apple Foundation documentation:

- `https://developer.apple.com/documentation/foundation/filehandle/read(uptocount:).md`
- `https://developer.apple.com/documentation/foundation/filehandle/write(contentsof:).md`
- `https://developer.apple.com/documentation/foundation/jsondecoder.md`

The code uses throwing bounded `FileHandle.read(upToCount:)` and `write(contentsOf:)`, `JSONDecoder`/`JSONEncoder`, and Foundation JSON value comparison. Current compiler: Apple Swift 6.4, SDK 27.0. The owned driver alone builds with `-target arm64-apple-macosx27.0 -warnings-as-errors`; no project/global deployment minimum changed.
