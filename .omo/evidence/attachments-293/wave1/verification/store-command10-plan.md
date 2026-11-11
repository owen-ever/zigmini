# Store command10 독립 검증 범위

- 실제 경로: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`. 계정 번호는 미확인입니다.
- 승인 원본 SHA256: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`.
- 현재 실행 사본 SHA256: `acf5ba0e3aa5fe7694fc87a940a290c53e064b60c01c3fedeadd555a562b242d`. 생산자 당시 사본 `d8fb839a960d26ab4e9486cf13320ce2b0f44d19928f5071620dcfcd0e59bbc0`과 다릅니다. 현재 사본은 초기 DTO·cursor·타입 오류 후속 항목 13~15를 포함합니다. 승인 원본과 생산자 소스는 변경되지 않았습니다.
- 기존 독립 `store.json` 및 store 산출물은 없습니다. 생산자 완료 주장은 독립 판정 전 상태입니다.
- 기존 `bun test test/unit/attachment-store.test.ts`의 30 pass/0 fail과 strict scoped types 종료 0은 `task-2/accepted-unit.log`에서 재사용합니다. 9개 생산자 파일의 해시가 일치합니다.
- 기존 실제 코드 변이 10개, seed `3538743566`, 생존 0, 감시 사례 9/30은 `task-2/accepted-mutation.log`와 `mutation.json`의 정확한 동등성으로 확인했습니다. 같은 성공 suite를 다시 실행하지 않습니다.
- `test/unit/attachment-contract.test.ts:18` TS2769는 `task-2/final-unit.log:97`의 실패를 유지합니다. 해당 파일은 고정 해시와 같습니다. 전체 타입 gate 통과로 표시하지 않습니다.

## 누락된 독립 실제 Store 검증

생산자 코드는 읽기 전용입니다. 검사자는 `verification/store-command10-probes.test.ts`와 `verification/store-mutants/`만 작성합니다. 실제 `Store`/SQLite와 실제 원본 파일 I/O를 사용합니다. 기존 fixture의 동기 lifecycle/security port는 fixture이며 실제 관리 세션 인증·보안 검사·네이티브 parser의 증거가 아닙니다.

1. 실제 select/seal/prepare/ready/bound와 취소·실패 상태를 고정 status validator에 넣습니다. 모든 상태가 합법인 것이 수락 기준입니다. 알려진 실패를 기대 성공으로 바꾸지 않습니다.
2. 두 첨부 중 두 번째 grant INSERT에서 ABORT를 일으킵니다. 반복 실패 뒤 message/pending/grant/submission 0, 같은 요청 재시도 1건, images와 기존 reference 보존을 확인합니다.
3. agent recipient의 원장 epoch, owner, draft, conversation을 변경합니다. 불일치 시 전체 수락 거절과 추가 grant 0을 확인합니다.
4. 같은 파일의 준비 작업을 세 번 교체·재개합니다. 현 revision과 이전 generation을 섞어도 publish가 거절되고, 새 작업만 완료되어야 합니다.
5. 같은 파일의 별도 두 grant를 사용합니다. 하나를 철회해도 나머지 grant를 자동 철회하지 않으며, 오래된 lease와 늦은 release는 거절해야 합니다.

위 5개 중 owner/epoch와 stale generation 사례 2개를 새 무작위 seed로 정한 실제 소스 변이에 연결합니다(2/5=40%). 검사자 사본에서만 변이를 만들고 unmutated 결과와 비교합니다. 두 후보, 후보당 최대 60초로 제한하며 생존하면 실패입니다. 기존 생산자 변이 suite는 반복하지 않습니다.

### 실행 중 발견한 검증계획 누락

요청의 hung-command 분류를 최초 계획에 구체적인 시험으로 넣지 않았습니다. 5개 probe를 완료한 뒤 이 누락을 확인했습니다. 실제 SQLite writer 잠금을 보유한 채 READY/ATTEMPT 장벽을 거친 별도 writer의 `SQLITE_BUSY` 종료를 관찰하고, 잠금 해제 후 같은 요청이 한 번만 수락되는 1개 시험을 추가합니다. 기존 성공 시험은 반복하지 않습니다. 12초 watchdog은 실패 경계이며 성공 대기가 아닙니다. 이 추가 뒤 새 독립 사례는 6개, 실제 변이 감시는 2/6(33.33%)입니다.

## 실행·증거·정리

- 모든 실행은 이 작업트리에서 clean `env -i`와 기존 `bun run heavy test|mutation`으로 수행합니다. wrapper 진입 시 ZIGMINI_HOME/ZGW_HOME은 없습니다. TMPDIR은 `/tmp`입니다.
- 최대 180초 명령 경계, background와 monitor 완료 통지, 전후 `vm_stat`/`df -h .`를 사용합니다.
- 실제 명령·종료 코드·출력은 별도 `store-command10-*.log`에 보존합니다. 보고용 홈 경로는 `~`로 치환하며 그 외 원본 실패 내용은 유지합니다.
- 기존 fixture는 매 실행 자신이 만든 `/private/tmp/attachment-store-*`를 출력하고 SQLite 종료 뒤 해당 root 전체를 `~/.Trash/`로 이동합니다. 검사자는 이번 실행이 출력한 정확한 root만 정리 영수증에 기록합니다.
- 새 helper/서버/모델 세션은 만들지 않습니다. 운영 홈·DB·계정·설정은 접근하지 않습니다. 보안 gate와 전체 test:all은 이번 범위가 아니며 통과로 주장하지 않습니다.
- 최종 판정은 알려진 계약/타입 결함을 포함합니다. 실제 Store 증거를 HTTP, native/model 의미 증거로 승격하지 않습니다.
