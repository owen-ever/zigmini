# 실제 실행 원장

CONFIRMED. 시각은 2026-11-08 UTC이다. 모든 표의 결과는 실제 monitor 종료 결과다.
재시도 quota/모델 호출은 없었다. 전체 T3/T4 수락이나 SDK 실제 연결은 실행하지 않았다.

## 공통 외곽 명령

실제 작업트리는 `inputs.json`의 worktree, 부모는 externalInputs의 실행 트리이다.
각 실행은 별도 `mktemp -d /tmp/t3-mutable-<label>-XXXXXX`와 home/cache/tmp 디렉터리를 만들었다.
아래 템플릿의 `kind`, `command`는 다음 실행 표의 실제 값이다.

```sh
cd "$WORKTREE"
t=$(mktemp -d /tmp/t3-mutable-<label>-XXXXXX)
mkdir "$t/home" "$t/cache" "$t/tmp"
printf 'OWNED_ROOT=%s\n' "$t"
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL=/bin/bash TMPDIR="$t/tmp" LANG=en_US.UTF-8 \
  env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <kind> -- \
  env HOME="$t/home" XDG_CACHE_HOME="$t/cache" NODE_COMPILE_CACHE="$t/cache/node" \
  BUN_RUNTIME_TRANSPILER_CACHE_PATH="$t/cache/transpile" BUN_INSTALL_CACHE_DIR="$t/cache/bun" \
  ZIGMINI_HOME="$t/runtime" ZGW_HOME="$t/runtime" ZGW_MUTATION_TMP_BASE="$t/tmp" \
  ZGW_MUTATION_FILE_S=270 ZGW_MUTATION_TOTAL_S=290 \
  bash "$PARENT/.omo/ulw-execute/resource-observed.sh" \
  perl -e 'alarm shift; exec @ARGV' 300 <command>
```

완료 구독의 제한은 340000ms였다. 파일당 변이는 기존 runner의 20000ms 제한과
control 1/10 제한을 사용했다. 신규 mutable 변이는 assertion 이름/오류까지 검사한다.
계산 중 output poll이나 중복 monitor는 사용하지 않았다.

## 명령과 결과

| 실행 / monitor | 시각 PRE→POST | 소유 root | 결과 |
| --- | --- | --- | --- |
| RED / `mon_34WWQPWJNMCK7258` | 12:16:56→12:16:56 | `/tmp/t3-mutable-red-pjTYt8` | exit1, 0 pass / 3 fail |
| 첫 구현 / `mon_VB102MC5V5JQ7Z8F` | 12:19:11→12:19:12 | `/tmp/t3-mutable-green-fctA2E` | exit1, 26 pass / 2 fail |
| 직접+기존 / `mon_PW4QFRNM12N93X3S` | 12:21:24→12:21:25 | `/tmp/t3-mutable-unit-SLFd9e` | exit0, 106 pass / 0 fail |
| 첫 타입 / `mon_Q5J7Q5WQ555692K3` | 12:21:50→12:21:50 | `/tmp/t3-mutable-type-TWt4C4` | exit127, tsc 실행 파일 없음 |
| Ubuntu 명령 인용 / `mon_S91XSPZ2DHCX3170` | 실행 전 셸 parse 실패 | 생성 없음 | exit2, syntax error near unexpected token `then` |
| Ubuntu 30 / `mon_ZNH7ZMDHWFJP17VE` | 12:22:47→12:22:48 | `/tmp/t3-mutable-linux2-RAF4L7` | exit0, 30 pass / 0 fail |
| 의존성 재사용 타입 / `mon_XFFKHAH014TSWJKS` | 12:23:10→12:23:11 | `/tmp/t3-mutable-type2-CtMxYw` | exit0 |
| 첫 변이 / `mon_EBK6C4E4GKT7F1PY` | 12:23:10→12:23:12 | `/tmp/t3-mutable-mutation-JsZBQv` | exit0, seed623040689, killed9 / survivors0 |
| 최종 직접 / `mon_4TF6EQP6NWN4RBY4` | 12:24:56→12:24:56 | `/tmp/t3-mutable-direct-final-9FEzru` | exit0, 31 pass / 0 fail |
| 최종 타입 / `mon_SYXQ97DPJGDYHRYM` | 12:24:56→12:24:56 | `/tmp/t3-mutable-type-final-VlHvaW` | exit0 |
| 최종 Ubuntu / `mon_CBPY48SFGNSNKX5M` | 12:25:20→12:25:20 | `/tmp/t3-mutable-linux-final-mUV7FL` | exit0, 31 pass / 0 fail |
| 최종 변이 / `mon_VVKSN5VQRN177EGD` | 12:25:20→12:25:23 | `/tmp/t3-mutable-mutation-final-UUq3bl` | exit0, 2 files passed, timeout0/notRun0 |

- 직접 명령: `bun test test/unit/agent-collaboration-mutable-core.test.ts`.
- 직접+기존 명령: 위 파일 뒤에 `test/unit/agent-collaboration-artifacts.test.ts test/unit/agent-api.test.ts test/unit/agent-files.test.ts`.
- 타입 명령: `bun run typecheck` → `tsc --noEmit`.
- 첫 변이: `bun run test:mutation agent-collaboration-mutable-core`.
- 최종 변이: `bun run test:mutation agent-collaboration-mutable-core agent-collaboration-artifacts`.
- 변이 외에는 `kind=test`, 변이는 `kind=mutation`이다.
- 106건 중 기존 회귀 76건의 제품 입력은 최종과 동일하다. 기존 76건을 또 실행하지 않았다.
- 최종 시험 입력 차이는 기존 대용량 파일 거절 사례, runner seed 출력, 기존 publication 앵커 2줄이다.
  이 차이 때문에 직접/Ubuntu/타입/변이를 최종 입력에서 확인했다. 실패를 삭제하거나 제외하지 않았다.

