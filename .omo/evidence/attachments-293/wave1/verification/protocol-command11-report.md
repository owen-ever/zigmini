# COMMAND11 프로토콜 독립 검증

판정: **needs-fix**. 실제 실행 경로는 `chatgpt-subscription / gpt-6-astra`입니다.

## 확인된 결함

**PROTOCOL-C11-F1 (중간 심각도)**: `host/document-reader/Protocol.swift:488-509`는 부분 textRange의 전체 byte 수와 남은 scalar 수를 함께 검증하지 않습니다. UTF-8 49,152 bytes/12,288 scalars를 이미 반환하고도 `totalBytes=49152`, `totalScalars=12289`, `nextCursor.offset=12288`을 수락했습니다. 남은 한 scalar에는 최소 한 byte가 더 필요합니다. 실제 Swift child는 exit 0과 성공 프레임을 반환했습니다. 독립 프로브는 예상한 exit 1을 받지 못해 실패했습니다.

- 재현: `protocol/command11-probe.ts:190-199`.
- 원문: `protocol/command11-probe.log:81-83`.
- 검증 source SHA256: `a91b50b0ceb077fc6e18aa00b9744da9c02dfbe69b58e1d4431d2aa02d52d8b3`.
- 수정 소유자: 부모가 지정하는 contract-repair 담당자. 남은 scalar와 byte 수의 가능한 UTF-8 범위를 검사하고 이 사례를 회귀 시험으로 남겨야 합니다. 생산자 경로는 수정하지 않았습니다.

## 확인한 범위

변경된 기존 native 시험 8개가 통과했습니다. 독립 실제 native 호출 33회와 중단 3회에서 10개 그룹 중 9개가 통과하고 위 1개가 실패했습니다. 결합문자 앞에서 정확히 48KiB를 나눈 결과, 시작/끝의 빈 페이지 coverage, 300개 빈 페이지 종료, 잘못된 위치·digest·자원 입력 거절을 확인했습니다. 오류 terminal, EOF, 정상 process exit를 구분했습니다. stdout 신호 뒤 취소한 3개 child는 각각 exit 143이었으며 같은 유효 cursor의 새 child 재개는 일치했습니다.

새 무작위 seed `919496725`에서 실제 Swift 소스 변이 4개가 모두 컴파일된 뒤 행동 시험에 검출됐습니다. 생존·timeout·동등 제외는 0개입니다. 수정 native 사례 7개 중 감시 4개이고 runner를 포함하면 50%입니다. 독립 프로브 10개 그룹까지 분모에 포함해도 22.22%입니다.

소유 임시 루트 11개를 macOS Trash로 옮겼고 등록 루트의 실행 프로세스는 0개입니다. 18개 파일의 시작/종료 hash가 같습니다. 모든 heavy 실행은 clean env와 공용 슬롯을 사용했고 각 실행 전후 fseventsd, 큰 Node/Bun RSS, memory/swap, disk 기록을 보존했습니다.

## 고정 계약과 남은 의존성

승인 계획 SHA256은 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`입니다. 현재 수정 접점 문서는 `../../contract-repair/interfaces.md`, SHA256 `4257bc6ea4293feba4e786ed8761ddf1ec075350e53872d8b3c17dfc6ffe83bf`입니다. 292 참조는 `2d2afe7982f4a0330c55122601ca2008baeae889`입니다. 기존 handler 타입과 privilege 분리는 보존됐습니다. 충돌 해결을 위한 소스 수정은 없었습니다.

이번 증거는 실제 Swift codec/PreparedDocumentText 실행 증거입니다. selector, PDF/OCR, sandbox, grant/CAS, 외부 opaque cursor, provider/model 의미 동작은 실행하지 않았고 완료로 세지 않습니다. 기존 성공 codec 증거는 재사용했고 이전 실패·프로브 파일은 그대로 보존했습니다. 전체 타입 검사는 재실행하지 않았습니다. 생산자 기록의 engine fixture TS4104는 별도 lane 항목입니다. 새 독립 프로브의 직접 tsc는 통과했습니다. LSP는 tsserver.js/biome 부재로 사용할 수 없었습니다.

상세 기준표·정확한 명령·exit·해시·원문·정리는 `protocol-command11.json`에 있습니다. 최종 인계는 `protocol.json`입니다.
