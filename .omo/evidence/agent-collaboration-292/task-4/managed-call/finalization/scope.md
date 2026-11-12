# 공통 managed-call 증분 최종 확정 범위

이 문서는 확정 입력과 검증 계획입니다. 보안검사 성공 또는 커밋 완료 영수증이 아닙니다. 최종 결과는 커밋 뒤 작성하는 `../finalization.json`에 기록하며 그 파일은 스테이징하지 않습니다.

## 확인한 입력

- 작성 트리: `~/Developer/zigmini-gateway-wt/collaboration292-managed-call-5b22e7fc`.
- 브랜치: `feat/collaboration292-managed-call-5b22e7fc`.
- 기준: `e52ed56c4e35b0df9db20bc988f86622ea90bf18`.
- 부모 지침: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/ulw-execute/managed-call-finalization-command18.md` 전체를 읽었습니다.
- 현재 계획 SHA256: `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`.
- 보충 계약 SHA256: `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae`.
- 승인 S SHA256: `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
- 자원 래퍼 SHA256: `c322bcce69fae1b787aa15e579731dfe63eaa69bd7190613ba0c6649de144248`.
- 최초 확정 시 `../B1/execution-command18.json`의 제품·시험 7개 및 proof 2개는 모두 일치했습니다. 재개 입력에서는 아래 합성 fixture 표현 수정으로 guard 한 파일의 SHA256만 바뀌었고, 나머지 8개와 계획·보충 계약·승인 S·자원 래퍼는 일치합니다.
- 최종 contract SHA256은 `2fd9702837786447e9e1558bdbc64ea42ee3887c0740780c46d1f1d1f5ed6679`입니다. 이전 execution.json과 command16의 contract 해시는 역사적 입력이며 현재 입력으로 쓰지 않습니다.
- 설치 SDK/runner의 현재 SHA256은 각각 `9e0a6d73d5bc29b3320b80b154d1fdd17b3bcd034583053811121e370e6199f3`, `aacef7f1f8ddf081e9b09c9724557647b78e043f9cb1b283f1629769bdbfd621`이며 승인 로그와 일치합니다.

## 재사용한 승인과 실행

기존 공통 인증 검토 원문은 `~/Developer/zigmini-gateway/.omo/evidence/agent-collaboration-292-managed-call-gate-review.md`입니다. SHA256은 `6dfa1276f1f23e994732366aa47fa98f4663d91d2f4b24735b3de9394f37135f`입니다. 원 판정 REJECT/NeedsFix를 APPROVE로 고치지 않습니다. 그 보고서는 두 인증 모듈의 행동을 수락했지만 표준 CLEAN 진입에 맞지 않는 신규 contract 시험 B1 하나를 차단으로 남겼습니다.

해당 차단의 최종 독립 닫힘은 `../B1/verification-independent-command18.md` 전체입니다. 검토자는 `st_01a1af16`, 판정은 APPROVE/confirmed, blockers는 빈 배열입니다. 이 파일의 SHA256은 `0b2a4e3b2ecc233ab4d848e85bf18e1572946011db6f3804b431930f7e90ba91`입니다. 그 승인은 B1 시험 준비·격리·정리 범위이며 기존 인증 helper 수락을 유지합니다. 전체 T4 승인이 아닙니다.

| 재사용 검사 | 입력과 실제 결과 |
| --- | --- |
| helper unit | `../security-fixture/unit.log`: 수정된 현재 guard 입력, 32 pass / 0 fail / 종료 0 |
| 실제 source mutation | `../mutation.json`, `../mutation.log`: seed3118504138, 생성 10 / killed 10 / survivor 0 / timeout 0 / equivalent 0. 제품·driver 불변과 guard의 입증된 실행 동등성을 근거로 재사용 |
| 최종 native contract | `../B1/execution-command18.json`, `../B1/native-command18.log`: 최종 contract 입력, 실제 설치 SDK, 1 pass / 0 fail, 종료 0 |
| 최종 타입 | `../security-fixture/typecheck.log`: 수정된 현재 guard 입력, tsc --noEmit, 종료 0. B1 최종 타입 기록도 보존 |
| 초기 spawn 실패 정리 | `../B1/early-spawn-red-command18.log`와 green 로그: 원래 ENOENT 종료 1 유지, root 누수 1에서 0으로 감소, proof 종료 1에서 0 |
| 기존 소유 자원 | `../cleanup.json`, `../B1/cleanup-command18.json`, 독립 B1 보고서: 과거 open-handle/종료 영수증과 독립 Trash inode 대조를 재사용 |

