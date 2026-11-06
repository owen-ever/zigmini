# T3 플랫폼 경계 수정 완료 주장

**판정: CONFIRMED — 이 플랫폼 회귀 수정만 완료.**

`fullT3:false`, `E2E:false`, `deployed:false`, `committed:false`.

## 결과와 실제 실패

기존 Ubuntu 시험 진입점이 새 파일 코어의 Darwin 전용 top-level dlopen 때문에 깨지는 회귀를 수정했다. 원본은 실제 Ubuntu 24.04/glibc 2.39/Bun 1.4.3에서 `ERR_DLOPEN_FAILED`, syscall `dlopen`, errno `0`으로 실패했다. API 37개 사례와 artifacts 파일 등록이 막혔고 files 16개만 통과했다. 동일 이미지·Bun·세 시험 파일은 수정 뒤 76 pass / 0 fail이다.

근거: `linux-before.md`, `raw-index.md`의 Ubuntu 원본·수정 후 전체 로그. 기존 독립 승인은 macOS 로컬 범위였으며 Linux 호환성 증거로 확대하지 않았다.

## 변경 범위

- `src/agent/file-core.ts:10-31`: Darwin과 Linux/glibc의 실제 libc·errno·rename 심볼과 AT_FDCWD/배타 flag 선택.
- `file-core.ts:35,42,193,216`: 선택한 네이티브 경계 사용. public class/ports와 결과/provenance 형태는 동일하다.
- `test/mutation/agent-collaboration-artifacts.test.ts:22,39`: 배타 publication flag를 0으로 바꾸는 실제 소스 변이를 필수 표본으로 추가. 총 9개 상한을 유지한다.
- `docs/patch-notes-next.md` 개선292에 이 회귀 상태 한 줄.
- 증거는 이 `task-3/platform/`에 기록했다. 전체 원시 출력은 `raw-index.md`가 가리키는 tool-owned 아티팩트에도 보존한다.

Store 계보, artifacts provider, API 로직, auth/B1, workflow/runner OS, package supportedOS, 설치 런타임은 수정하지 않았다. `git status`의 Store/API 등 기존 변경은 부모의 선행 작업이다. 현재 Store/artifacts/API 및 기존 시험 해시는 선행 manifest와 일치한다. `inputs.json`에 현재 입력과 기준을 고정했다.

## 선택한 결정

한 공통 알고리즘에서 네이티브 syscall 선택만 바꿨다. Darwin은 `renameatx_np(RENAME_EXCL=4)`, Linux/glibc는 `renameat2(RENAME_NOREPLACE=1)`을 쓴다. 지원하지 않는 syscall/filesystem은 오류로 끝난다.

경로 검사 후 일반 rename, mutex, libc 추측 탐색, Linux skip, CI OS 교체는 선택하지 않았다. 이 대안들은 원자 비덮어쓰기 계약을 잃거나 기존 시험 환경을 회피한다. ABI 원문과 근거는 `abi.md`에 있다.

`function component`부터 파일 끝까지의 원본/수정본을 대조했다. 두 rename 호출의 함수 별칭과 flag 이름을 제외하면 완전히 같다. no-follow root/조상/최종 fd, regular+nlink1, bounded same-fd read, 전후 identity, fsync와 배타 publication/Trash를 약화하지 않았다.

## 실행 증거

| 검사 | 실제 환경·입력 | 결과 |
| --- | --- | --- |
| 수정 전 영향 시험 | Ubuntu 24.04 arm64, Bun1.4.3, 원본 core `0431f7e2…` | exit1, 16 pass / 38 fail / 1 error |
| 수정 후 같은 시험 | 같은 Ubuntu/Bun, core `c7cda9f2…` | exit0, 76 pass / 0 fail, 204 expect |
| macOS 영향 시험 | Darwin arm64, Bun1.4.2, 같은 수정본 | exit0, 76 pass / 0 fail, 204 expect |
| 저장소 타입 검사 | `bun run typecheck` → `tsc --noEmit` | exit0 |
| 한정 실제 소스 변이 | seed2699515350, 12개 후보 중 9개 | killed9, survivors0, timeout0, import failure0 |
| 변경 공백 검사 | `git --no-pager diff --check` | exit0 |

시험 명령은 기존 artifacts·agent-api·agent-files 세 파일이다. 실제 파일 쓰기/읽기/충돌/Trash와 HTTP Request→AgentApi 표면을 사용했다. 기존 symlink/hardlink/조상 link/조상 rename/FIFO/성장/중간 쓰기 실패/불변 이름/출처 복원 시험을 그대로 실행했다. 문구나 소스 문자열만 고정하는 신규 시험은 없다.

변이 감시 비율은 7/24=29.17%다. 정상 크기의 잘못된 `too_large` 거절을 제외하고 assertion 실패만 세어도 6/24=25%다. 플랫폼 변경에 직접 관련된 `exclusive-publication`은 기존 충돌 시험의 실제 assertion으로 검출됐다. `mutation.json`과 원시 로그에 seed, 모든 before/after, killedBy, control 결과가 있다.

