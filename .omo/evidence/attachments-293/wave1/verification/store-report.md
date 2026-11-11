# Store 독립 검증: needs-fix

CONFIRMED: `store.json`에 `AdversarialVerify: needs-fix`를 고정했습니다. T2 완료 승인은 하지 않습니다. 생산자 파일과 이전 실패 증거는 수정하지 않았습니다.

## 남은 결함

1. **STORE-F1 / 높음 / 기존 결함 독립 재현**: 실제 Store의 snapshotting, sealed, preparing, 준비 전 error/discarded 상태가 고정 `attachmentStatus` validator에 실패합니다. SHA/readMode의 null과 preparation revision 0을 계약이 표현하지 못합니다. ready/bound는 통과했습니다. 원인은 `src/attachments/store.ts:276-284`, `test/fixtures/attachments/contracts/contracts.ts:85-89`, `schema.ts:13`의 불일치입니다. 증거는 `store-command10-probes.log:31-61`입니다. root/T1/T2 계약 조정이 필요하며 T6가 현재 projection을 그대로 노출하면 안 됩니다.
2. **STORE-F2 / 중간 / 기존 실패 유지**: `test/unit/attachment-contract.test.ts:18`의 TS2769가 남아 있습니다. 같은 해시의 `task-2/final-unit.log:97-101`을 재사용했습니다. 전체 타입 검사는 반복하지 않았습니다. 검사자 코드의 scoped typecheck 통과를 전체 타입 gate 통과로 취급하지 않습니다.

## 실제 확인한 범위

- 독립 SQLite 사례 **6개 중 5개 통과, 1개 실패**입니다. 실패한 초기 상태 계약 assertion은 그대로 보존했습니다.
- 두 번째 grant INSERT에서 ABORT를 3회 발생시켜 신규 message/pending/grant/submission 0을 확인했습니다. 주입한 오류를 제거한 뒤 동일 요청과 3회 재시도는 한 번만 수락됐습니다. 기존 images/reference/src/trust/extra와 구조화된 hostile filename을 보존했습니다(`store-command10-probes.log:62-64`).
- 실제 agent conversation의 owner/draft/recipient epoch/conv epoch 불일치를 거절했습니다. Store를 3회 닫고 다시 열어 복구한 뒤 이전 generation의 publish를 모두 거절했습니다(`store-command10-probes.log:65-70`).
- 동일 파일의 한 grant를 철회해도 sibling grant와 해당 pending은 유지됐습니다. stale lease release와 active-grant cleanup은 거절됐습니다. 최종 tombstone 뒤 재시도는 새 grant를 만들지 않았습니다(`store-command10-probes.log:71-73`).
- 실제 별도 writer는 READY/ATTEMPT 장벽 뒤 `SQLITE_BUSY`로 종료했습니다. 12초 watchdog은 작동하지 않았습니다. 잠금 해제 후 동일 요청은 grant/submission 1개만 만들었습니다. writer PID 91672의 종료를 기다렸습니다(`store-command10-contention.log:32-42`).
- 생산자의 **30 pass / 0 fail**과 실제 SIGKILL·마이그레이션·writer 장벽 증거는 소스 해시 일치를 확인한 뒤 재사용했습니다. `bun test test/unit/attachment-store.test.ts`를 중복 실행하지 않았습니다.
- 새 seed **3689923628**의 실제 코드 변이 **2개 검출, 생존·timeout·제외 0개**입니다. owner 검사 제거는 P3, generation 검사 제거는 P4가 `Missing expected exception`으로 검출했습니다. 새 감시 사례는 **2/6=33.33%**입니다. 기존 생산자의 seed 3538743566, 9/30 감시, 변이 10개 검출 증거도 원본 로그와 parsed JSON이 일치합니다(`store-command10-mutation.json`).

## 소스와 실행 증거

- 실제 프로세스: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`. login-2 선택 여부는 미확인입니다(`store-command10-route.json`).
- 기준 HEAD: `81416c5b95443ec17cdfd0f981e6b9312c04757b`. 구현은 미커밋입니다. 생산자 9개 파일과 고정 계약 10개 파일의 해시가 실행 전후 모두 일치합니다(`store-command10-source-hashes.json`).
- 승인 계획: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`. 현재 실행 사본: `acf5ba0e3aa5fe7694fc87a940a290c53e064b60c01c3fedeadd555a562b242d`. 차이는 실행 권한 머리말, T1 완료 표시, 알려진 후속 항목 13~15뿐입니다.
- 모든 실제 명령과 종료 코드는 `store.json`의 `commands`에 있습니다. clean heavy 슬롯, 제한 시간, 전후 메모리·디스크 출력은 4개 `store-command10-*.log`에 보존했습니다. 홈 경로만 `~`로 치환했습니다.
- TypeScript LSP는 설치된 TypeScript 7.0.2의 `tsserver.js` 부재로 초기화되지 않았습니다. 새 probe와 변이 사본의 기존 CLI strict typecheck는 종료 0입니다. 패키지나 전역 설정은 바꾸지 않았습니다.

## 정리와 미검증 경계

CONFIRMED: 이번 실행의 정확한 임시 root **8개**는 SQLite 종료 후 `~/.Trash/`로 이동했고, 원래 경로는 없으며 Trash 목적지가 있습니다. 실행한 monitor 4개와 writer는 모두 종료했습니다. 남은 소유 프로세스는 없습니다(`store-command10-cleanup.json`).

실제 Store/SQLite와 원본 파일 I/O를 검증했습니다. fixture lifecycle/security port를 실제 관리 세션 인증이나 보안 검사로 세지 않았습니다. HTTP/WS, native selector/PDF/OCR, 실제 모델 의미 응답, 292/294 runtime 결합, T9 제품 물리 Trash, 최종 통합 gate는 미검증입니다. 운영 홈 동일성은 금지된 관찰이므로 주장하지 않습니다.

참조 접점표는 `.omo/evidence/attachments-293/task-2/interface-matrix.md`입니다. 생산자 참조 292 고정본은 `2d2afe7982f4a0330c55122601ca2008baeae889`이며 실제 결합 성공을 주장하지 않습니다. 계약 충돌 2건은 해결하지 않고 부모에게 반환합니다. 위 두 수정과 T6/T9 연결이 남아 있습니다.
