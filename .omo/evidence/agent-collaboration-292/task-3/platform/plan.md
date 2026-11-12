# T3 플랫폼 회귀 검증 계획

## 입력과 담당

- 담당: command18 플랫폼 작업자. 재위임 없음.
- 실제 실행: `chatgpt-subscription` / `gpt-6-astra`.
- 작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-artifacts-5b22e7fc`.
- 부모: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc`.
- 원본 코어 SHA256: `0431f7e2eba9e5a113f8e68d842e85734ad66224d127f0d4af28a099ad6530ae`.
- 원본 코어 순수 줄 수: 186.
- 부모 발견: `task-3/platform-finding-command18.json`.
- 독립 검토는 부모 폴더가 아니라 이 작업트리의 `task-3/verification-independent-command18.md`에 있다.
- 기존 입력은 `task-3/command18-inputs.json`, `task-3/file-manifests.json`이다.
- 부모 자원 wrapper: `.omo/ulw-execute/resource-observed.sh`.

## 확정된 관찰과 가설

- CONFIRMED: 2026-11-06T04:47:14Z 호스트 Darwin arm64, Bun 1.4.2.
- CONFIRMED: Docker client/server 29.2.0, 서버 linux arm64. 기존 로컬 `ubuntu:24.04`, `zigmini-gateway:dev` 이미지가 있다.
- CONFIRMED: 코어의 top-level Darwin dlopen과 `AgentApi` 정적 소비가 Ubuntu CI 진입점에 도달한다.
- GUESS: 실제 Linux 첫 실패는 라이브러리 로딩이다. 성공적인 대체 로딩 뒤에도 errno 심볼, rename 심볼/flag, AT_FDCWD의 ABI 차이를 모두 해결해야 한다.
- 수정은 기존 Darwin 구현과 Linux/glibc의 대응 syscall 선택에 한정한다. musl/Windows 지원, libc 탐색 fallback, 경로 검사 후 rename fallback은 만들지 않는다.

## 최소 실행 행렬

각 명령은 별도의 소유 임시 root와 깨끗한 환경에서 실행한다. HOME/PATH/USER/LOGNAME/SHELL/TMPDIR/LANG만 상속하고, 시험 runtime home/cache/TMPDIR는 임시 root 아래로 격리한다. 공용 heavy 슬롯 획득은 실제 HOME에서 실행하고, 그 안의 시험 명령만 격리 HOME을 받는다.

| 순서 | 환경과 명령 | 통과 기준 |
| --- | --- | --- |
| 전제조건 | 기존 로컬 Linux 이미지의 Bun/glibc/OS 버전 조회 | 새 daemon, 유료 CI, 운영 컨테이너 변경 없이 사용 가능한 런타임 확인 |
| 수정 전 | 격리 Linux에서 `bun test test/unit/agent-collaboration-artifacts.test.ts test/unit/agent-api.test.ts test/unit/agent-files.test.ts` | 원본 코어에 도달한 실제 로드 실패, exit와 전체 출력 보존 |
| 수정 후 | 같은 Linux 이미지/입력/명령 | 기존 파일·업로드·artifacts 안전 계약이 실제 통과 |
| 영향 검사 | macOS에서 동일 세 시험 파일 | 관련 기존 사례 전체 통과 |
| 타입 | macOS `bun run typecheck` | 종료 0 |
| 변이 | macOS `bun run test:mutation agent-collaboration-artifacts` | 새 seed, 최대 9개 실제 소스 변이, survivors 0, 기존 watcher 기준 충족 |

- Linux 컨테이너는 task-owned 소스 경로만 읽기 전용 mount한다. host home, 운영 data, secret, Docker socket은 mount하지 않는다.
- 이미지 기본 entrypoint는 실행하지 않는다. 네트워크 비활성화, capability 제거, no-new-privileges, 메모리/프로세스 상한을 사용한다.
- runtime이 부족하면 정확한 전제조건을 기록한다. process.platform 변경, fake 성공, CI runner 변경으로 대신하지 않는다.
- macOS/컨테이너 명령 모두 부모 wrapper의 전체 PRE/POST를 보존하고 명령마다 heavy test/mutation 슬롯을 사용한다. 최대 300초, background/monitor 완료 신호를 사용한다.
- 신규 행동 시험은 기존 검증이 부족한 실제 계약에만 추가한다. 추가 시 실제 소스 변이 watcher 비율 20% 이상을 유지한다.
- Store 계보와 auth/B1의 변경 없는 증거는 재사용하며 test:all/E2E는 실행하지 않는다.

## 자원·정리 원장

- 최초 전제조건 조회 monitor `mon_4X295JY2S7NJ5GBB` / `bash_1`: exit 0, PRE/POST 완료. 컨테이너·임시 root 생성 없음.
- 이후 생성할 컨테이너는 `t3-platform-*` 고유 이름을 사용하고 소유 PID/container ID/root를 실행 로그에 남긴다.
- 컨테이너는 종료 후 제거한다. 공유 이미지는 삭제하지 않는다.
- host 임시 root는 정확한 경로와 열린 descriptor/프로세스 상태를 기록한 뒤 폴더 전체를 macOS Trash로 옮긴다.
- 증거 파일은 보존한다. 소스/시험/설정/설치 런타임의 범위 밖 변경과 commit/merge/push는 하지 않는다.
