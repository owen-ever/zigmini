# COMMAND21 B1 새 시도 실행 원장

CONFIRMED. 모든 시각은 2026-11-08 UTC다. 기존 거절된 snapshot과
독립 검토 12:36:02의 누수 재현은 그대로 보존했다.
이 문서는 이번 수리의 별도 시도이며 과거 pass를 변경된 코어의 pass로 대체하지 않는다.

## 실행 외곽

`W`는 inputs.json의 소유 worktree, `P`는 부모 exec worktree다.
실제 명령은 아래 템플릿을 명령 표의 label/kind/command로 펼쳤다.

```sh
cd "$W"
t=$(mktemp -d /tmp/t3-b1-<label>-XXXXXX)
mkdir "$t/home" "$t/cache" "$t/tmp"
printf 'OWNED_ROOT=%s\n' "$t"
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL=/bin/bash TMPDIR="$t/tmp" LANG=en_US.UTF-8 \
  env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <kind> -- \
  env HOME="$t/home" XDG_CACHE_HOME="$t/cache" NODE_COMPILE_CACHE="$t/cache/node" \
  BUN_RUNTIME_TRANSPILER_CACHE_PATH="$t/cache/transpile" BUN_INSTALL_CACHE_DIR="$t/cache/bun" \
  ZIGMINI_HOME="$t/runtime" ZGW_HOME="$t/runtime" \
  bash "$P/.omo/ulw-execute/resource-observed.sh" \
  perl -e 'alarm shift; exec @ARGV' 300 <command>
```

변이에는 resource-observed.sh 앞에 `ZGW_MUTATION_TMP_BASE="$t/tmp"`
`ZGW_MUTATION_FILE_S=270 ZGW_MUTATION_TOTAL_S=290`를 추가했다.
monitor timeout은 각 340000ms다. 슬롯은 명령마다 별도로 취득했으며,
실제 대기 메시지가 나온 실행도 가드를 우회하지 않았다.

| label / kind | 실제 명령 | monitor | 결과 |
| --- | --- | --- | --- |
| red / test | `bun test test/unit/agent-collaboration-mutable-core.test.ts -t "mutable B1"` | mon_MMGZZKES41GMFGYF | exit1, 1 pass / 3 fail |
| unit / test | `bun test test/unit/agent-collaboration-mutable-core.test.ts test/unit/agent-collaboration-artifacts.test.ts test/unit/agent-api.test.ts test/unit/agent-files.test.ts` | mon_A1ZN9DXVBHCRXZTA | exit0, 111 pass / 0 fail |
| type / test | `bun run typecheck` | mon_P7JX8HDG6SF6BJKE | exit1, 새 spy의 TS2345 한 건 |
| mutation / mutation | `bun run test:mutation agent-collaboration-mutable-core` | mon_BGW431WXP846GPME | exit0, seed3360426142, killed11, survivors0 |
| direct-final / test | `bun test test/unit/agent-collaboration-mutable-core.test.ts` | mon_RFNWWTPVXMMHW671 | exit0, 35 pass / 0 fail |
| type-final / test | `bun run typecheck` | mon_X876MFZ3Z1XDF83A | exit0 |
| linux / test | 아래 고정 Ubuntu 명령 | mon_MX25G5M1BZAYTFR9 | exit0, 4 pass / 0 fail |
| mutation-final / mutation | `bun run test:mutation agent-collaboration-mutable-core` | mon_0RVP714NSTH9TG6B | exit0, seed318590292, killed11, survivors0 |

## RED와 GREEN 원시 결과

RED 시각 12:42:39, 원 core SHA256
`f3277202b04d1a088f1c2beedc1a6ef912688f97a17437c9809b082e84235f5a`.
실제 실패 문구는 `AssertionError: Expected all acquired descriptors closed after disposal`,
`1 !== 0`이었다. 원 오류와 파일 불변 assertion은 그 전에 통과했다.

