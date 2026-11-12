# 네이티브 경계 결정과 일차 자료

조회일: 2026-11-06. 실제 수정 전 Ubuntu 실패와 기존 Darwin 계약을 기준으로 선택했다.

| 계약 | Darwin | Ubuntu/glibc |
| --- | --- | --- |
| 로드 | `/usr/lib/libSystem.B.dylib` | `libc.so.6` |
| fd-relative open/create | `openat`, `mkdirat` | 같은 함수 |
| errno 주소 | `int *__error(void)` | `int *__errno_location(void)` |
| 배타 rename | `renameatx_np`, `RENAME_EXCL=4` | `renameat2`, `RENAME_NOREPLACE=1` |
| 현재 디렉터리 상수 | `AT_FDCWD=-2` | `AT_FDCWD=-100` |

## 확인한 원문

- Bun 1.4.2 공식 `docs/runtime/ffi.mdx`: Context7 `/oven-sh/bun/bun-v1.4.2`; dlopen의 symbol 이름과 buffer/i32/u32/ptr 계약.
- `https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/sys/stdio.h`: Darwin rename 서명과 flag.
- `https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/sys/fcntl.h`: Darwin AT_FDCWD.
- `https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/sys/errno.h`: Darwin errno 포인터.
- `https://raw.githubusercontent.com/bminor/glibc/master/stdlib/errno.h`: glibc errno 포인터.
- `https://raw.githubusercontent.com/torvalds/linux/master/include/uapi/linux/fcntl.h`: Linux AT_FDCWD.
- `https://raw.githubusercontent.com/torvalds/linux/master/include/uapi/linux/fs.h`: Linux RENAME_NOREPLACE.
- `https://raw.githubusercontent.com/bminor/glibc/master/sysdeps/unix/sysv/linux/renameat2.c`: flags가 0이 아니면 실제 renameat2 syscall을 쓴다. 미지원 커널은 실패로 반환한다.
- `https://man7.org/linux/man-pages/man2/rename.2.html`: fd-relative 의미, EEXIST, 미지원 filesystem의 EINVAL, 원자 rename의 의미.

glibc stdio 헤더를 찾던 `io/stdio.h`와 `stdio-common/stdio.h` 조회는 404였다. 상수는 Linux UAPI, 함수 서명과 실패 계약은 실제 Linux glibc 구현과 Linux man-pages로 확인했다. 일반 glibc `stdio-common/renameat2.c`는 Linux 구현이 아니므로 채택 근거로 쓰지 않았다.

## 최소 수정과 보존할 불변식

- 한 번의 플랫폼 switch에서 실제 심볼과 상수만 선택한다. 공통 파일 알고리즘은 유지한다.
- no-follow root/조상/최종 fd, regular+nlink1, bounded same-fd read, 전후 identity, fsync, 배타 원자 publication과 Trash가 같은 경로를 쓴다.
- `O_*` 값은 기존 `node:fs.constants`의 실제 플랫폼 값을 계속 쓴다.
- root 첫 open은 절대 경로 `/`이므로 dirfd가 무시되지만 플랫폼의 올바른 AT_FDCWD를 넘긴다.
- unsupported 플랫폼·libc·filesystem은 실패한다. pathname fallback, check-then-rename, 전역 mutex, syscall 번호 추정은 없다.
- 공개 클래스/포트/출력과 provenance는 바뀌지 않는다. Store/auth/CI/package os 설정도 변경하지 않는다.
- 기존 충돌 시험이 rename flags=0의 실제 덮어쓰기를 검출한다. 이를 필수 변이로 넣고 기존 random sample을 3개에서 2개로 줄여 전체 9개 상한을 유지한다. 신규 행동 사례는 추가하지 않는다.
