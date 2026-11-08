# T3 selector source handoff

상태: 생산자 검증 자료입니다. 독립 확인을 대신하지 않습니다.
승인 계획 SHA256: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
공유 프로토콜 SHA256: `b3147a71f3e8748f19a93ffeeb06f1e982cdd7686b1cf1a0ec3f272c0a0b18a5`.
구현 commit은 없습니다. 파일 해시는 `done-claim.json`을 사용합니다.

## 접점표

아래 각 행은 위 계획 해시, 위 프로토콜 해시와 다음 구현 해시를 참조합니다.

- TS: `243a91e7125b4e72b0e5402b0bf6a5b1477427f55f4fc51ddf4eacc833a134e3`
- Native: `38313362e253e367769ad9d975907899c69093aeeb16c4a4e1bef1c882710889`
- Entrypoint: `08341b93462002bc752ecdf0f2ddbaea7e40051c6e674cf52bf1ab60eb51285e`

| 제공자 -> 소비자 | 경로/API/데이터 | 호환성 및 수정 소유자 | 실제 검증 사례 |
| --- | --- | --- | --- |
| confirmed Protocol -> T3 native | `HostSelector.handle(SelectorRequest, emit)`, `HelperFrameWriter` | 기존 wire와 signature 유지. Protocol.swift 수정 없음 | 실제 12개 native 시험, strict codec, expected/before/after identity |
| T3 native -> TS | `selector.list`/`selector.snapshot`, NDJSON chunks/terminal/EOF/exit | TS가 root/segments만 명시 투영. private handle 필드 혼입 오류 수정 | `wire-failure-native-green.log`, `unit-green.log` |
| T6 authenticated human context -> T3 | `PickerScope`, `HostPicker.create/list/close`, `Options.current` | principal revision, draft, conv/recipient epoch, generation을 모두 비교. 인증 resolver는 T6 소유 | scope 9개 변경 거절, 실시간 principal 무효화, expiry, foreign token/cursor |
| T3 -> T6/T2 sealing orchestration | `resolveSelection(scope,pickerId,entryToken)` -> `SelectedSource`; `sealOriginal(runtimeHome,attachmentId,source,native,signal,beforePublish)` | T2가 발급한 UUID를 그대로 전달 가능. T2 Store/Hub는 변경하지 않음 | private modes, generated originals, exact bytes, PDF magic, atomic no-replace |
| T3 standalone selection -> same-process retry | `HostPicker.select` -> immutable `SelectionReceipt` | 프로세스 내 operation map. 최초 Promise/receipt를 재사용하며 바뀐 입력은 conflict | concurrent retry, changed source, operation conflict, cancellation |
| T3 selector entrypoint -> T4 document entrypoint | 각자 별도 실행 파일과 privilege | selector는 DocumentRead/PDFKit/Vision을 링크하지 않음. T4 source/prepare 증거 보존 | 테스트 훅 없는 build, 실제 document 4개 operation 거절, `otool -L` |
| T3 -> T10 packaging | `Protocol.swift + HostSelector.swift + main.swift` | 사전 빌드 binary만 런타임에 사용. 패키지 경로/manifest 설치는 T10 소유 | 실제 Darwin arm64 shipping build SHA와 실행 권한 |

## 호출과 소유권

CONFIRMED: `HostPicker`는 HTTP handler 또는 model tool을 등록하지 않습니다.
T6가 검증한 owner context만 전달해야 합니다. client agentId, cookie 자체,
picker token 또는 operation UUID만으로 scope를 만들면 안 됩니다.
`Options.current`는 현재 enrollment/principal, draft, conversation/recipient 생애와
gateway generation을 읽는 T6 adapter입니다. native 호출 뒤와 봉인 직전에 다시 호출합니다.
근거: `src/attachments/host-selector.ts:272-286,336-376`.

CONFIRMED: Home, Computer, Downloads는 내부 root enum입니다.
시작점은 접근 가능한 Downloads이며 typed 접근 거절 때만 Home을 확인합니다.
각 페이지는 현재 디렉터리만 대상으로 하고 최대 50개입니다. 검색은 Unicode scalar
200개 이하, 숨김 기본 off, 이름 순서는 UTF-8 bytewise입니다.
클라이언트에는 opaque token과 상대 표시 이름만 반환합니다.
근거: `src/attachments/host-selector.ts:289-343`,
`host/document-reader/HostSelector.swift:86-129`.

CONFIRMED: `resolveSelection` 반환값은 gateway-private입니다.
root, segments, device/inode/mtime/ctime은 model metadata나 owner status DTO가 아닙니다.
T6는 이 값으로 T2의 durable operation을 먼저 예약하고, 그 attachmentId를
`sealOriginal`에 전달한 뒤 성공한 정확한 bytes/SHA를 T2 CAS로 게시해야 합니다.
기존 durable receipt가 있으면 이 native/원본 경로를 다시 실행하지 않습니다.
프로세스 재시작 후 durable 재시도와 stale worker CAS의 통합은 T6/T9 소유입니다.
별도 T3 Store나 인증 시스템은 만들지 않았습니다.
근거: `src/attachments/host-selector.ts:212-254,267-270,344-374`.

CONFIRMED: 원본은 `<runtimeHome>/attachments/<UUID>/original`입니다.
새 directory와 `.partial`은 exclusive 생성하며 0700/0600을 적용합니다.
실제 chunk bytes를 제한하고 SHA를 계산합니다. PDF는 `%PDF-`만 여기서 확인합니다.
UTF-16/CP949 bytes는 그대로 봉인하고 text decoding/PDF parser는 T4에 넘깁니다.
fsync/close 뒤 directory descriptor 기반 `renameatx_np(RENAME_EXCL)`로
원본을 게시하며 directory도 fsync합니다. 기존 original은 덮어쓰지 않습니다.
실패/취소의 partial은 sealed가 아니며 재사용하지 않습니다. 명시 정리는 T9 소유입니다.
근거: `src/attachments/host-selector.ts:212-254`; actual syscall constant:
`/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk/usr/include/sys/stdio.h:37,53`.

CONFIRMED: native fixture build만 `HOST_SELECTOR_TESTING`을 정의합니다.
그 build의 Unix socket barrier는 syscall 전에 연결하고 정확한 변경 완료 신호까지
멈춥니다. shipping build에는 fixture root와 barrier 코드가 없습니다.
테스트는 실제 leaf/ancestor 교체, hardlink/FIFO, inode 교체, descriptor write,
size growth를 수행했습니다. 밖의 sentinel bytes는 전혀 출력되지 않았습니다.
근거: `host/document-reader/HostSelector.swift:32-197`,
`test/native/host-selector.test.ts:16-114`, `shipping-green.log`.

## 남은 범위

T6의 Host/Origin/cookie/enrollment gate, 202 응답과 Store 원장 연결,
T4의 sandboxed parser, T9의 durable restart/cleanup, T10 패키징,
T11 실제 웹/Android 채널, T12 전체 보안·통합 검사는 이번 T3 실행 범위가 아닙니다.
현재 바이너리 검증은 Darwin arm64 macOS 27.0입니다. 프로젝트 전체 최소 OS를 바꾸지 않았습니다.
T3의 DoneClaim은 독립 verifier가 해당 소스 해시를 확인할 때까지 미확인 주장입니다.