```text
B1_ACCOUNTING {"boundary":"root fstat failure","acquired":1,"closed":0,"openAfterDispose":1,"propagatedOriginalError":true,"admissionCalls":0,"unchanged":true}
B1_ACCOUNTING {"boundary":"first ancestor fstat failure","acquired":2,"closed":1,"openAfterDispose":1,"propagatedOriginalError":true,"admissionCalls":0,"unchanged":true}
B1_ACCOUNTING {"boundary":"second ancestor fstat failure","acquired":3,"closed":2,"openAfterDispose":1,"propagatedOriginalError":true,"admissionCalls":0,"unchanged":true}
B1_ACCOUNTING {"boundary":"rejected admission","acquired":11,"closed":11,"openAfterDispose":0,"propagatedOriginalError":true,"admissionCalls":1,"unchanged":true}
 1 pass
 31 filtered out
 3 fail
WORK_EXIT=1
```

최종 macOS 12:44:30, core SHA256
`080c706386bf13e6ad375bb4c0e8416082a4270300dcecd253512227a789c8ad`.
다음 4개 계수는 Ubuntu 12:45:53~54에서도 동일했다.

```text
B1_ACCOUNTING {"boundary":"root fstat failure","acquired":1,"closed":1,"openAfterDispose":0,"propagatedOriginalError":true,"admissionCalls":0,"unchanged":true}
B1_ACCOUNTING {"boundary":"first ancestor fstat failure","acquired":2,"closed":2,"openAfterDispose":0,"propagatedOriginalError":true,"admissionCalls":0,"unchanged":true}
B1_ACCOUNTING {"boundary":"second ancestor fstat failure","acquired":3,"closed":3,"openAfterDispose":0,"propagatedOriginalError":true,"admissionCalls":0,"unchanged":true}
B1_ACCOUNTING {"boundary":"rejected admission","acquired":11,"closed":11,"openAfterDispose":0,"propagatedOriginalError":true,"admissionCalls":1,"unchanged":true}
```

계수는 close를 관측한 fd에서 역산하지 않는다. 실제 fstat가 유효 fd임을
확인한 뒤, 주입 오류를 던지기 전에 새 live entry를 기록한다.
close가 성공한 entry만 닫힘으로 전환한다. 재사용된 fd 번호의 재획득도
별도 entry다. 이 계수는 fstat 경계에 도달한 root/chain/leaf/recheck fd의 계수이며,
openRoot 내부에서 경로 prefix를 걷고 이미 닫은 임시 fd 수를 주장하지 않는다.
주입 실패 때 보유 중인 모든 root/ancestor fd는 이 집합에 들어간다.
종료 뒤 모든 기록 fd에 실제 EBADF를 검사한다.
RED/변이에서 남긴 live fd는 assertion 결과를 보존한 뒤 finally에서 probe가 닫는다.

bytes, ino, size, mtimeNs, ctimeNs와 3단 directory 항목이 원 상태인지 검사한다.
fstat 실패는 admission0, 실제 admission 거절은 원 거절 객체와 admission1이다.
후자는 callback이 호출되지 않았다는 주장이 아니라, 호출 후 filesystem 변경0이라는 뜻이다.
누락 directory와 기존 bytes의 callback 거절 회귀는 기존 직접 사례도 그대로 실행했다.

## 타입 실패와 한정 보정

첫 타입 검사는 아래 실제 오류로 실패했다.

```text
test/unit/agent-collaboration-mutable-core.guards.ts:45:59 - error TS2345
Argument of type '(fd: number) => BigIntStats' is not assignable to parameter of type
'{ (fd: number, options?: ...): Stats; (fd: number, options: ...): BigIntStats; ... }'.
Type 'bigint' is not assignable to type 'number'.
Found 1 error
WORK_EXIT=1
```

spy가 원 fstatSync의 number/bigint overload를 보존하도록 시험 어댑터만 수정했다.
최종 `tsc --noEmit`은 12:44:31 exit0이다.
이 시험 입력 변경 때문에 직접35/타입/새 seed 변이/Ubuntu4를 최종 입력에서 확인했다.
앞선 기존 회귀76은 최종과 같은 제품 입력과 변경 없는 해당 시험 입력에서 통과했으므로
또 실행하지 않았다. 새 소스에서 기존 immutable publication 회귀도 통과했다.

