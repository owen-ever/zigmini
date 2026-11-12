# 실제 Ubuntu 원본 실패

- CONFIRMED: 2026-11-06T04:49:55Z–04:49:56Z.
- 실행 monitor: `mon_D3Y9XKTD4QASSEFJ`, `bash_3`, exit 1.
- 전체 원시 stdout/stderr는 세션의 tool-owned 아티팩트 `~/Developer/zigmini-gateway/.omo/senpi-task/children/st_01a1af2d/sessions/st_01a1af2d/2026-11-06T04-45-43.931Z_93835074-f985-4ba4-ba32-8f4b50154afd-artifacts/eval-de3282b0-9aa1-47c5-8b58-f3172c9ed2da.log`에 보존된다. 이 파일은 정리하지 않는다.
- 원시 결과의 홈 경로를 `~`로 치환한 전체 텍스트: 36112 bytes, SHA256 `488625c81b5140b756f30bd053a6b835f9e6ed5e9043cdf078cf65da122cfb3b`.
- Ubuntu 이미지: `sha256:ac3a3d13e90c660a1cb3e89ec695533399f7378dc1ae5fbdc28eb5781d561594`.
- Bun 제공 이미지: `sha256:891292c4e226a68b4fe2f070ae8b3c0737de1ca1f335c27a30a5ec9d0914e6f1`.
- 격리 Ubuntu 실행: Linux aarch64, glibc 2.39, Bun 1.4.3 (`c6da4a4d3`).
- 추출한 Bun SHA256: `029ece746ac9f970c76d8f48bdd1b1d0c52f3636b74d19f546f5e7c1165c0abe`.
- 원본 코어 SHA256: `0431f7e2eba9e5a113f8e68d842e85734ad66224d127f0d4af28a099ad6530ae`.
- 명령: `bun test test/unit/agent-collaboration-artifacts.test.ts test/unit/agent-api.test.ts test/unit/agent-files.test.ts`.
- 결과: 16 pass, 38 fail, 1 error, 30 expect() calls. 54 tests / 3 files.
- `agent-api` 37개 사례가 동일 로드 오류를 받았다. artifacts는 top-level import에서 실패하여 개별 사례를 등록하지 못했다. files 16개는 통과했다.

## 실제 오류

```text
7 | const native = dlopen("/usr/lib/libSystem.B.dylib", {
                   ^
error: Failed to open library "/usr/lib/libSystem.B.dylib": /usr/lib/libSystem.B.dylib: cannot open shared object file: No such file or directory
 syscall: "dlopen",
   errno: 0,
    code: "ERR_DLOPEN_FAILED"

      at dlopen (bun:ffi:155:28)
      at /work/src/agent/file-core.ts:7:16
```

`errno: 0`은 Bun이 출력한 실제 값이다. 이를 POSIX ENOENT 숫자로 바꾸지 않았다.

## 실제 자원 관측

```text
RESOURCE_PRE
2026-11-06T04:49:55Z
SHELL_PID=7814 SLOT_KIND=test
The system has 25769803776 (1572864 pages with a page size of 16384).
System-wide memory free percentage: 46%
vm.swapusage: total = 6144.00M  used = 4856.19M  free = 1287.81M  (encrypted)
kern.memorystatus_vm_pressure_level: 1
Filesystem   1024-blocks      Used Available Capacity iused      ifree %iused  Mounted on
/dev/disk3s5   482797652 326869188 109321276    75% 5757235 1093212760    1%   /System/Volumes/Data
/dev/disk3s5   482797652 326869188 109321276    75% 5757235 1093212760    1%   /System/Volumes/Data
PID PPID RSS_KB CPU COMM (fseventsd and node/bun >=100MiB)
31014 31010 615408  13.9 /opt/homebrew/Cellar/bun/1.4.2/bin/bun
39337 39336 1827872  10.6 /opt/homebrew/Cellar/bun/1.4.2/bin/bun
39486     1 145232   1.1 /opt/homebrew/Cellar/bun/1.4.2/bin/bun
56958     1   3632   1.4 /System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/FSEvents.framework/Versions/A/Support/fseventsd
71432 71429 574208   3.0 /opt/homebrew/Cellar/bun/1.4.2/bin/bun
WORK_EXIT=1
RESOURCE_POST
2026-11-06T04:49:56Z
SHELL_PID=7814 SLOT_KIND=test
The system has 25769803776 (1572864 pages with a page size of 16384).
System-wide memory free percentage: 42%
vm.swapusage: total = 6144.00M  used = 4832.19M  free = 1311.81M  (encrypted)
kern.memorystatus_vm_pressure_level: 1
Filesystem   1024-blocks      Used Available Capacity iused      ifree %iused  Mounted on
/dev/disk3s5   482797652 326955900 109234564    75% 5757236 1092345640    1%   /System/Volumes/Data
/dev/disk3s5   482797652 326955900 109234564    75% 5757236 1092345640    1%   /System/Volumes/Data
PID PPID RSS_KB CPU COMM (fseventsd and node/bun >=100MiB)
31014 31010 464512  10.0 /opt/homebrew/Cellar/bun/1.4.2/bin/bun
39337 39336 1618320  11.6 /opt/homebrew/Cellar/bun/1.4.2/bin/bun
39486     1 117392   0.5 /opt/homebrew/Cellar/bun/1.4.2/bin/bun
56958     1   4336   0.2 /System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/FSEvents.framework/Versions/A/Support/fseventsd
71432 71429 463968   2.5 /opt/homebrew/Cellar/bun/1.4.2/bin/bun
error: script "heavy" exited with code 1
```

## 소유 자원

- `/tmp/t3-platform-linux-before-eVP5tP`: 추출한 Linux Bun, 빈 host home/cache/tmp. 수정 후 동일 바이너리 재사용 후 Trash 예정.
- 추출 전용 `t3-platform-bun-source-01`: 생성 후 시작하지 않고 바이너리만 복사, `docker rm` 성공.
- 시험 `t3-platform-linux-before-01`: `--rm` foreground 프로세스 종료 완료.
- source는 작업트리만 `/work:readonly`, 추출 바이너리는 `/runtime:readonly`. `/tmp`는 컨테이너 tmpfs이다.
