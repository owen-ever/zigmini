# T3 command18 독립 검토 요청

**상태: 배정된 Store 계보·펜스와 artifacts 연결 증분은 검토 준비 완료다.
T3 전체, native/external 수락, 협업 전체 완료를 주장하지 않는다.**

## 변경과 정확한 기준

작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-artifacts-5b22e7fc`.
브랜치: `feat/collaboration292-artifacts-5b22e7fc`.
기준 commit: `e52ed56c4e35b0df9db20bc988f86622ea90bf18`.
변경은 모두 미커밋이며 commit/merge/push/version/형제 수정은 없다.

- **CONFIRMED** `src/store.ts:1428-1477`: 직접 입력, 실제 raw/held release,
  consumed child reply의 파일 및 text-only 입력 계보를 기존 기록에서 계산한다.
  release는 원 reader binding과 연결하며 fresh held continuation도 원 execution에 귀속된다.
  과거 owner 턴·미소비 child·단순 reader 시작은 포함하지 않는다.
  뒤늦은 grant revoke는 이미 노출된 입력을 지우지 않는다.
- **CONFIRMED** `src/store.ts:1486-1497`: 같은 prepare transaction에서
  모든 명시 결과의 class와 정렬·중복 제거한 inputArtifactIds를 고정한다.
  producedBy는 기존 검증된 binding에서 생성한다.
- **CONFIRMED** `src/store.ts:1093-1097`: 관리 outputs의
  begin/claim/seal/admission에서 같은 서버 계보를 재검사한다.
  무관한 ordinary source와 선행 commit된 독립 사본은 유지한다.
  `src/agent/artifacts.ts:44-54`의 직접 입력 전용 중복 검사를 제거했다.
- **CONFIRMED** `src/store.ts:1536`: raw/held 공통 실행 검사에
  result_preparing fence를 추가했다. late scanner도 freeze를 waiting_owner로 되돌리지 못한다.
  기존 실행 요청 resolver, authority/lifecycle/binding CAS와 T8 prepare 반환값은 유지했다.

최종 파일 SHA256/blob, 새 시험 목록과 크기는 `command18-inputs.json`이다.
Store SHA256은 `49b3b9084b7bbd3385fa93f0cd5c37a2d7f08f25456ed2c6e04a148224403b8d`,
artifacts SHA256은 `40c3dcd26594d93559bad992ffb3a921f48be6031b1b719ab7c07d3b4d75356f`다.
파일 blob은 미커밋 내용 식별자이며 Git 객체를 쓰지 않았다.

## 직접 검증

| 검사 | 실제 결과 | 근거 |
| --- | --- | --- |
| 수정 전 새 Store 사례 | 7 pass / 12 fail. 그중 11건은 제품 assertion, fresh=true 1건은 fixture binding 결함 | `command18-red.log` |
| fixture 수정 뒤 해당 한 사례 | source_copy가 scoped_document가 아닌 실제 제품 실패 1건 | `command18-fresh-red.log` |
| 변경 Store + artifacts | 새 계보/fence19 + 기존 artifacts23 = 42 pass / 0 fail | `command18-checks.log:7-73` |
| 실제 파일 연결 + 기존 영향 Store 사례 | 새2 + 기존9 = 11 pass / 0 fail | `command18-checks.log:75-128` |
| 최종 타입 | `tsc --noEmit`, exit0 | `command18-type-final.log`, 04:32:08Z~04:32:09Z |
| 실제 소스 변이 | seed2787013236, created8/killed8/survivors0/equivalent0 | `command18-mutation.json`, `command18-mutation-resources.log` |
| 자체 자원 정리 | 소유 root10, lsof 열린 handle0, wrapper 종료, Trash exit0 | `command18-cleanup-first.log`, `command18-cleanup-final.log` |

변이 감시 비율은 행동 검출8/22다. 그중 명시 assertion 실패만 보수적으로 세어도
7/22=31.8%로 20%를 넘는다. 나머지 하나는 ordinary source의 실제 잘못된 정책 거절이다.
compiler/import/crash/timeout을 kill로 세지 않았다. 실제 변이 before/after와
원 monitor 결과의 배열 일치, 최종 입력 manifest와 측정값의 일치를 대조했다.

실제 artifact 서비스로 bytes를 봉인하고 terminal commit 뒤 requester readback을 확인했다.
scoped output의 source materialization은 null이며, provider promise barrier 중
scoped release가 먼저 오면 accepted artifact/recipient grant가 생기지 않는다.
fixture export metadata는 실제293 exporter의 성공 증거가 아니다.

열린 held dependency는 prepare 자체를 막는다. 따라서 정상 Store 전이로 불가능한
“열린 hold와 선행 성공 freeze” 상태를 강제로 만들지 않았다.
raw freeze의 최종 release 거절, freeze 뒤 hold 생성 거절,
원/fresh held release 계보, 기존 held parent cancellation fence를 각각 검증했다.
최종 held release도 동일 공통 실행 검사로 fence된다.

## 실패 보존과 재사용

변이 첫 실행의 `mutation_anchor_missing:direct-input`은 기존 loop와 anchor가 충돌한
fixture 결함이었다. 고유 anchor만 수정했고 후보/판정 조건을 완화하지 않았다.
`command18-mutation-attempt1.log`를 보존한다.
pressure2로 검사 시작 전에 끝난 두 명령도
`command18-pressure-block.log`, `command18-type-final.log`에 PRE/POST와 함께 보존한다.
정상 pressure 신호 뒤에만 실행했고 gate를 우회하지 않았다.

원래 아홉 입력은 수정 전 accepted evidence 해시와 모두 같았다.
변경 없는 API/files53, 기존 T1/T2와 seed3354745756의 과거 수락 범위를 재사용했다.
이번 Store 증거로 확대하지 않았다. 기존 모든 실패 파일은 보존했다.
부모 command13이 정리한 origin6 roots는 다시 건드리지 않았다.

모든 heavy 명령은 부모 resource-observed.sh의 실제 PRE/POST
disk/fseventsd/개별 Node·Bun/memory/swap/pressure를 남겼다.
정확한 clean env 템플릿·명령별 root·monitor·exit는 `execution-command18.json`이다.
운영 DB/runtime, 브라우저, 외부 모델, 별도 SDK 세션은 쓰지 않았다.
공유 heavy slot 외 테스트 home/cache는 각각 격리했다.
node_modules 링크는 기존 로컬 untracked 상태이며 target을 수정하지 않았다.

## 결정·자가 검토

선택: 새 taint DB나 권한 프레임워크 대신 기존 실행·release·reply 기록을 합친다.
같은 root 전체를 scoped로 넓히는 대안은 미소비 child와 ordinary source를 잘못 차단하므로 쓰지 않았다.
child ancestry는 Store의 기존 무순환 계약을 따르며 고정 깊이 제한을 추가하지 않았다.

1. 책임: Store는 거래 안의 계보·fence, artifacts는 bytes 봉인·사본을 소유한다.
2. 입력 경계: 새 외부 입력이나 public schema가 없다. 읽는 JSON은 기존 Store writer의 내부 기록이다.
3. variant: 새 direction 분기는 collaborationNever로 끝나는 switch다.
4. 타입 탈출: 새 any/cast/non-null/suppression은 없다.
5. 방어 계층: 기존 binding/grant/epoch 검사를 재사용하고 중복 직접 입력 검사는 제거했다.
6. helper: deriveOutputLineage는 prepare와 stage 두 소비자가 공유한다.
7. 시험: 수정 전 제품 실패와 수정 후 동일 사례 성공, 실제 소스 변이를 보존했다.
8. 인수: 새 helper/fixture는 세 인수 이하다.
9. 중복 확인: authored patch 성공 직후 재읽기나 삭제 후 재조회는 하지 않았다.
10. 이름: 새 부정형 상태 이름은 없다.
11. 로그: 생산 로그를 추가하지 않았다. 시험 출력은 seed/변이/자원 증거용이다.

새 파일 최대 pure LOC는173이다. 기존 Store는3639다.
명시된 최소 Store hunk 범위가 전면 분리보다 우선하므로 Store 전체 refactor는 하지 않았다.
LSP는 설치 TypeScript의 tsserver.js 부재로 시작하지 못했고 Biome도 없다.
이를 숨기거나 의존성을 설치하지 않고 실제 typecheck exit0으로 타입을 확인했다.
`git diff --check`는 통과했다. 독립 리뷰 승인은 아직 없다.

## 남은 실제 선행조건과 인계

접점표: `command18-interfaces.md`. 각 행에 P/N/S/K 해시, BASE와 실제 파일 SHA,
제공자/소비자, 경로·이벤트·데이터, 호환·수정 소유자 및 검증 사례를 적었다.
상세 설명은 갱신한 `integration-boundary.md`를 따른다.

- T4: 단일 채택 SnapshotResult export 및 실제 `zgw.agent_snapshot` 생산자가 필요하다.
  현재 T3 트리에는 `host/omo-bridge/agent-collaboration.ts`가 없다.
  authenticated ticket, immutable claim/complete receipt, 동일 SDK queue와 actual execute를
  제공해야 native 소비·writer/snapshot 경합을 수락할 수 있다. 별도 schema/stub는 만들지 않았다.
- T9: 실제 lifecycle/admission lease와 exact quiescence 포트가 필요하다.
- 293: selected export metadata/bytes 및 같은 transaction eligibility,
  bounded text/pages/OCR reader와 실제 PDF sentinel/coverage/release callback이 필요하다.
- 294: 실제 authority/access/outcome/revoke-all 제공자가 필요하다.
- T8: durable result intent, 예약된 동일 resultId와 실제 native settle 뒤 terminal commit 연결이 필요하다.

이는 미제공 native/external 수락 목록이지 Store/files 구현을 미룬 사유가 아니다.
B1 형제 작업은 수정하거나 기다리지 않았다.
원 승인 계획 100%와 최종 독립 게이트는 유지한다.
이 DoneClaim의 완료 범위는 **command18 배정 컴포넌트의 구현·직접 증거·정리 및 검토 준비**뿐이다.
