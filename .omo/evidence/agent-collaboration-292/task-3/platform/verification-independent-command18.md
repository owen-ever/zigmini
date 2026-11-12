st_01a1af3b [completed] model chatgpt-subscription/gpt-6-astra (planned chatgpt-subscription/gpt-6-astra-fast)
# T3 네이티브 플랫폼 수정 독립 게이트 보고서

**recommendation: APPROVE — 플랫폼 회귀 수정에 한정**  
**confirmed:** 실제 Linux 실패→성공, macOS 영향 검사, 타입·변이 증거와 파일 안전성 보존  
**NeedsFix:** 이번 범위에서 확인된 필수 수정 없음  
**blockers: []**  
**NOT_READY:** 전체 T3, OMO native snapshot 연결, 실제 293/294 결합, 협업 E2E

## 1. 원래 의도와 승인 범위

**originalIntent:** Darwin 전용 라이브러리 초기화 때문에 기존 Ubuntu 시험 진입점이 깨지는 회귀를 고치되, C-7의 descriptor 기반 파일 접근과 원자적 비덮어쓰기 계약을 유지하는 것이다.

**desiredOutcome:** 기존 API 업로드와 artifacts가 실제 Linux/glibc에서도 로드·실행되고, macOS 동작과 패키지 지원 OS 선언은 보존되는 것이다.

**userOutcomeReview:** 제출된 수정은 이 결과를 충족한다. 실제 Linux libc를 사용하는 시험이 실패에서 성공으로 바뀌었으며, `process.platform` 위조나 모듈 건너뛰기로 통과시킨 증거는 없다. 여기서 확인한 native는 **운영체제 파일 syscall 경계**이며, OMO native snapshot 완료를 의미하지 않는다.

경로 약칭:

