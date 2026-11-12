# Android 환경 인계

## ENV-V1 정정과 인계 상태

CONFIRMED: `-memory 2048`은 요청값2048MiB입니다. 실제 QEMU RAM은
2560MiB입니다. 보존한 생산자 `user/avd/attachments293-api36-arm64.avd/hardware-qemu.ini:3`
및 독립 검증 `verification.json:liveCheck.vm`의 실제 `-m 2560`이 근거입니다.
이 차이를 만드는 SDK 내부 규칙은 추적하지 않았습니다.

생산자 준비 시 VM RSS는2,134,624KiB, 독립 실행은2,817,344KiB였습니다.
게스트 RAM 설정과 호스트 RSS는 다른 값입니다. 예산은 관찰된 게스트2560MiB에
변동하는 emulator·graphics 등 호스트 부가 메모리를 고려해야 합니다.
두 RSS는 각 실행의 관찰값이며 미래의 최대치나 보장된 상한이 아닙니다.
기존 memory_pressure 여유25% 이상 및 디스크12GiB 초과 조건은 그대로입니다.
이 조건은 실행 전 진입 검사이며 RSS 상한이나 다음 부팅 성공을 보장하지 않습니다.

`history/env-v1-before/`에 잘못된 RAM 영수증과 당시 작성 파일6개의 원본을
바이트 단위로 보존했습니다. 독립 실패 `verification.json`의 `ENV-V1`,
`needs-fix`, `t8HandoffAllowed=false`는 변경하지 않았습니다.
`env-v1-correction.json`은 수정 전후 해시와 실행 입력 동등성을 기록하고,
`freeze.json`은 새 생산자 고정본입니다. 독립 재확인 전에는 T8 인계 승인으로
사용하지 않습니다. 이번 정정은 부팅·설치·모델 시험을 다시 실행하지 않았습니다.

## 기존 실행 결과와 범위

CONFIRMED: macOS27 arm64에서 실제 AOSP API36 arm64-v8a VM을 headless로
부팅했습니다. 최종 `bash_14`는 부팅21.713초, 준비22.13초,
`sys.boot_completed=1`, ABI `arm64-v8a`, 커널 `aarch64`를 확인했습니다.
VM PID50776과 전용 adb PID50773은 정상 종료 코드0으로 reap했습니다.
포트15037·5680·5681의 해제도 bind로 확인했습니다.
근거는 `boot-proof.json`이며, 정정 전 원본의 실행 결과는 그대로 보존합니다.

초기 실행은 SDK의 기본 crashdata 경로를 사용했습니다. 최종 절차는
`-crash-report-mode disabled`로 이를 끕니다. 소유권을 확정하지 못한
`/tmp/android-unknown/emu-crash-37.2.13.db`의 일반 임시 부모4KiB는
수정·삭제하지 않았습니다. 이 과거 범위 이탈과 후속 정리 판단은 root가
확인해야 합니다. `failures.md`와 `cleanup-plan.json`에 근거를 남겼습니다.
전체 실행이 처음부터 완벽히 격리됐다고 주장하지 않습니다.

앱은 설치하지 않았습니다. `dev.zigmini.app` 패키지 조회는 비어 있었습니다.
앱/UI/Q02/Q03/Q15, 한국어 IME, 접근성, T6/T11의 실제 호스트 I/O·인증·모델
검증을 완료했다고 주장하지 않습니다. 독립 검증자는 이미 실제 연결과 종료를
검증했습니다. 현재 필요한 일은 ENV-V1 정정본의 좁은 독립 재확인입니다.
그 뒤 T8은 최종 고정 APK와 허용된 시험 백엔드로 별도 검증합니다.

## 정확한 보존 경로

