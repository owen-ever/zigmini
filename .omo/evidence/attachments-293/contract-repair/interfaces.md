# Wave1 계약 수정 인계

승인 계획 SHA256: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
기준 commit: `81416c5b95443ec17cdfd0f981e6b9312c04757b`.
구현 commit은 없습니다. 정확한 구현 식별자는 `file-hashes.json`의 전후 SHA256입니다.
실제 실행 경로는 `chatgpt-subscription / gpt-6-astra`입니다.
이 자료는 생산자 인계입니다. 독립 검증자의 승인을 대신하지 않습니다.

## 상태와 이벤트

CONFIRMED: `src/attachments/store.ts`와 `src/attachments/types.ts`를 수정하지 않았습니다.
상태 스키마가 실제 생산자의 null과 preparation revision 0을 표현하도록 수정했습니다.
`contracts.ts`의 동일 lifecycle variant로 `attachmentStatus`와 `attachmentUpdated.data`를 만듭니다.
구현 위치: `test/fixtures/attachments/contracts/contracts.ts:55-78,115`.
TS2769 수정 위치: `test/unit/attachment-contract.test.ts:16-18`; 전체 깊은 동등성 검사는 유지합니다.

| 상태 | sha256 | readMode | preparation |
| --- | --- | --- | --- |
| snapshotting | null | null | revision 0, pending |
| sealed | 정확한 원본 SHA | null | revision 0 이상, pending; 복구하면 양수일 수 있음 |
| preparing | 정확한 원본 SHA | null | revision 1 이상, pending |
| ready / bound / revoked | 정확한 원본 SHA | 실제 모드 | revision 1 이상, ready |
| error / discarded, 준비 이력 없음 | null 또는 봉인 SHA | null | revision 0; error/encoding_required, discarded는 pending도 가능 |
| error / discarded, 준비 시작 후 manifest 없음 | 봉인 SHA | null | revision 1 이상; error/encoding_required, discarded는 pending도 가능 |
| error / discarded, 유효한 이전 manifest 보존 | 봉인 SHA | 보존 manifest의 실제 모드 | revision 1 이상, ready |

error 상태의 error 필드는 필수입니다. discarded에서는 이전 오류가 남으면 포함됩니다.
상태/이벤트는 권한 영수증이 아닙니다. 마지막 행은 준비 표현의 이력을 보존하지만
Store의 ready/bound admission 조건을 통과하지 못합니다.
재준비는 manifest를 비우고 revision을 증가시킵니다. 오래된 완료는 CAS로 거절됩니다.
attachment.updated에는 원래처럼 SHA가 없으며, status의 나머지 생애 사실을 그대로 투영합니다.

`recovery.json`의 준비 실패 이벤트는 존재하지 않는 readMode를 null로 수정했습니다.
이 fixture를 복사한 T7/T8은 수정본을 소비해야 합니다. 과거 Wave0 fixture나 성공 증거를 덮어쓰지 마십시오.

## 고정 네이티브 reader 접점

selector 종류, 요청, 결과, privilege 분리, 모든 기존 entrypoint 이름을 유지합니다.
`DocumentOptions`와 `DocumentComplete`의 기존 initializer 인자는 유지하고 새 인자는 기본 nil입니다.

```swift
struct DocumentTextCursor: Codable, Equatable {
    let originalSha256: String
    let representationSha256: String
    let offset: Int
    func validate() throws
}
struct DocumentTextRange: Codable {
    let start: Int
    let end: Int
    let totalScalars: Int
    let totalBytes: Int
}
DocumentOptions.init(format: DocumentFormat, encoding: DocumentEncoding?,
                     firstPage: Int?, pageLimit: Int?, lineLimit: Int?,
                     cursor: DocumentTextCursor? = nil)
DocumentComplete.init(requestId: String, originalSha256: String,
                      representationSha256: String, coverage: DocumentCoverage,
                      content: [HelperContent], textRange: DocumentTextRange? = nil,
                      nextCursor: DocumentTextCursor? = nil)
struct PreparedTextPage: Codable {
    let page: Int
    let representation: PageRepresentation
    let text: String
}
PreparedDocumentText.init(pages: [PreparedTextPage]) throws
PreparedDocumentText.frame(for request: DocumentRequest) throws -> HelperFrame
```

`PreparedDocumentText` exposes immutable `bytes: Int`, `scalars: Int`, `sha256: String`.
parser 입력이 아니라 T4가 생성한 모든 페이지의 준비 텍스트를 받습니다.
구현 위치: `host/document-reader/Protocol.swift:239-313`.

