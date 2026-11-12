# T2 문서 인수 근거 - attempt5 / command12

CONFIRMED (구현자 로컬): B6의 released delivery와 fresh 실행 종료를 분리하는 Store 수리와 지정 세 문서를 갱신했습니다. 독립 T2 승인이나 전체 협업 완료는 아닙니다. 원 checkpoint2026-11-05T15:21:16.654Z를 유지했습니다.

## 지정 문서

- CHANGELOG.md Unreleased: released 뒤에도 exact fresh settle을 기다리며 이미 settled인 read는 취소를 막지 않음을 기록했습니다. child/result 및 새 owner binding 보존과 Store-only 범위를 유지합니다.
- docs/patch-notes-next.md 개선292: B6 원인, 실제 red/green, 현재66개 직접 시험·타입·fresh source mutation 및 증거 종류를 기록했습니다. 다른 개선 항목은 수정하지 않았습니다.
- 이 task-2/docs.md: 현재 인수 근거와 남은 연결 범위를 구별합니다.

## 현재 증거

| 항목 | 관측 결과 | task-2 기준 |
| --- | --- | --- |
| B6 red | 실제 release, fresh settle0, 부모 조기 cancelled;1 pass /1 fail | attempt-5/red.log |
| 직접 Store + 타입 |66 pass /0 fail, tsc --noEmit exit0 | attempt-5/green.log (관측 발췌·터미널 화면, full raw unit log 아님) |
| 실제 source mutation | fresh seed1269161140,40 killed, survivor/exclusion/timeout0 | attempt-5/mutation.log, mutation.json |
| 실제 감시 비율 |전체33/67, 기존 추가분21/25, 이번 B6 2/2 | attempt-5/mutation.json |
| 자체 정리 |열린 핸들0, writer6개 종료, 소유 root 전체 Finder Trash exit0 | attempt-5/cleanup.json |

B6 회귀는 원 read receipt와 잘못된 binding·미정산 evidence를 거절한 뒤에도 cancel_requested를 확인합니다. 정확한 fresh settle 뒤에만 cancelled가 되며, 이미 settle된 경우에도 즉시 취소됩니다. child/result와 새 owner binding은 보존됩니다. 실제 delivery 필터 복원 변이와 settlement 무시 변이를 각각 검출했습니다. SQL 주입·sleep·unrelated-error 허용 단언은 없습니다.

현재 Store blob e997b98389f541828d4c5add637e360463ce2b4e입니다. 제품 delta는 취소 조회 조건 한 줄 삭제뿐이며 역적용 SHA가 attempt4와 일치합니다. 다른 제품5개·기존 fixture3개도 attempt4와 같은 해시입니다. 정확한 파일 해시와 접점표는 attempt-5/state.json 및 DoneClaim.md에 있습니다.

## 재사용과 후속 범위

attempt4 전체는 수정하지 않았습니다. B1-B5/E1의 독립 확인은 attempt-4/verification.md, 기존 소비자 대조는 attempt-4/DoneClaim-before-B6.md를 재사용합니다. 그 verification의 B6 REJECT는 과거 판정으로 보존했습니다. 기존 외부 회귀242개의 증거도 재사용하며 재실행으로 표기하지 않습니다. 과거 실패·원 checkpoint를 보존했습니다.

293은 snapshot/export/eligibility/reader를,292 T4는 공통 managed-call 최초 구현을 담당합니다. 아직293 제공 SHA가 없고, 전체293 완료를 B6 조건으로 만들지 않았습니다.294 provider, Hub/API/UI, native/HTTP/PDF/OCR/E2E, 전체 test:all, T3/T4와 dev 반영·배포는 후속 범위입니다. bug295 상류를 병합하지 않았습니다.

실제 runtime은 chatgpt-subscription / gpt-6.1-sol입니다. LSP는 TypeScript의 tsserver.js 부재 및 Biome 미설치로 미사용이며 실제 tsc를 통과했습니다. 운영 홈 전체 전후 동등성 스캔은 미실행입니다. 위임·commit·merge·push·운영 API/reset/서비스 조작은 없습니다.

## 절차 보완 - attempt6 / command12

CONFIRMED: attempt5는 자원 관측을 수행하지 않았습니다. attempt-5/resource-observation-clarification.md의 명시적 정정을 유지합니다. 기존 cleanup과 독립 행동 승인은 절차 면제가 아닙니다. 현재 관측값을 과거 실행값으로 소급하지 않습니다.

CONFIRMED: attempt-6-procedure/inputs.json은 승인 제품6개와 지정 시험5개의 해시 일치, 전체 실행 입력26개의 실행 전후 불변을 기록합니다. Store blob은 e997b98389f541828d4c5add637e360463ce2b4e이고 원 checkpoint2026-11-05T15:21:16.654Z를 유지합니다. 제품·시험은 이번 절차 보완에서 수정하지 않았습니다.

CONFIRMED: 최종 직접 Store66 pass/0 fail, 별도 타입 검사 exit0, 새 seed2403944928의 실제 source mutation40 killed/0 survivors/0 exclusions/0 timeouts입니다. 실제 감시는32/67(47.76%), 추가분21/25(84%), B6 2/2입니다. 세 명령은 각각 별도 heavy 슬롯 안에서 전후 시각·memory_pressure -Q·swap·kernel pressure·df·fseventsd·100MiB 이상 node/bun RSS/CPU를 관측했습니다. 정상 pressure1, free60-61%, swap5563.94MiB 불변, 디스크 가용111598388KiB 이상입니다. 관측에서 새 실행을 막을 자원 이상은 확인하지 않았습니다.

전체 수집 원문은 attempt-6-procedure/{store.log,typecheck.log,mutation.log}, 명령·handle은 commands.json, 파싱 결과는 mutation.json에 있습니다. HOME 경로는 수집 시 ~로 표시했습니다. 소유 PID10개 조회와 열린 핸들 조회는 출력 없음/exit1이고 shared slot pid 파일과 mutation lock은 없었습니다. 확인한 소유 root 전체를 Finder Trash로 옮겼습니다(cleanup.json). 운영 홈 전체 동등성 검사는 하지 않았습니다. JSON LSP는 기존 Biome 미설치 때문에 사용할 수 없으며 실제 타입 검사와 JSON parse 근거를 구별합니다.

보안검사는 모든 제안 파일 stage 후 저장소 ./bin/zigmini scan의 실제 기본 기준과 기본 읽기 전용 revision endpoint를 사용합니다. 증거 자체를 포함한 최종 scan 종료0·발견0 전에는 커밋하지 않습니다. security.log와 커밋 후 task-2/finalization.json이 실제 실행 결과를 기록합니다. 원시 증거의 형식 문제는 별도로 식별하고 보존하며 소스 공백 검사와 보안검사의 통과로 대체하지 않습니다.

기존 raw87개는 보존하며 이 docs.md만 허용된 부록을 추가했습니다. 292 T4의 공통 인증/managed-call 소유권과 별도293 구현,294 provider,API/native/Hub/UI와 후속 통합 범위는 그대로입니다. 이번 기록은 전체 협업 구현·dev 반영·배포 완료를 뜻하지 않습니다.
