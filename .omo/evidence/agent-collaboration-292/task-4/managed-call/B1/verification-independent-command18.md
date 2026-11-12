st_01a1af16 [completed] model chatgpt-subscription/gpt-6-astra (planned chatgpt-subscription/gpt-6-astra-fast)
# B1 command18 CLEAN/native setup 최종 게이트

**recommendation: APPROVE**  
**componentGate: confirmed**  
**blockers: []**

새 B1 완료 주장, command18 실행 영수증, 현재 입력 해시, 실제 SDK 검사, typecheck, 초기 spawn 실패 정리와 outer root 정리를 대조했습니다. 이전 네 차단 사항은 모두 닫혔습니다. 이전 NOT_READY와 실패 기록은 역사적 증거로 유지합니다.

- 검토자: `omo-native-gate-reviewer`, `st_01a1af16`
- 검토일: 2026-11-06
- 승인 범위: **B1 CLEAN/native 시험 준비·격리·정리**
- 전체 T4, 생산 managed-call 연결, snapshot 또는 293/294 통합 승인은 아닙니다.
- 파일 작성·수정: 없음. 이 응답이 보존할 보고서입니다.

경로 약칭:

- `P`: `~/Developer/zigmini-gateway-wt/collaboration292-managed-call-5b22e7fc`
- `A`: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc`
- `E`: `P/.omo/evidence/agent-collaboration-292/task-4/managed-call`
- `B`: `E/B1`
- `C`: `P/test/contract/agent-collaboration-managed-call.test.ts`
- `F`: `P/test/fixtures/managed-call-native.ts`

## 1. 사용자 결과 검토

**originalIntent:** 전용 SDK dist와 수작업 gateway home을 외부에서 주입해야만 실행되던 native contract 시험을 기존 CLEAN 실행 계약에 맞추고, 정상·실패 경로의 정리를 완결하는 것입니다.

**desiredOutcome:** 표준 `ZGW_OMO_BIN` candidate만 제공하면 설치 SDK를 해석하고, 격리 child에서 기존 native 단언을 수행하며, 초기 spawn 실패에서도 소유 root를 정리하고 최종 입력의 타입 검증까지 완료한 증분입니다.

**userOutcomeReview:** 현재 산출물은 이 결과를 충족합니다. 정상 실행 성공만 확인한 것이 아니라, 실제 ENOENT를 유지하면서 수정 전 root 누수가 수정 후 사라진 증거까지 확인했습니다. 기존 인증 제품·unit32·mutation10의 수락은 유지하며 관련 없는 인증 검사를 추가하지 않았습니다.

## 2. 이전 차단 사항의 닫힘

| 기존 criterion | 직접 확인한 근거 | 판정 |
|---|---|---|
| **B1-CLEANUP-EARLY** | `C:24-59`에서 root 수명을 바깥 `try/finally`, 생성된 child 수명을 안쪽 `try/finally`로 분리했습니다. 실제 ENOENT red/green에서 오류 전파는 유지되고 누수만 1개에서 0개로 바뀝니다. | 닫힘 |
| **B1-TYPECHECK** | `B/execution-command18.json:36-47`이 최종 contract 해시와 실행을 연결합니다. `B/typecheck-command18.log:21-25`에 `tsc --noEmit`, `WORK_EXIT=0`, POST가 있습니다. | 닫힘 |
| **B1-CLEANUP-OUTER** | `B/cleanup-command18.json`의 네 outer root와 이전 부모 root에 대해 현재 원본 부재 및 Trash inode 일치를 독립 확인했습니다. 종료 핸들·pending 0 영수증도 있습니다. | 닫힘 |
| **B1-READINESS** | 새 `B/DoneClaim.md`, `B/runtime-command18.json`, 최종 실행 manifest와 네 실행 결과가 모두 존재합니다. | 닫힘 |

`runtime-command18.json:4`의 `status: "started"`는 명시적인 **시작 영수증**입니다. 최종 실행 상태는 `execution-command18.json`과 종료된 로그에 있으므로 이를 pending 실행으로 해석하지 않았습니다. `scope.json`과 `parent-handoff.json`의 과거 미완료 상태도 덮어쓰지 않고 보존돼 있습니다.

### 초기 spawn 실패의 원시 증거

수정 전 `B/early-spawn-red-command18.log:44,70`:

```text
EARLY_SPAWN_PROOF {"childPid":88976,"childExit":1,"signal":null,"spawnEnoent":true,"nativeStarted":false,"leakedRoots":["zgw-managed-call.fZcyT1"]}
WORK_EXIT=1
```

수정 후 `B/early-spawn-green-command18.log:46-47`:

```text
EARLY_SPAWN_PROOF {"childPid":89751,"childExit":1,"signal":null,"spawnEnoent":true,"nativeStarted":false,"leakedRoots":[]}
WORK_EXIT=0
```

`B/early-spawn-preload.ts:6-9`는 별도 시험 프로세스의 `process.execPath`만 존재하지 않는 경로로 지정합니다. `Bun.spawn`이나 정리 함수를 성공 mock으로 바꾸지 않습니다.

`B/early-spawn-proof.ts:14-31`은 child 종료·출력을 함께 회수한 뒤 종료 1, signal 없음, ENOENT, 지정 missing executable, native 결과 없음, 잔여 root 없음에 실제로 단언합니다. green 로그 내부의 `1 fail`은 의도한 원래 spawn 오류이며, 이를 native 성공으로 합산하지 않았습니다.

## 3. 표준 진입·격리·실제 SDK 검토

| 요구사항 | 소스 및 실행 근거 |
|---|---|
| candidate-only 진입 | `C:23`에서 격리 root 생성 전에 `engine.binPath(runtimeHome())`로 SDK를 해석합니다. `src/engine/omo-ai.ts:37-42`는 표준 `ZGW_OMO_BIN` override를 우선합니다. |
| 외부 전용 변수 불필요 | `B/execution-command18.json:9`의 CLEAN 명령에는 candidate만 있고 외부 `ZGW_MANAGED_NATIVE_DIST`·gateway home 주입이 없습니다. 전용 값은 contract가 자기 child에만 전달합니다. |
| child 격리 | `C:26-35`는 HOME, TMPDIR, gateway home, cache, agent dir를 소유 root 아래로 제한한 명시적 환경을 만듭니다. 부모 환경 전체를 복사하지 않습니다. |
| suite 전역 보호 | fixture의 fetch 변경은 격리 child 안에서 일어납니다. 부모 suite의 HOME/fetch를 직접 바꾸지 않습니다. |
| 실제 SDK 단언 | `F:26,79-105,120-128`의 SDK session 생성, native session/input event, registered execute 연결을 직접 읽었습니다. fabricated ctx를 직접 전달하는 성공 stub이 아닙니다. |
| 기존 단언 유지 | `F:146-164`의 foreign context 거절, 실제 invocation/input 대응, provider 횟수, secret/proof 노출 검사, dispose 후 SDK 오류형 단언이 유지됩니다. |
| child 실패 전파·정리 순서 | `C:39-47`에서 child 종료와 stdout/stderr를 회수하고 exit 0을 요구합니다. 안쪽 finally에서 child 종료를 기다린 다음 바깥 finally가 root를 정리합니다. |
| 타입 검사 대상 | `tsconfig.json:16`은 `test`를 포함합니다. `package.json:57`의 typecheck는 실제 `tsc --noEmit`입니다. |

최종 native 원시 로그 `B/native-command18.log:25-35`:

```text
MANAGED_NATIVE_CLEANUP sessions=2 disposed=true roots=outer-command-owned
MANAGED_NATIVE_OWNED_ROOT_CLEANUP /private/tmp/zgw-managed-b1-command18-uNlAFo/tmp/zgw-managed-call.8VNaQy
1 pass
0 fail
2 expect() calls
WORK_EXIT=0
```

같은 로그 `:26`의 관측값은 다음과 같습니다.

```text
providerStarts=2
networkAttempts=0
foreignRejected=true
retiredErrorName=StaleExtensionContextError
modelSecretExposure=false
productionProvisioning=not connected
```

부모의 `2 expect()`만으로 SDK 검증량을 판단하지 않았습니다. child가 실행하는 fixture의 실제 단언을 별도로 대조했습니다.

설치 SDK 파일의 현재 SHA256도 로그와 일치했습니다.

```text
core/sdk.js
9e0a6d73d5bc29b3320b80b154d1fdd17b3bcd034583053811121e370e6199f3