- `W`: `~/Developer/zigmini-gateway-wt/collaboration292-artifacts-5b22e7fc`
- `P`: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc`
- `E`: `W/.omo/evidence/agent-collaboration-292/task-3`
- `R`: `~/Developer/zigmini-gateway/.omo/senpi-task/children/st_01a1af2d/sessions/st_01a1af2d/2026-11-06T04-45-43.931Z_93835074-f985-4ba4-ba32-8f4b50154afd-artifacts`

검토자는 Darwin arm64에서 읽기 전용 소스·해시·diff 검사를 수행했다. 시험은 반복하지 않고 보존된 실제 실행 출력을 직접 읽었다.

## 2. 입력 동일성과 변경 범위 — confirmed

현재 HEAD는 `e52ed56c4e35b0df9db20bc988f86622ea90bf18`이다. `E/platform/inputs.json`의 **15개 입력 SHA-256을 직접 계산하여 모두 대조**했다.

| 입력 | 확인한 SHA-256 |
|---|---|
| 최종 `src/agent/file-core.ts` | `c7cda9f2ec12bad827ed0fd63a634fb8b87fd26b9e9af3dd571aa8a7e1533d57` |
| 최종 artifacts 변이 시험 | `09d6ce376e7fbb93166bf8dba1a1f0a1a936dfef2bb5927164b5721ec4d0cebe` |
| 승인 실행 계획 | `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a` |
| 규범 계약 | `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae` |
| 채택 snapshot 경계 | `9364bd28e5474ff16a13313695bbbf2f7e01d92421399fd55666eb99abb0ac18` |

원본 코어는 Linux 실패 로그에 `0431f7e2eba9e5a113f8e68d842e85734ad66224d127f0d4af28a099ad6530ae`로 기록돼 있다. `R/eval-c06b5afd-d0dd-432a-8873-b893db281c44.log`의 원본 코어 본문과 현재 파일을 대조했다. 변경은 초기 네이티브 선택, errno 함수, root dirfd 상수, 두 rename 호출의 별칭·flag 사용에 한정된다.

코어와 변이 파일은 미추적 파일이므로 일반 `git diff`만으로 검토하지 않았다. 현재 파일 전체와 이전 아티팩트도 읽었다. 직접 실행한 `git diff --check`는 **exit 0**이다.

Store·artifacts·API 및 기존 행동 시험의 해시는 선행 manifest와 일치한다. 따라서 변경 없는 Store 계보와 auth 증거는 재사용하며, 이번 수정의 새 검증으로 확대하지 않는다.

## 3. 기준별 판정

| 기준과 원문 위치 | 소스·실행 증거 | 판정 |
|---|---|---|
| 부모 플랫폼 발견: 실제 Linux 실패 재현 후 수정 | `P/.../task-3/platform-finding-command18.json`; 아래 Linux 원시 로그 | confirmed |
| C-7: no-follow, regular file, nlink=1, 제한된 읽기와 변경 감지 | `file-core.ts:32-52,108-171`; 채택 snapshot 경계 §4 | confirmed |
| C-7: 완전한 쓰기·fsync 뒤 원자 publication, 기존 파일 비덮어쓰기 | `file-core.ts:174-223`; 충돌·부분 쓰기·Trash 시험 | confirmed |
| 부모 제약: CI OS 변경·skip·위조 성공·위험한 fallback 금지 | `.github/workflows/ci.yml:24-60`, 현재 core, 시험 등록 본문 | confirmed |
| 최소 macOS 영향 시험·타입·실제 소스 변이 | 아래 macOS·타입·변이 원시 출력 | confirmed |
| 실제 PRE/POST 및 소유 자원 정리 | 실행별 원시 출력, `platform/cleanup-resources.log` | confirmed |
| 전체 T3와 이번 수정의 완료 주장 분리 | `platform/DoneClaim.md`, 채택 snapshot 경계 §3–7 | confirmed |

### 네이티브 ABI

`file-core.ts:10-31`의 선택을 일차 자료와 직접 대조했다.

- Darwin `renameatx_np`의 마지막 인수는 unsigned flag이며 `RENAME_EXCL=4`다. ([raw.githubusercontent.com](https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/sys/stdio.h))
- Darwin `AT_FDCWD=-2`, errno 접근자는 `int *__error(void)`다. ([raw.githubusercontent.com](https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/sys/fcntl.h))
- Linux `AT_FDCWD=-100`, `RENAME_NOREPLACE=1`이다. ([raw.githubusercontent.com](https://raw.githubusercontent.com/torvalds/linux/master/include/uapi/linux/fcntl.h))
- glibc errno 접근자는 `int *__errno_location(void)`다. ([raw.githubusercontent.com](https://raw.githubusercontent.com/bminor/glibc/master/stdlib/errno.h))
- Linux glibc의 `renameat2`는 nonzero flag에서 실제 syscall을 사용하며, 미지원 시 일반 rename으로 비덮어쓰기 보장을 우회하지 않는다. ([raw.githubusercontent.com](https://raw.githubusercontent.com/bminor/glibc/master/sysdeps/unix/sysv/linux/renameat2.c))

현재 코드는 두 플랫폼에서 동일한 descriptor 알고리즘을 사용한다. root·조상·최종 항목의 no-follow 열기, 같은 fd의 bounded read, dev/ino/size/mtime/ctime/nlink 검사와 조상 연결 재검사를 보존한다. publication과 Trash 모두 선택된 배타 rename을 사용한다. 경로 사전 검사 뒤 일반 rename으로 넘어가는 fallback은 없다.

## 4. 실제 실행 증거 — confirmed

공통 영향 시험 명령:

```text
bun test test/unit/agent-collaboration-artifacts.test.ts test/unit/agent-api.test.ts test/unit/agent-files.test.ts
```

| 실행 | 직접 읽은 원시 증거 | 실제 결과 |
|---|---|---|
| Ubuntu 수정 전 | `R/eval-de3282b0-9aa1-47c5-8b58-f3172c9ed2da.log` | exit 1, 16 pass / 38 fail / 1 error |
| Ubuntu 수정 후 | `R/eval-632cf6bf-6636-4d16-95bf-71ba4bdf8de3.log` | exit 0, 76 pass / 0 fail, 204 assertions |
| macOS 영향 시험 | `R/eval-f0f29dca-3d6a-4b5b-aa8c-27e1e360fd7c.log` | exit 0, 76 pass / 0 fail, 204 assertions |
| 타입 | `E/platform/typecheck.log` | `tsc --noEmit`, exit 0 |
| 실제 소스 변이 | `R/eval-1f7fd27e-d699-4bc1-a290-cd8f2b93ede1.log` | seed 2699515350, 9 killed, survivors 0, timeout 0 |

Linux 로그에는 실제 `docker run`, Ubuntu 이미지 ID, 추출한 Bun 바이너리 해시, `Linux aarch64`, `glibc 2.39`, Bun `1.4.3`이 기록돼 있다. 수정 전에는 `/work/src/agent/file-core.ts:7`에서 `ERR_DLOPEN_FAILED`, syscall `dlopen`, errno `0`이 발생했다. 수정 후 로그의 코어 해시는 현재 파일과 일치한다.

수정 후에는 artifacts 시험 23개가 실제 등록·실행됐다. 충돌 시 원본 bytes 보존, symlink/hardlink/조상 링크 거절, FIFO 거절, 읽는 중 성장 감지, 조상 rename 감지, 부분 쓰기 실패, immutable 이름 충돌, Trash와 출처 복원이 모두 포함된다. API 검증은 실제 `Request → AgentApi.handle`을 사용한다.

변이 runner와 child loader도 읽었다. 실제 소스를 복사해 해당 줄을 바꾸고 그 복사본을 import한다. 신규 필수 변이 `exclusive-publication`은 `native.exclusive`를 `0`으로 바꾸며, 기존 충돌 시험의 **실제 assertion 실패**로 검출됐다. import 실패나 timeout을 검출로 계산하지 않았다. `too_large` 사례를 제외해도 assertion 기반 감시 비율은 **6/24=25%**다.

`.github/workflows/ci.yml`의 unit·contract는 계속 `ubuntu-latest`이며, `package.json`의 지원 선언은 계속 `darwin`/`arm64`다. **Ubuntu 시험 환경 호환성 복구와 Linux 패키지 지원 확대는 별개**다.

## 5. 자원·정리 — confirmed, 관측 한계 유지

Linux 전후, macOS, 타입, 변이 로그의 실제 PRE/POST에서 disk, fseventsd, 개별 큰 Node/Bun 프로세스, memory free, swap, pressure와 종료 결과를 확인했다. resource wrapper SHA도 제출값과 일치한다.

`E/platform/cleanup-resources.log`에는 다음이 있다.

- 소유 root 6개의 경로·inode·열린 handle 관찰.
- 소유 wrapper PID와 mutation runner PID의 종료.
- `t3-platform-*` 컨테이너 조회 결과 없음.
- 여섯 root 전체의 Trash 이동 `TRASH_EXIT=0`, `WORK_EXIT=0`.

Linux Bun 사본에는 비소유 `com.apple` PID 88481의 열린 항목이 있었다. 보고서가 이를 명시했으며, `LSOF_EXIT=1`만으로 모든 host descriptor가 닫혔다고 주장하지 않았다. 이 비소유 프로세스의 후속 상태는 미확인이다.

## 6. 과적합·유지보수 직접 검토

설치된 `remove-ai-slops/SKILL.md`, `programming/SKILL.md`와 TypeScript reference를 직접 읽고 적용했다.

- 삭제 사실·문구·플랫폼 분기 존재만 고정하는 신규 시험은 없다.
- 기존 충돌 시험은 서로 다른 두 파일의 이름과 bytes를 확인한다. 동어반복이나 생산 구현의 계산 복제가 아니다.
- 실제 Linux red→green이 있으므로 분기 상수만 확인하는 가짜 플랫폼 시험에 의존하지 않는다.
- read/write fault injection은 실제 I/O를 수행한 뒤 정확한 경계에 실패를 삽입한다. 고정 sleep이나 polling에 의존하지 않는다.
- 새 provider 계층, 파서, 정규화 체계, libc 탐색 fallback은 없다. 한 초기화 블록에서 ABI만 선택한다.
- 새 타입 우회·오류 suppression·제품 로그·불필요한 helper 추출은 발견하지 못했다.
- 변이 표본은 신규 배타 publication 변이를 포함하면서 기존 9개 상한을 유지한다.

선행 `E/verification-independent-command18.md` §7에는 같은 skill 관점과 삭제 전용·동어반복·mock·생산 추출 기준의 검토가 명시돼 있다. 다만 **플랫폼 수정 이전 보고서**다. 이번 `platform/DoneClaim.md`의 자체 검토는 programming 항목을 다루지만 독립 플랫폼 코드 리뷰 문서는 아니다. 위 직접 검토로 현재 변경을 확인했으며, 선행 보고서의 승인을 그대로 전용하지 않았다.

## 7. 정확한 증거 공백과 NOT_READY

다음은 이번 수정의 실패 근거가 아니라 승인 범위의 한계다.

- 실제 Linux 검증은 **Ubuntu 24.04 arm64/glibc 2.39/Bun 1.4.3**이다. GitHub x86_64 runner, 전체 contract suite, 다른 libc·filesystem 실행은 확인하지 않았다.
- LSP는 기존 설치의 `tsserver.js` 부재로 실패한 기록이 있다. 타입 검사는 실제 exit 0이며, LSP 성공으로 표현하지 않는다.
- 호스트 명령의 최외곽 clean-env 호출과 모든 cache 변수는 보존된 출력에 드러나지 않는다. 격리 HOME/cache/runtime 경로와 Linux 내부 `env -i`는 확인했지만, 전체 환경 초기화 절차까지 독립 확인했다고 주장하지 않는다.
- 별도 플랫폼 manual QA matrix/notepad는 제공되지 않았다. 이번 보고서의 기준별 소스·실행 대응표로 검토했으며, 별도 UI 또는 전체 E2E 검증은 아니다.
- 채택 snapshot 경계 §3–7의 단일 native snapshot 포트, 실제 SDK writer와의 공유 queue, immutable snapshot receipt, cold lifecycle lease, 실제 293/294 provider 및 T8 settle 연결은 이번 수정으로 완료되지 않는다.

**최종 판정: APPROVE / confirmed — T3 네이티브 플랫폼 회귀 수정만 승인한다. 이전 로컬 confirmed 범위는 유지하며, 전체 T3와 협업 E2E는 NOT_READY다.**