1. T4는 모든 페이지를 1부터 오름차순으로 빠짐없이 전달합니다. 페이지마다 canonical text 하나를 전달합니다.
   각 페이지 안의 native/OCR 구분과 페이지 구분 문자열은 T4가 정하고, 전체 연결 결과를 정확한 표현으로 사용합니다.
   이 codec은 문자열·개행·BOM을 변경하지 않습니다. `native-text`, `ocr-text`, `verified-blank`만 받습니다.
   verified-blank는 빈 문자열만 허용합니다. 빈 native text를 임의로 blank로 바꾸지 않습니다.
2. 준비 텍스트의 UTF-8 합계는 20 MiB 이하입니다. representationSha256은 페이지 순서대로 연결한 정확한 UTF-8의 SHA256입니다.
   원본 digest는 요청의 실제 봉인 bytes에서 계산합니다. 원본은 1 byte 이상 10 MiB 이하입니다.
3. `.text`와 `.ocr`만 내부 cursor를 받습니다. offset은 UTF-16 단위나 grapheme이 아닌 Unicode scalar 위치입니다.
   cursor의 원본·표현 digest가 현재 입력과 일치하고, 위치가 0보다 크며 실제 끝보다 작아야 합니다.
   `.inspect`와 `.pages`에는 cursor를 허용하지 않습니다. 어떤 cursor도 경로·grant·세션을 지정하지 못합니다.
4. 반환 text는 UTF-8 48 KiB와 요청 lineLimit(기본/최대 2000)을 모두 지킵니다.
   큰 한 줄도 scalar 경계에서 진행합니다. 마지막 LF는 빈 추가 행이 아닙니다.
   `textRange`는 시작/끝 scalar 위치와 전체 scalar/byte 수입니다. 끝이 전체보다 작을 때만 nextCursor가 있습니다.
   빈 문서는 start=end=totalScalars=totalBytes=0으로 한 번 종료합니다.
5. coverage에는 이번 조각과 겹치는 실제 페이지와 표현만 포함합니다.
   길이가 0인 페이지는 해당 위치를 포함하는 조각에 귀속하며, 마지막 빈 페이지는 마지막 조각에 포함합니다.
   전체 totalPages는 매 응답에서 유지합니다. `.pages` 응답도 요청한 실제 범위의 모든 페이지를 포함해야 합니다.
6. `.text`/`.ocr` 성공 terminal에는 textRange가 필수입니다. 예전의 continuation 없는 text 성공 프레임은 거절합니다.
   `.inspect`/`.pages`의 기존 DocumentComplete 형태는 유지합니다. generic JSON fixture는 구조를 검사하며,
   요청과 응답의 연결·digest·정확한 위치·line/byte 의미는 실제 Swift codec이 검사합니다.
7. `HelperFrameWriter.emit`과 `finish`, `HelperCodec.readFrames`, 정상 EOF/exit 조건을 유지합니다.
   frame/stream 상한은 기존 16 MiB입니다. 이미지 최대 2장/각 4 MiB 상한을 유지합니다.
   실패 terminal, 뒤따르는 garbage, 누락된 terminal을 성공으로 바꾸지 않습니다.

최소 T4 소비 예:

```swift
let prepared = try PreparedDocumentText(pages: pagesFromTheRealParser)
try emit(prepared.frame(for: request))
```

위 `pagesFromTheRealParser`는 설명용 인자 이름입니다. parser 구현이나 성공 stub을 추가하지 않았습니다.
준비 텍스트 전체를 한 NDJSON 프레임으로 보내거나 stream 한도를 올리는 대안은 선택하지 않았습니다.
현재 소비자가 준비 표현을 재사용하거나 다시 계산할 수 있으며, 변경된 표현은 cursor digest 검사로 거절됩니다.
helper source/build/options를 포함하는 표현 cache key와 실제 PDF/OCR의 텍스트 생성은 T4 소유입니다.

외부 `zgw_attachment_read`의 opaque cursor 형식은 바꾸지 않았습니다. T6는 live grant/대화/표현에 결합한
서버 소유 cursor를 해석한 뒤 내부 위치를 전달해야 합니다. 내부 cursor를 bearer 권한처럼 노출하지 마십시오.
완료 전 여러 조각을 합칠 때 소비자는 전체 UTF-8 길이와 representation SHA256을 대조해야 합니다.
단일 조각 전체 응답에서는 codec이 이 digest도 검증합니다.

## 제공자/소비자 호환성 표

모든 행은 위 승인 계획 SHA와 `file-hashes.json`의 해당 source SHA를 참조합니다.
변경된 공유 파일은 이 인계 후 소비자가 임의 수정하지 않고 부모를 통해 조율합니다.