Ubuntu 로컬 검증은 arm64이다. GitHub 유료 CI나 x86_64 실행은 하지 않았고 그 실행을 주장하지 않는다. 기존 contract suite 전체나 OMO/native 모델을 띄우지 않았다. Ubuntu에서 AgentApi의 실제 로드와 파일 동작이 통과한 직접 증거를 제공한다.

## 자원·정리

각 시험·타입·변이 명령은 clean env, 격리 HOME/cache/TMPDIR/runtime home, 개별 heavy test/mutation 슬롯과 부모 resource wrapper를 사용했다. 최대 300초의 monitor 실행이며 고정 sleep이나 중복 실행은 없다. PRE/POST의 disk, fseventsd, 큰 Node/Bun 프로세스, memory free, swap, pressure가 전체 로그에 있다.

기존 로컬 이미지에서 Bun 바이너리만 소유 임시 root로 추출하고 기존 Ubuntu 이미지로 시험했다. 제품 entrypoint, daemon, 네트워크, 운영 home/data/secret mount는 없었다. source는 소유 작업트리 읽기 전용, 시험 파일은 container tmpfs였다. 사용한 컨테이너는 종료·제거됐고 공유 이미지는 보존했다.

소유 프로세스 종료와 root 여섯 개의 inode/열린 handle 관찰 후 폴더 전체를 Trash로 옮겼다. `TRASH_EXIT=0`, `WORK_EXIT=0`. 비소유 `com.apple` 프로세스의 Linux Bun 사본 handle은 실제 관찰로 남겼으며 종료하지 않았다. 이를 소유 프로세스 leak이나 모든 host descriptor가 없다는 주장으로 바꾸지 않는다. 근거: `cleanup.md`, `cleanup-resources.log`.

## 접점표

각 행의 구현은 미커밋 core SHA `c7cda9f2ec12bad827ed0fd63a634fb8b87fd26b9e9af3dd571aa8a7e1533d57`와 `inputs.json`의 나머지 파일 해시다. 참조 계획 SHA는 `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`, 규범 계약 SHA는 `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae`다.

| 제공자 → 소비자 | 경로/API/데이터 | 호환·충돌·소유자 | 검증 |
| --- | --- | --- | --- |
| file-core → AgentApi | `api.ts:10,496-497`, upload publish 결과 | public 포트 동일, 충돌 없음, 본 작업자 | Ubuntu/macOS API 포함 76 |
| file-core → AgentArtifacts | `artifacts.ts:5,31`, sealed read/publish/Trash | no-follow·atomic 계약 동일, 충돌 없음, 본 작업자 | Ubuntu/macOS artifacts23 |
| 플랫폼 libc → file-core | openat/mkdirat/errno/exclusive rename | Darwin 유지, 기존 Ubuntu 시험 진입 복구, 본 작업자 | 실제 Ubuntu red→green, macOS green |
| Store → AgentArtifacts | class/provenance/grant/release | Store SHA `49b3b908…`, artifacts SHA `40c3dcd2…` 유지, 변경 없음 | command18 독립 증거 재사용 |

## 자체 검토

1. 단일 책임: 코어는 안전한 fd-relative 콘텐츠 접근, mutation 파일은 해당 경계의 행동 검출이다. 순수 줄 수는 각각 198과 59이다.
2. 경계: 기존 component/path/bytes 검사를 유지했다. 새 비검증 payload를 내부로 넘기지 않는다.
3. 분기: 플랫폼은 switch로 두 지원 경로를 선택하고 나머지를 typed error로 거절한다. 도메인 variant 분기는 추가하지 않았다.
4. 타입 우회: 새 `any`, 강제 cast, non-null assertion, suppression은 없다. FFI 서명에는 `as const`만 사용한다.
5. 방어 계층: fallback/catch/null guard를 추가하지 않았다.
6. 단발 helper: 외부 helper나 클래스를 추가하지 않았다. 초기화 IIFE 안의 공유 서명은 두 플랫폼이 사용한다.
7. 시험: 수정 전 실제 Ubuntu 실패와 수정 후 같은 시험의 성공, 배타 flag 실제 변이 검출이 있다.
8. 매개변수: 새 함수 매개변수나 포트를 추가하지 않았다.
9. 중복 확인: Trash 성공 뒤 재조회하지 않았다. 실행 증거와 source identity를 확인했다.
10. 이름: 부정형 새 이름을 추가하지 않았다.
11. 로그: 제품 로그나 에러 처리 정책을 바꾸지 않았다. 기존 mutation 결과 로그만 사용한다.

LSP는 기존 TypeScript 설치의 tsserver 부재로 실행할 수 없었다. 타입 검사 exit0을 대신 기록했다. 이는 새 코드 오류가 아니다.

## 남은 범위

이 플랫폼 회귀의 외부 runtime blocker는 없다. 전체 T3의 native snapshot, 실제293/294 provider, T8/T9 연결과 협업 E2E는 기존 미완료 상태다. 해당 증거를 대체하거나 완료로 주장하지 않는다. 커밋·머지·push·배포는 하지 않았다. 부모의 독립 검토와 후속 통합은 별도다.