## 실패와 해결

RED는 `readWithIdentity is not a function` 1건, `write is not a function` 2건이다.
원본 core SHA는 `inputs.json`의 originalCoreSha256이다.

첫 구현의 신규 파일 2건은 실제 `unsafe_path (errno 13)`이었다.
실패 산출물 `mutable-core-ZhiWoo/outputs/nested/한글.txt`와 `mutable-core-Ifo7io/file`의
실제 모드는 `----------`이었다. 기존 `publish`가 하는 것처럼 새로 소유한 fd에
`fchmodSync(fd, 0o600)`를 적용한 뒤 동일 사례가 통과했다.
FFI의 mode 인자 전달 원인 전체를 별도로 입증했다고 주장하지 않는다.
Darwin/Linux libc 매핑이나 기존 publication 코드는 변경하지 않았다.

첫 타입 실패는 작업트리에 node_modules가 없었기 때문이다. 부모의 기존 node_modules를
작업트리에 임시 symlink로 연결했다. 설치/업그레이드나 manifest/lockfile 변경은 없었다.
LSP는 그 뒤에도 TypeScript7.0.2의 tsserver.js 부재로 실패했다.
JSON LSP도 biome 미설치 상태였다. 지시대로 도구 설치 없이 실제 tsc와 JSON 파싱을 사용한다.

Ubuntu 첫 명령은 중첩 trap 인용 오류로 셸 parse에서 실패했고 런타임을 시작하지 않았다.
중첩 작은따옴표를 없애고 동일 로컬 이미지로 실행했다.
코드 크기 측정용 awk 조회 2회는 정규식 delimiter 인용 오류였다.
파일 쓰기나 시험 실행은 없었고 read 결과에서 같은 정의로 크기를 계산했다.

## Ubuntu 실제 표면

부모 `task-3/platform/command-envelope-proof.json`의 기존 하네스를 재사용했다.
로컬 `zigmini-gateway:dev`에서 `/usr/local/bin/bun`만 소유 bin 폴더로 복사하고
기존 `ubuntu:24.04`에서 실행했다. 이미지/Bun 해시는 `inputs.json`에 있다.
source 추출 container `t3-mutable-bun-5b22e7fc`는 복사 뒤 `docker rm`으로 종료했다.
시험 container는 `t3-mutable-linux-5b22e7fc`, `t3-mutable-linux-final-5b22e7fc`이며 `--rm`이다.

```sh
docker run --rm --name t3-mutable-linux-final-5b22e7fc \
  --network none --cap-drop ALL --security-opt no-new-privileges \
  --memory 2g --pids-limit 128 --read-only --tmpfs /tmp:rw,size=1g \
  --mount type=bind,src=/tmp/t3-mutable-linux2-RAF4L7/bin,dst=/runtime,readonly \
  --mount "type=bind,src=$WORKTREE,dst=/work,readonly" -w /work \
  --entrypoint /usr/bin/env ubuntu:24.04 -i HOME=/tmp/home \
  PATH=/runtime:/usr/bin:/bin TMPDIR=/tmp/tests XDG_CACHE_HOME=/tmp/cache \
  ZIGMINI_HOME=/tmp/zgw ZGW_HOME=/tmp/zgw LANG=C.UTF-8 /bin/bash -c \
  'mkdir -p /tmp/home /tmp/tests /tmp/cache; uname -sm; getconf GNU_LIBC_VERSION; bun --version; bun test test/unit/agent-collaboration-mutable-core.test.ts'
```

실제 환경은 Linux aarch64, glibc2.39, Bun1.4.3이다. x86_64 CI 또는 전체 역사적 suite
재실행을 주장하지 않는다. 기존 플랫폼 매핑은 원본과 동일하므로 부모의 플랫폼 증거를 재사용한다.

## 원시 증거 위치

이 세션의 tool-owned 원시 기록은 보존한다. 기준 디렉터리:
`~/Developer/zigmini-gateway/.omo/senpi-task/children/st_01a1bb13/sessions/st_01a1bb13/2026-11-08T12-12-38.247Z_3354a1a8-d890-407b-8706-ae6016ffb281-artifacts/`.

- `eval-02705dc9-6f67-4136-89bf-11f049784375.log`: 12:21:24 기존+직접 회귀 전체 및 첫 타입 실패.
- `eval-475da55b-27bd-484a-844b-ede6c188a6b1.log`: 12:22:47 Ubuntu 전체 및 셸 인용 실패.
- `eval-22667220-f455-4ed1-b1e0-92dd20e8052a.log`: 12:23:10 타입/첫 변이의 before/after/control/killedBy.
- `eval-ffdf4c14-359c-4a49-b7ea-593733a005a5.log`: 12:24:56 최종 직접31/타입/해시.
- `eval-fa6aed0e-5626-4ff0-a3c3-05c8ce1c6f03.log`: 12:25:20 최종 Ubuntu31/두 변이 전체.

각 terminal 결과도 `bash_2`, `bash_4`, `bash_9`, `bash_10`, `bash_11`, `bash_14`,
`bash_16`, `bash_17`, `bash_18`, `bash_19`, `bash_21`, `bash_22`로 이 세션에 남아 있다.
`resources.md`는 이 출력의 실제 PRE/POST 값을 옮긴 표이며 가상 측정이 아니다.