core/extensions/runner.js
aacef7f1f8ddf081e9b09c9724557647b78e043f9cb1b283f1629769bdbfd621
```

`networkAttempts=0`은 fixture의 fetch 경계 관측입니다. OS 전체 네트워크 감사로 확대하지 않습니다. 실제 SDK를 사용하지만 provider는 기존 offline scripted provider이며, 생산 provisioning 증거는 아닙니다.

## 4. 입력 해시와 변경 범위

현재 HEAD는 다음과 같습니다.

```text
e52ed56c4e35b0df9db20bc988f86622ea90bf18
```

관련 제품·시험 파일은 기존과 같이 untracked additions입니다. 따라서 빈 tracked diff를 변경 없음의 증거로 사용하지 않았습니다. 현재 파일 전체와 과거 게이트·로그·해시를 대조했습니다.

직접 계산한 SHA256은 최종 manifest와 모두 일치합니다.

| 입력 | SHA256 |
|---|---|
| contract | `2fd9702837786447e9e1558bdbc64ea42ee3887c0740780c46d1f1d1f5ed6679` |
| native fixture | `c9eb4f56ed92940d5305ef4f1554b708f136fc3a7899bfe98baa83da42a26b53` |
| `src/agent/managed-call.ts` | `8e04d1f16aedd0b59fe1ff1ef9a9bffa57078ab8973f4196465e7500810eccc8` |
| `host/omo-bridge/managed-call.ts` | `a79e36370ae77600ee6999188f9128af22b63ee822d4cbffa42f03b2a90e0e6c` |
| unit guards | `640f2e35309d30ccbc679a6f7f61651c735645436becbcef2f48552b3f30fcef` |
| unit tests | `cc74687883345555cf21525f0f08586ac9695308f1805e4cb565cd89699c34c1` |
| mutation tests | `7ed87f404f63e0c9ddc12a2bcb8bae8c2d697e0d3db0b0a4fc9d563a818a44b9` |
| early-spawn preload | `6a3cb2eee64c55e17fcfbd8331431a81ebf05b396be74168486eb09a5c05f4b3` |
| early-spawn proof | `0ce960da89afe309485bfc07c89cd0b5776891246cfaf68f111c220e6bb384b3` |

contract의 command16 해시는 `4675f7a9f24998f3bc4d1c1bede28f59724e34ec6f7efedd6e2d9a7c79c8e576`입니다. 나머지 여섯 제품·시험 입력은 이전 수락 해시와 동일합니다. 따라서 기존 인증 unit32와 seed `3118504138`의 mutation10 수락을 유지합니다.

부모 계획·보충 계약·불변 승인 S의 현재 해시도 각각 기존 수락값 `49c01ba0…`, `9af1b014…`, `1cfefd5f…`와 일치했습니다. resource wrapper는 `c322bcce69fae1b787aa15e579731dfe63eaa69bd7190613ba0c6649de144248`과 일치했습니다.

## 5. 실행·자원·정리 증거

네 command18 로그의 PRE와 POST를 모두 읽었습니다.

| 실행 | UTC 관측 구간 | 결과 |
|---|---|---|
| early-spawn red | 2026-11-06 04:15:19–04:15:20 | 예상 실패 1, root 누수 1 |
| typecheck | 04:16:22–04:16:23 | 종료 0 |
| early-spawn green | 04:16:35 | proof 종료 0, 내부 ENOENT 종료 1 유지 |
| native | 04:17:08–04:17:11 | 1 pass / 0 fail, 종료 0 |

모두 실제 disk availability, memory pressure, swap, kernel pressure, fseventsd, 개별 큰 Node/Bun의 PID·PPID·RSS·CPU가 있습니다. aggregate나 현재 관찰을 과거 PRE/POST 대신 사용하지 않았습니다.

명령 manifest는 공유 heavy test 슬롯, 격리 검사 HOME/TMPDIR/cache, 300초 command bound와 360초 monitor deadline을 기록합니다. raw log에도 heavy wrapper와 각 검사 명령이 연결돼 있습니다.

정리 영수증의 04:17:50Z lsof 결과는 출력 없음·종료 1이며, 04:18:33Z Trash 명령은 각 root 종료 0입니다. 현재 파일 메타데이터를 독립 조회한 결과:

```text
outer suffix    /tmp 원본    Trash inode
zj4CLS          없음        334241150
oLBbD3          없음        334243673
lwtviZ          없음        334244405
uNlAFo          없음        334246816
Qutl9R          없음        334204960
```

네 command18 inode는 `cleanup-command18.json`과 일치합니다. 이전 `Qutl9R`도 부모 command16 정리 영수증의 inode와 일치합니다.

추가 확인:

```text
Trash/zgw-managed-call.vk0KfY   inode=334244427
Trash/zgw-managed-call.8VNaQy   inode=334246839
red outer root 내부 보존본     inode=334241172
```

red가 남겼던 내부 root는 삭제하지 않고 해당 outer root 안에 보존돼 있습니다. 정상·실패 후 내부 root는 Trash에 존재합니다.

과거 lsof와 monitor 종료는 생산자 영수증입니다. 검토자가 그 과거 관찰을 직접 수행했다고 주장하지 않습니다. 독립 확인한 것은 현재 원본 부재, Trash 존재·outer inode 일치, 실제 소스의 종료·정리 순서입니다.

## 6. remove-ai-slops / programming 직접 검토

제공된 skill 목록과 확인한 codemode skill 디렉터리에는 해당 두 skill이 없었습니다. 요청에 적힌 기준을 현재 contract, proof/preload, native fixture 및 두 제품 파일에 직접 적용했습니다.

| 기준 | 직접 판단 |
|---|---|
| 과도하거나 무용한 시험 | 인증 case를 추가하지 않았습니다. 증거용 early-spawn proof는 이전 실제 누수를 검출하는 좁은 실험입니다. |
| deletion-only·요청된 제거만 검사 | 삭제된 문자열이나 환경변수 이름의 부재를 검사하지 않습니다. 실제 child 오류와 파일시스템 잔여 상태를 검사합니다. |
| tautology | 같은 proof가 수정 전 실패하고 수정 후 통과했습니다. 성공값을 고정 반환하지 않습니다. |
| 구현 복제·과적합 | proof에 cleanup 구현을 복제하지 않았습니다. source 문자열·행 번호·중첩 try 모양을 기대값으로 고정하지 않습니다. |
| 불필요한 제품 추출 | B1 제품 변경이 없고, contract에 새 공용 helper나 상태 관리 계층을 만들지 않았습니다. |
| 불필요한 parsing·normalization | B1에 새 parser나 정규화가 없습니다. 기존 wire 검증을 수정하지 않았습니다. |
| 비결정성 | 실제 child 종료와 출력 완료를 기다립니다. 고정 sleep, polling, 통과할 때까지 재실행이 없습니다. |
| 타입 우회·오류 은폐 | 새 suppression, nullable child 우회, catch-and-swallow가 없습니다. 실제 ENOENT가 그대로 전파됩니다. |
| 범위·유지보수 부담 | 변경은 소유 root와 child 수명 관리에 한정됩니다. 신규 유지보수 blocker를 발견하지 않았습니다. |

이전 독립 코드 리뷰 `A/.../task-4/B1-review-command16.md`의 5절에는 같은 skill 관점과 overfit/slop 항목별 검토가 명시돼 있습니다. 새 `B/DoneClaim.md:70-85`의 자체 리뷰도 책임·경계·타입·helper·실패 가능한 검증·sleep·추출·문자열 고정을 다룹니다.

다만 새 자체 리뷰가 deletion-only·tautology·구현 복제 각각을 별도 명칭으로 모두 판정한 것은 아닙니다. 이번 직접 검토가 그 coverage 공백을 확인한 결과이며, 이전 입력의 리뷰를 새 입력의 승인으로 대체하지 않았습니다. 이를 별도 제품 결함으로 취급하지 않습니다.

## 7. 잔여 인터페이스와 증거 한계

**잔여 인터페이스**

`E/interfaces.md`와 채택된 `snapshot-boundary-accepted.md`에 따라 다음은 B1 밖에 남습니다.

- 생산 bind/handshake 및 live identity 조회
- 실제 resolver와 nonce custody
- logical operation/submission 원장 연결
- 최종 domain commit/release 재검사
- 확장 소비부 및 293/294 adapter 통합
- snapshot 구현, Store 계보·fence, T8 result/settle 연결

B1은 이들을 변경하거나 완료 처리하지 않습니다. snapshot RPC가 S8.3 HTTP proof를 대신하지 않는 경계도 유지됩니다.

**정확한 증거 한계**

1. 성공한 unchanged 명령은 재실행하지 않았습니다. 현재 해시·소스·완료 로그를 대조했으며, 새로운 시험이 필요한 모순은 발견하지 않았습니다.
2. TypeScript LSP 정의 조회는 설치 TypeScript 7.0.2에 `tsserver.js`가 없어 실패했습니다. LSP 통과를 주장하지 않으며 타입 근거는 실제 `tsc --noEmit` 종료 0입니다.
3. command18의 직접 FREEFORM `functions.apply_patch` 사용은 `runtime-command18.json:8-13`과 `DoneClaim.md:90-92`의 영수증에 명시돼 있습니다. 독립 tool-call transcript는 제공되지 않아 개별 patch 호출 자체를 재감사했다고 주장하지 않습니다.
4. 별도 manual-QA matrix/notepad 경로는 제공되지 않았습니다. `verification-command18.md`, 실행 manifest, raw logs와 본 보고서의 대조표를 사용했습니다.
5. Linux 정리 분기는 소스로 확인했으며 별도 Linux 실행 증거는 없습니다. 이번 제출·승인 대상은 기록된 macOS candidate 실행입니다.

## 8. 확인한 경로와 실제 실행 환경

직접 확인한 자료:

- `~/Developer/zigmini-gateway/.omo/evidence/agent-collaboration-292-managed-call-gate-review.md`
- `A/.omo/evidence/agent-collaboration-292/task-4/B1-review-command16.md`
- `A/.omo/evidence/agent-collaboration-292/executor-tool-block-command16.json`
- B의 `DoneClaim.md`, `runtime-command18.json`, `execution-command18.json`, `cleanup-command18.json`, `verification-command18.md`, `scope.json`, `parent-handoff.json`
- B의 기존 red/green 로그와 command18 네 raw log, proof/preload 전체
- C, F 및 두 managed-call 제품 파일 전체
- 기존 수락 제품·시험 7개와 proof 2개의 실제 해시
- engine candidate·runtime home 해석 코드, package scripts, tsconfig
- 부모 계획 CLEAN 구간, 보충 계약 소유권·인증 구간, 승인 S8.3, 채택 snapshot 경계, 준비문서의 자원 계약, resource wrapper
- 기록된 소유 root 및 Trash 목적지 메타데이터
- 로그가 지목한 설치 SDK/runner 해시

현재 검토자 환경에서 허용된 두 변수만 직접 조회한 결과:

```text
PI_PROVIDER=chatgpt-subscription
PI_MODEL=gpt-6-astra
```

이는 command18의 subscription 경로와 일치합니다. 선택된 계정 label은 노출되지 않았으며 계정 pin·복구를 주장하지 않습니다. 실제 사용량·비용도 노출되지 않았습니다. 이전 command16 API 실행 정보나 scripted fixture의 0 비용을 현재 검토자의 비용으로 사용하지 않았습니다.

검토자는 파일 작성, 코드 수정, 시험·모델 probe 재실행, 운영 접근, 다른 세션 조작, 계정·설정 변경, commit 또는 재위임을 하지 않았습니다.

**최종 판정: APPROVE / confirmed. B1의 표준 진입, child 격리, 실제 SDK 단언, 최종 typecheck, 초기 spawn 실패 및 outer 정리 요구가 충족됐습니다. blocker와 waiver는 없습니다.**
