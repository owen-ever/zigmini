# Store COMMAND11 독립 검증

판정: **confirmed (Store 계약 수정 범위)**. 전체 저장소 타입 gate는 **needs-fix**입니다.

- CONFIRMED: 이전 실패 P1을 실제 격리 SQLite Store에서 그대로 다시 실행했습니다. snapshotting/sealed/preparing/ready/bound/error/discarded 7개 상태가 모두 수정 계약을 통과했습니다. 새 실행은 P1 1개와 변경 관련 assertion 6개, 합계 7 pass / 0 fail, exit 0입니다(`store-command11-focused.log`).
- CONFIRMED: ready/bound/revoked의 digest·readMode·양수 준비 revision 조건과 admission/ownerDocument 스키마를 유지했습니다. status/update는 같은 lifecycle variant를 사용합니다. 재준비에서 manifest를 비우고 revision을 올리며, retained manifest가 있는 error/discarded는 입장을 허용하지 않습니다(`contracts.ts:48-78,115`, `src/attachments/store.ts:212-232,276-284,371-375`, 생산자 `contract-repair/store-green.log`).
- CONFIRMED: `test/unit/attachment-contract.test.ts:13-18`의 전체 깊은 동등성 검사를 유지한 채 TS2769를 해소했습니다. 생산자 전체 tsc 결과에서 TS2769는 없고, 별도 엔진 파일 `test/fixtures/attachments/engine/run.ts:4`의 **TS4104**만 남았습니다. 현재 실패 표현도 같아 동일 전체 검사를 반복하지 않았습니다(`store-command11-typecheck-audit.json`). 이 판정은 전체 타입 gate 통과나 Wave1 combined 승인으로 사용할 수 없습니다.
- CONFIRMED: 수정 생산자의 새 seed 1417773439, 실제 코드 변이 7개 검출/생존 0을 감사했습니다. Store 상태 부분은 새 행동 7개와 변이 runner 1개를 분모로 감시 3/8=37.5%입니다. schema.ts 변이 3개의 전후 해시를 재구성해 일치 확인했습니다. 이번 검증자가 추가한 테스트는 0개이며 같은 성공 변이 시험을 반복하지 않았습니다(`store-command11-mutation-audit.json`).
- CONFIRMED: 변경 없는 Store 9개 파일과 재사용 증거를 대조했습니다. 기존 30개 suite, 트랜잭션/rollback/grant/epoch/경합/반복 복구 시험은 재실행하지 않았습니다. COMMAND10 P2-P6는 당시 fixture 원본 SHA의 역사 증거이며 현재 바이트로 새 실행했다고 주장하지 않습니다. 새 P1의 원본 fixture SHA는 수정 schema.ts의 SHA입니다.
- CONFIRMED: 소유 임시 루트 1개를 SQLite 종료 뒤 macOS Trash로 이동했습니다. 원래 경로 없음·Trash 경로 존재와 실행 종료를 확인했습니다. 생산자 24개 고정 소스 해시, 과거 COMMAND10 증거가 모두 유지됐습니다(`store-command11-cleanup.json`, `store-command11-source-hashes.json`).

## 인계

이전 needs-fix 판정은 `store-command10-history.json`에 바이트 동일하게 보존했습니다. STORE-F1과 원래 STORE-F2/TS2769는 닫혔으며, 별도 엔진 TS4104는 엔진 lane에서 수정 후 전체 타입 gate를 확인해야 합니다. 실제 HTTP/이벤트 발행(T6), parser/OCR(T4), native codec 독립 판정, 모델 의미 시험, 292/294 통합은 이번 승인 대상이 아닙니다.

실제 경로: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`. 계정 label은 추정하지 않았습니다. 생산자 수정, 자식 위임, paid/model 호출, 운영 접근, commit/merge/push는 없습니다.

승인 계획 SHA: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`. 참조 292 고정본: `2d2afe7982f4a0330c55122601ca2008baeae889`, reference-only. 접점표: `.omo/evidence/attachments-293/contract-repair/interfaces.md` (SHA256 `4257bc6ea4293feba4e786ed8761ddf1ec075350e53872d8b3c17dfc6ffe83bf`). 해결한 충돌은 초기 상태 DTO와 TS2769이며, 남은 타입 의존성은 별도 엔진 TS4104입니다.
