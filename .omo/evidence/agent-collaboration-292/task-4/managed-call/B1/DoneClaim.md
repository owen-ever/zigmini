# B1 command18 완료 주장

**판정: B1 초기 spawn 정리 수정과 필요한 검증·정리를 완료했습니다. 독립 검토 제출 준비 상태입니다.**
독립 검토 승인, 전체 T4 완료 또는 운영 managed-call 연결 완료를 주장하지 않습니다.

## 변경과 원인

CONFIRMED: 수정 전 실제 `Bun.spawn` ENOENT에서 root 하나가 남았습니다.
`early-spawn-red-command18.log:34-48`이 실제 실패와 잔여 root를 기록합니다.
기존 contract는 root와 child를 만든 뒤 try에 진입했으므로 spawn 자체의 예외가 finally를 우회했습니다.

`test/contract/agent-collaboration-managed-call.test.ts:24-59`에서 root 정리를 바깥 finally,
성공적으로 만든 child의 종료를 안쪽 finally로 분리했습니다.
이제 spawn이 throw해도 root 정리를 수행하고 원래 오류를 전파합니다.
child가 있으면 종료를 기다린 뒤 root를 정리합니다.
nullable child 상태, 테스트 전용 제품 옵션, 새 공통 helper를 추가하는 대안 대신 중첩 수명을 사용했습니다.

수정한 제품/시험 파일은 이 contract 하나입니다. 실제 native fixture와 인증 제품, unit·mutation 파일은 그대로입니다.
기존 parent patch와 모든 이전 red/green·실패 기록을 보존했습니다.
이 증분은 기존 테스트 case를 유지하며 B1 폴더 안에 한정된 실패 주입 proof만 추가합니다.

## 최종 입력과 실행 증거

최종 contract SHA256:
`2fd9702837786447e9e1558bdbc64ea42ee3887c0740780c46d1f1d1f5ed6679`.
수정 전 SHA256:
`4675f7a9f24998f3bc4d1c1bede28f59724e34ec6f7efedd6e2d9a7c79c8e576`.

`execution-command18.json`에 실제 명령 template, 각 실행의 root·시간·종료 코드·monitor,
최종 소스 7개와 proof 2개의 해시를 묶었습니다.
최종 대조에서 contract만 변경됐고 다른 여섯 파일은 command16 해시와 일치했습니다.
최종 입력에서 typecheck와 정상 native는 각각 한 번 실행했고 이후 source를 바꾸지 않았습니다.

| 검증 | 실제 결과 | 증거 |
|---|---|---|
| 수정 전 early-spawn | 실제 ENOENT, 내부 test 종료 1, 누수 root 1, proof 종료 1 | `early-spawn-red-command18.log` |
| 수정 후 early-spawn | 같은 실제 ENOENT와 내부 test 종료 1 유지, 누수 root 0, proof 종료 0 | `early-spawn-green-command18.log` |
| 최종 typecheck | `bun run typecheck` / `tsc --noEmit`, 종료 0 | `typecheck-command18.log` |
| 최종 표준 candidate native | 1 pass / 0 fail, 종료 0, SDK session 2개 dispose | `native-command18.log` |

실패 주입 proof는 별도 test 프로세스의 execPath만 존재하지 않는 파일로 지정합니다.
`Bun.spawn`과 root 정리 코드는 실제 구현을 실행합니다. green 로그 안의 1 fail은 의도한 ENOENT 전파이며,
proof는 이 종료 1과 누수 0을 함께 단언한 뒤 종료 0이 됩니다. native 성공으로 둔갑시키지 않았습니다.

정상 native는 설치된 SDK `5.1.51-zgw.4`와 기존 scripted provider를 사용했습니다.
`providerStarts=2`, `networkAttempts=0`, `foreignRejected=true`,
`retiredErrorName=StaleExtensionContextError`, `modelSecretExposure=false`를 기록했습니다.
`networkAttempts`는 fixture의 fetch 경계 관측이며 OS 전체 네트워크 감사는 아닙니다.
유료 테스트 inference는 없었습니다.

모든 heavy 실행은 부모 `resource-observed.sh`, 공유 heavy test 슬롯 하나, clean env,
격리 HOME/TMPDIR/cache, 표준 `ZGW_OMO_BIN` candidate를 사용했습니다.
각 로그에는 실제 PRE/POST disk, fseventsd, 개별 큰 Node/Bun, memory pressure와 swap이 있습니다.
unit32와 mutation10(seed `3118504138`)은 이전 수락을 유지하고 다시 실행하지 않았습니다. T2와 무관한 시험도 실행하지 않았습니다.

