# T18-F 계약 시험 실패 원인 확인 (작업 567c0b80)

- 실패: 최종 test:all(8e397d25, 2026-12-19 15:48~17:1x KST)에서 `test/contract/work-stop-evidence.contract.test.ts` "T18-F a lost Stop answer" 1건.
- 원인(확인됨, 같은 시험 단일 재실행의 상태 변화 기록): submitted → running → unknown(실행 bg·mon 살아 있음) → cancelled(실행 모두 끝남).
  unknown은 강제 종료를 보내는 순간 게이트웨이가 정하는 상태(interrupt_unconfirmed, src/work.ts transmit)입니다. 시험은 닫힘뿐 아니라 모든 상태 변화를 "실행이 끝난 뒤"로 검사했고,
  예전 감시자는 그 순간 판정하지 않아 시험이 이 중간 상태를 기록하지 못했습니다. 새 감시자는 lifecycle 상태가 바뀔 때마다 다시 판정해 이 상태를 기록했습니다.
- 고침: 시험 주석의 뜻대로 닫힘(cancelled, failed, completed)만 "실행이 끝난 뒤"로 검사합니다. 닫힘(cancelled)은 실행이 모두 끝난 뒤에 났습니다.
- 재실행: `bun run heavy test --clean-env -- env ZGW_OMO_BIN=<계약 엔진> bun test ./test/contract/work-stop-evidence.contract.test.ts` → 7개 모두 통과(T18_EXIT=0).
