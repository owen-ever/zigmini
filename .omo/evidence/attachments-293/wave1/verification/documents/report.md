# 문서 구현 독립 검증

판정: **needs-fix**. 전체 T4는 미완료입니다. 생산자의 부분 완료/네이티브 차단 설명은 실제 소스와 일치하지만 승인 계획의 문서 읽기 완료 기준은 충족하지 못합니다.

## 확인된 결함

1. **DOCUMENTS-F1 (높음, C3/Q03/Q13/Q14): 네이티브 문서 구현이 없습니다.** `src/attachments/document-reader.ts`, `host/document-reader/DocumentRead.swift`, `test/native/document-reader.test.ts`가 ENOENT입니다. 지정된 native 시험은 exit 1입니다(`focused.log:62-72`, `source-identity.json`). 따라서 실제 PDFKit parse/text/render, Korean/English scan, mixed/rotated/blank/locked/corrupt/300/301-page, OCR language/revision, sandbox, RSS/time/image/output 제한과 cancel/reap/CAS를 승인할 수 없습니다. 과거 T1 feasibility를 이 제품 동작으로 대신하지 않았습니다.
2. **DOCUMENTS-F2 (높음, C3/Q09): CP949/EUC-KR 내용 읽기가 실패합니다.** `src/attachments/prepare.ts:102-105`는 무조건 `native_reader_unavailable`을 던집니다. 실제 legacy bytes를 보낸 독립 두 시험이 같은 오류로 실패했습니다(`independent.test.ts:114-132`, `probe.log:52-86`). TXT 명시 CP949 선택과 HTML EUC-KR metadata에서 모두 준비 완료와 한글 내용을 얻지 못합니다. 기존 시험의 typed unavailable 통과는 지원 완료가 아닙니다.

## 실제로 확인한 범위

- 기존 unit: 18 pass, 0 fail, exit 0. native 명령: 파일 부재, exit 1. 합친 focused 명령: exit 1.
- 독립 probe: 실제 파일에서 고정 corpus를 읽고 실제 prepare/read 함수를 호출했습니다. 원본 SHA, HTML 비실행/실제 loopback 0회, malformed 입력의 typed 오류, scalar cursor 재개와 변경 build 거절은 통과했습니다. 4 pass, 2 fail, exit 1입니다. strict TypeScript 검사는 exit 0입니다.
- 실제 코드 변이: seed `1201838635`, control 통과, 6 killed, 0 survivors/timeouts/equivalents입니다. Trash의 여섯 후보 소스를 다시 대조하여 실제 변경 expression과 SHA를 확인했습니다. 감시 비율은 6/19이고 독립 probe 6개를 분모에 더해도 6/25=24%입니다. native mutation은 없습니다.
- 원본/시험 6개 SHA는 생산자 claim과 일치하고 전후 drift는 0개입니다. 실제 모델 환경은 `chatgpt-subscription / gpt-6-astra`입니다. 별도 paid/model call은 하지 않았습니다.

## 남은 의존성과 증거 경계

공유 Protocol.swift의 관측 hash는 `b3147a71f3e8748f19a93ffeeb06f1e982cdd7686b1cf1a0ec3f272c0a0b18a5`입니다. 생산자 claim과 읽은 독립 protocol 판정은 이전 `a91b50b0ceb077fc6e18aa00b9744da9c02dfbe69b58e1d4431d2aa02d52d8b3`를 참조합니다. 과거 결함을 현재 수정 소스에서 재현했다고 주장하지 않습니다. 부모는 현재 hash의 독립 protocol 판정과 T4 후속 구현을 연결해야 합니다. 새 protected container를 만드는 우회는 하지 않았습니다.

실제 native 처리 중 취소/반복 중단/강제 reap은 구현 부재로 미실행입니다. stateless cursor 재준비 3회는 프로세스 취소 증거가 아닙니다. 모델 prompt-injection 의미 안전성, outbound provider payload, 전체 Store/API/CAS 통합과 T12 gate도 이 검증에서 통과 처리하지 않았습니다.

접점표는 `interfaces.md`입니다. 충돌 수정은 0건이며 producer/root/sibling 파일을 수정하지 않았습니다. 승인 계획 hash는 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`, 실행 계획 hash는 `05f0c9b7e60c05bf7786d60e212db0dfae62d64a5d39c9449b6c796658bc4a88`입니다.

## 정리와 산출물

세 heavy 실행은 각각 전후 pressure를 기록하고 종료됐습니다. 변이 child는 runner finally에서 await/reap했습니다. 소유 임시 root `$TMPDIR/document-prepare-mutants-qwDVCk`는 `~/.Trash/document-prepare-mutants-qwDVCk`로 이동했고 원 위치 ENOENT 및 Trash directory를 확인했습니다. 해당 root/독립 probe의 실행 프로세스는 0개입니다. 실제 listener는 finally에서 닫았습니다(`cleanup.json`). 운영 홈/DB는 관찰하지 않았으므로 전후 동일성은 주장하지 않습니다.

정확한 명령·종료 코드·기준별 판정은 `../documents.json`, 원문 출력은 `focused.log`, `probe.log`, `mutation.log`입니다. 로그의 홈 경로만 ~로, 소유 임시 경로만 $TMPDIR로 치환했습니다. LSP는 기존 tsserver.js 부재와 Biome 미설치로 사용하지 못했고 새 의존성을 설치하지 않았습니다.