## 정리

CONFIRMED: `cleanup-command18.json`에 소유 outer root 4개의 inode와 이동 전 `lsof` 결과를 기록했습니다.
2026-11-06 04:17:50Z에 모두 열린 핸들 출력이 없었고 `lsof` 종료는 1이었습니다.
소유 contract/proof를 실행하는 Bun/Node 프로세스도 없었습니다.
04:18:33Z에 네 root 각각의 `/usr/bin/trash` 종료 0을 확인했습니다.
red에서 남긴 내부 root도 outer root 안에 보존한 채 Trash로 옮겼습니다.
소유 실행·정리 핸들 `bash_1`부터 `bash_6`까지 모두 종료했습니다.
기존 `Qutl9R` root는 부모의 정리 영수증만 참조했으며 다시 삭제하거나 이동하지 않았습니다.

정상 내부 root는 기존 contract가 child.exited를 기다린 뒤 Trash로 이동했습니다.
초기 실패 내부 root는 native child가 만들어지지 않은 상태에서 outer finally가 이동했습니다.
내부 root 이동 전에 별도 lsof 감사를 수행했다고 주장하지 않습니다.

## 자체 코드 검토

1. 단일 책임: contract는 native 계약 실행의 격리 수명을 담당합니다. 순수 코드 52행입니다.
2. 경계: 외부 입력이나 인증 계약 변경이 없습니다. 기존 환경 경계와 native 단언을 유지했습니다.
3. variant: tagged union 분기나 새 enum 분기를 추가하지 않았습니다.
4. 타입 우회: 새 any, assertion cast, non-null assertion, 오류 suppression이 없습니다.
5. 방어 계층: nullable child 검사나 catch-and-swallow를 추가하지 않았습니다.
6. 일회용 helper: 소스에 새 helper를 만들지 않았습니다.
7. 실패 가능한 검증: 같은 proof가 수정 전 누수로 실패했고 수정 후 통과했습니다.
8. 인자: 새 함수나 인자 묶음이 없습니다.
9. 중복 확인: 제품 정리 동작 뒤 중복 조회를 추가하지 않았습니다. proof의 잔여 root 관측은 검증 대상입니다.
10. 이름: 기존 이름을 유지했고 부정형 이름을 추가하지 않았습니다.
11. 로깅: 기존 contract 로그를 유지했습니다. B1 proof만 기계 판독 가능한 실행 결과를 출력합니다.

증거 스크립트는 각각 7행(preload), 31행(proof)입니다.
고정 sleep, 통과할 때까지 재실행, 제품 코드 추출, native 단언 약화, 소스 문자열 고정 시험이 없습니다.

## 실행 환경과 한계

실제 `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`입니다.
직접 노출된 FREEFORM `functions.apply_patch`에 literal patch를 전달했고
첫 저작은 `runtime-command18.json`이었습니다. 이후 모든 source/evidence 저작도 같은 직접 도구를 사용했습니다.
선택 계정 label은 알 수 없으며 계정 복구를 주장하지 않습니다.

TypeScript LSP는 설치된 TypeScript 7.0.2에 `tsserver.js`가 없어 초기화에 실패했습니다.
JSON용 biome LSP도 설치되지 않았습니다. 실제 repository typecheck는 통과했습니다.
B1 evidence 스크립트는 Bun 실행으로 검증했으며 repository tsconfig 범위 밖입니다.
의존성·전역 설정·인증·pin을 변경하지 않았고, commit/merge/push 및 운영 접근을 하지 않았습니다.

## 인계 경계

대조한 부모 검토는
`~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/evidence/agent-collaboration-292/task-4/B1-review-command16.md`입니다.
B1-CLEANUP-EARLY, B1-TYPECHECK, B1-CLEANUP-OUTER, B1-READINESS에 대응하는 증거를 위에 제공합니다.
제품 접점 변경이나 293/294 충돌은 이 증분에서 만들지 않았습니다.
기존 접점표 `../interfaces.md`와 부모의 채택된 snapshot 경계는 그대로입니다.
남은 생산 bind/handshake, identity 조회, resolver/nonce custody, logical operation 연결,
최종 domain 검사와 소비부 통합은 B1 밖의 기존 의존성입니다.
부모는 이 최종 해시와 증거를 독립 검토에 제출할 수 있습니다.
