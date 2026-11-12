# T4 첫 증분: managed-call 공용 모듈

**CONFIRMED: 지정한 두 모듈의 구현·직접 검사·소유 자원 정리를 마쳤다. 부모의 독립 검증은 대기 중이다. 전체 T4 또는 협업292 완료 주장이 아니다.**

## 산출물과 기준

- `src/agent/managed-call.ts`: DTO, 단일 canonical HMAC, strict proof parsing, 현재 binding 대조, constant-time MAC 검사, 원자 nonce claim과 `VerifiedManagedCall`.
- `host/omo-bridge/managed-call.ts`: 실제 native context와 bound manager/current identity를 확인하는 `buildManagedCallProof`.
- 직접 unit/guards, 실제 SDK contract/fixture, 기존 runner를 사용하는 mutation target `managed-call`.
- 작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-managed-call-5b22e7fc`.
- 기반 `e52ed56c4e35b0df9db20bc988f86622ea90bf18`, tree `6a148f6ac476b62bbdc510dcd068e9a2cf052664`.
- 실제 실행자: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
- 원 승인 계획 `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`, 불변 S8.3과 command10의 최초 생산 소유권을 유지했다.
- T2 finalization/verification과 부모 command13 closure를 읽고 재사용했다. T2를 수정·재시험·되돌리지 않았다.

## 실제 검사

| 검사 | 실행 명령 | 실제 결과 / 근거 |
| --- | --- | --- |
| Unit | `bun test test/unit/managed-call.test.ts` | **32 pass / 0 fail**, `unit.log` |
| Native SDK | `bun test test/contract/agent-collaboration-managed-call.test.ts` | **1 pass / 0 fail**, `native.log`, `native.json` |
| Type | `bun run typecheck` | **종료 0**, `typecheck.log` |
| Source mutation | `bun run test:mutation managed-call` | seed **3118504138**, 생성 **10**, 검출 **10**, 생존·timeout·동등 제외 **0**, `mutation.log`, `mutation.json` |

각 명령의 전체 환경·상한·monitor handle·실제 PRE/POST는 `execution.json`과 해당 로그에 있다. 부모 `resource-observed.sh` SHA256 `c322bcce69fae1b787aa15e579731dfe63eaa69bd7190613ba0c6649de144248`를 clean 환경의 명령별 heavy 슬롯 안에서 사용했다. disk, memory pressure, swap, fseventsd와 개별 큰 Node/Bun 관측을 모두 실제 전후에 기록했다.

실제 killedBy가 다른 감시 case는 **10/33 = 30.30%**이다. 분모 33은 unit 32개와 native case 1개다. 실행용 mutation harness case까지 분모에 포함해도 **10/34 = 29.41%**로 기준을 넘는다. 20개 실제 source-change 후보 중 영역마다 seed로 하나씩 선택했다. 입력값만 바꾸거나 mock verdict를 만들지 않았다. 실패 원인은 10건 모두 해당 행동의 `toThrow` 단언 실패이며 timeout/import crash를 검출로 세지 않았다. 같은 seed로 후보 선택을 재현할 수 있다.

## 실제 native 근거

설치 OMO `5.1.51`의 `5.1.51-zgw.4` 디렉터리와 senpi package `2026.10.27-1`을 읽기 전용 사용했다. SDK SHA256은 `9e0a6d73d5bc29b3320b80b154d1fdd17b3bcd034583053811121e370e6199f3`, runner SHA256은 `aacef7f1f8ddf081e9b09c9724557647b78e043f9cb1b283f1629769bdbfd621`이다.

`native.json`은 실제 native session/input/tool ID와 각 값의 출처를 보존한다. 실제 registered execute가 public payload의 위조 role/agent 값을 권한으로 사용하지 않고 trusted binding으로 서명·검증했다. 실제 두 번째 native 세션은 foreign context로 거절됐다. dispose 뒤 native guarded getter의 **StaleExtensionContextError**를 확인했다. scripted provider 호출은 2회, 관측한 network 시도는 0회다. 실제 유료·구독 inference를 호출하지 않았다.

SDK native context 증명과 production bind/handshake 증명은 다르다. sessionIncarnation/logicalCallId/epochs는 fixture의 trusted host가 제공했고 이를 native가 제공한 값이라고 표시하지 않았다. 키는 private closure에만 있었으며 model arguments·provider context·ordinary metadata에 key/MAC가 노출되지 않았음을 확인했다.

## 실패·수정 이력

- baseline에는 두 모듈이 없었다. import 부재를 behavioral red라고 주장하지 않는다. 실제 코드 변이로 인증 검사를 제거했을 때 행동 단언이 실패하는 증거를 제공한다.
- 첫 typecheck는 새 코드 오류 3건으로 실패했다. private brand의 literal type과 fixture의 optional 좁히기를 고쳤다. `typecheck-failure.log`를 보존했다. suppress/skip/허용목록 변경은 없다.
- 초기 숫자 gatewayGeneration을 승인 T2의 string DTO에 맞췄다. 기존 Hub/Store는 변경하지 않았다.
- 초기 변이들은 서로 다른 signing slot의 ID가 겹쳤다. 검출 원문은 `mutation-initial.log`에 보존하고, 고유 catalog ID로 고친 뒤 새 seed로 검증했다.
- native retirement의 초기 임의 Error 검사를 정확한 SDK 오류형 검사로 강화했다. 이전 성공 기록을 보존하고 변경된 fixture와 typecheck만 다시 실행했다.
- LSP는 설치 TypeScript 7.0.2의 `tsserver.js` 부재로 초기화되지 않았다. JSON용 Biome도 없다. 이를 통과라고 쓰지 않으며 실제 `tsc --noEmit` 종료 0을 타입 근거로 사용한다. 의존성·설정은 변경하지 않았다.

## 자체 코드 검토

1. 단일 책임: gateway 파일은 call 인증, bridge 파일은 native proof 생성이다. 각각 pure LOC 131/42이며 최대 신규 파일은 fixture 176이다.
2. 경계: unknown proof와 identity는 gateway에서 검사·고정한다. trusted resolver는 caller identity를 그대로 복사하는 구현이 아니어야 한다.
3. variant: wire role은 main/agent switch와 invalid default로 파싱한다. 다른 native 역할은 거절한다.
4. 타입 우회: 제품에 any, non-null assertion, ts-ignore/expect-error가 없다. literal `as const`만 사용한다. ID primitive는 기존 T2 DTO와 같은 문자열 형태다.
5. 방어층: proof 형식·현재 binding·native instance·nonce는 실제 신뢰 경계다. legacy fallback이나 별도 authority 정책은 없다.
6. helper: digest/signature/identity 비교는 두 모듈이 공유한다. 두 번째 인증 구현이나 session manager를 만들지 않았다.
7. 회귀: nonce/MAC/body/route/method/purpose/current/retired/foreign 및 동시 한 번 claim을 직접 검사하고 실제 source mutation으로 감시했다.
8. 인수: 제품 함수는 최대 3개 인수다. fixture execute의 5개 인수는 설치 SDK의 고정 callback 계약이다.
9. 중복 검증: 제품에 setter 후 getter 또는 삭제 후 재조회가 없다. 정리의 열린 핸들 검사는 Trash 전에 수행했다.
10. 이름: 제품에 부정형 상태 이름을 추가하지 않았다.
11. 로그: 제품은 로그를 추가하지 않는다. 시험은 synthetic identity/해시/검사 결과만 기록하며 key/proof MAC는 기록하지 않는다.

이 검토는 구현자의 자체 검토다. 부모의 독립 코드 리뷰를 대신하지 않는다.

## 정리와 변경 범위

`cleanup.json`: 소유 outer root 10개의 inode와 경로를 먼저 확인했고, 프로세스 0·open handle 0을 확인한 뒤 `/usr/bin/trash` 종료 0으로 이동했다. 모든 monitor 실행은 종료됐고 pending handle은 없다. 실제 native 세션 두 개는 dispose와 `whenToolChildClosed`를 마쳤다. 기존 mutation runner의 내부 transient copy 정리는 기존 supervisor 계약을 재사용했다.

허용된 local `node_modules` symlink는 미추적으로 남겨 부모 검증에 사용할 수 있게 했다. 대상 의존성 디렉터리는 변경하지 않았다. 운영 홈 전체의 전후 파일 inventory는 수행하지 않았다. 시험 home/cache와 native HOME/agent dir는 격리했고, shared heavy-slot custody 외 운영 쓰기는 의도하지 않았다.

제품·시험 7개 신규 파일과 이 evidence만 작성했다. 기존 tracked diff는 없다. 신규 파일 trailing whitespace 0, `git diff --check` 종료 0이다. commit/merge/push/dev/main/version/release/production 변경은 없다. CHANGELOG·patch notes와 다른 작업트리는 수정하지 않았다.

## 부모에게 넘길 경계

접점표는 `interfaces.md`, 최종 검증 입력 SHA256은 `execution.json.sourceFiles`이다. 현재 계획·보충서·원 승인문 해시와 상대 293/294 계획 참조도 접점표에 있다. 해결한 접점 차이는 gatewayGeneration의 T2 string 호환이다. 공통 모듈의 신규 소유권은 command10대로 292 T4다.

**남음:** 부모 독립 검증, 생산 trusted bind/handshake·live identity RPC·resolver/nonce custody·logical operation 원장 연결, domain commit/release 재검사, 확장 소비부, 293 export/reader와 294 authority/outcome 통합. 이들은 이번 두 모듈 생산 증분의 완료와 별개다. 필요한 생산 seam을 mock 성공으로 대체하지 않았고 외부 구현 제공 SHA를 발표하지 않았다. 부모의 confirmed 독립 검증 전에는 확장 소비부를 시작하지 않는다.
