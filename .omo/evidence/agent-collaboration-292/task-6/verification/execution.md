# T6 검증 실행 원장

CONFIRMED: 실제 프로세스는 `chatgpt-subscription/gpt-6.1-sol`이다.
제품·시험·부모 파일은 읽기 전용이다. 계정 이름은 추정하지 않았다.

## 고정 입력

- base commit: `136036896203db74f661c2dd6adb8894b61dceb8`
- base tree: `b8872215a7d14185a55df1069fb8833745a93dd6`
- producer manifest: `c7394ff59c8c3a9f8b7a768e4891c6bf6e53ac380dfbd38931238d746352b6a0`
- manifest의 소스·시험 20개 및 지원 입력 7개의 실제 hash가 일치했다.
- 실행 전 src/host/test 및 manifest 설정 1177개 파일의 정렬된 path/hash
  JSON snapshot SHA-256:
  `8911935546e7f22ca8c82de884740633c8c1534fb543bc963c24501df462823a`
- 부모 소유 node_modules symlink는 `~/Developer/zigmini-gateway/node_modules`다.

## 검증 범위와 실행 조건

새 실행은 `bun test test/unit/pending-main-users.test.ts`와
`bun test test/contract/work-routing.contract.test.ts`다.
각각 inner limit 120초, 300초이며 슬롯 대기는 이 한도에 넣지 않는다.
실제 USER/LOGNAME을 보존하는 env -i, 실제 HOME의 공용 heavy test 슬롯,
부모 resource-observed.sh를 사용한다. 슬롯 내부에서 시험 HOME/runtime/cache/
TMPDIR를 별도 소유 root로 격리한다. 추론은 기존 localhost scripted provider다.
소유 최상위 root는 시험 종료 후 정확한 경로를 출력하고 Trash로 옮긴다.
통과 기준은 exit0, 실패0, PRE/POST와 종료·정리 영수증이다.
기존 harness 내부의 정리 계약은 변경하지 않는다.

동일 고정 입력의 admission U/C, API U/C, typecheck, fresh mutation은
생산자의 원 실행을 대조하여 재사용한다. test:all/security scan은 실행하지 않는다.

## pending-main-users 원 등록

Monitor registration: Monitor started with ID: mon_VPAJDGP8642RNSPG
description: T6 pending-main-users 동결 입력 회귀
filter: T6_VERIFY_RESULT|RESOURCE_BLOCK|fail|pass
monitor deadline: 1800000ms
inner work deadline: 120s
command: bun test test/unit/pending-main-users.test.ts

등록 직후 이 영수증을 보존했다. 완료·출력은 후속 원 증거에 기록한다.

## work-routing 원 등록

Monitor registration: Monitor started with ID: mon_BJN0R7FEP7GMC4DC
description: T6 work-routing 동결 입력 회귀
filter: T6_VERIFY_RESULT|RESOURCE_BLOCK|fail|pass
monitor deadline: 1800000ms
inner work deadline: 300s
command: bun test test/contract/work-routing.contract.test.ts

pending-main-users 종료 이벤트와 원 출력의 즉시 보존 뒤 시작했다.
등록 직후 이 영수증을 보존했다. 동일 명령·감시를 중복 실행하지 않는다.