LSP는 처음에는 작업트리 의존성 부재, 기존 부모 의존성을 연결한 뒤에는
`TypeScript 7.0.2 ... provides no tsserver.js`로 실패했다.
설치/업그레이드나 LSP 설정 변경 없이 실제 typecheck로 검증했다.
read-only diff 명령의 pager 대기 한 번은 Enter/q로 끝냈다. Git 쓰기는 없었다.

## Ubuntu 실제 명령

부모 `task-3/platform/command-envelope-proof.json`의 기존 하네스를 재사용했다.
이미지 두 개와 추출 Bun의 SHA256은 inputs.json에 고정했다.
linux 외곽은 위 템플릿에 `$t/bin` 생성과 아래 `/bin/bash -c` 본문을 사용했다.

```sh
set -eu
t="$1"; src="$2"
trap "docker rm -f t3-b1-bun-01a1bb2a t3-b1-linux-01a1bb2a >/dev/null 2>&1 || true" EXIT
docker create --name t3-b1-bun-01a1bb2a --entrypoint /bin/true \
  sha256:891292c4e226a68b4fe2f070ae8b3c0737de1ca1f335c27a30a5ec9d0914e6f1
docker cp t3-b1-bun-01a1bb2a:/usr/local/bin/bun "$t/bin/bun"
docker rm t3-b1-bun-01a1bb2a
shasum -a 256 "$t/bin/bun"
docker run --rm --name t3-b1-linux-01a1bb2a --network none --cap-drop ALL \
  --security-opt no-new-privileges --memory 2g --pids-limit 128 --read-only \
  --tmpfs /tmp:rw,size=1g --mount "type=bind,src=$t/bin,dst=/runtime,readonly" \
  --mount "type=bind,src=$src,dst=/work,readonly" -w /work --entrypoint /usr/bin/env \
  sha256:ac3a3d13e90c660a1cb3e89ec695533399f7378dc1ae5fbdc28eb5781d561594 \
  -i HOME=/tmp/home PATH=/runtime:/usr/bin:/bin TMPDIR=/tmp/tests XDG_CACHE_HOME=/tmp/cache \
  ZIGMINI_HOME=/tmp/zgw ZGW_HOME=/tmp/zgw LANG=C.UTF-8 /bin/bash -c \
  "mkdir -p /tmp/home /tmp/tests /tmp/cache; uname -sm; getconf GNU_LIBC_VERSION; bun --version; bun test test/unit/agent-collaboration-mutable-core.test.ts -t 'mutable B1'"
```

```text
Linux aarch64
glibc 2.39
1.4.3
 4 pass
 31 filtered out
 0 fail
WORK_EXIT=0
```

Ubuntu의 31 filtered out은 새 B1 네 사례로 지정한 `-t` 결과다.
수정하지 않은 whole-platform 매핑의 broad suite를 재실행한 것으로 주장하지 않는다.

## 실제 자원 PRE/POST

모든 snapshot에서 pressure=1, swap total4096.00M/used2750.94M/free1345.06M이다.
disk는 `df -k . /tmp`의 Available, memory는 system-wide free percentage,
fseventsd는 PID56958의 RSS_KB/CPU, 큰 Bun은 관측된 최대 RSS_KB다.
이는 공유 호스트 관측이며 다른 세션의 Bun을 이 작업의 메모리로 귀속하지 않는다.

