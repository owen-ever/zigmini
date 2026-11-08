# T4 독립 텍스트 구현과 네이티브 차단 인계

CONFIRMED: 승인 계획 SHA256은 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`입니다.
구현 commit은 없습니다. 변경별 SHA256은 `done-claim.json`에 있습니다.
실제 환경은 `chatgpt-subscription / gpt-6.1-sol`입니다. 계정 선택은 추정하지 않았습니다.
이 기록은 생산자 증거이며 독립 승인이나 전체 T4 완료가 아닙니다.

## 차단

CONFIRMED: 현재 `host/document-reader/Protocol.swift` SHA256은
`a91b50b0ceb077fc6e18aa00b9744da9c02dfbe69b58e1d4431d2aa02d52d8b3`입니다.
`wave1/verification/protocol.json:4-7,53-60`은 이 정확한 소스에 `needs-fix`를 기록합니다.
COMMAND11은 동일 해시의 독립 `confirmed`를 소비 조건으로 요구합니다.
이 lane은 공유 파일을 수정할 수 없습니다.

실제 반례는 `wave1/verification/protocol/command11-probe.ts:190-199`입니다.
첫 조각이 UTF-8 49152 bytes, scalar 12288개를 이미 출력합니다.
응답은 `totalBytes=49152`, `totalScalars=12289`, `nextCursor.offset=12288`을 주장합니다.
남은 scalar를 표현할 byte가 없는데 실제 codec exit가 0입니다.
거절을 기대한 독립 probe는 실패했습니다(`command11-probe.log:81-83`).
부모의 contract-repair lane이 이 불가능한 부분 응답을 거절하도록 고친 뒤,
검증자가 수정된 정확한 해시에 `confirmed`를 발급해야 합니다.
과거 `task-3/protocol/done-claim.json`의 다른 해시는 대체 승인 근거가 아닙니다.

CONFIRMED: frozen T1 native 독립 판정은 feasibility만 승인했습니다.
읽은 근거는 Wave0의 `task-1/verification/native-attempt-1/verdict.json:8-15,56-69`,
실행 트리의 `preparation/native-independent-command5.json`,
`preparation/task1-finalization.json`입니다.
이 자료는 per-job private-output 격리나 제품 패키지 승인이 아닙니다.
재시작된 native 소스를 수용 코드로 사용하지 않았습니다.
원래 제거된 container 또는 대체 protected container를 만들지 않았습니다.
framework bootstrap, sandbox sweep, codesign, native parser 실행은 시작하지 않았습니다.

## 독립 구현

`prepareText(bytes, options)`는 경로가 아닌 이미 봉인된 bytes를 받습니다.
옵션은 format, 명시 encoding, 신뢰한 build manifest의 source/build SHA뿐입니다.
원본 10 MiB를 먼저 검사하고 복사하며, 실제 원본 SHA를 계산합니다.
UTF-8/UTF-16LE/BE BOM, strict UTF-8 기본값과 명시 UTF-16 선택을 처리합니다.
BOM 충돌, 잘못된 선택 인코딩, decoded NUL과 빈 원본은 typed error입니다.
LF 정규화와 BOM 제거는 파생 뷰만 바꿉니다.
HTML metadata의 whitelisted charset은 비실행 tokenizer로 읽습니다.
CP949/EUC-KR는 실제 Foundation decoder가 없으므로
`native_reader_unavailable`로 거절합니다. ICU 대체 성공이나 준비 완료는 없습니다.
Store 권한, job revision CAS 또는 grant 성공을 모사하지 않습니다.

HTML은 Bun HTMLRewriter로 script/style/template subtree를 제거합니다.
escaped source와 inert text는 별도 데이터입니다.
완성된 `&name;`, decimal/hex numeric reference만 Bun의 기존 entity table로 디코딩합니다.
비종결 reference는 소스 문자 그대로 보존하며 browser rendered-text 동등성을 주장하지 않습니다.
HTML 자체나 주변 텍스트를 Markdown renderer에 넘기지 않습니다.
변환에는 browser, DOM 실행, URL loader 또는 네트워크 코드가 없습니다.
escaped source와 text의 UTF-8 합계가 20 MiB를 넘으면 오류입니다.

representation SHA는 정확한 파생 text의 UTF-8 SHA입니다.
escaped source SHA는 별도로 기록합니다.
options SHA의 직렬화는 `prepare.ts:155-156`에서 고정합니다.
representation key는 원본 SHA, helper source SHA, helper build SHA, options SHA의
순서 있는 JSON 배열 SHA입니다.
명시 재준비 또는 helper build가 바뀌면 key가 달라집니다.
권한과 무관한 내부 key이며, 호출자가 build manifest 진위를 책임집니다.

`readPreparedText`는 UTF-8 48 KiB/최대 2000행으로 제한합니다.
Unicode scalar 위치로 긴 한 줄 안에서도 진행합니다.
마지막 LF를 추가 빈 행으로 세지 않습니다.
cursor는 원본 SHA, 표현 SHA, representation key에 묶이며 경로나 권한을 담지 않습니다.
문서 전체 scalar/byte 수, 현재 start/end와 필요할 때만 nextCursor를 반환합니다.
T6는 별도 live grant/activation 검증과 외부 opaque cursor를 제공해야 합니다.

## 접점표

각 행은 위 승인 계획 해시와 `done-claim.json`의 구현 소스 SHA를 참조합니다.

| 제공자 -> 소비자 | 경로/API/데이터 | 호환성 및 수정 소유자 | 검증 사례 및 남은 의존성 |
| --- | --- | --- | --- |
| T2 caller -> T4 text -> T6 | 봉인 bytes; prepareText; original/representation/options/key SHA | src/attachments/types.ts는 read-only로 재사용. 권한과 CAS는 caller 소유 | unit 18개 통과. 실제 Store/HTTP 결합은 후속 lane |
| T4 text -> T6 read | readPreparedText, 내부 scalar cursor, byte/line 범위 | 공개 bearer나 authority가 아님. T6가 외부 opaque cursor에 결합 | giant-line 재결합, stale digest/key 거절, 2000행 경계 및 오류 시험 |
| contract-repair -> T4 native | Protocol.swift; bounded continuation; document request/frame | 현재 needs-fix. T4가 수정하지 않음. 부모가 생산자와 검증자 직렬 조율 | 위 49152-byte 반례. 수정 정확한 해시의 독립 confirmed 필요 |
| native package -> T4 legacy/PDF | Foundation decoding; PDFKit/Vision; supervisor | 네이티브 착수 전 계약 승인 필요. 새 private-output 경계는 부모 판단 필요 | native corpus, RSS/time/cancel/reap/sandbox, legacy sentinel은 미실행 |
| 293 -> 292/294 | 공용 representation 재사용만 | 신규 authority/auth/session 구현 없음. 결합 호환 완료 주장은 없음 | 이후 각 원래 작업의 실제 결합 시험 필요 |

## 확인 결과

CONFIRMED: 최초 시험은 구현 파일 부재 때문에 exit 1입니다.
첫 green 시도는 새 시험 fixture가 `Buffer.slice().swap16()`으로 LE 버퍼까지 바꿔
17 pass/1 fail이었습니다. 독립 복사 `Buffer.from(le)`로 고쳤으며 시험을 약화하지 않았습니다.
수정 후 unit 18 pass/0 fail과 집중 strict TypeScript CLI가 함께 exit 0입니다.
LSP는 기존 TypeScript 7.0.2에 tsserver.js가 없어 불가했습니다. 설치나 억제는 하지 않았습니다.
native 수용 시험은 실행하지 않았으며 unit 결과로 대체하지 않습니다.

CONFIRMED: 새 seed `3437628890`의 실제 코드 변이 6개를 검출했습니다.
survivor/timeout/equivalent는 0개이고 감시 비율은 runner 포함 6/19입니다.
실제 hostile HTML fixture를 파일에서 읽고 실제 loopback listener를 열어
fetch 0회와 script side effect 부재, entity 출력, escaped source를 확인했습니다.
리스너는 finally에서 닫았습니다. 변이 자식들은 모두 exit를 await하고 회수했습니다.
소유한 임시 root 하나는 경로를 출력한 뒤 Trash로 이동했으며 원 위치 부재와 Trash 존재를 확인했습니다.
운영 홈 또는 DB는 관찰하지 않았으므로 운영 홈 전후 동일성은 주장하지 않습니다.