```text
SDK:
~/Developer/zigmini-gateway-wt/attachments293-android-runtime-441e6fd3-env14/sdk
emulator:
~/Developer/zigmini-gateway-wt/attachments293-android-runtime-441e6fd3-env14/sdk/emulator/emulator
adb:
~/Developer/zigmini-gateway-wt/attachments293-android-runtime-441e6fd3-env14/sdk/platform-tools/adb
system image:
~/Developer/zigmini-gateway-wt/attachments293-android-runtime-441e6fd3-env14/sdk/system-images/android-36/default/arm64-v8a
isolated HOME:
~/Developer/zigmini-gateway-wt/attachments293-android-runtime-441e6fd3-env14/home
isolated TMP / retained raw private logs:
~/Developer/zigmini-gateway-wt/attachments293-android-runtime-441e6fd3-env14/tmp
ANDROID_USER_HOME / ANDROID_EMULATOR_HOME:
~/Developer/zigmini-gateway-wt/attachments293-clients-441e6fd3/.omo/evidence/attachments-293/android-environment/user
ANDROID_AVD_HOME:
~/Developer/zigmini-gateway-wt/attachments293-clients-441e6fd3/.omo/evidence/attachments-293/android-environment/user/avd
AVD:
~/Developer/zigmini-gateway-wt/attachments293-clients-441e6fd3/.omo/evidence/attachments-293/android-environment/user/avd/attachments293-api36-arm64.avd
```

JDK 경로는 없습니다. 기존 후보에서 사용 가능한 JDK를 찾지 못했으며,
이 환경의 emulator/adb는 네이티브이므로 Java가 필요하지 않습니다.
기존 `zigmini-android-toolchain` 빌드 이미지는 변경하지 않았습니다.
emulator37.2.13, platform-tools37.0.1, AOSP API36 revision2만 설치했습니다.
컴파일용 platform/build-tools/Studio/Google Play 이미지는 설치하지 않았습니다.
선택 이유와 공식 출처는 `sources.md`, 패키지 원문 해시는 `packages.json`,
아카이브 실측과 압축 해제 전 크기는 `install-proof.json`에 있습니다.
소스·바이너리·이미지 SHA256은 `artifact-hashes.json`에 있습니다.
이번 정정에서는 SDK·이미지·AVD를 변경하지 않았습니다.

## 검증된 제한 실행 명령

다음은 기존 환경 sanity check 명령입니다. 이번 정적 재확인을 위해
다시 실행할 명령이 아닙니다. VM/adb 명령·경로·환경·준비·종료 절차는
기존 실행과 같으며 `boot.py`의 진입 실패 설명과 예산 출력 두 문자열만
ENV-V1에 맞춰 수정했습니다.

```sh
cd ~/Developer/zigmini-gateway-wt/attachments293-clients-441e6fd3
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 \
  bun run heavy android -- \
  perl -e 'alarm shift; exec @ARGV' 360 \
  /usr/bin/python3 -B .omo/evidence/attachments-293/android-environment/boot.py
```

bounded background terminal과 completion monitor로 한 번만 실행합니다.
Android 슬롯1개와 전체 슬롯2개 제한을 기존 실행기가 관리합니다.
실행 자체300초, 실제 부팅240초, adb ACK20초, 각 adb 명령20초,
wait-for-device30초, VM 정상 종료25초, 서버 정상 종료15초입니다.
모든 자식은 소유 PID/process group으로만 종료하고 reap합니다.
실패 시에만 TERM15초 뒤 KILL10초를 적용합니다. 고정 대기나 성공 polling은
없습니다. 같은 AVD를 두 소비자가 동시에 실행하지 않습니다.

T8의 자체 UI 실행기는 이 고정 절차의 `VM_COMMAND`, 자식 환경변수,
ACK/부팅 이벤트 확인, 종료 순서를 그대로 사용하고 준비 확인과 종료 사이에
자기 검증을 수행합니다. 정정해 고정한 `boot.py`는 소비자가 편집하지 않습니다.
최종 APK를 준비하기 전에는 설치 명령을 추가하지 않습니다.

## adb 연결 계약

서버 수신은 `-L tcp:15037`입니다. 명시 hostname이 있는 `-L` 수신 구문은
이 adb에서 지원하지 않습니다. 실제 lsof는 `127.0.0.1:15037 (LISTEN)`과
소유 VM `127.0.0.1:5681`에 연결된 전용 서버 소켓을 확인했습니다.
VM 콘솔은5680, adb 포트는5681, serial은 `emulator-5680`입니다.

