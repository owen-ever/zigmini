# 지그미니 안드로이드 앱

게이트웨이 웹 지그와 같은 대화를 폰에서 쓰는 네이티브 앱(Kotlin + Jetpack Compose)입니다. 게이트웨이의 기기 등록 포트(LAN, 기본 `8701`)에 붙습니다.

## 기능 (MVP)

- **기기 등록:** 앱에서 등록을 요청하면 맥의 웹 지그 화면에 확인 번호가 뜹니다. 30초 안에 승인하면 됩니다. 3번 거절되거나 만료되면 잠기고, 맥에서만 풀 수 있습니다. 발급된 기기 비밀값은 Android Keystore 키로 암호화해 폰에만 저장합니다.
- **채팅:** `main` 대화의 기록, 실시간 답변, 알림과 오류를 보여 줍니다. 답변 서식(제목, 목록, **굵게**, `코드`)도 표시합니다.
- **승인 카드와 질문 카드:** 권한 요청(승인/거절), 선택, 확인, 입력, 그리고 ask_user_question 질문 카드를 처리합니다.
- **중단:** 작업 중일 때만 입력창 옆에 중단 버튼이 보입니다.
- **쪽지:** 웹 지그와 같은 쪽지를 보고 고칩니다. 쓰는 대로 게이트웨이 DB에 자동 저장되고, 다른 기기에서 고친 내용도 바로 반영됩니다.
- **말하기:** 버튼을 누르고 있는 동안 녹음하고, 떼면 게이트웨이 STT를 거쳐 메시지로 보냅니다.
- **음성 답변:** 켜 두면 답변이 끝날 때 요약본을 읽어 줍니다. 기본값은 꺼짐입니다.

## 빌드 (도커 안에서만)

```sh
./android/toolchain/setup.sh     # 한 번만: JDK·SDK·Gradle 이미지 (체크섬 고정 + ClamAV 검사)
./android/build.sh apk           # → android/dist/zigmini-debug.apk
./android/build.sh scan          # 내려받은 Gradle·Maven 라이브러리 ClamAV 검사
./android/build.sh test          # 프로토콜·채팅 상태 단위 테스트
./android/build.sh test-live     # 임시 게이트웨이를 띄워 등록·채팅·쪽지 실제 연동 테스트
./android/build.sh screens       # 화면 렌더 → android/app/build/screenshots/*.png
```

현재 준비된 확인함 기능 빌드는 저장소 버전과 같은 `versionName 0.7.0-beta.2`, `versionCode 4`입니다. 배포 후보 APK는 반드시 현재 manifest에서 `./android/build.sh apk`로 새로 만들고, 생성된 `android/dist/zigmini-debug.apk`의 package/version/SHA256을 실제 파일에서 다시 확인합니다. 이번 후보의 고정 사본은 `android/dist/zigmini-0.7.0-beta.2-debug.apk`이며, 이전 후보는 `android/dist/zigmini-0.7.0-beta.1-debug.apk`로 보존합니다.

Google의 aapt2가 x86_64 리눅스용만 있어서 빌드 컨테이너는 `linux/amd64`(애플 실리콘에서는 에뮬레이션)로 돕니다. 디버그 서명 키는 도커 볼륨 `zigmini-android-home`에 남아서, 다시 빌드해도 앱을 지우지 않고 덮어 설치할 수 있습니다.

## 폰에 설치

1. `android/dist/zigmini-0.7.0-beta.2-debug.apk`(현재 빌드와 같은 `android/dist/zigmini-debug.apk`)를 폰으로 옮깁니다. USB, 클라우드, 메신저 무엇이든 됩니다. `adb`가 있으면 `adb install -r android/dist/zigmini-0.7.0-beta.2-debug.apk`로 설치해도 됩니다.
2. 폰에서 APK를 열고, "출처를 알 수 없는 앱 설치"를 허용해 설치합니다.
3. 앱을 열면 게이트웨이 주소가 `http://172.30.1.75:8701`로 채워져 있습니다. 다르면 고친 뒤 **주소 저장 후 다시 확인**을 누릅니다.
4. **등록 요청**을 누르고, 맥의 웹 지그(127.0.0.1:8700) 상단에 뜬 번호가 앱과 같은지 확인한 뒤 **승인**합니다.
5. 말하기 버튼을 처음 누를 때 마이크 권한을 허용합니다.

외부(NPM 도메인)에서 쓸 때는 3번에서 주소를 `https://<도메인>`으로 바꾸면 됩니다. NPM 프록시에서 WebSocket 지원을 켜 두어야 채팅이 실시간으로 옵니다.