검증 입력의 모순은 발견하지 않았습니다. 따라서 성공한 단위·native·타입·변이 시험을 재실행하지 않습니다. 기존 NOT_READY, REJECT, type 오류, 초기 mutation 기록과 red 실패를 보존합니다. LSP가 동작했다는 주장은 하지 않습니다. 기존 타입 검사는 실제 tsc 결과입니다.

## Command18 재개와 해소된 fixture 차단

2026-11-06T05:06:35.005Z에 실제 실행 환경에서 `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`를 확인했습니다. 계정 label은 알 수 없습니다. 계정·pin·설정·모델 probe는 수행하지 않았습니다.

`security-blocker.json`과 `security-scan.log`는 최초 tree `f3688c9e5d2d68a8123d03f2e1afca77af3916f9`의 보안 실패를 보존한 역사적 기록입니다. 그 `authorization` 1건은 별도 작성자가 시험의 합성 입력 표현만 수정했고, 새 guard SHA256은 `b172c848f814e8f3d9f9370187fb058d8373fd32866f95c3023378810ee10c3c`입니다. 입력 객체·값·9개 malformed 사례·`invalid_proof` 단정의 실행 동등성은 독립 검토로 확정됐습니다. 이번 finalizer는 제품·시험·scanner·설정을 수정하지 않습니다.

최신 독립 판정은 `../security-fixture/verification-independent-command18.md`, 검토자 `st_01a1af30`, APPROVE/confirmed, blockers 없음입니다. SHA256은 `c4b91de51cca1570f1e513b2833e68fd7372d12cdf5715e3c789d9c09bd68ae5`입니다. `verification-ready.json`의 모든 소스·unit·type·보안·cleanup·이전 실패 해시와 최종 작업 DoneClaim 해시 `3f21e30242cd503b611a4261805b743736a2982205b847ed28dcfc2c38f87b42`를 실제 파일과 대조했습니다.

수정 작성자가 검사한 50개 경로의 tree `69e0dbc64dad3069b274aafbba73332efc54b11a`와 재개 시작 index가 일치합니다. 그 검사는 baseline revision 4/verified, 종료 0/발견 0이며 현재 최종 제안 tree의 검사를 대신하지 않습니다. 그때 index의 DoneClaim은 검사 전 초안이었으므로, 이번에는 검토된 최종 작업 DoneClaim과 보안·cleanup·ready·독립 검토 영수증을 stage합니다. `review-pending.md`의 이전 NOT_READY도 보존합니다. 각 역사적 문서의 당시 대기 상태를 현재 차단 또는 완료로 해석하지 않습니다.

이전 두 scan의 POST pressure 2와 이후 별도 cleanup의 pressure 1은 원래 시각 그대로 보존합니다. 새 heavy 작업은 기존 자원 래퍼가 실제 PRE pressure 1을 확인할 때만 실행합니다. 마지막 최종 tree 검사 결과와 commit/tree/cleanup은 커밋 후 `../finalization.json`에만 기록합니다.

## 선언한 제안 경로

제품·직접 시험은 아래 7개 신규 파일만 포함합니다.

1. `src/agent/managed-call.ts`
2. `host/omo-bridge/managed-call.ts`
3. `test/unit/managed-call.guards.ts`
4. `test/unit/managed-call.test.ts`
5. `test/fixtures/managed-call-native.ts`
6. `test/contract/agent-collaboration-managed-call.test.ts`
7. `test/mutation/managed-call.test.ts`

문서는 `CHANGELOG.md` Unreleased 한 항목과 `docs/patch-notes-next.md`의 개선292 공통 helper 상태·한계만 변경합니다.

이 문서의 상위 `managed-call/` 아래 기존 증거는 다음 명시 경로를 포함합니다.

- `DoneClaim.md`, `cleanup.json`, `dispatch.json`, `execution-partial.json`, `execution.json`, `interfaces.md`, `mutation.json`, `native.json`, `scope.md`.
- `B1/DoneClaim.md`, `B1/cleanup-command18.json`, `B1/early-spawn-preload.ts`, `B1/early-spawn-proof.ts`, `B1/execution-command18.json`, `B1/parent-handoff.json`, `B1/runtime-command18.json`, `B1/scope.json`, `B1/verification-command18.md`, `B1/verification-independent-command18.md`.
- 강제 추가할 기존 raw 경로: `unit-initial.log`, `unit.log`, `native-initial.log`, `native-before-retirement.log`, `native.log`, `typecheck-failure.log`, `typecheck-before-retirement.log`, `typecheck.log`, `mutation-initial.log`, `mutation.log`, `B1/red.log`, `B1/green-parent.log`, `B1/early-spawn-red-command18.log`, `B1/early-spawn-green-command18.log`, `B1/typecheck-command18.log`, `B1/native-command18.log`.
- 이번 authored 증거: `finalization/runtime.json`, `finalization/scope.md`.
- 수정 증거: `security-fixture/DoneClaim.md`, `security-fixture/input-mapping.json`, `security-fixture/verification-ready.json`, `security-fixture/verification-independent-command18.md`, `security-fixture/review-pending.md`.
- 수정 증거의 명시 raw 경로: `security-fixture/unit.log`, `security-fixture/typecheck.log`, `security-fixture/security-scan.log`, `security-fixture/cleanup.log`.
- 최초 실패 보존: `finalization/security-blocker.json`, `finalization/security-scan.log`.