자식 환경은 `boot.py:22-45`에서만 구성합니다.
`ANDROID_ADB_SERVER_PORT=15037`, `ANDROID_ADB_SERVER_ADDRESS=127.0.0.1`,
`ADB_SERVER_SOCKET=tcp:127.0.0.1:15037`을 함께 고정합니다.
`ADB_USB=0`, `ADB_MDNS=0`, `ADB_EMU=0`으로 USB와 자동 검색을 끕니다.
실제 `server-status`는 `USB_DISABLED`, 준비 후 기기 목록은 소유 VM 하나입니다.
VM 포트는 기본 emulator 검색 범위 밖입니다. 해당 경고는 실제 전용 연결과
준비 검증을 통과했으며 숨기지 않았습니다.

모든 클라이언트는 보존한 adb의 절대 실행 경로를 프로세스 안에서 확장하고,
`-H 127.0.0.1 -P 15037 -s emulator-5680`을 명시합니다.
서버가 중단된 뒤 클라이언트를 호출하면 자동 서버가 새로 생길 수 있으므로
ACK와 소유 PID 생존 확인 뒤에만 명령을 실행합니다.
종료 순서는 전용 `adb ... -s emulator-5680 emu kill`, VM wait/reap,
전용 `adb ... kill-server`, 서버 wait/reap, 포트 bind 확인입니다.
기본5037 서버, 실제 폰, 공유 adb 키와 SDK에는 명령을 보내지 않습니다.

## 크기·자원·정리 소유권

아카이브 합계는1,242,960,636 bytes, ZIP 항목의 비압축 합계는
3,387,975,108 bytes입니다. 압축 해제 전 모든 아카이브의 실제 길이,
공식 SHA1, 실제 SHA256과 비압축 크기를 확인했습니다.
압축 해제 전 여유 공간은 최소99,372,527,616 bytes로,
전체 비압축 크기+10GiB VM 여유보다 컸습니다.

최종 부팅 전 메모리24GiB, memory_pressure 여유52%, swap6,999.12MiB,
디스크 여유93,206,932KiB였습니다. 준비 시 VM RSS2,134,624KiB,
adb7,712KiB였습니다. 종료 후 여유47%, swap6,991.12MiB였습니다.
fseventsd와 개별 큰 Bun RSS의 전후 값도 `boot-proof.json`에 있습니다.
독립 실행의 RSS2,817,344KiB와 전후 자원은 `verification.json:liveCheck.vm`
및 `resources`에 보존되어 있습니다. 동시에 다른 작업이 실행되므로
모든 변화가 이 VM 때문이라고 주장하지 않습니다.

2026-11-06T06:01:57Z 기준 AVD/user의 할당 크기는581,536KiB였습니다.
휴지통 이동 뒤 runtime root는3,309,452KiB, SDK는3,309,392KiB,
HOME은12KiB, 보존 TMP는48KiB였습니다. APFS의 할당 크기는 관찰값이고,
소비자 실행 후 달라질 수 있습니다. 불변 바이트의 기준은 SHA256입니다.

완전 다운로드와 빈 캐시는 다음 macOS Trash 경로로 이동했습니다.
영구 삭제나 Trash 비우기는 하지 않았습니다.

```text
~/.Trash/attachments293-env14-downloads-20261106T060300Z  (1,213,836KiB)
~/.Trash/attachments293-env14-cache-20261106T060300Z      (0KiB)
```

TMP는 초기 실패 원문 보존 때문에 남겼습니다. 원문 로그와 생성 키는
공개하거나 저장소에 올리지 않습니다. 생성 SDK와 user/AVD도 커밋하지 않습니다.
최종 정리 소유자는 T8/root입니다. 독립 검증과 T8 사용이 끝나면 위의
등록 runtime root와 생성 user/AVD 폴더만 macOS Trash로 옮깁니다.
작성된 환경 증거는 보존합니다. 일반 `/tmp/android-unknown` 경로는
별도 소유권 판단 없이 삭제하지 않습니다. 이번 정정은 새 프로세스나
일회용 runtime root를 만들지 않았고 어떤 runtime 파일도 이동·삭제하지 않았습니다.