| 실행 | PRE -> POST UTC | disk KiB | memory % | fseventsd RSS/CPU | 최대 Bun RSS KiB |
| --- | --- | --- | --- | --- | --- |
| RED | 12:42:39 -> 12:42:39 | 92756472 -> 92756188 | 57 -> 57 | 7552/0.1 -> 7552/1.4 | 2195952 -> 2195952 |
| 회귀111 | 12:43:35 -> 12:43:36 | 92786988 -> 92641732 | 58 -> 58 | 7536/0.1 -> 7600/12.3 | 2628064 -> 2628096 |
| 첫 타입 실패 | 12:43:44 -> 12:43:45 | 92607780 -> 92607652 | 58 -> 57 | 7552/0.2 -> 7392/0.3 | 2572448 -> 2531728 |
| 첫 변이 | 12:43:52 -> 12:43:54 | 92606524 -> 92604732 | 57 -> 57 | 7408/0.7 -> 7440/3.1 | 2532288 -> 2532304 |
| 최종 직접35 | 12:44:30 -> 12:44:30 | 92588780 -> 92567852 | 57 -> 57 | 7616/0.1 -> 7616/1.6 | 2541136 -> 2541360 |
| 최종 타입 | 12:44:31 -> 12:44:31 | 92567852 -> 92567832 | 57 -> 57 | 7616/1.1 -> 7616/0.5 | 2541360 -> 2541392 |
| Ubuntu4 | 12:45:53 -> 12:45:54 | 92530176 -> 92443448 | 57 -> 58 | 7680/7.9 -> 7840/0.6 | 2336576 -> 2336576 |
| 최종 변이 | 12:45:54 -> 12:45:56 | 92443436 -> 92441716 | 58 -> 58 | 7840/0.6 -> 7840/3.9 | 2336576 -> 2337232 |

원문에는 모든 큰 Node/Bun PID/PPID/RSS/CPU와 fseventsd가 있다.
pressure2 guard를 높이거나 우회하지 않았다. 실제 pressure2 차단은 이 시도에서 없었다.

## 원시 기록과 정리

도구 소유 원시 세션:
`~/Developer/zigmini-gateway/.omo/senpi-task/children/st_01a1bb2a/sessions/st_01a1bb2a/2026-11-08T12-38-02.412Z_ec9e5bc9-914b-4965-a4a6-73cf725af0d3.jsonl`.
각 표의 monitor ID와 시각으로 정확한 입력/종료/원시 결과를 찾을 수 있다.
같은 basename의 `-artifacts/` 아래 전체 출력도 보존된다.

- `eval-e8074091-a01c-46ce-aa48-54d963a559cd.log`: 첫 타입 실패와 회귀111 원문.
- `eval-f4165a59-105e-471f-b4fa-973a2e684c7a.log`: 첫 변이 입력/첫 소유권 kill.
- `eval-5aec0d12-e316-443e-b6c2-d86087ff01da.log`: Ubuntu4와 전체 PRE/POST.
- `eval-20b6e864-7e19-4d06-bf52-9eecaf637882.log`: 최종 변이 모든 before/after/killedBy와 자원.
- 다른 비절단 원문은 위 세션의 monitor 결과와 eval 표시로 보존된다.

12:47:03, bash_15 exit0으로 다음 소유 root8개를 `/usr/bin/trash`로 이동했다.
root를 삭제하기 전에 위 원문을 모두 확보했다. 영구 삭제/다른 작업 정리는 없었다.

```text
/tmp/t3-b1-red-fDXKdi
/tmp/t3-b1-unit-BgO3GX
/tmp/t3-b1-type-utezu5
/tmp/t3-b1-mutation-tf1fzX
/tmp/t3-b1-direct-final-sTXqPa
/tmp/t3-b1-type-final-6Oa8kI
/tmp/t3-b1-linux-tcZotU
/tmp/t3-b1-mutation-final-f8JHnz
TRASH_OWNED_LINK=~/Developer/zigmini-gateway-wt/collaboration292-mutable-core-5b22e7fc/node_modules
2026-11-08T12:47:03Z
TRASH_EXIT=0
```

실행한 monitor/시험은 전부 종료됐다. 정리 전 owned container 조회와 owned process
조회는 빈 결과였다. 비소유 `com.apple` PID88481이 추출 Bun 파일/dir handle을
열고 있던 관측은 보존하며 그 프로세스는 종료하지 않았다. root의 Trash는 성공했다.
부모 의존성은 symlink만 연결/Trash했으며 원 node_modules를 바꾸지 않았다.
운영 DB/서비스를 열거나 바꾸지 않았다. 운영 홈에는 shared heavy slot만 허용된 방식으로 사용했다.
