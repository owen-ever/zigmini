# 공식 출처와 선택 근거

확인 날짜: 2026-11-06. 아래는 이 작업에서 실제 조회한 기본 출처입니다.

1. Android Emulator command line:
   https://developer.android.com/studio/run/emulator-commandline
   HTTP 200, 응답 SHA256
   `f87a9dbd6cdda5e3d84581f443f3c56ee6e91ca9fd35d1ec8437d4dc8bf27a34`.
   `-no-window`, `-no-audio`, 메모리·포트·AVD·이미지 옵션을 확인했습니다.
2. Android Emulator acceleration:
   https://developer.android.com/studio/run/emulator-acceleration
   HTTP 200, 응답 SHA256
   `44e5e6520a81484f01fb2cbcf0336ff6babe92565d32fe1542da79723c2ea7c2`.
   macOS의 Hypervisor.Framework 경로를 확인했습니다. 별도 드라이버나
   관리자 권한 설치를 하지 않았습니다.
3. SDK 공식 매니페스트: `packages.json`의 두 URL·응답 SHA256과
   세 패키지의 공식 SHA1·크기를 보존했습니다. 실제 아카이브의 SHA256과
   압축 해제 전 ZIP 크기는 `install-proof.json`에 있습니다.
4. AOSP adb CLI 문서:
   https://android.googlesource.com/platform/packages/modules/adb/+/refs/heads/main/docs/user/adb.1.md
   base64 원문을 해독한 SHA256
   `571c12a434845ef1efbd513f32dea0fb7264e95b28923dbcdee8b44e8899228d`.
   명시 서버 주소·포트, wait-for-device, 자동 검색 설정을 확인했습니다.
5. AOSP adb 실제 구현:
   https://android.googlesource.com/platform/packages/modules/adb/+/refs/heads/main/client/commandline.cpp
   `fork-server server --reply-fd`, `--one-device`, 명시 서버 옵션을 확인했습니다.
   https://android.googlesource.com/platform/packages/modules/adb/+/refs/heads/main/client/main.cpp
   `ADB_USB=0`은 USB 초기화 전체를 건너뛰며 `ADB_EMU=0`은 기존 에뮬레이터
   검색을 건너뜁니다. ACK는 서버 초기화 뒤에 전달됩니다.
   https://android.googlesource.com/platform/packages/modules/adb/+/refs/heads/main/client/mdns_utils.cpp
   `ADB_MDNS=0`은 mDNS 검색을 끕니다.

선택은 API36 AOSP 기본 arm64-v8a 이미지 하나입니다. 앱의
`android/app/build.gradle.kts:35-40`은 compileSdk/targetSdk36,
minSdk26입니다. API26/30/35 AOSP arm64 이미지도 매니페스트에 있으나,
target36의 동작을 확인할 T8에 필요한 SDK 수준을 맞췄습니다.
Google Play 서비스 의존성은 같은 파일에 없으므로 Google APIs/Play 이미지를
추가하지 않았습니다. emulator37.2.13과 platform-tools37.0.1은 선택 당시
공식 stable 채널이며 preview는 제외했습니다. 이미지의 최소 emulator35.4.9
조건을 충족합니다.

Studio, 플랫폼 컴파일러, build-tools, Java command-line manager와 JDK는
이 부팅 환경에 필요하지 않습니다. 기존 빌드 컨테이너를 수정하지 않습니다.
이 결과는 앱 설치·UI·Q02/Q03/Q15 성공의 근거가 아닙니다.