| 제공자 -> 소비자 | 파일/API/데이터 | 호환성·충돌·수정 소유자 | 검증 및 남은 의존성 |
| --- | --- | --- | --- |
| T2 Store -> T6 status/update | store.ts status; contracts.ts lifecycle; schemas.json | Store 변경 없음. 초기 상태 null/0을 소비자가 지원해야 함. 계약 수정 소유자는 contract-repair | store-green.log 4개 실제 SQLite 사례. 실제 HTTP/event delivery는 T6 |
| JSON fixture -> T7/T8 | schemas.json, recovery.json | 네 스키마 키와 오류 이벤트 readMode 변경. 부모가 baseline/hash 복사 조율 | focused-green.log 동등성·roundtrip. 실제 UI는 T7/T8 |
| T1 계약 -> T3 codec -> T4 reader | helperRequest/helperFrame; Protocol.swift 새 cursor/range/PreparedDocumentText | text/OCR 내부 wire amendment. selector와 inspect/pages initializer는 호환. T4는 새 API 소비 | 실제 Swift giant-line·digest·coverage·상한 시험. 실제 parser/OCR은 T4 |
| T3 codec -> selector lane | 기존 SelectorRequest/HelperFrameWriter/privilege | 동일 selector 계약, 수정 불필요 | 기존 descriptor identity/sequence codec 시험. 실제 openat는 T3 |
| 계약 -> 독립 engine lane | ownerDocument, attachmentAdmission, attachmentAccepted, documentContent/Reference/Rpc/History | 모든 기존 normalized ready shape 동일. wire.json/corpus.json 변경 없음 | compatibility.json의 키별 동일성. engine payload/semantic 증거는 독립 lane |
| T4 -> T6 public read | 내부 scalar cursor와 준비 text digest/coverage | 원본·표현 digest 검사만 제공. opaque cursor 권한은 T6 | native codec 결과만 증명. 실제 권한·HTTP 연결은 T6 |
| 293 -> 292/294 | 기존 export/admission/provenance 접점 | 292 참조 고정본 `2d2afe7982f4a0330c55122601ca2008baeae889` 유지. 새 auth/lifecycle 구현 없음 | 실제 결합 검증은 각 원래 lane; 이 수정으로 완료 주장하지 않음 |

## 검증 경계

CONFIRMED: `focused-green.log`는 계약 26개와 native 29개, `store-green.log`는 실제 Store 4개 사례입니다.
첫 명령에서 `.omo/...` 경로는 Bun 검색에서 제외됐으므로 Store 결과로 세지 않았습니다.
`./.omo/...`를 명시한 별도 명령에서 Store 4개를 실행했습니다. 이미 통과한 두 파일은 반복하지 않았습니다.
타입·변이·전후 hash와 정리의 최종 결과는 `done-claim.json`을 기준으로 읽으십시오.
CONFIRMED: 전체 타입 검사 1회에서 원래 TS2769는 사라졌지만,
`test/fixtures/attachments/engine/run.ts:4`의 TS4104가 남았습니다.
`readonly string[]`를 `Bun.spawn`의 mutable 배열 인자로 전달하는 별도 엔진 lane 오류입니다.
이 파일을 수정하거나 해당 오류를 억제하지 않았습니다. 전체 타입 gate 통과를 주장하지 않습니다(`typecheck.log`).
CONFIRMED: seed `1417773439`에서 실제 소스 변이 7개를 검출했고 생존·timeout·동등 제외는 0개입니다.
새 행동 사례 14개 중 감시 7개이며, 새 변이 runner 사례 2개까지 분모에 넣어도 43.75%입니다(`mutation.json`).
소유 임시 root 24개를 Trash로 이동했고 남은 소유 프로세스는 0개입니다(`cleanup.json`).

직접 코드 검토: 계약 fixture는 구조만, Swift codec은 bounded transport만, Store probe는 SQLite projection만 담당합니다.
추가 auth layer, parser mock, 경로 권한, any/type suppression, 성공 대기는 추가하지 않았습니다.
큰 Protocol.swift는 기존 shared-file freeze의 SIZE_OK 경계를 유지했습니다.
native 시험 파일은 29개 사례를 동일한 실제 compiler/driver 생애에서 실행하는 지정 단일 진입점입니다.
305 pure lines의 시험 파일을 별도 시험 진입점으로 나누는 추가 재구성은 이번 세 결함 수정에 넣지 않았습니다.

Primary API references retrieved 2026-11-06:
`https://developer.apple.com/documentation/swift/string/unicodescalars.md`
`https://developer.apple.com/documentation/cryptokit/sha256.md`
