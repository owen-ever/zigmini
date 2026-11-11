# T5 독립 판정: needs-fix

CONFIRMED: 실제 후보 구현은 존재하고 지정 계약 14개와 감시 4개가 통과했습니다.
그러나 아래 두 결함 때문에 T5 완료를 승인하지 않습니다. 생산자 소스는 수정하지 않았습니다.

## 결함

1. **E2-01 / 높음: 이미지 없는 응답이 페이지 렌더링 성공으로 전송됩니다.**
   `document-content.js:181-211`은 coverage의 `rendered-image`와 실제 image block 수를 연결하지 않습니다.
   `content:[{type:"text",text:""}]`와 페이지 1의 `rendered-image` coverage를 주면 실제 resolver가 이를 수락합니다.
   실제 ChatGPT HTTP adapter는 image block 0개와 성공 coverage를 전송합니다.
   근거: `engine-attempt2-boundary.log:5`; 계획 C3, Q03/Q09/Q18.
   수정 소유자: T5. coverage와 전달 표현을 일치시키고 누락은 dispatch 전에 거절해야 합니다.
   합성 provider의 `stop`은 모델이 문서를 읽었다는 증거가 아닙니다.

2. **E2-02 / 높음: 유효한 bounded OCR continuation을 거절합니다.**
   `document-content.js:186-188`은 OCR 응답마다 모든 페이지 coverage를 요구합니다.
   원본 SHA·bytes·pageCount가 일치하는 2페이지 입력에서 첫 페이지 OCR과 유효한 payload digest,
   `nextCursor`를 반환하면 `attachment_ocr_incomplete`로 실패합니다.
   근거: `engine-attempt2-continuation.log:4`; 계획 C3/Q13, `contract-repair/interfaces.md`의 bounded text coverage 계약.
   수정 소유자: T5. 전체 페이지 사전 OCR 준비와 개별 bounded 전달을 구분해야 합니다.
   첫 probe의 1페이지 metadata 불일치는 별도 2페이지 입력으로 제거하고 다시 확인했습니다.

## 통과와 증거 경계

- CONFIRMED: 실제 candidate CLI/session/RPC 모듈, 파일 기반 queue/transcript, reopen/compaction/새 session replay,
  public native PDF 및 ChatGPT pages/OCR HTTP payload를 실행했습니다. 엔진 subprocess의 강제 종료 시험은 아닙니다.
- CONFIRMED: 잘못된 native RPC 5개는 전송 0건으로 거절됐습니다. 큐 취소 뒤 3회 reopen 및 stale epoch 재개는 문서를 부활시키지 않았습니다.
- CONFIRMED: 파일명 injection은 구조화된 데이터로 남았습니다. 모델의 지시 저항성은 시험하지 않았습니다.
- CONFIRMED: 새 seed `3657506309`의 실제 코드 변이 4개를 모두 검출했습니다. 생존·동등 제외는 0개입니다.
  감시 비율은 생산자 신규 19개 기준 `4/19 = 21.05%`입니다. 실제 mutant 파일 해시도 확인했습니다.
- CONFIRMED: resolver 함수는 abort 뒤 반환을 자체 거절하지 않습니다. 단, 실제 HTTP adapter의 pre-abort는 전송 0건,
  응답 정지 후 event-driven abort는 전송 1건·재시도 0건으로 종료했습니다.
  이 관찰을 권한 누출로 과장하지 않습니다. T6 release 경계의 abort/epoch 재검사는 여전히 필요합니다.
- 기존 계약 전체는 1회 실행했습니다. 감시·변이 첫 시도는 heavy 슬롯 대기 중 monitor가 종료됐으며
  시험 통과로 세지 않았습니다. 시험 시간 한도는 늘리지 않고 대기 monitor만 조정했습니다.

## 식별자와 정리

후보 root는 `task-5/done-claim.json`의 전체 격리 경로입니다.
source set `8788994f555002d45581f62d121cdf16cdf0ce44430f0d1403982cc0ee4aaada`,
manifest `4affe4d98efb3e06f18f70973394024c76e4d79415f52993af411106147207ff`,
전체 build `7e14af4400c48ee8a6453b3e7768df78badb5370e35bccd0e74977ca8b882224`가 일치합니다.
84개 pristine/patched 파일과 staged patch 9개를 직접 대조했습니다.
released manifest·patches·compat·builder 14개는 HEAD와 diff 0이며 검증 전후 동일합니다.

소유 임시 루트 5개는 정확한 Trash 영수증을 남겼고 남은 시험 프로세스는 0개입니다.
모든 시험 server를 종료했습니다. 설치 엔진·컨테이너·다른 작업트리를 변경하지 않았습니다.
허용된 heavy 슬롯 메타데이터 외 운영 홈에는 접근하지 않았으며 운영 홈 무변경을 추정하지 않습니다.
원시 명령/exit/payload/자원: `engine-attempt2-raw.json`.
소스: `engine-attempt2-source-hashes.json`. 정리: `engine-attempt2-cleanup.json`.
초기 needs-fix는 기존 `engine-attempt1.json`으로 그대로 보존합니다.

## 남은 의존성

최신 상대 인증 primitive는 부모 영수증의 `bc45299dddf0831916e558162f8c17d19d9d03f3`입니다.
공통 helper 부재를 blocker로 삼지 않습니다. T6의 live binding·grant/epoch·release 검증은 별도 미완료입니다.
T4 PDFKit/Vision 생성, Claude SDK 내부 HTTP, 허가된 실제 모델 Q03 의미 검증과 최종 통합 gate도 남습니다.
생산자 최근 typecheck는 외부 native protocol 시험의 TS2488로 exit 1이며 독립 재실행하지 않았습니다.
LSP는 설치된 TypeScript의 tsserver.js 및 Biome 부재로 사용할 수 없었습니다.
접점표와 기준별 판정은 `engine-attempt2.json`에 있습니다. 버전·커밋·머지·배포는 하지 않았습니다.