위 명시 경로 57개만 개별 stage합니다. 재개 시작의 50개 경로를 모두 보존하며, 검토된 DoneClaim 최종본과 이 범위 문서를 최신 상태로 반영합니다. `node_modules`, 다른 작업 상태와 부모 트리는 포함하지 않습니다. 마지막 보안 실행 결과·정리·commit/tree/path-set은 자기참조를 피하기 위해 커밋 뒤 미스테이징 `finalization.json`에만 기록합니다. 검사 후 커밋할 파일 집합을 늘리지 않습니다.

## 최종 검사와 정리 계획

실행자는 지정 트리의 최종 index/worktree 파일 일치와 경로 집합을 확인합니다. 제품·시험·문서의 `git diff --cached --check`를 raw 증거와 별도로 기록하며 과거 raw 공백은 수정하지 않습니다.

필수 실행은 `./bin/zigmini scan . --json` 한 번입니다. 실제 HOME, USER, LOGNAME과 기본 baseline/revision lookup을 보존한 clean env를 사용합니다. `ZGW_SECURITY_BASELINE_FILE`, `ZIGMINI_PRIVATE_STRINGS`, 격리 ZGW_PORT, 합성 기준, exemption은 설정하지 않습니다. cache/TMPDIR만 새 소유 root로 격리합니다. 기존 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --`와 부모의 전체 `resource-observed.sh`를 사용하며 명령 상한은 300초입니다. 완료 subscription을 시작 때 등록합니다. 실제 PRE/POST의 disk, fseventsd, 개별 Node/Bun, memory, swap을 보존합니다.

통과 기준은 최종 제안 경로의 보안검사 종료 0·발견 0, 실제 기본 baseline/revision 확인, 자원 관측 완료입니다. 운영 DB는 열지 않으며 운영 서비스를 시작·정지·교체하지 않습니다. 기본 기준 읽기와 revision 읽기 전용 요청, 공용 heavy-slot 소유권만 사용합니다.

명령 종료 뒤 정확한 소유 root의 프로세스·open handle 부재를 확인하고 `/usr/bin/trash`로 그 root만 옮깁니다. 원본 부재와 Trash inode를 확인합니다. 영구 삭제는 하지 않습니다. 커밋 전에 모든 소유 실행·monitor가 종료되어야 합니다.

## 제공 경계

접점표는 `../interfaces.md`를 재사용합니다. 그 파일의 미커밋·독립 확인 전 상태는 역사적 기록이며 최신 제공 SHA는 커밋 후 영수증으로만 정합니다.

| 제공자 / 소비자 | 참조 계획 / 구현 | 계약과 호환성 | 충돌·수정 소유자 / 검증 |
| --- | --- | --- | --- |
| 292 공통 모듈 / 후속 bridge adapter | S `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`; bridge `a79e36370ae77600ee6999188f9128af22b63ee822d4cbffa42f03b2a90e0e6c` | `buildManagedCallProof`; trusted native manager와 현재 실행 신원 및 요청 bytes | 제품 변경·계약 충돌 없음; 실제 SDK foreign/retired 부정 증거 재사용 |
| 292 공통 모듈 / 후속 gateway adapter | 같은 S; gateway `8e04d1f16aedd0b59fe1ff1ef9a9bffa57078ab8973f4196465e7500810eccc8` | `verifyManagedCall` / `VerifiedManagedCall`; 원자 nonce claim 동기 포트, 자원 권한 미포함 | 제품 변경·계약 충돌 없음; unit32·mutation10 재사용 |
| 공통 helper / 292·293·294 연결 담당 | 현재 계획 `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`; 외부 상대 계획은 기존 접점표의 293 `0e231d6f`, 294 `9c9f264c` | 생산 provisioning, live identity, resolver/nonce custody, logical operation 원장, domain 최종 재검사와 소비부는 미연결 | 후속 연결은 각 소유자와 부모 책임; 이번 증분에서 상대 구현을 재검토하거나 전체 통합 합격으로 선언하지 않음 |

커밋은 한 개의 focused local commit만 만들며 author/committer는 owen-ever로 지정합니다. Co-authored-by, merge, push, dev/main 변경과 버전 변경은 없습니다.
