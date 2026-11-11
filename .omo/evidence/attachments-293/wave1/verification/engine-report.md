# T5 엔진 독립 검증

판정: **AdversarialVerify needs-fix**. 동결 시각: 2026-11-06T03:34:10.433Z.
실제 실행 환경: PI_PROVIDER=chatgpt-subscription, PI_MODEL=gpt-6-astra.

## 확인된 결함

1. **CONFIRMED, E1:** 엔진 후보와 계약 시험이 없습니다. 지정한 clean heavy 명령은 `test/contract/attachment-engine.contract.test.ts`와 일치하는 파일이 없어 exit 1로 끝났습니다. 실제 엔진 시험은 0건입니다. `task-5/done-claim.json:24-28,90-94`도 후보 hash null과 제품 변경 0건을 명시합니다. 원시 근거는 `engine-raw.json#/commands/2`입니다.
2. **CONFIRMED, E2:** native PDF/public adapter, subscription page images, durable queue/history, Q18 replay와 실제 엔진 코드 변이 근거가 없습니다. T5 시험/감시는 0/0이므로 비율은 null입니다. T1의 5/24(20.83%), seed 131453913, 실제 schema 변이 1개 사멸/생존 0개는 동일 해시로 재사용했지만 엔진 수락 증거가 아닙니다. `engine.json#/criteria`와 `engine.json#/mutation`에 구분했습니다.
3. **CONFIRMED, E3:** `src/engine/install.ts:101-105`는 격리 omoDir를 받지만 후보 basename은 숫자 revision으로만 만듭니다. `src/engine/build-id.ts:2-9`의 실제 함수에서 문자열 후보 이름은 engine_revision_invalid로 거절됩니다. 이는 격리 불가 결함이 아니라 후보 식별자 승인 경계입니다. 부모가 별도 미출하 식별자 지원 범위 또는 허용할 식별 방식을 결정해야 합니다.

생산자는 blocked/completionClaimed=false로 정직하게 보고했습니다. 그 상태를 완료로 수락하지 않았습니다. 잘못된 입력, prompt injection, cancel/resume, stale state, hung command, flaky test, repeated interruption의 실제 엔진 검증은 후보 부재로 미검증입니다. 그 빈칸을 fixture-only 성공으로 채우지 않았습니다. dirty-worktree와 misleading-success 검사는 `engine.json#/adversarial`에 기록했습니다.

## 소스와 범위

- 기준 HEAD: `81416c5b95443ec17cdfd0f981e6b9312c04757b`. 승인 계획: `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`. 실행 사본: `d8fb839a960d26ab4e9486cf13320ce2b0f44d19928f5071620dcfcd0e59bbc0`.
- 주장한 source hash 8개와 고정 fixture/test hash 10개가 일치합니다. 엔진/패치/contract 범위의 diff와 untracked는 0개입니다. 다른 작업의 dirty Store/native/fixture 파일은 보존했습니다. 정확한 해시는 `engine-source-hashes.json`입니다.
- 참조 292 SHA `2d2afe7982f4a0330c55122601ca2008baeae889`는 T1 reference-only입니다. 실제 실행/호환 완료를 주장하지 않았습니다. 공통 managed-call 최초 구현은 292 T4이며 새로운 인증 helper는 만들지 않았습니다. 접점표: `engine.json#/interfaceMatrix`.

## 실행과 정리

정확한 명령, 종료 코드, 원시 출력, 전후 vm_stat/df는 `engine-raw.json`에 있습니다. 지정 계약 시험은 한 번만 실행했으며 exit 1을 보존했습니다. 다른 광역 시험은 반복하지 않았습니다. 생성한 엔진/서버/임시 실행 루트/컨테이너는 0개입니다. 모든 소유 명령은 종료됐고 Trash 대상은 없습니다. 필수 heavy-slots 외 운영 접근, 생산자 수정, commit/merge/push/version 변경은 없습니다. 운영 홈 전후 동일성은 측정하지 않았습니다.

JSON 구조는 직렬화 후 파싱으로 검사했습니다. 자동 LSP는 `Command not found: biome`으로 불가했습니다. 보안검사/전체 gate/실제 모델 추론은 실행하지 않았습니다. 실제 model semantics는 미승인이고 payload/native 증거와 별개입니다.

부모에게 남기는 항목은 후보 식별자 결정, T5 실제 구현·계약 시험, outbound/replay와 엔진 변이 증거입니다. 허용 경로 밖 수정이나 우회 후보를 만들지 않고 이 판정을 동결합니다.
