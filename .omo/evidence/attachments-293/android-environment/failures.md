# 실행 실패 보존

- CONFIRMED, 2026-11-06, `prepare.py` 최초 실행, heavy Android 종료 코드 1:
  `AttributeError: module 'hashlib' has no attribute 'file_digest'`.
  macOS 기본 Python은 `hashlib.file_digest`를 제공하지 않습니다.
  platform-tools 아카이브 16,110,554 bytes 다운로드 직후 해시 단계에서
  중단했습니다. SDK 압축 해제와 adb/VM 실행은 시작하지 않았습니다.
  수정은 표준 라이브러리의 청크 단위 해시입니다. 소유한 완전 다운로드만
  다시 해시하고 이어서 진행하며 다른 루트를 덮어쓰지 않습니다.
- CONFIRMED, 매니페스트 탐색의 최초 정규식은 XML 속성 순서를 가정하여
  `null is not an object`로 실패했습니다. 다운로드 전에 속성 순서에
  의존하지 않는 탐색으로 수정했습니다.
- CONFIRMED, 공식 adb manpage의 최초 `refs/heads/main/adb.1.md` URL은
  HTTP 404였습니다. 유효한 공식 문서와 설치 바이너리 도움말을 사용합니다.
- CONFIRMED, evidence의 JSON/Python LSP 서버 biome/basedpyright는
  설치되어 있지 않습니다. 공유 도구를 추가하지 않습니다. JSON 파싱과
  Python AST 파싱, 실제 설치·부팅 실행으로 검사합니다.
- CONFIRMED, 첫 전용 adb 실행은 PID 46170, 종료 신호 SIGABRT,
  ACK 없음으로 중단했습니다. 전용 로그 `runtime/tmp/adb.501.log`
  2026-11-06 14:54:52.209: `could not install *smartsocket* listener:
  listening on specified hostname currently unsupported`.
  `-L tcp:127.0.0.1:15037` 수신 구문 대신 기본 loopback 수신인
  `-L tcp:15037`을 사용합니다. 클라이언트는 계속 명시적으로
  `-H 127.0.0.1 -P 15037`을 사용합니다. 기본 서버에는 연결하지 않았고
  VM은 시작하지 않았습니다. PID를 reap하고 소유 포트 세 개의 해제를
  bind로 확인했습니다. 공식 adb 소스에서 확인한 `ADB_USB=0`,
  `ADB_MDNS=0`, `ADB_EMU=0`도 적용하여 USB·검색 자체를 끕니다.
- CONFIRMED, `bash_8`은 실제 부팅과 준비 확인에 성공했습니다.
  VM PID47053, adb PID47050, 부팅29.285초, ARM64/API36,
  `sys.boot_completed=1`, USB_DISABLED, 앱 미설치를 확인했습니다.
  정리에서 SIGTERM을 받은 VM은 종료 코드 -6, adb는 -15였습니다.
  둘 다 reap했고 포트도 해제했으나 정상 종료 증거로 쓰지 않습니다.
  종료 절차를 전용 `adb ... emu kill`과 `kill-server`로 바꾸고
  각각 종료 코드0을 요구합니다. 변경된 종료 절차를 실제 VM으로
  다시 검증합니다. 최초 부팅 성공 증거를 폐기하거나 덮어쓰지 않습니다.
- CONFIRMED, `bash_9`의 해시·크기 수집은 성공했습니다.
  마지막 `ps -p 47050,47053`이 이미 종료한 PID 두 개를 찾지 못해
  명령 전체 종료 코드는1입니다. 이는 미종료 프로세스가 있다는 뜻이 아닙니다.
- CONFIRMED, `bash_10`은 VM PID49093과 adb PID49090 모두 종료 코드0,
  포트 해제, ARM64/API36 준비 신호를 확인했습니다. 다만 회수한 VM 원문에
  `Storing crashdata in: /tmp/android-unknown/emu-crash-37.2.13.db`가 있었습니다.
  SDK는 명시한 TMPDIR과 별개인 기본 crashdata 경로를 사용했습니다.
  이 경로는 사전에 소유권을 확보하지 않은 경로이므로 삭제·수정하지 않습니다.
  최초 실행이 이 경로를 생성했는지는 미확인입니다. 과거 실행의 범위 이탈을
  숨기지 않습니다. 공식 도움말의 `-crash-report-mode disabled`와 전용
  `ANDROID_TMP`를 적용하고, 비소유 crash 경로가 출력되면 실패하도록
  부팅 절차를 수정했습니다. 수정한 격리 절차의 실제 부팅·종료만 재검증합니다.
