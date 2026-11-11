# T5 독립 검증 attempt 2

검증자 실행 경로: `chatgpt-subscription / gpt-6-astra`.
작업 위치: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`.
승인 계획: `~/Developer/zigmini-gateway-wt/exec-attachments-441e6fd3/.omo/plans/local-file-attachment-57e12875.md`.
기존 `engine.json`과 `engine-attempt1.json`은 마지막 판정 갱신 전까지 보존합니다.

## 고정 범위

- 생산자 `task-5/done-claim.json`의 14개 변경 파일과 14개 보존 파일을 읽고 해시를 대조합니다.
- 후보는 full root와 source/manifest/patch/build hash로 식별합니다. `5.1.51-zgw.4`는 격리 빌더의 내부 이름입니다.
- 실제 candidate RPC, persistent queue, transcript, compaction 및 loopback HTTP를 검사합니다.
- 모델 응답만 합성합니다. 실제 PDFKit/OCR 생성, managed-call 인증, 모델 의미 이해는 통과로 세지 않습니다.
- 생산자 파일, 설치 엔진, root ledger, 다른 작업트리는 수정하지 않습니다.

## 실행과 통과 기준

모든 명령은 작업트리에서 다음 prefix로 실행합니다.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 \
  bun run heavy KIND -- perl -e 'alarm shift; exec @ARGV' BOUND \
  bun test/fixtures/attachments/engine/run.ts COMMAND
```

| 대상 | KIND / BOUND / COMMAND | 통과 기준 |
| --- | --- | --- |
| 기존 계약 | test / 180 / `bun test test/contract/attachment-engine.contract.test.ts` | 실제 14개 실행, exit 0 |
| 기존 감시 | test / 90 / `bun test test/unit/attachment-engine.test.ts` | 정상 후보 4개 통과 |
| 새 시드 변이 | mutation / 90 / `bun test test/mutation/attachment-engine.test.ts` | 실제 코드 변이 4개, 생존 0, seed 기록 |
| 독립 공격 probe | test / 180 / 검증 전용 `engine-attempt2-probe.ts` | 각 기대와 실제 결과 기록, 실패를 숨기지 않음 |
| 후보 전체 fingerprint | test / 180 / `bun test/fixtures/attachments/engine/fingerprint.ts` | 생산자 전체 트리·실행 파일 hash 일치 |

독립 probe는 malformed input, 구조화된 파일명 injection, 큐 취소·재개,
오래된 queue epoch, 반복 reopen, 취소 signal, 불완전 coverage/continuation,
페이지·OCR 전송 불확실성을 검사합니다. 비동기 순서는 event/barrier를 사용합니다.
기존 전체 suite와 변경 없는 T1 시험은 반복하지 않습니다.
타입 검사 실패는 생산자의 명시된 native protocol 오류와 T5 오류를 분리합니다.

실행 래퍼의 pre/post 메모리·swap·disk·fseventsd 영수증을 보존합니다.
시험이 만든 임시 루트는 fixture의 정확한 경로 영수증으로 확인하고 Trash로 이동합니다.
후보와 실패 로그는 보존합니다. 운영 홈을 열거나 운영 홈 무변경을 추정하지 않습니다.
정리 후 source hash를 다시 대조하고 attempt 판정을 고정합니다.
`engine.json` 갱신이 마지막 authored action입니다.
