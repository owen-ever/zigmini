# command18 변경 입력 검증 계획

기준: `e52ed56c4e35b0df9db20bc988f86622ea90bf18`.
부모 snapshot 채택본 `9364bd28e5474ff16a13313695bbbf2f7e01d92421399fd55666eb99abb0ac18`의
마지막 단독 배정이 과거 `integration-boundary.md`의 Store read-only 설명을 대체한다.

## 범위와 원인 가설

- `src/store.ts:1437-1446`: 직접 입력만으로 결과 class/provenance를 정한다.
  실제 release와 consumed child의 text-only 계보를 새 직접 시험으로 구별한다.
- `src/store.ts:1094`: 관리 outputs를 포함한 agent_path가 즉시 반환한다.
  begin/claim/seal/admission의 같은 검사에서 범위를 재검사한다.
  일반 source와 이미 commit한 독립 사본은 계속 허용한다.
- `src/store.ts:1485`: raw/held 공통 실행 검사에 result_preparing이 없다.
  실제 prepare가 먼저인 raw release와 늦은 hold 생성의 payload0을 검증한다.
  열린 hold가 prepare를 막는 기존 제약도 유지한다. 불가능한 중간 상태를 DB에 주입하지 않는다.
- 기존 실행 요청 resolver, binding/lifecycle/access CAS를 재사용한다.
  T8 prepare 반환값, resultId 예약 및 settle 순서를 바꾸지 않는다.
- Store는 기존 대형 모듈이지만 이번 요청은 최소 hunk만 허용한다.
  파일 크기를 이유로 범위 밖 Store 분리를 하지 않는다.

## 검사와 통과 기준

1. 새 `test/unit/agent-collaboration-lineage.test.ts`를 수정 전 실행한다.
   정상 Store API로 fixture를 만들고 잘못된 class/계보 또는 누락된 거절의 실제 assertion 실패를 보존한다.
2. 같은 시험과 변경 소비자인 artifacts 직접 시험을 실행한다.
   기존 Store 시험에서는 prepare/release/stage 영향 사례만 선택한다.
   unchanged T1/T2 전체, API/files53 및 test:all은 재실행하지 않는다.
3. `bun run typecheck`는 종료 코드 0이어야 한다.
   LSP는 현재 설치 TypeScript에 tsserver.js가 없어 시작하지 못했다.
   Biome도 설치되어 있지 않다. 공유 node_modules나 설정을 바꾸지 않는다.
4. `bun run test:mutation agent-collaboration-lineage`는 새 무작위 시드,
   최대 10개 실제 source 변이, 파일 270초/전체 290초/명령 300초를 사용한다.
   실제 assertion kill만 인정하며 survivors=0, 새 사례 대비 watchers>=20%여야 한다.
   기존 runner를 사용하고 공용 runner의 정리 구현은 수정하지 않는다.

각 명령은 clean env, 명령별 TMPDIR/cache/runtime home 및 공용 heavy slot을 쓴다.
부모 `.omo/ulw-execute/resource-observed.sh`를 slot 안에서 사용한다.
실제 PRE/POST disk, fseventsd, 개별 큰 Node/Bun, memory/swap/pressure와 exit를 보존한다.
300초 bounded command의 완료는 monitor로 받으며 중복 실행하지 않는다.
자체 runtime/DB는 finally에서 닫는다. 각 소유 root의 inode와 열린 handle을 확인한 뒤
정확한 root 전체를 macOS Trash로 옮긴다. 로그는 root 밖 task-3에 남긴다.

## 기존 증거와 외부 경계

command13 및 review-command16의 unchanged9 해시, unit23/API53/type0,
seed3354745756 killed9/survivor0와 마지막6 root 정리 영수증은 그대로 보존한다.
이번 Store 변경에 대한 증거로 잘못 사용하지 않는다.
T4 단일 snapshot DTO/생산자, T9 lifecycle lease, 실제293 exporter/reader,
실제294 authority 및 T8 native settle은 각각 실제 제공·연결 전까지 미검증이다.
성공 stub, 별도 snapshot 응답 schema, 운영 home/DB 사용은 없다.
