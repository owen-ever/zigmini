# B (main entry ledger) 검증 기록

- worktree: /Users/janos/Developer/zigmini-gateway-wt/main-entry-ledger-20261001
- branch: fix/main-entry-ledger, 기준 origin/main 4bdf1fe
- 실행 시각: 2026-10-02 00:0x~00:15 KST (2026-10-01 15:0x~15:15Z)

## 결과
- `bun run typecheck`: 통과
- `bun test test/unit`: 361 pass / 0 fail. 새 `test/unit/ledger.test.ts` 9개와 decisions 테스트 1개 포함.
- `bun run test:all`(contract 포함): unit 361/361, contract 53 pass / 1 fail. 종료 코드 1.

## contract 실패 1건 (B와 무관한 기존 실패)
- 테스트: `test/contract/question-notifications.contract.test.ts`의
  "real gateway routes pending questions only to absent-web paired notify sockets"
- 오류: `visible web barrier did not complete within 10000ms` (harness 46행)
- 이 테스트가 기다리는 것: `/api/notify` 마커 reminder가 paired notify 소켓에 도착하는 것(테스트 91-92행). 원장 코드와 관계없는 reminder 경로다.
- 기준본 재현:
  - `zigmini-gateway-wt/orchestration-integration-20261001` (HEAD 4bdf1fe, src 변경 없음)에서 같은 테스트를 단독으로 돌려도 같은 오류로 실패했다.
  - OMO 릴레이 프로세스를 끈 상태에서 다시 돌려도 같은 오류로 실패했다.
- B 범위 밖이라 고치지 않았다. 원인 조사는 별도 worktree에서 진행한다(지그 요청).

## 검토 보완 후 재검증 (2026-10-02 00:3x KST)
- 반영 대상: 지그 검토 `.omo/evidence/main-entry-ledger-code-review.md`의 M1-M3, L1-L4
- `ZGW_TIMEZONE=Etc/GMT+3 bun run test:all`: 종료 코드 0, unit 368/368, contract 54/54
  - ZGW_TIMEZONE을 지정한 이유: question-notifications contract의 조용한 시간 의존 문제는 별도 브랜치 fix/notify-contract-clock에서 고쳤고, 이 브랜치에는 그 수정이 없다. 현지 정오 zone을 지정해 시각 의존성만 제거했다.
  - 로그: /tmp/zgw-ledger-testall-2.log (사본: relay/test-all-review-fix.log, 커밋 대상 아님)
- native since 계약: `ZGW_OMO_BIN=<bin> bun test test/contract/senpi-rpc.contract.test.ts -t get_entries`
  - ~/.zigmini-gateway/omo/5.0.1 (omo 5.0.1, senpi 2026.9.27): 1/1 통과
  - work-routing-confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7 (omo 5.0.1, senpi 2026.9.27): 1/1 통과

## 읽기 로그 추가 후 재검증 (지그 요청)
- hub.ts logLedgerRead: 완료된 get_entries 읽기마다 `console.log("omo history read", JSON.stringify({ conv, kind: "full"|"since", entries }))`. 본문·이미지·인증정보는 남기지 않는다.
- ledger.test.ts: 구조화 필드([{full, 2}, {since, 1}])와 본문이 로그에 없는지 확인하는 테스트 추가
- `ZGW_TIMEZONE=Etc/GMT+3 bun run test:all`: 종료 코드 0, unit 369/369, contract 54/54. 로그: /tmp/zgw-ledger-testall-3.log
