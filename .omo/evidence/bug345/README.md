# 버그 345 검증 증거 (작업 8a608d9c)

대상: `src/omo/generations.ts`(세대 라우터), `src/hub.ts`(`recover()`). 브랜치 `fix/bug-345-handoff-recovery`, 기준 origin/dev 08821af0.
모든 명령은 `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8` 깨끗한 환경에서 실행했습니다. 엔진이 필요한 시험은 `ZGW_OMO_BIN`에 작업 소유 임시 폴더의 엔진 5.1.51-zgw.6 APFS 복제본을 지정했습니다(운영 엔진 폴더는 바꾸지 않음).

| 완료 기준 | 결과 | 증거 |
| --- | --- | --- |
| 1. 재현(수정 전 실패, 수정 뒤 통과) | PASS | `01-before-fix-generation-recovery.txt`(수정 전: main에 "Could not recover the previous work: omo_not_connected"), `02-after-fix-unit.txt`(수정 뒤 187개 통과) |
| 2. 교체 뒤 활성 슬롯에서 다시 열림, 오류 없음 | PASS | 가드 `bug345-recovery-in-the-handoff-gap-...`(실제 Hub + 실제 라우터), `06-contract-handoff.txt`(실제 게이트웨이 handoff, `errors=0`, 슬롯 a에서 다음 턴 완료) |
| 3. 진짜 복구 실패는 그대로 보임, 기존 시험 통과 | PASS | 가드 `bug345-a-failure-on-the-active-generation-still-shows-recovery-failed`, `10-test-all-summary.txt`(test:all 종료 코드 0) |
| 4. 끝난 배수 슬롯 재연결 때 반복 release·recover 멈춤 | PASS | `07-contract-handoff-before-fix.txt`(수정 전: 재연결 2번에 `releases=2`로 실패), `06-contract-handoff.txt`(수정 뒤: 재연결 2번에 `releases=0`) |
| 5. 격리 게이트웨이 세대 교체 | PASS | `06-contract-handoff.txt`: `test/contract/startup-generations.contract.test.ts`(실제 게이트웨이 `src/main.ts`, 브리지·OMO 두 세대, 격리 홈과 포트) |

뮤테이션(새 시험 10개 모두 감시 시험):

- 실패를 남긴 첫 실행: `03-mutation-run-1.txt`(시드 12235306, 18/20, 살아남은 변이 2개). 가드를 보강했습니다.
- 전체 후보 확인: `04-mutation-all-candidates.txt`(바꾼 범위 밖의 기존 줄 2개가 살아남아 범위를 바꾼 줄로 좁힘), `09-mutation-runtime-generations-all-candidates.txt`(197/197).
- 개선 77 시험의 살아남은 변이 1개(시드 1986622910)는 가드를 넣은 뒤 같은 시드로 24/24: `08-mutation-replay-seed1986622910.txt`.
- 최종: `05-mutation-run-final.txt` 버그 345 시드 1513112323 20/20, 개선 77 시드 1800274004 24/24. 시드별 JSON은 `../mutation/`에 있습니다.
- 동등 변이 제외 목록: 없음.
