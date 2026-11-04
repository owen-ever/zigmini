# 패치 예정 노트

다음 패치에서 고칠 버그와 알려진 한계를 릴리스 노트 형식으로 적습니다.

- 기준: `v0.9.0-beta.2`. 갱신일 2026-10-29 KST. 이번 발행 완료 항목은 CHANGELOG의 해당 버전 절로 옮겼습니다. 설치된 맥과 폰은 바꾸지 않았습니다.
- 이 문서는 "무엇을 언제 고칠지"를 적습니다. 원인 조사의 긴 기록은 [`docs/open-issues.md`](open-issues.md)에 둡니다.
- 출하된 변경은 [`CHANGELOG.md`](../CHANGELOG.md)에 적습니다. 항목을 고쳐 출하하면 이 문서에서 지우고 CHANGELOG의 해당 버전 절에 적습니다.
- 원인 표시: **확인됨**은 코드·로그로 확인한 원인입니다. **추정**은 확인하지 않은 원인입니다. **미확인**은 근거를 다시 찾지 못한 사실입니다.
- 시각은 KST로 적습니다. CI 시각만 UTC(Z)입니다.

## 1.0.0-beta.3 발행 준비 (2026-11-04)

- 발행할 버전은 `1.0.0-beta.3`(2026-11-04 사용자 지시), Android `versionCode`는 32입니다. 엔진은 `5.1.51-zgw.4`입니다.
- 이번 버전에 들어가는 항목: 버그 271, 272 수정과 `/usage`의 HTTP 429 표시. 내용은 CHANGELOG의 1.0.0-beta.3 절에 있습니다. 버그 271, 272 항목은 이 문서에서 지웠습니다.
- GitHub CI job unit이 실패합니다(버그 278~280). 사용자 허가로 이번 한 번 CI 대신 로컬 검사를 씁니다.
- 알려진 문제로 남는 항목: 버그 278~281, 263, 264, 269, 270, 273~277(시험만), 266, 267, 245~248, 235, 236, 258, 개선 257.

## 1.0.0-beta.2 발행 완료 (2026-11-03)

- 발행한 버전은 `1.0.0-beta.2`(핫픽스, 2026-11-03 사용자 허가), Android `versionCode`는 31입니다. 엔진은 `5.1.51-zgw.3`로 바뀌지 않습니다.
- 이번 버전에 들어가는 항목: 버그 268 수정, 공통 규칙 고정 ID와 `zigmini rules [check]`, 버그 267·269 기록. 내용은 CHANGELOG의 1.0.0-beta.2 절에 있습니다. 버그 268 항목은 이 문서에서 지웠습니다.
- 이번 한 번은 사용자 허가로 GitHub CI 대신 릴리스 커밋의 로컬 검사를 씁니다. 결과는 릴리스 PR 본문에 있습니다.
- 알려진 문제로 남는 항목: 버그 263, 264(시험만), 266, 267, 269(시험만), 245~248, 235, 236, 258, 개선 257.

## 1.0.0-beta.1 발행 완료 (2026-11-02)

- 발행한 버전은 `1.0.0-beta.1`(목표 1.0.0, 2026-11-02 사용자 결정), Android `versionCode`는 30입니다. 엔진은 `5.1.51-zgw.3`입니다.
- 이 버전에 들어간 항목: 버그 228, 229, 232, 234, 237, 238~244, 255, 256, 259, 260, 261, 265와 개선 230, 231, 232, 250~254, 262. 내용은 CHANGELOG의 1.0.0-beta.1 절에 있습니다. 이 항목들은 1.0.0-beta.2 준비 때 이 문서에서 지웠습니다.
- 이번 한 번은 사용자 허가로 GitHub CI 대신 릴리스 커밋의 로컬 검사를 씁니다. 결과는 릴리스 PR 본문에 있습니다.
- 알려진 문제로 남는 항목: 버그 263, 264(시험만), 266, 245~248, 235, 236, 258, 개선 257.

## 0.9.0-beta.3 발행 완료 (2026-10-29)

- npm `latest`와 GitHub Pre-release에 `0.9.0-beta.3`을 발행했습니다. Android `versionCode`는 29입니다.
- 압축 실패 복구 릴리스입니다. 엔진은 `5.1.48-zgw` 개정 3(`5.1.48-zgw.3`), senpi `2026.10.25-2`, 대화 스키마 10입니다.
- 포함: 222·223·224·225·226·227 수정. 228·229(변이 시험 대조 실행 실패)와 217·80·184·205·212는 그대로 남습니다.
- 이번 릴리스에 한해 필수 GitHub CI를 같은 릴리스 소스의 로컬 검사로 대체했습니다(운영자 허가). CI 통과가 아닙니다. 이 PR에서 GitHub Actions 실행은 시작되지 않았습니다.
- 발행 결과: PR 24의 main 머지 `2c3b0d6a5aa6078593122d32cb19f0cacc4d178d`, 태그 `v0.9.0-beta.3`, npm `latest`, GitHub Pre-release(서명 APK). 내려받은 npm tarball과 APK가 로컬 검사 파일과 바이트 단위로 같습니다. 완료한 222·223·224·225·226·227은 CHANGELOG의 0.9.0-beta.3 절로 옮기고 이 문서에서 지웠습니다.
- 설치된 게이트웨이와 엔진은 바꾸지 않았고 폰 앱도 설치하지 않았습니다. 업데이트는 소유자가 직접 합니다.
- 이 절은 발행 후 기록입니다. 발행한 태그와 패키지 바이트를 바꾸지 않습니다.

## 0.9.0-beta.2 발행 완료 (2026-10-29)

- 발행할 버전은 `0.9.0-beta.2`, Android `versionCode`는 28입니다. 사용자 허가는 PR 머지, 태그, npm 발행, 서명 APK GitHub Pre-release까지입니다. 맥 게이트웨이 업데이트·재시작, 엔진 교체, 폰 설치는 허가 범위에 없습니다.
- 0.8.0-beta.7(스키마 7)에서 업데이트하기 위한 핫픽스입니다. 엔진은 `5.1.48-zgw` 개정 2(`5.1.48-zgw.2`), senpi `2026.10.25-2`, 대화 스키마 10입니다.
- 포함: 214·215·216·218·219·220·221 수정. 217(상태 모델 재설계)은 포함하지 않습니다. 80·184·205·212는 그대로 남습니다.
- 이번 릴리스에 한해 필수 GitHub CI를 같은 릴리스 소스의 로컬 검사로 대체합니다(운영자 허가). CI 통과가 아닙니다.
- 발행 결과: PR 23의 main 머지 `78cb593c5a3f2599a4196e877f2d07d3e90fd506`, 태그 `v0.9.0-beta.2`, npm `latest`, GitHub Pre-release(서명 APK). 내려받은 npm tarball과 APK가 로컬 검사 파일과 바이트 단위로 같습니다. 완료한 214·215·216·218·219·220·221은 CHANGELOG의 0.9.0-beta.2 절로 옮기고 이 문서에서 지웠습니다. 상세 원문은 태그 이력에 남습니다.
- 원격 확인 중 버그 222(npm 메타데이터의 홈 경로)를 발견했습니다.
- 이 절은 발행 후 기록입니다. 발행한 태그와 패키지 바이트를 바꾸지 않습니다.

## 0.9.0-beta.1 발행 완료 (2026-10-28)

- npm `latest`와 GitHub Pre-release에 `0.9.0-beta.1`을 발행했습니다. Android `versionCode`는 27입니다.
- 소스는 PR 22의 main 머지 `0109d29906dd908fce5cd3ba0c02eecbe33283b1`, 태그는 `v0.9.0-beta.1`입니다. 검사한 dev 릴리스 tree와 같습니다.
- 엔진은 `5.1.44-zgw`, senpi `2026.10.21-3`, 대화 스키마 7입니다. 완료한 180·185·196·197·199·200·201·203·204·206~211·213은 CHANGELOG의 해당 버전 절로 옮겼습니다. 상세 원문과 실패 증거는 태그 이력에 남습니다.
- 205의 검사 시작점 정책만 출하했습니다. 과거 PR 1~19 전용 이력 14922건과 GitHub 지원 요청은 계속 보류합니다. 80은 요구사항만 기록했고, 184는 미확정이며, 212의 실행기는 미수정입니다.
- 진단 보고와 수신 서버는 제외했습니다. 맥 게이트웨이·엔진 업데이트와 재시작, 폰 설치는 하지 않았습니다. 설치는 소유자가 직접 합니다.
- 이번만 필수 CI를 로컬 검사로 대체했습니다. GitHub CI 실행은 0건이며 CI 통과가 아닙니다. 실제 npm tarball과 GitHub APK를 내려받아 로컬 검사 파일과 바이트·해시 일치를 확인했습니다.
- 이 절은 발행 후 로컬 기록입니다. 발행한 태그와 패키지 바이트를 바꾸지 않습니다. [영문 릴리스 노트](releases/0.9.0-beta.1.md)와 [한국어 릴리스 노트](releases/0.9.0-beta.1.ko.md)에 결과를 남겼습니다.

## 0.8.0-beta.7 발행 범위 (2026-10-23)

- 현재 발행 기준은 `v0.8.0-beta.6`입니다. 위의 beta.5 설명은 이전 출하 기록입니다.
- 발행할 버전은 `0.8.0-beta.7`, Android `versionCode`는 `26`입니다. 사용자 허가는 npm 발행과 GitHub Pre-release까지입니다. 이 소스 기록은 발행 전에 작성하며 실제 발행 결과는 릴리스 인계에 남깁니다.
- 원격 dev `288e1f8c`에 들어간 개선 165·169·173·174·175·181·183과 버그 171·172·177·167·178 수정을 포함합니다. 엔진 후보는 `5.1.35-zgw.8`입니다.
- 버그 182·187·188·189·190·191·192·193·194·195의 테스트 보완도 포함합니다. 새 사용자 기능으로 설명하지 않습니다.
- 진단 보고 기능과 수신 서버는 서버 준비 뒤 별도 배포합니다. 이 준비에는 포함하지 않습니다. 독립적으로 dev에 합친 DEX 보안검사 수정 167·178은 포함합니다.
- 개선 180의 다이어그램 표시는 미착수입니다. 매 요청 규칙에는 ASD 글쓰기 원칙만 있습니다. 다이어그램 규칙도 구현하지 않았습니다.
- 버그 184·185를 포함한 미해결 항목은 그대로 남깁니다. 아래 완료 항목도 실제 발행 전까지 `수정 완료·배포 대기` 상태를 유지합니다.
- 이번 beta.7만 필수 GitHub CI를 동일 입력의 로컬 검사로 대체하도록 허가받았습니다. 기존 운영 지침과 다음 릴리스의 CI 정책은 바꾸지 않습니다. 맥 게이트웨이 업데이트와 폰 설치는 이번 허가에 없습니다.
- 이 절에 열거한 완료 항목의 배포 후보는 beta.7입니다. 아래 과거 작업 기록의 `미정`·`다음 beta`는 당시 상태입니다. 실제 발행 뒤 완료 항목을 해당 CHANGELOG 버전 절로 옮깁니다.
- 사용자 변화·호환성·검증 한계는 [영문 배포 준비 노트](releases/0.8.0-beta.7.md)와 [한국어 배포 준비 노트](releases/0.8.0-beta.7.ko.md)에 있습니다.

## 다음 패치 예정 (0.9.0-beta.1 이후)

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 8 | 작업 감시자의 알려진 한계와 이전 앱 호환 | 앱 호환은 beta.9 폰 설치로 해소, 한계 2건 미착수 | 한계는 미정 | 한계는 미배정 |
| 10 | OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락을 잃음 | 미착수(우회 절차만 있음) | 미정 | 미배정 |
| 11 | Opus main 압축 대책의 운영 검증 미완 | 일부 해결, 검증 대기 | 미정 | 미배정 |
| 49 | [Android 작업 상태: 공전하는 위성의 연결선이 지그 캐릭터를 가로지름](#49-android-작업-상태-공전하는-위성의-연결선이-지그-캐릭터를-가로지름) | 미착수 | 미정 | 미배정 |
| 56 | [작업 세션 모델이 보안성 콘텐츠 거부를 받으면 작업이 멈추고, 모델을 바꿀 방법이 없음](#56-작업-세션-모델이-보안성-콘텐츠-거부를-받으면-작업이-멈추고-모델을-바꿀-방법이-없음) | 미착수 | 미정 | 미배정 |
| 58 | [check-omo.sh의 연동 테스트가 같은 입력에서 간헐적으로 실패하고, 실패 출력을 남기지 않음](#58-check-omosh의-연동-테스트가-같은-입력에서-간헐적으로-실패하고-실패-출력을-남기지-않음) | 실패 출력 보존은 0.7.0-beta.13 출하, 실패 시각의 프로세스·슬롯 기록은 0.7.0-beta.15 출하, 간헐 실패 원인 미확인(재현 안 됨) | 원인 미정 | 원인 미배정 |
| 74 | [같은 압축 기록이 100ms 안에 세션 파일에 2~3번 쓰임](#74-같은-압축-기록이-100ms-안에-세션-파일에-23번-쓰임) | 미착수 | 미정 | 미배정 |
| 79 | [main이 바로 답하지 못하는 턴에서 프리코멘트를 보내지 않음: 규칙이 모델 판단에만 맡겨져 있음](#79-main이-바로-답하지-못하는-턴에서-프리코멘트를-보내지-않음-규칙이-모델-판단에만-맡겨져-있음) | 미착수(구조 전환 재검토) | 미정 | 미배정 |
| 80 | [Android 참조 밀기가 중간에 풀려 세로 스크롤로 전환됨](#80-android-참조-밀기가-중간에-풀려-세로-스크롤로-전환됨) | 미착수(사용자 보고, 재현 전) | 미정 | 미배정 |
| 81 | [세션 시작 직후 MCP 도구가 늦게 등록되면 OMO가 진행 중인 압축을 취소하고 다음 프롬프트를 거부할 수 있음](#81-세션-시작-직후-mcp-도구가-늦게-등록되면-omo가-진행-중인-압축을-취소하고-다음-프롬프트를-거부할-수-있음) | 미착수(운영 영향 추정, 관찰 없음) | 미정 | 미배정 |
| 95 | [Docker 운영에서 기기 등록 QR 만들기가 500으로 실패하고, 웹 설정 외부 접속도 저장하지 못함 (`/sbin/route` 없음, access 홈이 마운트 밖)](#95-docker-운영에서-기기-등록-qr-만들기가-500으로-실패하고-웹-설정-외부-접속도-저장하지-못함-sbinroute-없음-access-홈이-마운트-밖) | 미착수 | 미정 | 미배정 |
| 158 | [남은 넘겨줄 목록 기록 때문에 끝난 세션이 다음 엔진 시작 때 다시 열림](#158-남은-넘겨줄-목록-기록-때문에-끝난-세션이-다음-엔진-시작-때-다시-열림) | 미착수 | 미정 | 미배정 |
| 159 | [rotation-hold 뮤테이션 감시 테스트가 닫기 확인 재시도 횟수 변이를 잡지 못함](#159-rotation-hold-뮤테이션-감시-테스트가-닫기-확인-재시도-횟수-변이를-잡지-못함) | 미착수 | 미정 | 미배정 |
| 160 | [update-helper 뮤테이션 감시 테스트가 엔진 대상 조건 변이를 잡지 못함](#160-update-helper-뮤테이션-감시-테스트가-엔진-대상-조건-변이를-잡지-못함) | 미착수 | 미정 | 미배정 |
| 167 | [보안검사의 내부 호스트 규칙이 APK 안의 공개 라이브러리 이름을 내부 호스트로 잡음 (오탐)](#167-보안검사의-내부-호스트-규칙이-apk-안의-공개-라이브러리-이름을-내부-호스트로-잡음-오탐) | 수정 완료·배포 대기 | 미정 | 진단 APK 보안 작업 |
| 178 | [DEX 실행 코드 바이트를 이메일 문자열로 오인함](#178-dex-실행-코드-바이트를-이메일-문자열로-오인함) | 수정 완료·배포 대기 | 미정 | 진단 APK 보안 작업 |
| 168 | [설치 마법사의 "게이트웨이 준비를 기다리는 중"에서 "health 응답 없음"만 계속 나옴](#168-설치-마법사의-게이트웨이-준비를-기다리는-중에서-health-응답-없음만-계속-나옴) | 미착수(엔진 없음 가설 기각, 그 맥 로그 필요) | 미정 | 미배정 |
| 171 | [설치 마법사에서 외부 접속을 고르지 않으면 앱 내려받기·폰 등록 QR이 "Wi-Fi를 확인하세요"로 실패하고 마법사가 끝남](#171-설치-마법사에서-외부-접속을-고르지-않으면-앱-내려받기폰-등록-qr이-wi-fi를-확인하세요로-실패하고-마법사가-끝남) | 수정 완료·배포 대기 | 다음 beta | 작업 52bc2c74 |
| 172 | [OMO 모델 계정에 로그인하지 않으면 설치 뒤 게이트웨이가 안내 없이 멈춘 것처럼 보임](#172-omo-모델-계정에-로그인하지-않으면-설치-뒤-게이트웨이가-안내-없이-멈춘-것처럼-보임) | 수정 완료·배포 대기 | 다음 beta | 작업 52bc2c74 |
| 184 | Android 글꼴 1.5배의 음성 답변 버튼 잘림 제보 | 미확정(원본 APK에서 미재현) | 미정 | 작업 4848f076 확인 |
| 202 | UIAutomator 화면 XML의 비밀번호 필드 여부를 실제 암호로 오인함 | 미착수 | 미정 | 미배정 |
| 182 | [Android 보조 실연동 시험의 미등록 기기 status 기대값이 현재 인증 응답과 다름](#182-android-보조-실연동-시험의-미등록-기기-status-기대값이-현재-인증-응답과-다름) | 수정 완료·배포 대기 | 다음 beta | 작업 784504a7 |
| 187 | [매 요청 규칙의 알 수 없는 SDK 입력 경계 검사가 논리 변이를 놓침](#187-매-요청-규칙의-알-수-없는-sdk-입력-경계-검사가-논리-변이를-놓침) | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 188 | 변이 격리 복사본의 보안 모듈 의존 파일 누락 | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 189 | 작업 재연결 변이의 오래된 주석 기준 위치 | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 190 | CLI 연결 진단 주기의 정확한 경계 검사 누락 | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 191 | 설치 CLI의 언어·빈 답변 경계 검사 누락 | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 192 | 세션 경로 재시도 힌트의 1ms 경계 검사 누락 | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 193 | 회전 보류 상태의 기본 회복 횟수 표시 검사 누락 | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 194 | 웹 업데이트 실패의 빈 로그 경로 표시 검사 누락 | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 195 | 지연 진단의 활성 브리지 로그 선택 검사 누락 | 수정 완료·배포 대기 | 미정 | 작업 784504a7 |
| 198 | Android 큰 글꼴에서 작업 상태 사용자 칸의 설명이 잘림 | 미착수 | 미정 | 미배정 |
| 205 | 개발 보안검사에서 정리 보류한 과거 PR 전용 이력을 포함함 | 검사 정책 출하·과거 이력 보류 | 정책 0.9.0-beta.1 / 이력 미정 | 작업 78cbbf36 |
| 212 | OMO 변이 기록 두 실행기의 홈 경로 출력 | 증거 수정 완료, 실행기 수정 미착수 | 미정 | 미배정 |
| 217 | 연결 ready 상태가 thread 저장소 장애를 가림 | 현재 영향 확인·수정 미착수 | 미정 | 조사 b7a3c601 / 수정 미배정 |
| 235 | [모든 계정 차단 오류에 보존한 원래 오류를 사용량 집계와 압축 진단이 읽지 않음](#235-모든-계정-차단-오류에-보존한-원래-오류를-사용량-집계와-압축-진단이-읽지-않음) | 미착수 | 미정 | 미배정 |
| 236 | [작업이 필수 질문을 기다리는 동안 main의 지시가 큐에만 쌓이고 질문이 닫힐 때까지 전달되지 않음](#236-작업이-필수-질문을-기다리는-동안-main의-지시가-큐에만-쌓이고-질문이-닫힐-때까지-전달되지-않음) | 미착수 | 미정 | 미배정 |
| 245 | [agent-android 변이 시험이 Android 빌드 도구 이미지가 없는 맥에서 대조 실행 전에 실패함](#245-agent-android-변이-시험이-android-빌드-도구-이미지가-없는-맥에서-대조-실행-전에-실패함) | 미착수 | 미정 | 미배정 |
| 246 | [release-pack 변이 시험에서 보안 기준 출처 관련 변이 2개가 살아남음](#246-release-pack-변이-시험에서-보안-기준-출처-관련-변이-2개가-살아남음) | 미착수 | 미정 | 미배정 |
| 247 | [release-publish 변이 시험의 변이 사본에 src/security가 없어 대조 실행이 실패함](#247-release-publish-변이-시험의-변이-사본에-srcsecurity가-없어-대조-실행이-실패함) | 미착수 | 미정 | 미배정 |
| 248 | [required-question-resume 변이 시험이 증거에 시험 엔진의 홈 절대경로를 그대로 씀](#248-required-question-resume-변이-시험이-증거에-시험-엔진의-홈-절대경로를-그대로-씀) | 미착수 | 미정 | 미배정 |
| 263 | [보안 기준 guard 시험이 임시 폴더가 `/tmp`이면 setgid 모드 검사에서 실패함](#263-보안-기준-guard-시험이-임시-폴더가-tmp이면-setgid-모드-검사에서-실패함) | 미착수 | 미정 | 미배정 |
| 264 | [업데이트 재시작 계약 시험이 이전 브리지 종료를 30초 안에 못 보고 간헐적으로 실패함](#264-업데이트-재시작-계약-시험이-이전-브리지-종료를-30초-안에-못-보고-간헐적으로-실패함) | 미착수 | 미정 | 미배정 |
| 266 | [Android 매뉴얼 변이 시험에서 `manualResultOf$default` 변이 2개가 살아남음](#266-android-매뉴얼-변이-시험에서-manualresultofdefault-변이-2개가-살아남음) | 미착수 | 미정 | 미배정 |
| 273 | [Android 에이전트 변이 시험의 JVM 감시가 실패함](#273-android-에이전트-변이-시험의-jvm-감시가-실패함) | 미착수 | 미정 | 미배정 |
| 274 | [에이전트 규칙 변이 시험에서 매핑·로그 변이 7개가 살아남음](#274-에이전트-규칙-변이-시험에서-매핑로그-변이-7개가-살아남음) | 미착수 | 미정 | 미배정 |
| 275 | [형식 검증 변이 시험에서 상태 발행 변이 1개가 살아남음](#275-형식-검증-변이-시험에서-상태-발행-변이-1개가-살아남음) | 미착수 | 미정 | 미배정 |
| 276 | [mutation-runner 변이 시험이 TypeScript 비-null 단언 `!` 제거를 살아남은 변이로 셈](#276-mutation-runner-변이-시험이-typescript-비-null-단언--제거를-살아남은-변이로-셈) | 미착수 | 미정 | 미배정 |
| 277 | [ui-language 변이 시험에서 i18n 루트 판별 변이 1개가 살아남음](#277-ui-language-변이-시험에서-i18n-루트-판별-변이-1개가-살아남음) | 미착수 | 미정 | 미배정 |
| 278 | [CI의 hash-only 보안 기준 설정을 보안검사 코드가 읽지 않아 시험 15건이 실패함](#278-ci의-hash-only-보안-기준-설정을-보안검사-코드가-읽지-않아-시험-15건이-실패함) | 미착수 | 미정 | 미배정 |
| 279 | [CI 기계의 계정 이름 "runner"를 개인정보 검사어로 잡아 저장소 전체 검사가 실패함](#279-ci-기계의-계정-이름-runner를-개인정보-검사어로-잡아-저장소-전체-검사가-실패함) | 미착수 | 미정 | 미배정 |
| 280 | [CI에서 voice-host 동시 apply 시험이 시간 초과로 실패함](#280-ci에서-voice-host-동시-apply-시험이-시간-초과로-실패함) | 미착수 | 미정 | 미배정 |
| 281 | [작업 세션의 환경 변수가 새어 들어가면 bridge-omo-pin 시험이 로컬에서 실패함](#281-작업-세션의-환경-변수가-새어-들어가면-bridge-omo-pin-시험이-로컬에서-실패함) | 미착수 | 미정 | 미배정 |
| 282 | [끝나지 않은(submitted) 작업 카드를 비워도 게이트웨이 업데이트·재시작 뒤 상태창에 다시 생김](#282-끝나지-않은submitted-작업-카드를-비워도-게이트웨이-업데이트재시작-뒤-상태창에-다시-생김) | 미착수 | 미정 | 미배정 |

### 278. CI의 hash-only 보안 기준 설정을 보안검사 코드가 읽지 않아 시험 15건이 실패함

- **증상:** 2026-11-04 KST PR 27(1.0.0-beta.3)의 CI job unit에서 secret-scan 시험 8건, release-pack guard 시험 6건, npm 패키지 파일 검사 1건의 일부가 실패했습니다. 검사 스크립트가 `private_scan_baseline_missing`(보안 기준 없음)으로 바로 끝나고, 시험은 종료 코드 0이나 1을 기대합니다.
- **원인(확인됨):** CI 설정(`.github/workflows/ci.yml:26`)은 job unit에 `ZGW_SECURITY_BASELINE: hash-only`를 주고, 운영 문서도 이 선언이 있으면 기준 파일 없이 돈다고 씁니다. 그러나 기준 출처를 고르는 `resolveBaselineSource`(`src/security/baseline.ts:114-122`)는 이 환경 변수를 읽지 않고, `hashOnlySource()`를 부르는 곳도 없습니다. CI 기계에는 보안 기준 파일도 옛 목록도 없으므로 출처가 "missing"이 됩니다. 2026-10-31 보안검사 통합(95aca918 이후)부터입니다. 이 맥에는 기준 파일이 있어 로컬 test:all은 통과합니다.
- **영향 범위:** dev→main PR의 필수 CI(job unit)가 항상 실패합니다. 제품 동작 영향은 없습니다.
- **고치는 방향(제안):** `resolveBaselineSource`가 `ZGW_SECURITY_BASELINE=hash-only`를 읽어 hash-only 출처를 고르게 합니다. 고치기 전 실패·고친 뒤 통과 시험을 넣습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** GitHub Actions 실행 41669212112(PR 27, 커밋 6607edb7, job unit)의 실패 로그(`secret-scan.test.ts:96,115,128,146,166,194`, `release-pack.guards.ts:120`, `repo-scan.ts:348`).

### 279. CI 기계의 계정 이름 "runner"를 개인정보 검사어로 잡아 저장소 전체 검사가 실패함

- **증상:** 같은 CI 실행에서 "every file git tracks has no private string ...", "every commit, tag and file reachable from the refs ...", "the files npm would pack and the APK sources ..." 시험이 `private-list` 규칙으로 .omo/evidence의 변이 기록과 host/omo-check/patches의 패치에서 90건 넘게 발견했습니다. 로그에서 파일 이름 "mutation-runner-..."의 "runner" 부분이 `<redacted>`로 가려져 있습니다.
- **원인(추정):** 검사는 실행 기계의 계정 이름을 자동 검사어로 넣습니다(`src/security/repo-scan.ts:328`, `userInfo().username`). GitHub CI 기계의 계정 이름은 "runner"이므로 평범한 단어 "runner"를 개인정보로 잡는 것으로 봅니다. CI에서 직접 확인하지 않았습니다.
- **영향 범위:** CI job unit 2~3건. 제품 동작 영향은 없습니다.
- **고치는 방향(제안):** CI 로그로 원인을 먼저 확인한 뒤, hash-only 모드에서 계정 이름 자동 항목을 어떻게 다룰지 정합니다(예: hash-only에서는 계정 이름 항목을 빼기).
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** GitHub Actions 실행 41669212112(PR 27, 커밋 6607edb7, job unit)의 실패 로그.

### 280. CI에서 voice-host 동시 apply 시험이 시간 초과로 실패함

- **증상:** 같은 CI 실행에서 `test/unit/voice-host.test.ts:192` "two concurrent applies start one fake per port"가 실패했습니다. `voice.sh apply` 두 개가 모두 종료 코드 1로 끝났습니다(32.6초).
- **원인(추정):** CI 기계에서 두 실행의 잠금 대기나 가짜 서버 시작이 시간 한도를 넘었습니다. 확인하지 않았습니다.
- **영향 범위:** CI job unit 1건. 제품 동작 영향은 확인하지 않았습니다.
- **고치는 방향(제안):** 고정 시간 대기 대신 정확한 신호(가짜 서버 준비, 잠금 해제)를 기다리게 고칩니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** GitHub Actions 실행 41669212112(PR 27, 커밋 6607edb7, job unit)의 실패 로그.

### 281. 작업 세션의 환경 변수가 새어 들어가면 bridge-omo-pin 시험이 로컬에서 실패함

- **증상:** 2026-11-04 KST 작업 10099181이 릴리스 커밋 6607edb7에서 작업 세션 환경 그대로 `bun run heavy test -- bun run test:all`을 돌리자 `test/unit/bridge-omo-pin.test.ts:25` "bridge without a pinned omo ..." 하나가 실패했습니다(단위 3467 통과, 1 실패). 브리지가 `omo/current` 대신 고정 엔진 `omo/5.1.51-zgw.3` 경로를 찾았습니다.
- **원인(추정):** 작업 세션에 `ZGW_*`·`ZIGMINI_*` 변수 26개가 있었고, 이 값이 시험의 브리지에 넘어갔습니다(버그 97과 같은 종류). 같은 시험을 `env -i` 깨끗한 환경에서 다시 돌리자 1 통과, 0 실패였습니다(확인됨).
- **영향 범위:** 작업 세션에서 깨끗한 환경 없이 돌린 test:all만입니다. 제품 동작 영향은 없습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** 작업 10099181의 임시 로그(커밋하지 않음), 깨끗한 환경 단독 실행 결과.

### 282. 끝나지 않은(submitted) 작업 카드를 비워도 게이트웨이 업데이트·재시작 뒤 상태창에 다시 생김

- **증상:** 사용자 보고(2026-11-04 KST). 작업 a2a758aa("main 대화 요약(압축) 실패 원인 조사와 수정")의 카드를 상태창에서 비워도, 앱(게이트웨이) 업데이트 뒤 카드가 다시 생깁니다. 이 작업은 2026-10-29에 새 작업으로 이어받기로 했지만, 저장된 작업 상태는 submitted(마지막 명령 seq 17, 마지막 변경 2026-10-29T12:40:43Z)로 남아 있습니다.
- **원인(확인됨, 코드):** 카드 비우기(`POST /api/work-status/dismiss`, `src/main.ts:860-864`)는 작업 상태를 바꾸지 않습니다. `WorkStatusFeed.dismiss`(`src/work-status.ts:238-249`)는 설정 `workStatus.slots`에서 그 칸만 null로 바꿉니다. 비우기는 감시자 판정이 completed·failed·cancelled·broken일 때만 됩니다(`src/work-status.ts:68,244`). 그런데 저장 상태가 submitted인 작업은 게이트웨이가 다시 뜬 직후 판정이 broken이 아닙니다. OMO 연결 전에는 `omo_not_ready`, 연결 뒤 실행 신호를 받기 전에는 `runtime_unknown`이고, 둘 다 submitted를 running으로 보여 줍니다(`src/work-watch.ts:160-161,169,187`). 판정은 메모리의 실행 신호(Live)로 다시 시작하므로, broken이 되려면 보고 요청·응답 시간(기본 각 10분)이 다시 지나야 합니다. 이 사이 `assignSlots`는 비울 수 없는 상태의 작업을 대기열에 넣고 빈 칸에 다시 배치합니다(`src/work-status.ts:158-159`). 그래서 비운 카드가 업데이트(게이트웨이 재시작)마다 다시 생깁니다.
- **원인(추정):** 이 작업의 OMO 세션은 이미 실행하지 않으므로, 판정은 시간이 지나면 다시 broken("보고 없이 멈춤" 등)이 되고 사용자가 다시 비울 수 있습니다. 재시작 때 `WorkRouter.onStatus`가 끝나지 않은 작업을 다시 맞추는 경로(`src/work.ts:715-778`)와 `readEvidence`의 runtime_not_running 처리(`src/work.ts:639-646`)는 저장 상태를 submitted나 unknown으로만 둡니다. 끝나지 않은 작업을 닫는 길은 작업의 completed 보고나 main의 cancel 명령뿐입니다. 미처리 명령 seq 17 자체가 원인이라는 근거는 찾지 못했습니다.
- **영향 범위:** 저장 상태가 submitted·running·unknown으로 남은 모든 버려진 작업. 업데이트·재시작마다 카드가 상태창 칸을 다시 차지하고, 사용자가 다시 비워야 합니다. 작업 상태와 엔진 세션에는 영향이 없습니다.
- **고치는 방향(제안):** 1) 사용자가 비운 작업 id와 그때의 마지막 명령 seq를 설정에 기록하고, 새 명령이나 새 보고가 없으면 `assignSlots`가 다시 넣지 않게 합니다. 2) 또는 버려진 작업은 main이 cancel 명령으로 닫는 절차를 문서와 카드 메뉴에 둡니다. 고치기 전 실패·고친 뒤 통과 시험(재시작 뒤 비운 칸 유지)을 넣습니다.
- **담당 / 예정 버전 / 상태:** 정리(housekeeping) 작업(계획 `.omo/plans/housekeeping.md`, 상태 정리 역할) / 다음 beta / 수정 완료·배포 대기. 사용자 결정(2026-11-04): 시간 제한 없음, 끝 상태는 기존 `failed`·`cancelled`와 이유(스키마 변경 없음), 판정할 수 있으면 근거를 남기고 닫음, 모호하면 main을 거쳐 사용자 확인, 기존 남은 작업도 같은 코드로 처리.
- **수정 커밋(feat/housekeeping):** 6f401beb(감시자: 받아들이지 못한 명령을 실행 중으로 보이지 않음), 35849701(`Store.closeByReconcile`), 47abb952(근거 판정기), 947a9eaf(작업 사건에서 상태 정리 실행), 2cec6fff(이유 문구), f6160f0b(API와 트리거).
- **근거:** 코드 위치는 위와 같습니다(origin/dev ae73e468). 운영 업데이트 기록 `~/.zigmini/logs/updater.log` 2026-11-04T01:42:43Z(10:42 KST) 슬롯 b 승격. 운영 `gateway.log`에는 이 작업 id 기록이 없습니다(카드 배치는 로그를 남기지 않음). 작업 상태는 main의 작업 목록 조회값입니다.

### 286. 정리(GC)가 고른 파일과 폴더를 휴지통이 아니라 영구 삭제함

- **증상:** 웹 설정 "정리"에서 고른 DB 백업, 엔진 버전 폴더, 업데이트 파일, 임시 폴더, 에이전트 휴지통 항목이 macOS 휴지통으로 가지 않고 바로 지워집니다. 잘못 고르면 되살릴 수 없습니다. 설치 규칙 "삭제는 휴지통"과 맞지 않습니다.
- **원인(확인됨, 코드):** `systemGcDeps.remove`가 `rmSync(path, { recursive: true })`입니다(`src/gc.ts:342`, 기준 트리 origin/dev f879c958).
- **영향 범위:** 0.7.0-beta.15부터 "정리"(`POST /api/gc/clean`)로 지운 모든 항목. 고른 항목만 지우므로 고르지 않은 파일에는 영향이 없습니다.
- **담당 / 예정 버전 / 상태:** 정리(housekeeping) 작업 / 다음 beta / 수정 완료·배포 대기. 이제 `/usr/bin/trash`(없으면 Finder)로 휴지통에 옮깁니다. 휴지통이 없는 체크아웃 컨테이너만 DB 백업을 바로 지우고 감사 기록에 `method: "deleted"`, `why: "no_macos_trash"`를 남깁니다.
- **근거:** `.omo/plans/housekeeping.md` E-2, 수정 커밋 2a6d62f9(feat/housekeeping), 시험 `test/unit/housekeeping-trash.test.ts`, 증거 `.omo/evidence/housekeeping/task-2.md`.

### CI 수정 논의 (2026-11-04)

- GitHub CI는 2026-10-20부터 main·PR 실행이 모두 실패했습니다(`gh run list`). 1.0.0-beta.1, beta.2, beta.3은 사용자 허가로 CI 대신 로컬 검사를 썼습니다. 10월 20~30일 실패의 원인은 따로 보지 않았습니다.
- 1.0.0-beta.3 배포 중 사용자 결정: "권장대로 진행하는데, ci 수정에 대한 논의를 작업 예정항목에 기록해둬". 이번 배포는 로컬 검사로 대신하고, CI 수정(278~280)은 별도 작업으로 나눕니다.
- 고치는 방향: 278은 hash-only 설정 읽기를 연결합니다. 279는 CI 로그를 확인한 뒤 hash-only에서 계정 이름 항목을 처리합니다. 280은 고정 시간 대기 대신 정확한 신호를 기다립니다.
- CI를 고친 뒤 다음 배포부터는 CI 통과를 머지 조건으로 다시 씁니다.

### 273. Android 에이전트 변이 시험의 JVM 감시가 실패함

- **증상:** 2026-11-03 작업 terra-a1a2d1eb의 전체 `bun run test:mutation`에서 `agent-android.test.ts`가 시드 `1811338114`로 실패했습니다. Docker 빌드는 실행되었으나 `AgentConversationMutationTest > seededCodeMutantsOfTheAgentFilterAreKilledByTheGuardTests`가 실패했고 `:app:testDebugUnitTest`가 종료 코드 1을 반환했습니다.
- **원인(추정):** 선택한 ChatState 변이를 JVM 감시가 잡지 못했거나 감시 실행이 실패했습니다. 세부 원인은 확인하지 않았습니다. 빌드 도구 이미지가 없어 실행 전 실패한 245번과는 관측한 실패 단계가 다릅니다.
- **영향 범위:** 전체 변이 검사의 통과 및 dev 머지 조건. Terra 작업은 Android 코드와 이 감시 테스트를 바꾸지 않았습니다. 제품 동작 영향은 확인하지 않았습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `test/unit/agent-android.guards.ts:22`, `test/mutation/agent-android.test.ts:9`, `.omo/evidence/terra-a1a2d1eb/verification.md`.

### 274. 에이전트 규칙 변이 시험에서 매핑·로그 변이 7개가 살아남음

- **증상:** 2026-11-03 작업 terra-a1a2d1eb의 전체 `bun run test:mutation`에서 `agent-rules.test.ts`가 시드 `976300883`로 16개 중 9개만 잡았습니다. `src/agent-rules.ts:122-136`의 규칙 매핑 조건, `replaces`·`unknown_id` 분류 및 로그 개수 경계 변이 7개가 살아남았습니다.
- **원인(확인됨):** 현재 변이 guard가 두 규칙 파일이 모두 사용되는 조건과 `replaced`·`unknown_ids` 로그의 정확한 분류·개수를 관찰하지 않습니다.
- **영향 범위:** 전체 변이 검사의 통과 및 dev 머지 조건입니다. Terra 작업은 `src/agent-rules.ts`와 해당 변이 guard를 바꾸지 않았습니다. 제품 동작 변경은 확인되지 않았습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `.omo/evidence/terra-a1a2d1eb/mutation-final/2026-11-03T015056.775Z-agent-rules-seed976300883.json`, `test/mutation/agent-rules.test.ts`.

### 275. 형식 검증 변이 시험에서 상태 발행 변이 1개가 살아남음

- **증상:** 2026-11-03 작업 terra-a1a2d1eb의 전체 `bun run test:mutation`에서 `formal-verification.test.ts`가 시드 `1779452542`로 16개 중 15개만 잡았습니다. `src/formal-verification.ts:244`의 `return this.emit();` 삭제 변이가 살아남았습니다.
- **원인(확인됨):** 현재 변이 guard가 해당 분기에서 상태 발행이 실제로 호출되는지를 관찰하지 않습니다.
- **영향 범위:** 전체 변이 검사의 통과 및 dev 머지 조건입니다. Terra 작업은 형식 검증 코드와 해당 변이 guard를 바꾸지 않았습니다. 제품 동작 변경은 확인되지 않았습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `.omo/evidence/terra-a1a2d1eb/mutation-final/2026-11-03T015627.031Z-formal-verification-seed1779452542.json`, `test/mutation/formal-verification.test.ts`.

### 276. mutation-runner 변이 시험이 TypeScript 비-null 단언 `!` 제거를 살아남은 변이로 셈

- **증상:** 2026-11-03 작업 terra-a1a2d1eb의 dev 예외 머지 검사에서 `mutation-runner.test.ts`의 `script-run` 묶음이 시드 `1658671972`로 2개 중 1개만 잡았습니다(파일 실패 보고 시드는 첫 묶음 시드 `1440735894`). 살아남은 변이는 `scripts/mutation-run.ts:109`의 `process.getuid!()`를 `process.getuid()`로 바꾼 `negation-removal`입니다.
- **원인(확인됨):** 이 `!`는 TypeScript 비-null 단언이라 실행 코드가 같습니다(동등 변이). 변이 연산자가 논리 부정이 아닌 `!`도 고르고, 이 파일의 동등 변이 제외 목록에 없습니다.
- **재현(확인됨):** Terra를 포함하지 않은 깨끗한 origin/dev `d074c9f2` 사본에서 같은 시드로 같은 변이가 살아남아 같은 파일이 실패했습니다.
- **영향 범위:** 시드에 따라 전체 변이 검사가 실패합니다. 제품 동작 영향은 없습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `.omo/evidence/terra-a1a2d1eb/mutation-exception/2026-11-03T031509.449Z-mutation-runner-script-run-seed1658671972.json`, `test/mutation/mutation-runner.test.ts:49`.

### 277. ui-language 변이 시험에서 i18n 루트 판별 변이 1개가 살아남음

- **증상:** 같은 검사에서 `ui-language.test.ts`가 시드 `2069510751`로 12개 중 11개만 잡았습니다. `web/i18n.js:47`의 `typeof root.matches === "function" && root.matches(SELECTOR)`에서 `&&`를 `||`로 바꾼 변이가 살아남았습니다.
- **원인(확인됨):** 현재 guard가 `matches` 함수가 있으나 선택자에 맞지 않는 루트를 번역하지 않는지 관찰하지 않습니다.
- **재현(확인됨):** 깨끗한 origin/dev `d074c9f2` 사본에서 같은 시드로 11/12, 같은 파일 실패.
- **영향 범위:** 전체 변이 검사의 통과 조건. 제품 동작 변경은 확인되지 않았습니다. Terra 작업은 이 파일들을 바꾸지 않았습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `.omo/evidence/terra-a1a2d1eb/mutation-exception/2026-11-03T031733.799Z-ui-language-seed2069510751.json`, `test/mutation/ui-language.test.ts`.

### 245. agent-android 변이 시험이 Android 빌드 도구 이미지가 없는 맥에서 대조 실행 전에 실패함

- **증상:** 2026-11-01 01:1x KST 작업 d2fdacd8의 전체 `bun run test:mutation`에서 `agent-android.test.ts`가 시드 `732399625`로 곧바로 실패했습니다. 오류는 "빌드 도구 이미지가 없습니다. ./android/toolchain/setup.sh 를 먼저 실행하세요."이고 종료 코드 1입니다.
- **원인(확인됨):** 이 변이 시험은 Android 빌드 도구 Docker 이미지로 ChatState 감시를 돌립니다(`test/unit/agent-android.guards.ts:22`). 이 맥에는 그 이미지가 없습니다. 같은 시드로 순수 dev(`9f26ec4a`) 사본에서도 같은 실패가 납니다.
- **영향 범위:** 로컬 전체 `bun run test:mutation`의 이 파일 하나입니다. 이미지가 없으면 변이를 하나도 시험하지 못한 채 실패로 셉니다. 제품 동작 변경은 없습니다. Android Docker 실행은 별도 허가가 필요해 이 작업에서 돌리지 않았습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `.omo/evidence/mutation-bugs-d2fdacd8/mutation-full.md`, 순수 dev 대조 실행 기록(같은 시드).

### 246. release-pack 변이 시험에서 보안 기준 출처 관련 변이 2개가 살아남음

- **증상:** 같은 실행에서 `release-pack.test.ts`가 시드 `1154045139`로 20개 중 18개만 잡았습니다. 살아남은 변이는 `scripts/release-pack.ts:263`의 `registry: env.ZIGMINI_REGISTRY_URL || null`에서 `||`를 `&&`로 바꾼 것과, `scripts/release-pack.ts:259`의 `privateList: source.kind === "legacy-list" ? source.path : null`에서 `===`를 `!==`로 바꾼 것입니다.
- **원인(추정):** 보안검사 통합(작업 1cedcbe3)으로 생긴 기준 출처·등록소 값이 감시 테스트의 결과 비교에 들어 있지 않습니다. 같은 시드로 순수 dev(`9f26ec4a`) 사본에서도 같은 두 변이가 살아남습니다(18/20).
- **영향 범위:** 릴리스 패키지 스크립트의 테스트 감시입니다. 제품 동작 변경은 확인되지 않았습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `.omo/evidence/mutation-bugs-d2fdacd8/mutation-full/`의 release-pack 시드 1154045139 결과, 순수 dev 대조 실행 기록.

### 247. release-publish 변이 시험의 변이 사본에 src/security가 없어 대조 실행이 실패함

- **증상:** 같은 실행에서 `release-publish.test.ts`가 시드 `902876522`로 대조 실행부터 `mutation_control_killed: load: Cannot find module '../src/security/repo-scan.ts'`로 실패했습니다.
- **원인(확인됨):** 보안검사 엔진이 `src/security/`로 옮겨진 뒤(작업 1cedcbe3) `scripts/release-publish.ts`가 `../src/security/repo-scan.ts`를 가져옵니다. 변이 시험은 변이 사본에 `scripts`만 복사합니다(`test/mutation/release-publish.test.ts`의 `copy: ["scripts"]`). 같은 시드로 순수 dev(`9f26ec4a`) 사본에서도 같은 실패가 납니다.
- **영향 범위:** 로컬 전체 `bun run test:mutation`의 이 파일 하나입니다. 감시가 변이를 하나도 시험하지 못합니다. 제품 동작 변경은 없습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `.omo/evidence/mutation-bugs-d2fdacd8/mutation-full.md`, 순수 dev 대조 실행 기록(같은 시드).


### 248. required-question-resume 변이 시험이 증거에 시험 엔진의 홈 절대경로를 그대로 씀

- **증상:** 2026-11-01 작업 d2fdacd8의 전체 `bun run test:mutation`에서 `required-question-resume.test.ts`가 만든 증거 JSON의 `omo` 값에 홈 절대경로가 들어갔습니다. 이 파일을 커밋하면 `test:all`의 보안검사(추적 파일, Git 객체)가 private-term, private-list, user-home-path로 실패합니다.
- **원인(확인됨):** `test/mutation/required-question-resume.test.ts:106`이 `omo: DIR`을 홈 경로를 `~`로 바꾸지 않고 씁니다. 시험 엔진(`ZGW_OMO_BIN`)이 홈 폴더 아래 있으면 경로가 그대로 남습니다. `harness-mcp-isolation` 변이 시험은 같은 값을 `tildeHome`으로 씁니다.
- **영향 범위:** 전체 변이 실행 증거를 커밋하는 모든 작업입니다. 커밋 전에 손으로 고쳐야 합니다. 이번 작업은 그 파일의 홈 경로를 `~`로 바꿔 커밋했습니다. 제품 동작 변경은 없습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** `.omo/evidence/mutation-bugs-d2fdacd8/mutation-full/`의 required-question-resume 시드 269062446 결과(커밋본은 `~`로 고침), 보안검사 실패 기록 `.omo/evidence/mutation-bugs-d2fdacd8/mutation-full.md`.

### 270. 맥에 부하가 높을 때 test:all의 시간 한도 시험이 실행마다 다른 항목으로 실패함

- **증상:** 2026-11-03 작업 88b2c56f가 같은 트리에서 `test:all`을 세 번 돌렸습니다(load average 약 5~9). 실패 항목이 매번 달랐습니다. 1) `test/unit/decision-reconcile.test.ts:43` 평균 150.6ms(한도 100ms). 2) `test/contract/reopened-rotation.contract.test.ts` 2건이 60초 대기 초과(`open_failed: session_held`). 같은 파일만 다시 돌리면 2 통과 0 실패입니다. 3) 계약 시험 "bug 118: a restarted gateway waits out the previous OMO host's session claim"이 실패했습니다(세 번째 실행, 3462 단위 통과, 계약 197 통과 1 실패).
- **원인(추정):** 다른 작업의 무거운 명령과 동시에 돌 때 고정 시간 한도나 엔진 세션 점유 해제 대기가 맞지 않습니다. 변경 파일(`src/usage.ts`)과 관련이 없습니다.
- **영향 범위:** dev 머지 전 `test:all`을 한 번에 통과시키기 어렵습니다. 제품 동작 변경은 확인되지 않았습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** 작업 88b2c56f의 test:all 로그 3개(2026-11-03 KST 오전, 커밋하지 않은 임시 로그), 단독 재실행 로그.

### 235. 모든 계정 차단 오류에 보존한 원래 오류를 사용량 집계와 압축 진단이 읽지 않음

- **증상:** 버그 234 수정으로 `AllAccountsBlockedError.original`에 원래 오류(`ClassifiedSdkError`, 그 안에 SDK 실패)가 남습니다. 그러나 (1) 실패한 요청의 청구 사용량을 읽는 `sdkResultFailureUsage`는 한 단계 `.original`만 봅니다. 두 단계인 이 경우 사용량을 집계하지 않습니다. (2) 압축 실패 기록은 여전히 일반 "모든 계정 차단" 안내만 남기고 원래 제공자 문구는 남기지 않습니다.
- **원인(확인됨):** `anthropic-subscription/errors.js`의 `sdkResultFailureUsage`가 오류 자신과 바로 아래 `.original`만 확인합니다. `stream.js`는 바깥 오류를 `withAuthGuidance`에 넘기고, 이 함수는 `AllAccountsBlockedError`이면 `.original`을 읽지 않고 계정 풀 안내만 돌려줍니다(`stream-guidance.js:6-10`). 버그 234 수정 전에는 원래 오류 자체가 없었으므로 새 회귀가 아니라 기존 한계입니다.
- **영향 범위:** 마지막으로 남은 계정이 청구된 실패를 내고 다른 계정이 모두 막힌 경우의 사용량 표시와, 그때의 압축 실패 진단 문구입니다. 계정 차단 분류와 재시도는 영향이 없습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** 작업 3ca0f87f의 상류 포팅 검토(provider) 결과. 5.1.51 후보의 `errors.js:47-52`, `stream.js:266-274`, `failover.js:369-374`, 원본 `stream-guidance.js:6-10`, `compaction/speculative.js:65-85`.

### 236. 작업이 필수 질문을 기다리는 동안 main의 지시가 큐에만 쌓이고 질문이 닫힐 때까지 전달되지 않음

- **증상:** 2026-10-31 작업 cf23c52c가 같은 제목("검토 계속")의 필수 질문을 13:08~13:32 KST에 네 번 올렸습니다. 13:30:32 KST 질문에 사용자가 자유 답변을 하자, 작업은 13:32:18 KST에 같은 결정을 묻는 새 질문(결정 5f7b3dd9)을 다시 올렸습니다. 사용자가 채팅으로 준 지시를 main이 13:40:16 KST에 작업 지시 seq 4(`zgw_work_send`)로 보냈습니다. 이 지시는 disposition `queued`로 남았고, 작업 세션은 `waiting_human` 상태로 약 47분 멈췄습니다. 14:19:35 KST에 main이 질문을 닫자(dismiss) 그때 seq 4가 전달됐습니다. main과 사용자는 지시가 질문을 대신한다고 알고 있었습니다. 게이트웨이는 지시가 열린 질문 뒤에 막혀 있다는 것을 알리지 않았습니다(main 관찰).
- **원인(확인됨):** 작업 세션이 필수 질문을 기다리는 동안(`waiting_human`) 엔진은 새 지시를 받아도 `queued`로만 둡니다. 세션 기록에서 13:40:16 KST의 `pending_input_transition` 뒤 `rpc_client_message_admission`이 `queued`입니다. 같은 입력의 `pending_input_transition`과 `running` 승격은 질문이 닫힌 14:19:35 KST에야 기록됩니다.
- **원인(추정):** 작업이 자유 답변을 받은 뒤 같은 결정을 다시 묻는 새 질문을 올렸습니다. 그래서 사용자 화면에 같은 제목의 질문이 두 개로 보였습니다.
- **영향 범위:** 필수 질문을 연 작업 세션 전체입니다. 작업이 사용자 지시를 받지 못하고 멈춥니다. 작업 감시와 상태 화면에는 "대기 중"으로만 보여, main과 사용자는 지시가 막힌 것을 알 수 없습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** 작업 세션 기록 `~/.zigmini-gateway/omo-agent/sessions/zgw-work-1d34a741….jsonl`의 `ask-user:question`(headers "검토 계속", 2026-10-31T04:08:18Z, 04:19:01Z, 04:30:32Z, 04:32:18Z), `session-lifecycle`(`waiting_human` since 04:32:18Z, `running` 05:19:35Z), `pending_input_transition`(04:40:16Z, 05:19:35Z)과 `rpc_client_message_admission`(`queued` 04:40:16Z, `running` 05:19:35Z) 항목입니다. 결정 5f7b3dd9 기록(`GET /api/decisions/<id>`)은 main이 조회했습니다. 이 기록 작업은 운영 API를 조회하지 않았습니다.

### 258. runtime 권한 만료 시험이 `work_http_409`로 실패함

- **증상:** `test/runtime/task7-gateway.test.ts`의 "real worker expires an unanswered permission, obtains a new approval, links it explicitly and completes"가 엔진 5.1.51-zgw.3에서 36초 뒤 `inbox_event_timeout`으로 실패합니다. 가짜 모델이 `zgw_work_report` 결과를 JSON으로 읽다가 `JSON Parse error: Unexpected identifier "work_http_409"`를 냅니다(`test/fixtures/fake-model.ts:90`).
- **원인(추정):** 작업 보고 요청을 게이트웨이가 409(충돌)로 거부하는데, 가짜 모델 시나리오는 성공 응답만 기대합니다. 거부 이유는 확인하지 않았습니다. runtime 테스트는 test:all과 CI에 들지 않아 언제부터 실패했는지 모릅니다.
- **영향:** 이 runtime 시험 하나입니다. 제품 동작 영향은 확인하지 않았습니다. 같은 파일의 다른 시험과 나머지 runtime 파일 5개는 통과합니다.
- **담당:** 미배정(발견: 작업 c0651869). **예정 버전:** 미정. **상태:** 미착수.
- **근거:** origin/dev 16d54199를 따로 꺼낸 임시 worktree에서 같은 시험 단독 실행 결과 1 실패(2026-11-01). `.omo/evidence/test-isolation-c0651869/base-dev-task7-permission-expiry.log`, `after-fix-runtime.log`(12 통과, 1 실패).

### 263. 보안 기준 guard 시험이 임시 폴더가 `/tmp`이면 setgid 모드 검사에서 실패함

- **증상:** `TMPDIR=/tmp`로 `bun run test:all`을 돌리면 "security baseline guard: read-requires-exact-0600-mode-and-a-regular-owned-file" 하나가 실패합니다. 기대값은 `{ ok: false, error: "insecure" }`이고, 실제로는 기준 파일을 읽어 `ok: true`가 나옵니다. 사용자 임시 폴더(기본 `TMPDIR`)에서는 통과합니다.
- **원인(확인됨):** 시험은 `tmpdir()` 아래에 파일을 만들고 모드 0o2600(setgid)을 건 뒤 "insecure"를 기대합니다(`test/unit/security-baseline.guards.ts:297`). macOS의 `/tmp` 안 파일은 폴더의 그룹(gid 0, wheel)을 받습니다. 파일 주인이 그 그룹에 없으면 시스템이 `chmod`의 setgid 비트를 말없이 지웁니다. 그래서 파일이 0600이 되고 검사를 통과합니다. 같은 맥에서 `/tmp`는 2600 → 600, 사용자 임시 폴더(gid 20)는 2600을 유지하는 것을 확인했습니다(2026-11-02).
- **영향:** 시험만의 문제입니다. 제품의 기준 파일 검사는 바뀌지 않습니다. `TMPDIR`을 `/tmp`로 주고 돌린 test:all은 실패합니다. 변이 실행기는 파일별 임시 폴더를 `/tmp` 아래에 만들기 때문에(`scripts/mutation-run.ts:106`, 버그 228) security-baseline 변이 시험의 대조 실행도 실패할 수 있습니다(추정, 실행하지 않음).
- **담당:** 미배정(발견: 작업 599504c1). **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `.omo/evidence/read-label-599504c1/test-all-run2-tmpdir-tmp.txt`(단위 3394 통과, 1 실패). 같은 코드를 기본 `TMPDIR`로 돌린 `test-all-run3-default-engine.txt`에서는 단위 3395 통과, 0 실패입니다.

### 264. 업데이트 재시작 계약 시험이 이전 브리지 종료를 30초 안에 못 보고 간헐적으로 실패함

- **증상:** `test/contract/update-restart-continuity.contract.test.ts`의 "an update's bridge and gateway restart keeps the conversation and finishes the interrupted work"가 test:all 안에서 `old bridge exit did not complete within 30000ms`로 실패했습니다(32.9초). 같은 코드·같은 엔진(5.1.51-zgw.3)으로 이 파일만 다시 돌리자 7.8초에 통과했습니다(2026-11-02).
- **원인(추정):** 시험이 이전 브리지 프로세스의 종료를 고정 30초 한도로 기다립니다(`test/contract/harness.ts:95`). 실패한 실행의 기록에 `senpi rpc host stall: event loop blocked 512ms`가 있고, 그때 다른 작업들이 무거운 명령 슬롯을 모두 쓰고 있었습니다. 맥의 부하로 이전 브리지가 늦게 끝났거나 끝나지 않았는지는 확인하지 않았습니다.
- **영향:** dev 머지 전 test:all이 같은 코드에서 성공·실패할 수 있습니다. 제품 업데이트 때 이전 브리지가 늦게 끝나는지는 확인하지 않았습니다.
- **담당:** 미배정(발견: 작업 599504c1). **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `.omo/evidence/read-label-599504c1/test-all-run4-omo5151.txt`(계약 197 통과, 1 건너뜀, 1 실패), `update-restart-continuity-rerun.txt`(2 통과, 0 실패). 작업 ff65ebf1(2026-11-02 16:10 KST, 최신 dev를 합친 트리)에서도 같은 파일의 두 시험("bug 118: a restarted gateway waits out ..." 포함)이 약 33초에서 함께 실패했고, 파일만 다시 돌리면 2 통과, 0 실패였습니다: `.omo/evidence/formal-install-ff65ebf1/test-all-merged.txt`(단위 3451/0, 계약 196 통과, 1 건너뜀, 2 실패), `update-restart-continuity-rerun.txt`.
- **추가 근거(작업 a982925d, 2026-11-02):** 문서만 바꾼 같은 트리에서 같은 엔진으로 test:all을 세 번 돌렸습니다. 단위 테스트는 세 번 모두 3391 통과, 0 실패입니다. 계약 테스트는 매번 1~2건이 고정 대기 한도에서 실패했습니다. 같은 파일의 "bug 118: a restarted gateway waits out the previous OMO host's session claim instead of failing the turn"과 이 항목의 시험이 `old bridge exit did not complete within 30000ms`로 실패했습니다(`update-restart-continuity.contract.test.ts:182,257`). 같은 형태로 `reopened-question.contract.test.ts`의 "a session the new engine host reopened without a connection asks one structured question, like a fresh session"이 두 번 `successor reopened the parked session did not complete within 60000ms`로 실패했습니다(`:27`). 이 시험은 따로 돌리면 8초에 통과합니다. 다른 작업의 무거운 명령이 끝난 뒤 시작한 실행도 실패했고, 그때 맥의 부하 평균은 6~8이었습니다. 실행 기록에는 홈 절대경로가 있어 저장소에 넣지 않았습니다.

### 266. Android 매뉴얼 변이 시험에서 `manualResultOf$default` 변이 2개가 살아남음

- **증상:** `./android/build.sh mutation`(시드 `3263492050438319`, 2026-11-02 15:17 KST)에서 `ManualMutationTest`가 실패합니다. 20개 중 2개가 살아남았습니다: `manualResultOf$default@ARETURN#0:returnNull`, `manualResultOf$default@ICONST_4#0:4to5`.
- **원인(추정):** 두 변이는 Kotlin이 기본 인자용으로 만든 다리 메서드 `manualResultOf$default`에 있습니다. 감시 테스트가 이 다리 메서드를 거치는 호출을 확인하지 않거나, 기본값 표시(마스크) 변이가 결과를 바꾸지 않는 동등 변이일 수 있습니다. 어느 쪽인지 확인하지 않았습니다.
- **영향:** Android 뮤테이션 전체 실행(`./android/build.sh mutation`)이 이 시드에서 실패합니다. 제품 동작에는 영향이 없습니다. 일반 테스트(`./android/build.sh test`)는 통과합니다.
- **담당:** 미배정(발견: 작업 ff65ebf1). **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 작업 ff65ebf1은 Android의 매뉴얼 코드와 그 감시 테스트를 바꾸지 않았습니다(`git diff origin/dev --stat -- android`에 매뉴얼 파일 없음). `ManualGuardTest.kt`는 문서 파일이 아니라 코드 안의 고정 문자열만 씁니다. 기록: `.omo/evidence/formal-install-ff65ebf1/android-mutation.log`, `.omo/evidence/mutation/android-manual-20261102-151700-seed3263492050438319.txt`.

### 267. 웹에서 언어를 바꿔도 메시지 머리의 "참조" 버튼 글자가 이전 언어로 남음

- **증상(2026-11-02 사용자 보고, 시험 꾸러미 0.9.0-beta.3.dev.233.g14d4713, origin/dev `14d47136`):** 웹에서 언어를 영어로 바꾸면 말풍선 머리의 "참조" 버튼 글자가 "Reference"로 바뀌지 않습니다. 사용자는 예전에는 "Reference"로 바뀌었고 버그 260 수정(dev 머지 `66843cf8`) 뒤에 생겼다고 봅니다.
- **원인(확인됨, 코드):** `markReferenceable`이 버튼을 만들 때 그때의 언어로 글자와 툴팁을 한 번만 넣습니다(`web/reference.js:161-166`, `t("reference.button")`, `t("reference.buttonTitle")`). 버튼에 `data-i18n`·`data-i18n-attr`이 없어 언어 변경 때 `applyI18n`이 건너뜁니다(`web/i18n.js:28-57`). `rerenderLanguage`도 이미 그린 대화 줄을 다시 그리지 않습니다(`web/app.js` `rerenderLanguage` 주석). 같은 이유로 보낸 메시지의 참조 인용 역할 이름("나", `web/reference.js:225-228`)도 이전 언어로 남습니다(확인됨, 코드).
- **66843cf8과의 관계(확인됨, 이력):** `66843cf8`은 `web/reference.js`, `web/i18n.js`, `web/i18n/reference.js`를 바꾸지 않았습니다(`git show --stat 66843cf8`). `web/reference.js`의 마지막 변경은 개선 252의 `045d2836`이고, 그때부터 버튼에 `data-i18n`이 없었습니다(`git log -- web/reference.js`). 따라서 이 결함은 `66843cf8`이 만든 것이 아닙니다. 예전에 "Reference"로 보인 것은 페이지를 다시 읽었거나 언어를 바꾼 뒤 새로 그린 메시지였을 가능성이 큽니다(추정). `66843cf8` 뒤에는 같은 머리의 꼬리표와 "읽음"이 바뀌어 남은 "참조"가 더 눈에 띄게 되었습니다(추정).
- **영향 범위:** 웹 화면만입니다. 언어를 바꾸기 전에 그린 메시지의 참조 버튼 글자와 툴팁입니다. 버튼 동작(참조 추가)은 정상입니다. 페이지를 다시 읽으면 현재 언어로 그립니다. Android 앱 코드에는 하드코딩된 "참조" 글자가 없습니다(`grep -rn '"참조"' android --include=*.kt` 결과 없음).
- **담당:** 미배정(발견: 작업 af527487). **예정 버전:** 1.0.0-beta.1 다음 버전. **상태:** 미착수.
- **근거:** `web/reference.js:161-166`, `web/i18n/reference.js:9-10,21-22`, `web/i18n.js:28-57`, `git show --stat 66843cf8`, `git log --oneline -- web/reference.js`(마지막 `045d2836`).

### 269. dev의 뮤테이션 시험 4개 파일이 항상 실패함

- **증상(2026-11-03 KST 확인):** `bun run test:mutation`이 147개 파일 중 4개 실패로 끝납니다. 바꾸지 않은 origin/dev `c069c32a`에서 같은 시드로 다시 돌려도 같은 4개가 같은 이유로 실패합니다.
  - `test/mutation/agent-name.test.ts`(시드 1748339081): 변이 `src/profile.ts` `return ownAgentName(value) || defaultAgentName();` 삭제가 살아남습니다.
  - `test/mutation/security-check.test.ts`(시드 1166786056): 변이 `src/security-allow.ts` `start >= match.index` 비교 뒤집기가 살아남습니다.
  - `test/mutation/release-publish.test.ts`(시드 42281638): 대조 실행이 `mutation_control_killed`로 끝납니다. 복사본에 `src/security/repo-scan.ts`가 없습니다.
  - `test/mutation/security-web.test.ts`(시드 256994118): 대조 실행이 `mutation_control_killed`로 끝납니다. 복사본에 `web/i18n.js`가 없습니다.
- **원인:** 뒤의 두 파일은 뮤테이션 시험의 복사 목록(`copy`)에 새로 생긴 import 대상이 빠졌습니다(확인됨, 오류 문구). 앞의 두 파일은 guard가 해당 변이를 잡지 못합니다(확인됨). 언제 생겼는지는 확인하지 않았습니다.
- **영향 범위:** 모든 작업의 dev 머지 전 뮤테이션 검사가 이 4개 때문에 실패합니다. 제품 동작은 바뀌지 않습니다.
- **담당:** 미배정(발견: 작업 97bcb33b). **예정 버전:** 미정. **상태:** 미착수.
- **근거:** origin/dev `c069c32a`에서 위 시드로 다시 실행한 결과. `test/fixtures/mutation.ts:299`(`mutation_control_killed`).

## 버그: 0.9.0-beta.1 업데이트 실패 조사

핫픽스 작업 b7a3c601은 214-216의 코드 수정과 스키마 10 후보 검사를 진행했습니다.
아래 원인 설명과 행 번호는 최초 조사 시점의 기록입니다.
214-216은 0.9.0-beta.2에 출하했고 CHANGELOG의 해당 절로 옮겼습니다.
217의 실제 등록·완료·제어 장애는 호환 후보의 기존 상태 검사로 확인합니다.
연결 상태와 저장소 기능 상태를 나누는 health 구조 변경은 아직 하지 않았습니다.

### 217. 연결 ready 상태가 thread 저장소 장애를 가림

- **증상:** 롤백 뒤 `0.8.0-beta.7`의 health는 `omo=ready`였습니다. 별도로 확인한 `5.1.35-zgw.8` 로그에는 스키마 10/지원 7로 완료 알림 대기 조회, 세션 등록, `control drain`이 실패한 기록이 있습니다. 해당 오류 줄에는 시각이 없어 롤백 전후의 발생 순서는 확정하지 못했습니다.
- **원인(확인됨):** 시작 가드는 브리지 프로세스 시작 때만 실행합니다. 기존 브리지와 RPC 부모는 2026-10-23부터 살아 있습니다. `healthOmo`는 연결이 ready이면 저장된 가드 거부보다 연결 상태를 우선합니다. RPC 연결 생존과 thread 저장소의 정상 동작은 별개입니다.
- **영향 범위:** 현재 `5.1.35-zgw.8`의 세션 등록·완료 전달·제어 동작과 운영 상태 해석입니다. 스키마 10과 현재 설정이 유지되면 브리지 재시작은 가드에서 거부될 것으로 코드상 예상합니다. 대화 전부 유실이나 전체 기능 정지는 확인하지 않았습니다.
- **담당 / 예정 버전 / 상태:** 조사 b7a3c601, 수정 미배정 / 미정 / 현재 영향 확인·수정 미착수.
- **최소 수정안:** 활성 엔진의 저장소 기능 상태를 연결 상태와 구분하여 진단합니다. 실패한 후보 슬롯의 공용 거부 파일만으로 활성 슬롯이 실패했다고 판정해서는 안 됩니다.
- **근거:** `src/engine/schema-guard.ts:174-180`, `host/omo-bridge/bridge.ts:39-44,92-102`, 운영 `bridge.log:4537-4553`, 공식 health와 launchd 읽기 결과. 전역 `5.1.48` 설치와 지원 스키마 10은 확인했으나, 실제 마이그레이션 수행 주체와 시각은 미확인입니다.

최초 조사에서는 제품 코드와 운영 상태를 바꾸지 않았습니다.
이후 별도 허가로 격리 핫픽스 코드와 검사를 진행했습니다.
운영 설치, 운영 엔진 링크, 인증, 세션, 메모리, DB는 바꾸지 않았습니다.

### 212. OMO 변이 기록 두 실행기의 홈 경로 출력

- **증상:** 변이 검증 기록의 omo 필드에 실행기의 홈 절대경로가 들어갑니다.
- **원인(확인됨):** 두 실행기가 omoUnderTest() 또는 DIR을 경로 정규화 없이 JSON에 씁니다.
- **영향 범위:** 해당 로컬 증거를 커밋하면 설치 경로가 노출됩니다. 이번 두 증거는 홈을 ~로 바꿨으며 시드·변이·결과는 보존했습니다. 제품 동작에는 영향이 없습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 이번 증거 수정 완료, 실행기 수정 미착수.
- **근거:** test/mutation/harness-mcp-isolation.test.ts:78, test/mutation/required-question-resume.test.ts:106.







### 205. 개발 보안검사에서 정리 보류한 과거 PR 전용 이력을 포함함

- **증상:** 현재 변경과 무관한 과거 PR 이력이 개발 기능 통합을 막았습니다.
- **원인(확인됨):** Git 객체 검사가 모든 참조를 시작점으로 삼아 정리 보류한 PR 1~19 전용 객체까지 탐색했습니다.
- **수정 범위:** 해당 PR의 정확한 head·merge 참조만 시작점과 이름 검사에서 제외합니다. 현재 브랜치·태그·새 PR·다른 참조·HEAD는 유지합니다. 유지한 참조에서도 도달하는 공유 객체는 계속 검사합니다. 탐지 규칙·실제 비공개 목록·해시·허용 목록은 바꾸지 않습니다.
- **담당 / 예정 버전 / 상태:** 작업 78cbbf36 / 검사 정책 0.9.0-beta.1 출하 / 과거 PR 전용 이력 14922건과 지원 요청은 계속 보류.
- **근거:** 명령 5·6의 범위 결정, scripts/private-strings.ts의 scanGitObjects, .omo/evidence/diagrams-180-dev/plan.md. 기존 실패 기록과 PR 기록은 보존하며 GitHub 지원 요청은 보류합니다.
- **후속(작업 b49f3b6f, 사용자 결정 "작업 브랜치 + dev"):** Git 객체 검사 시작점을 현재 HEAD, 로컬 `dev`, `origin/dev`와 태그로 좁혔습니다(`SCOPE_REF`). 다른 브랜치와 PR ref는 읽지 않으므로 PR 1~19 전용 이력은 dev 머지를 막지 않습니다. 상태: 수정 완료·배포 대기(개발 검사 도구이므로 제품 변화 없음). 과거 기록 14922건과 GitHub 지원 요청은 계속 보류합니다.



### 198. Android 큰 글꼴에서 작업 상태 사용자 칸의 설명이 잘림

- **증상:** 320dp 너비와 글꼴 150%에서 작업 상태 화면의 사용자 칸 설명이 카드 아래쪽에서 잘립니다.
- **원인(추정):** 기존 사용자 칸의 높이와 텍스트 배치가 큰 글꼴을 수용하지 못합니다. 해당 배치 코드는 이번 알림 선택기 이동에서 바꾸지 않았습니다.
- **영향 범위:** Android 작업 상태 화면의 큰 글꼴 표시입니다. 설정창의 두 알림 선택기는 정상적으로 읽히고 사용할 수 있습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수. 관련 없는 배치를 고치지 말라는 이번 작업 범위에 따라 기록만 남깁니다.
- **근거:** `.omo/evidence/notification-repair-2d405bc1/app-status-narrow-font150.png`, 같은 폴더의 `manual-qa.md`. 부모 작업이 보존한 실제 APK에서 직접 확인했습니다.



### 195. 지연 진단의 활성 브리지 로그 선택 검사 누락

- **증상:** 시드 `441203370`에서 진단 로그의 브리지 인덱스 `0`을 `1`로 바꾼 변이가 살아남았습니다.
- **원인(확인됨):** 기존 세대 fixture는 active b와 draining a의 정렬을 검사했지만, 지연 진단에서 그 정렬의 첫 브리지 로그를 읽는지 확인하지 않았습니다. 190번 시간 조건과는 별개입니다.
- **영향 범위:** 기존 CLI 세대별 진단의 감시 입력입니다. 제품의 브리지 순서·로그 선택은 바꾸지 않습니다.
- **담당 / 예정 버전 / 상태:** 작업 `784504a7`, 명령 23의 CLI 경계 보완 / 미정 / 수정 완료·배포 대기. 같은 registry·가짜 시계에 서로 다른 합성 로그를 넣어 active 로그만 표시되는지 확인했습니다. 기존 단위와 타입 검사, 같은 시드의 변이 20/20개가 통과했습니다.
- **근거:** `src/cli/launchd.ts:340-343`, `test/unit/cli-launchd.guards.ts`의 기존 세대 registry guard, `.omo/evidence/gateway-provider-compaction/task-8-final/commit-final-mutation/*cli-launchd-seed441203370.json`.

### 194. 웹 업데이트 실패의 빈 로그 경로 표시 검사 누락

- **증상:** 시드 `3287967925`에서 `logPath`의 문자열·비어 있지 않음 조건을 `&&`에서 `||`로 바꾼 변이가 살아남았습니다.
- **원인(확인됨):** 실제 업데이트 도우미 시작 실패는 `logPath: ""`를 반환하지만 기존 guard는 비어 있지 않은 로그 경로만 확인했습니다.
- **영향 범위:** 실패 표시의 순수 함수 검사입니다. 제품 코드나 업데이트 실행 경로는 바꾸지 않습니다.
- **담당 / 예정 버전 / 상태:** 작업 `784504a7`, 명령 28 / 미정 / 수정 완료·배포 대기. 기존 guard에 빈 문자열 결과를 넣고 표시값이 합성 message와 같은지 확인했습니다. 단위 15개·타입 검사와 같은 시드의 변이 16/16개가 통과했습니다.
- **유지 조건:** 정상 로그 경로·다른 상태 단언은 유지합니다. 필드 삭제 같은 새 입력 요구, 사용자 문구 고정, 실제 업데이트·브라우저 실행은 추가하지 않습니다.
- **근거:** `web/update.js:89`, `src/update/request.ts:169-173`, `test/unit/update-web.guards.ts`, `.omo/evidence/gateway-provider-compaction/task-8-final/solo-final-mutation/*update-web-seed3287967925.json`.

### 193. 회전 보류 상태의 기본 회복 횟수 표시 검사 누락

- **증상:** 시드 `2783708738`에서 공개 상태의 `closeRecovery.maxAttempts` 기본값을 `3`에서 `4`로 바꾼 변이가 살아남았습니다.
- **원인(확인됨):** 기존 회전 보류 상태 guard가 `maxAttempts`를 생략한 회복 상태의 직렬화 값을 확인하지 않았습니다.
- **영향 범위:** 공개 회복 상태의 기본값 검사입니다. 실제 재시도 정책이나 제품 기본값은 바꾸지 않습니다.
- **담당 / 예정 버전 / 상태:** 작업 `784504a7`, 명령 27 / 미정 / 수정 완료·배포 대기. 기존 상태 guard에 메모리의 recovering·exhausted 상태를 넣고 기본값 `3`을 확인했습니다. 기존 명시 설정·회복 동작 검사를 포함한 단위 16개와 같은 시드의 변이 16/16개가 통과했습니다.
- **근거:** `src/hub.ts:1443-1445`, `test/unit/rotation-hold.guards.ts`, `.omo/evidence/gateway-provider-compaction/task-8-final/final-mutation/*rotation-hold-seed2783708738.json`.

### 192. 세션 경로 재시도 힌트의 1ms 경계 검사 누락

- **증상:** 전체 변이 시드 `1554845098`에서 양수 힌트 조건 `> 0`을 `> 1`로 바꾼 변이가 살아남았습니다.
- **원인(확인됨):** 기존 bug118 guard가 `0`·문자열·`700`을 확인했지만 `1`을 빠뜨렸습니다. 제품은 양수 힌트를 그대로 반환합니다.
- **영향 범위:** 이미 출하된 118번 세션 경로 재시도 기능 주변의 검사 경계입니다. 115번의 세대 liveness 변이와는 다른 건입니다.
- **담당 / 예정 버전 / 상태:** 작업 `784504a7`, 명령 26 / 미정 / 수정 완료·배포 대기. 기존 guard에 `retry_after_ms: 1`의 반환값 `1` 단언만 추가했습니다. 단위 1개와 같은 시드 `1554845098`의 24/24 변이 검사가 통과했습니다.
- **유지 조건:** 제품 코드·2000ms 기본값·재시도 정책·표본 수·제외 목록은 바꾸지 않습니다. 실제 시간 대기는 추가하지 않습니다.
- **근거:** `src/omo/generations.ts:91-98`, `test/unit/runtime-generations.guards.ts`의 `bug118-a-refusal-without-a-usable-hint-waits-the-default`, `.omo/evidence/gateway-provider-compaction/task-8-final/repair-fresh-full/*runtime-generations-seed1554845098.json`.

### 188. 변이 격리 복사본의 보안 모듈 의존 파일 누락

- **증상:** 전체 변이 검사 시드 `4081065684`에서 12묶음의 원본 대조 검사가 import 실패로 시작되지 않았습니다. 변이를 잡은 결과가 아닙니다.
- **원인(확인됨):** 복사된 `src/security-check.ts`가 요구하는 저장소의 `scripts/secret-rules.ts`·규칙 JSON·예외 JSON이 빠졌습니다. 중첩 변이 실행기에는 `scripts/private-strings.ts`도 필요했습니다.
- **영향 범위:** 변이 시험 복사본의 모듈 로딩입니다. 제품 보안검사나 운영 파일은 변경하지 않습니다.
- **담당 / 예정 버전 / 상태:** 작업 `784504a7`, 명령 23 / 미정 / 수정 완료·배포 대기. 실제 import에 필요한 저장소 파일만 기존 복사 목록에 추가했습니다. 기존 실행기 단위 21개와 같은 시드의 관련 원본 대조·변이 검사가 통과했습니다.
- **근거:** `.omo/evidence/gateway-provider-compaction/task-8-final/mutation-summary.json`, `repairs/sandbox.md`. 운영 홈·인증정보·비공개 목록은 복사하지 않습니다.

### 189. 작업 재연결 변이의 오래된 주석 기준 위치

- **증상:** `work-reconnect` 변이 검사가 `mutation_anchor_missing`으로 시작되지 않았습니다.
- **원인(확인됨):** 기존 완료 작업 필터의 주석이 바뀌었지만 변이 위치 탐색은 이전 주석을 계속 찾았습니다.
- **영향 범위:** 기존 완료 작업 재연결 필터의 변이 범위 선택입니다.
- **담당 / 예정 버전 / 상태:** 작업 `784504a7`, 명령 23 / 미정 / 수정 완료·배포 대기. 같은 필터의 현재 코드 첫 줄을 안정된 기준으로 사용하고 전체 조건문을 포함했습니다. 기존 단위 9개와 같은 시드의 변이 검사가 통과했습니다. 표본 수와 기대값은 유지합니다.
- **근거:** `.omo/evidence/gateway-provider-compaction/task-8-final/repairs/reconnect.md`, `test/unit/work-reconnect.guards.ts`.

### 190. CLI 연결 진단 주기의 정확한 경계 검사 누락

- **증상:** 연결 해제 진단의 `>=`를 `>`로 바꾼 변이가 시드 `4081065684`에서 살아남았습니다.
- **원인(확인됨):** 연결 해제 상태가 정확히 10초인 경계를 기존 감시 검사가 확인하지 않았습니다.
- **영향 범위:** 진단 출력 시점의 테스트 감시입니다. 제품의 시간 조건은 바꾸지 않습니다.
- **담당 / 예정 버전 / 상태:** 작업 `784504a7`, 명령 23 / 미정 / 수정 완료·배포 대기. 기존 가짜 시계로 10초 진단과 11초 준비 완료를 구분합니다. 연결 중 상태에서는 같은 시점에 진단을 내지 않는 조건도 확인했습니다. 기존 단위와 원래 시드·새 시드의 20/20 변이 검사가 통과했습니다.
- **근거:** `.omo/evidence/gateway-provider-compaction/task-8-final/repairs/launchd.md`, `mutation/*cli-launchd-seed4081065684.json`.

### 191. 설치 CLI의 언어·빈 답변 경계 검사 누락

- **증상:** 잘못된 언어 옵션 판정과 빈 대화형 답변의 반복 조건 변이 2개가 시드 `4081065684`에서 살아남았습니다.
- **원인(확인됨):** 기존 검사는 언어 옵션을 항상 지정했고, 언어 선택 질문의 빈 값·잘못된 값·유효 값을 구분하지 않았습니다.
- **영향 범위:** 설치 CLI 입력 경계의 테스트 감시입니다. 허용 언어와 제품 동작은 그대로입니다.
- **담당 / 예정 버전 / 상태:** 작업 `784504a7`, 명령 23 / 미정 / 수정 완료·배포 대기. 주입된 답변과 저장 언어 값을 확인합니다. 기존 단위 25개와 같은 시드의 두 생존 변이 검출이 통과했습니다. 실제 시간 대기는 쓰지 않습니다.
- **근거:** `.omo/evidence/gateway-provider-compaction/task-8-final/repairs/setup.md`, `mutation/*cli-setup-seed4081065684.json`.

### 187. 매 요청 규칙의 알 수 없는 SDK 입력 경계 검사가 논리 변이를 놓침

- **증상:** 전체 변이 검사 시드 `4081065684`에서 매 요청 규칙 묶음의 16개 변이 중 1개가 살아남았습니다. `custom` 종류와 문자열 배열 조건의 `&&`를 `||`로 바꿔도 기존 검사가 통과했습니다.
- **원인(확인됨):** 기존 알 수 없는 입력 보존 검사에 `future` 종류의 문자열 배열과 `custom` 종류의 잘못된 prompt 입력이 빠져 있었습니다. 제품 코드와 해당 검사는 최신 `origin/dev`와 같으며 이번 압축 변경이 만든 회귀가 아닙니다.
- **영향 범위:** `test/unit/agent-request-rules.guards.ts`의 경계 감시 범위와 dev 통합 전 필수 변이 검사입니다. 제품 조건식·매 요청 규칙 내용·모델 동작은 바꾸지 않습니다.
- **담당 작업:** 작업 `784504a7`, 명령 22에서 기존 검사에 필요한 두 입력만 추가하도록 승인됐습니다.
- **예정 버전 / 상태:** 미정 / 수정 완료·배포 대기. 기존 단위 13개가 통과했습니다. 원래 시드 `4081065684`에서 보고된 동일 변이를 포함해 16/16개를 잡았고, 새 시드 `2597011767`에서도 16/16개를 잡았습니다. 기존 기대값·제품 코드·변이 제외 목록은 바꾸지 않았습니다.
- **근거:** `.omo/evidence/gateway-provider-compaction/task-8-final/mutation/agent-request-rules-4081065684.json`, `src/agent-request-rules.ts:74`, `test/unit/agent-request-rules.guards.ts`의 `unknown payload shapes remain unchanged at the provider boundary`.

### 182. Android 보조 실연동 시험의 미등록 기기 status 기대값이 현재 인증 응답과 다름

- **증상:** 기존 `./android/build.sh test-live`가 미등록 기기의 status 요청에 `none`을 기대하지만 실제 응답은 HTTP 401 `device_not_approved`라서 압축 검사 전에 실패했습니다. 등록 해제 뒤에도 같은 오래된 기대값이 있었습니다.
- **원인(확인됨):** `src/main.ts`와 `src/enroll.ts`의 appPortGate는 미승인·등록 해제 기기를 거절하며, Android `Gateway.status()`는 해당 HTTP 오류를 `GatewayException`으로 전달합니다. 시험 기대값만 이 인증 계약과 달랐습니다.
- **영향 범위:** 기존 Android 보조 실연결 시험. 서버·앱 인증 코드는 변경하지 않습니다. 등록 성공 `approved`와 이후 압축·재연결·나머지 검증 조건은 유지합니다.
- **담당 작업:** 작업 `784504a7`. 명령 9의 명시적 허가로 두 기대값만 HTTP 401과 `device_not_approved` assertion으로 교정했습니다.
- **예정 버전 / 상태:** 다음 beta / 수정 완료·배포 대기. 교정된 기존 실연결 시험 1건, 내부 시나리오 8개가 통과했고 실패·건너뜀은 0건입니다. 서버·앱 인증 구현은 변경하지 않았습니다.
- **근거:** 최초 발견은 진단 작업의 `.omo/evidence/system-diagnostic-report-receiver/task-5-handoff.md`와 Android 커밋 `31d375fc6b5f7c050c402b3a7381977e3b9e4c62`입니다. 이 작업의 원래 실패는 `.omo/evidence/gateway-provider-compaction/attempt-07-ui/android-live-attempt-01.md`에 보존했습니다.


### 8. 작업 감시자의 알려진 한계와 이전 앱 호환

- **증상과 원인(확인됨, 설계 문서에 적힘):**
  1. 게이트웨이가 다시 연결된 직후에는 다음 변경 이벤트가 올 때까지 하위 작업 수를 모릅니다. senpi-task에 목록 조회 RPC가 없기 때문입니다.
  2. 터미널 세션·터미널 모니터·DAG 실행을 기다리며 턴을 끝낸 작업은 명령마다 상태 보고 요청을 한 번 받을 수 있습니다. 이 대기원은 OMO 내부 버스의 `wake_source_state`로만 알려지고 RPC로 나오지 않습니다.
  3. 이전 앱은 새 상태(응답 없음·고장) 항목을 목록에서 뺍니다.
- **영향 범위:** 1·2는 작업 상태 표시와 작업 세션의 불필요한 요청 1회. 3은 앱을 업데이트하지 않은 휴대폰.
- **해결 방향:** 3은 2026-10-07 beta.9(versionCode 11) 폰 설치로 해소했습니다. 2의 조사 결과는 아래에 적습니다.
- **해결 방안(조사 반영):** 1·2의 해결 방안은 아래 '개선 예정'의 [14번 항목](#14-작업-감시자-개선-대기-원인하위-작업-수-복구상태-표시-보강-herdrdag-조사-반영)에 적습니다. 조사 결과 2의 설명을 일부 바로잡습니다. 터미널 감시(`terminal_monitor_state`)와 분리 실행 eval(`wake_source_state`)은 이미 RPC로 옵니다. 내부에서만 보이는 것은 백그라운드 작업·팀원·백그라운드 bash 세션의 대기 수입니다(`.omo/ulw-research/20261004-082452/report.md` 4절).
- **근거:** `docs/work-watcher-design.md` "하위 작업 상태의 출처와 한계", `CHANGELOG.md` Unreleased("Older apps drop items in the two new states"), 작업 18d65122 보고.
- **담당:** 한계 1·2는 미배정. **예정:** 1·2는 미정. **상태:** 3은 beta.9(versionCode 11) 폰 설치 완료(2026-10-07 07:29 KST, 릴리스 작업 f81f93f2 명령 2의 운영 영수증). 1·2는 미착수입니다.

### 10. OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락을 잃음

- **증상:** `chatgpt-subscription` 모델 세션을 압축한 뒤 Claude 모델로 바꾸면, Claude는 한 줄 요약과 압축 뒤 기록만 봅니다.
- **원인:** 확인됨. OpenAI 원격 압축 결과는 같은 제공자·API의 모델만 읽는 암호화 항목입니다. 다른 제공자용 변환이 없습니다.
- **영향 범위:** main 모델을 GPT에서 Claude로 바꾸는 운영 절차. 우회 절차가 있습니다.
- **근거:** `docs/open-issues.md` "OpenAI 원격 압축 뒤 Claude 모델로 바꾸면 맥락을 잃음"(2026-10-04 main 압축).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수(우회 절차만 있음).

### 11. Opus main 압축 대책의 운영 검증 미완

- **증상:** 이전에는 OMO 재시작 뒤 Opus main이 `Prompt is too long`으로 멈췄습니다(2026-09-27, 2026-10-03).
- **원인:** 확인됨. `docs/open-issues.md` "Opus(Claude Agent SDK) 모델을 쓸 때 main 세션 압축"에 적혀 있습니다.
- **현재:** OMO `5.1.10-zgw`와 `compaction.model = chatgpt-subscription/gpt-6-luna`를 2026-10-04에 적용했습니다. 같은 문서의 "검증 기준" 1~3을 운영 Claude 세션에서 아직 관찰하지 않았습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 일부 해결, 검증 대기.

### 49. Android 작업 상태: 공전하는 위성의 연결선이 지그 캐릭터를 가로지름

- **증상(main 관찰, 작업 7402f479 캡처):** main이 작업 중이어서 안쪽 고리가 도는 동안, 진행 중 작업의 위성이 카드 반대쪽(지그 뒤편)으로 돌면 그 연결선이 지그 캐릭터를 대각선으로 가로질러 보입니다. 선은 파티클 허브 아래 층에 그려지지만 파티클 사이로 뚜렷이 보입니다(캡처 `after/spinning-hub-zoom.png`의 초록·흰 점선).
- **원인(확인됨, 캡처와 코드):** `WorkStatus.kt`의 `Links`가 각 연결선을 위성(시작점)에서 카드 안쪽 모서리(끝점)까지 3차 곡선으로 그립니다. 제어점은 두 점의 가로 중간 `mx`에 둡니다. `Geo.orbiting`은 진행 중 작업의 위성만 `angle + spin`으로 옮기고 경로 모양은 바꾸지 않습니다. 그래서 위성이 카드에서 먼 쪽 반원에 있으면 곡선이 허브 중심 부근을 지납니다. 허브 파티클은 듬성해서 아래 층의 선이 비쳐 보입니다. 35번 수정 기록은 이 모습을 알려진 절충으로 적었고, 링 호를 따라 돌아 나가는 경로를 후속 선택지로 제안했습니다.
- **영향 범위:** Android 앱 작업 상태창. main이 작업 중이고 진행 중 작업 카드가 있을 때 보입니다. 웹은 35번 수정을 받지 않아 해당하지 않습니다.
- **카드 크기 변경(작업 96c08f55)과의 관계:** 카드 안쪽 모서리가 허브에서 15dp 멀어져 곡선의 중간점도 바깥으로 약 7dp 옮겨졌습니다. 교차 여부는 위성 각도로 정해지므로 교차는 그대로 남습니다(캡처 `before/spinning-hub-zoom-390x844.png`와 `after/spinning-hub-zoom-390x844.png` 비교).
- **근거:** 작업 7402f479 캡처 `SynologyDrive/zigmini-resource/20261009/gateway-patch35/after/spinning-hub-zoom.png`, 작업 96c08f55 캡처 `SynologyDrive/zigmini-resource/20261009/gateway-patch35-cards/after/spinning-hub-zoom-390x844.png`, `android/app/src/main/kotlin/dev/zigmini/app/ui/WorkStatus.kt`의 `Geo.orbiting`(158행)과 `Links`(418-432행).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수(고칠지 사용자가 아직 정하지 않음).

### 56. 작업 세션 모델이 보안성 콘텐츠 거부를 받으면 작업이 멈추고, 모델을 바꿀 방법이 없음

- **증상(확인됨, 2026-10-12):** 작업 50bf78a2가 계획 Task 2 S2를 실행했습니다. 이 단계는 테스트 fixture용 macOS Seatbelt 실행 프로필을 만들고, 진단(crash) 보고서를 읽고, 기본 프로필로 비교 실행을 합니다. 이때 작업의 모델 GPT-6 Astra(chatgpt-subscription)가 "Codex error: This content was flagged for possible cybersecurity risk…" 오류를 두 번 반환했습니다(12:30 KST, 14:27 KST; 세션 로그 시각 03:30:26Z, 05:27:01Z). 두 번 모두 작업 감시자가 작업을 고장(model_error)으로 판정했습니다. main이 중립적인 QA 표현으로 지시를 다시 보냈지만, 두 번째 시도도 거부되었습니다.
- **원인(확인됨):** 작업 세션은 만들 때의 모델을 계속 씁니다. 50bf78a2는 전역 기본 모델이 GPT-6 Astra였던 2026-10-08에 만들어졌습니다. 그래서 기본 모델이 Claude Opus 5.5로 바뀐 뒤에도 Astra를 썼습니다. 2026-10-12에 만든 main과 작업은 claude-opus-5-5로 실행됩니다(세션 로그).
- **원인(확인됨, 코드):** 게이트웨이에는 기존 작업의 모델을 바꾸는 경로가 없습니다. `src/hub.ts`의 `setModel`(약 534-550행)은 설정 `MODEL_SETTING`을 저장하고, `this.runtime`의 세션에만 `zgw.set_model`을 보냅니다. `this.runtime`은 대화(conversation) id로 만드는 대화 런타임 맵입니다(`rt(conv)`, 2058행). 작업 세션은 이 맵에 없습니다. `host/omo-bridge/model-control.ts`의 `zgw.set_model` 처리기는 요청을 받은 세션 하나의 모델만 `setSessionModel`로 바꿉니다. 이 처리기를 작업 세션에 보내는 코드는 `src`·`host`에 없습니다.
- **원인(추정):** 제공자의 보안 필터가 정상적인 테스트 격리 내용(샌드박스 프로필 규칙, crash 보고서, 격리 없는 비교 실행)을 공격 작업으로 오판합니다.
- **사용한 우회:** main이 50bf78a2의 협조적 취소를 요청하고, Claude Opus로 새 작업 8caf68c4를 시작했습니다. 새 작업은 저장소 ledger와 증거에서 이어서 진행합니다.
- **영향 범위:** GPT 모델로 만든 오래 사는 작업은 보안 관련 QA 내용에서 영구히 멈출 수 있습니다. 감시자의 '고장' 판정에는 복구 행동이 없습니다. main이 수동으로 넘기지 않으면 작업 맥락을 잃습니다.
- **개선 제안(미결정):**
  1. 작업 하나의 모델(provider/modelId)을 다음 턴부터 바꾸는 main 도구 또는 명령. 작업 카드에 변경 이벤트를 남깁니다.
  2. 감시자가 제공자의 콘텐츠 차단 오류를 일반 model_error와 다른 사유로 분류하고, "모델 변경 / 작업 넘기기"를 제안합니다.
  3. 콘텐츠 차단 오류에 한해, 설정된 두 번째 모델로 한 번 자동 전환하는 선택 기능. 사용자에게 알림을 보입니다.
  4. 작업 카드에 각 작업의 모델을 표시합니다.
- **관련 잔여 사항(확인됨, 별도 미결 질문):** `~/.omo/omo.jsonc`에는 아직 `"model_profile": "chatgpt-subscription/gpt-6-astra"`(headless 기본값)가 있고, `~/.omo/agent/settings.json`의 `defaultModel`은 claude-opus-5-5입니다. 이 문서 작업에서는 바꾸지 않았습니다.
- **근거:** 50bf78a2 작업 감시자 업데이트 46fb27e5-e9a9-4b8c-bcc9-77b7382e0198, fa9128ef-768c-460b-aa29-fd9070f28ab5. 세션 로그 `~/.zigmini-gateway/omo-agent/sessions/zgw-work-516e9af383dcf1377978a3932bc434e7d00ff6652e602c46661c17c858da512e.jsonl`(차단된 내용은 이 문서에 옮기지 않음). `src/hub.ts` `setModel`, `host/omo-bridge/model-control.ts`.
- **구현(작업 48d0a187, 2026-10-18 지시 "추천 묶음대로 진행"):** 사용자가 자는 동안 진행한 작업이라 피드백 모드 대신 아주 작은 기본값으로 구현했습니다. 지그 그림의 가장 밝은 점(밝기 상위 구간 0.75 이상, 거의 흰 점)의 15%만 그리지 않습니다(`ParticleHub.kt` `WHITE_LUM = 0.75`, `WHITE_THIN = 0.15`, `keepsIconPoint`). 어두운 점, 궤도 고리, 먼지, 위성 연결 기준점, 움직임은 바꾸지 않았습니다. 전후 캡처는 `.omo/evidence/48d0a187/imp36-before/`, `imp36-after/`(작업 중·대기, 390×844·320×640)에 있습니다. 감소량은 두 상수로 바로 조정할 수 있습니다. 형님이 화면을 보고 양을 정하면 그 값으로 바꿉니다.
- **담당:** 작업 48d0a187. **예정:** 미정. **상태:** 수정 완료·배포 대기(형님 화면 확인 전).

### 58. check-omo.sh의 연동 테스트가 같은 입력에서 간헐적으로 실패하고, 실패 출력을 남기지 않음

- **증상:** 2026-10-12 작업 db50d778에서 같은 소스(`1f3dba4`)와 같은 후보(5.1.30-zgw)로 `./check-omo.sh 5.1.30`을 세 번 실행했습니다. 1회(15:07)는 senpi-rpc "a second prompt during a running turn is refused unless it asks to steer"가 실패했습니다. 2회(15:12)는 omo-plugin 파일이 통과 0, 실패 1이었습니다. 3회(15:23)는 통과 29, 실패 0이었습니다. 같은 파일을 `bun test`로 직접 실행하면 29/0, `test:all` 계약 79/0으로 통과했습니다.
- **원인(확인됨, 출력 미보존):** `check.ts`의 `suite`는 요약 한 줄만 기록하고 실패의 전체 출력을 버렸습니다. `run`은 신호로 끝난 프로세스를 종료 코드 1로만 바꾸었습니다. 그래서 원인을 더 좁힐 수 없었습니다.
- **원인(간헐 실패, 미확인):** 아래 재현 시도에서 실패가 나오지 않았습니다. 남은 근거는 다음과 같습니다.
  1. 2회(15:12)의 체크 JSON 실패 문구는 출력의 마지막 5줄입니다. 그 끝은 파일 머리줄 `test/contract/omo-plugin.contract.test.ts:`입니다. 통과·실패 요약도 오류도 없습니다(확인됨). `beforeAll` 시간 초과나 테스트 실패라면 오류와 요약이 남습니다. 그래서 `bun test` 프로세스가 그 파일의 하네스 시작 중에 비정상 종료(신호 등)한 것으로 추정합니다.
  2. 1회(15:07)는 senpi-rpc 테스트 하나의 단언 실패입니다(28/1). 단언 문구는 남지 않았습니다. 그 시각 자원 기록(`resources.txt`)에는 다른 bun 프로세스(520MB)가 함께 있었습니다. 동시 부하가 관련 있는지는 미확인입니다.
  3. OMO 코드 문제인지 게이트웨이 테스트·하네스 문제인지는 가리지 못했습니다. 추측으로 테스트를 고치지 않았습니다.
- **수정(작업 ca864f45, 실패 출력 보존):**
  1. 새 모듈 `host/omo-check/suite-result.ts`가 `bun test` 결과를 체크 결과로 바꿉니다. 실패한 suite(종료 코드가 0이 아니거나 실패 수가 1 이상)는 체크 JSON에 `output`(출력의 마지막 64KB, `SUITE_OUTPUT_MAX_BYTES`)과 `outputBytes`(전체 크기)를 남깁니다. 자른 앞부분에 깨진 글자를 남기지 않습니다.
  2. 체크 로그(`logs/omo-check.log`)에는 요약 줄 다음에 `<이름> 실패 출력 (마지막 N바이트 / 전체 M바이트):` 블록과 `<이름> 실패 출력 끝` 줄을 씁니다. 통과한 suite는 지금처럼 요약 한 줄만 남깁니다.
  3. `bun test`가 신호로 끝나면 출력 끝에 `(bun test가 신호 SIGKILL로 끝났습니다)`처럼 신호 이름을 붙입니다(`check.ts`의 `run`, `suite`).
  4. 실제 기록 예(재현 1회차, 아래의 첫 커밋 결함으로 생긴 실패): `단위 테스트 실패 출력 (마지막 65536바이트 / 전체 101086바이트):` 다음에 `(fail) checker CLI fails closed for old even with fake passing suites` 등 실패 테스트 이름과 출력이 남았습니다.
  5. 한계: `bun test`는 실패 설명을 파일마다 바로 출력합니다. 단위 테스트처럼 출력이 64KB보다 크면 앞쪽 파일의 단언 문구가 잘릴 수 있습니다(1회차에서 확인됨). 실패 테스트 이름은 끝의 목록과 `failures`에 항상 남습니다. 연동 테스트 출력(약 30건)은 64KB 안에 들어갈 것으로 봅니다(추정).
- **재현 시도(작업 ca864f45, 2026-10-13 23:15~23:30):** 격리 `ZGW_HOME`(`/tmp/zgw-bug58-*`)에 순정 5.1.30을 복사했습니다. dev `625908f` 매니페스트(버그 32·69 패치 포함)로 만든 후보 하나로 `./check-omo.sh 5.1.30`(`--accept` 없음)을 6회 실행했습니다. 연동 테스트는 6회 모두 29/0입니다. 5회차는 다른 작업의 `check-omo.sh`가 동시에 돌 때 실행되었습니다. 1회차의 단위 테스트 실패 10건은 이 수정의 첫 커밋이 원인이었습니다(`omo-check-maintenance.test.ts`의 픽스처가 새 모듈을 복사하지 않음, `997bea3`에서 수정). 2~6회차 단위 테스트는 875/0입니다. 의심 파일만 반복하는 실행은 하지 않았습니다.
- **영향:** 릴리스의 `./check-omo.sh 5.1.30 --accept`가 간헐적으로 실패해 운영 교체가 멈출 수 있습니다. 제품 동작에는 영향이 확인되지 않았습니다. 다음에 실패하면 체크 JSON의 `output`으로 원인을 찾습니다.
- **담당:** 작업 ca864f45. **예정 버전:** 다음 beta(호스트 스크립트만, 배포·브리지 재시작 불필요). **상태:** 실패 출력 보존은 0.7.0-beta.13에 출하했습니다(커밋 `87da365`, `997bea3`, `2d53537`, dev 머지 `71ee44f`). 실패한 묶음 직후의 `processes`·`slots` 기록(npm 배포 계획 Todo 13)은 0.7.0-beta.15에 출하했습니다([CHANGELOG](../CHANGELOG.md#070-beta15---2026-10-17)). 간헐 실패 원인은 미확인으로 남깁니다.
- **근거:** `.omo/evidence/omo-5130-db50d778/check-omo-5.1.30*.log`, 체크 JSON(`2026-10-12T06-07-44-585Z`, `06-12-16`), `resources.txt`, `integration-direct-5.1.30.log`. 작업 ca864f45: `.omo/evidence/bug58-ca864f45/`(`check-omo-run1.log`~`run6.log`, `resources.log`, 변이 실행 기록). 테스트 `test/unit/omo-check-output.test.ts`(8건, 그중 감시 테스트 5건은 `test/unit/omo-check-output.guards.ts`), 변이 `test/mutation/omo-check-output.test.ts`.

### 74. 같은 압축 기록이 100ms 안에 세션 파일에 2~3번 쓰임

- **발견:** 2026-10-13 측정 작업 822ae448(`.omo/evidence/session-token-efficiency-20261013/report.md` 7절). 기록은 작업 6931d082.
- **위치:** 게이트웨이가 쓰는 OMO/senpi의 세션 파일 쓰기입니다. 게이트웨이 코드가 아닙니다.
- **증상(확인됨):**
  1. `zgw-main-20261001T023850Z.jsonl`의 2026-10-02T20:55:29.087Z, .136Z, .181Z에 압축 기록이 3건 있습니다. id는 다르고 parentId가 차례로 이어집니다. `firstKeptEntryId`(35fa24f0), `tokensBefore`(455,666), 요약 내용은 같습니다.
  2. 작업 세션 `zgw-work-14ded567...`의 2026-10-06T15:36:12.358Z, .381Z에도 같은 압축 기록이 2건 있습니다.
- **원인(추정):** 압축 훅(`fromHook=true`)이 결과 하나를 여러 번 저장합니다. 코드는 확인하지 않았습니다.
- **영향:** 중복 한 건마다 파일이 약 3만 자 늘어납니다(확인됨). 압축 횟수 집계와 세션 트리 읽기가 틀릴 수 있습니다(추정). 버그 72의 압축 항목 23개에도 중복이 들어 있습니다. 모델 비용 영향은 보이지 않았습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 위 두 세션 파일의 해당 시각 항목, `.omo/evidence/session-token-efficiency-20261013/compactions_dedup.csv`.

### 79. main이 바로 답하지 못하는 턴에서 프리코멘트를 보내지 않음: 규칙이 모델 판단에만 맡겨져 있음

- **발견:** 2026-10-14 00시 무렵(KST) 사용자 지적. 원문: "근데 말 안하니까 또 프리코멘트 안나오네? 운영 규칙에 있다고 했는데 왜 프리코멘트는 동작이 제대로 안돼는거냐? 이거 버그로 내용 추가해둬라." 코드 확인과 기록은 작업 e0969650.
- **관련:** 개선 38(프리코멘트, `zgw_precomment`)은 배포됐습니다(`CHANGELOG.md`의 `0.7.0-beta.11` 절). 이 버그는 기능이 없는 것이 아닙니다. main이 기능을 쓰지 않는 것입니다.
- **증상(확인됨, main 전달):**
  1. 사용자가 밤샘 작업을 요청했습니다. main은 도구 호출 여러 개를 수십 초 동안 실행했습니다(`~/.openclaw` 위치를 찾는 eval 1회, `zgw_work_start` 2회). main은 `zgw_precomment`를 호출하지 않았습니다. 사용자는 마지막 답까지 아무 내용도 보지 못했습니다.
  2. 같은 날 다른 여러 턴(폰 502 조사, Radar 확인 등 도구 호출이 많은 조사)에서도 같은 일이 생겼습니다.
- **원인(확인됨):**
  1. main(모델)이 도구를 호출하지 않았습니다. 프리코멘트 규칙은 main 시스템 프롬프트의 문장으로만 있습니다: "When you cannot answer the user immediately, first call zgw_precomment once with one line saying what you are doing now; skip it when you can answer right away …"(`host/omo-bridge/task-control.ts:160`, `before_agent_start` 훅 `:157-162`). 도구 설명도 같은 조건을 말합니다(`host/omo-bridge/task-control.ts:86-89`). "바로 답할 수 있는지"는 모델이 판단합니다.
  2. 브리지 도구 `zgw_precomment`(`host/omo-bridge/task-control.ts:165-181`)는 호출되면 한 줄을 게이트웨이에 보내기만 합니다. 게이트웨이는 `message.precomment` 이벤트를 저장하고 화면에 보냅니다(`src/work.ts:259-265`). 호출이 없는 턴을 찾거나 모델에게 다시 요구하는 코드는 브리지와 게이트웨이 어디에도 없습니다. `src/`, `host/`에서 `precomment`가 나오는 곳은 이 경로뿐입니다(dev `e6ce703`, `test/` 제외 검색).
  3. 게이트웨이에는 "main 턴이 N초 동안 글 없이 도구만 실행하면 한 줄을 보이는" 타이머가 없습니다. `src/`의 `setTimeout`·`setInterval`은 승인·결정·질문 유예·작업 알림 확인·작업 감시자·음성 설정 등에만 쓰입니다(`src/hub.ts:797-803`, `:904-914`, `:2052`, `src/work-watch.ts:468`, `src/main.ts:660`, `:666` 등). 턴 상태와 연결된 타이머는 없습니다.
- **이미 있는 '작업 중' 표시(확인됨):** 내용 없는 일반 표시만 있습니다. 무엇을 하는지는 보이지 않습니다.
  1. 게이트웨이는 main 턴이 시작되면 `turn.started`를 한 번 보냅니다(`src/hub.ts:836-841`). 활동 상태는 main 턴이 돌면 `busy`입니다(`src/hub.ts:373-385`).
  2. 웹은 `turn.started`에서 시스템 줄 "zigmini가 작업을 시작했습니다."를 보이고(`web/app.js:955-957`), 중단 버튼을 보이고(`web/app.js:1281-1283`, `:63-64`), 머리 아바타에 `busy` 표시를 합니다(`web/app.js:67-68`).
  3. Android는 `turn.started`에서 `running`을 켜고(`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:107`), 활동이 `Busy`이면 바쁨 표시를 합니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:567`).
  4. 사용자는 이 표시가 있어도 프리코멘트가 없다고 지적했습니다. 일반 표시는 "메시지를 받았고 무엇을 하는 중인지"를 알려 주지 못합니다(추정: 시스템 줄이 짧은 답 턴에도 매번 나와서 눈에 띄지 않음).
- **영향:** 사용자는 main이 메시지를 받았는지, 무엇을 하는지 알 수 없습니다. 같은 불만이 여러 번 나왔습니다.
- **제약(사용자 성향):** 사용자는 반복되는 일상 알림을 싫어합니다. 대체 표시는 한 턴에 최대 한 줄이어야 하고, 바로 끝나는 짧은 답에는 나오면 안 됩니다.
- **2026-10-14 사용자 요청: 구조 전환 방향으로 재검토.** 원문: "버그 79 내용도 기능 자체의 구조를 전환하는 빙향으로 재검토하도록 내용 수정해둬". 지금 설계(개선 38: 모델이 `zgw_precomment`를 불러야 하고, 규칙은 main 프롬프트의 문장 하나) 위에 보정을 덧붙이지 않습니다. 기능 구조 자체를 바꾸는 방향으로 다시 검토합니다. 아래 "이전 제안"은 기록으로만 남깁니다.
- **2026-10-14 사용자 요구(확정): 프리코멘트는 main이 말하는 일반 메시지로 보입니다.** 원문: "지그야 프리코멘트를 시스템 알림처럼 띄우지말고 너가 그냥 말하는 메시지로 보내 ㅋㅋㅋㅋ". 뜻: 웹과 앱은 "받았음 / 작업 중" 줄을 main(지그)의 답과 같은 모양의 일반 채팅 메시지로 보입니다. 시스템 알림·안내 줄 모양으로 보이지 않습니다. 이 요구는 개선 38의 표시 방식도 바꿉니다. 개선 38은 출하되어 이 문서에 절이 없으므로, 개선 38의 변경 요구도 이 항목에 기록합니다. 아래 모든 안에 이 요구를 적용합니다.
  - **지금 시스템 안내처럼 보이는 곳(확인됨, dev `3616589`):**
    1. 웹: `message.precomment`를 "안내" 태그가 붙은 행으로 만들고 `precomment` 클래스를 붙입니다(`web/app.js:902-908`). 이 클래스는 본문을 흐리고 작게 보입니다(`web/style.css:123`, `opacity: 0.72; font-size: 0.9em`).
    2. Android: 프리코멘트 항목을 "안내" 태그가 붙은 행으로 만들고 본문을 `Zig.muted` 색, 13sp로 보입니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:865-866`). 답은 15sp 마크다운입니다(`Screens.kt:867-870`). 항목 정의는 `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:39-40`, 사건 변환은 `Chat.kt:96`입니다.
    3. 두 화면 모두 프리코멘트를 참조(왼쪽 밀기) 대상에서 뺍니다(웹은 `markReferenceable`를 부르지 않음, Android는 `reference`를 넘기지 않음). 일반 메시지로 바꿀 때 참조 대상으로 할지도 정해야 합니다.
  - **개선 38의 읽음 표시(확인됨):** 읽음 표시는 프리코멘트와 따로 동작합니다. 게이트웨이가 저장한 마지막 사용자 메시지에 모델 없이 붙습니다(웹 `web/app.js:476-487`, Android `Screens.kt:856-860`의 `readKey`). 이 요구와 충돌하지 않으므로 그대로 유효합니다.
- **재검토 방향(결정하지 않음):** "받았음 / 작업 중" 신호는 모델이 아니라 게이트웨이·브리지가 main 턴의 진행 사건으로 만듭니다. 진행 사건은 턴 시작, 첫 도구 호출, 글 없이 지난 시간입니다. 모델이 쓰는 프리코멘트는 선택적 보충 내용이 되거나 없어집니다.
  - 확인 필요: 게이트웨이가 지금 받는 턴 사건은 `turn.started`와 턴 종료뿐인지, 브리지가 도구 호출 시작 사건을 게이트웨이에 보내는지 아직 확인하지 않았습니다. A와 B는 이 사건이 없으면 브리지에 사건 전달을 추가해야 합니다.
  - 모든 안의 공통 조건(확정 요구): 어느 안이 줄을 만들든, 웹과 앱은 그 줄을 main 답과 같은 모양의 main 메시지로 보입니다. "안내" 태그, 흐린 색, 작은 글꼴, 시스템 줄을 쓰지 않습니다.
  - **안 A. 게이트웨이가 만드는 main 메시지(채팅 기록에 남음):** main 턴이 N초 동안 보이는 글 없이 돌면 게이트웨이가 한 줄을 main 메시지로 저장하고 보냅니다(예: "확인하고 있어요. 도구 2개 실행 중"). 턴당 한 줄입니다. 장점: 모델과 관계없이 항상 나옵니다. 단점: 내용이 일반적입니다(도구 이름·시간 정도). main이 말하지 않은 문장이 main의 말처럼 보입니다. 채팅 기록에 줄이 쌓입니다. 기존 시작 줄 "zigmini가 작업을 시작했습니다."(`web/app.js:955-957`)와 겹치므로 둘 중 하나를 없애야 합니다.
  - **안 B. 임시 main 메시지(답이 오면 대체):** N초 지연 뒤 웹·앱이 main 답 자리에 main 메시지 모양의 임시 줄을 보입니다(예: "확인하고 있어요 · 12초"). 답 글이 시작되면 같은 자리가 답으로 바뀝니다. 기록에는 남기지 않거나 답에 합칩니다. 바로 끝나는 답에는 나오지 않습니다. 장점: 기록과 알림이 시끄럽지 않습니다. 단점: 웹과 Android를 모두 바꿔야 하고 이전 앱에는 보이지 않습니다. "무엇을 하는지"는 도구 이름 정도만 보입니다. 아바타 `busy` 표시(`web/app.js:67-68`, Android `Screens.kt:567`)와 작업 상태 화면의 표시와 역할이 겹치지 않게 정해야 합니다. 이전 제안의 "채팅 메시지가 아닌 표시"는 확정 요구와 맞지 않아 이 형태로 바꿨습니다.
  - **안 C. 도구는 유지하고 브리지가 강제:** 한 턴의 두 번째 도구 호출 전에 `zgw_precomment`가 없으면 브리지가 그 호출을 막고 프리코멘트를 먼저 요구합니다. 화면에는 main 메시지로 보입니다. 장점: 모델이 쓴 구체적인 문장이 나옵니다. 단점: 여전히 모델에 기댑니다. 턴이 한 번 더 돌아 늦어집니다. 구조 전환이 아니라 지금 설계의 보정입니다.
  - 섞는 안: B(또는 A)를 기본 신호로 두고, 모델이 `zgw_precomment`를 부르면 그 문장으로 같은 main 메시지의 내용을 바꿉니다(별도 안내 줄을 만들지 않음).
  - 추천(사용자 결정 전 제안): B와 선택적 모델 보충을 섞는 안. 모델 판단에 기대지 않고, main이 말하는 모양을 지키고, 기록과 알림을 늘리지 않으며, 바로 끝나는 답에는 아무것도 나오지 않습니다.
- **기존 표시와의 관계:** 웹 시작 시스템 줄(`web/app.js:955-957`), 아바타 `busy` 표시, Android `running`(`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:107`), 작업 상태 화면의 작업 표시, 개선 38의 읽음 표시와 안내(프리코멘트) 메시지를 함께 정리합니다. 개선 38의 설계(모델 도구 + 읽음 표시)도 이 항목에서 함께 재검토합니다. 개선 38은 출하되어 이 문서에 절이 없습니다. 기록은 `CHANGELOG.md`의 `0.7.0-beta.11` 절에 있습니다.
- **사용자가 정할 것:**
  1. 안 A·B·C·섞는 안 중 어느 것을 쓸지.
  2. `zgw_precomment` 도구를 유지할지, 보충 내용으로만 쓸지, 없앨지. (표시 모양은 main 메시지로 확정됨.)
  3. 표시를 띄우기 전 지연 시간 N초(예: 8초).
  4. 웹 시작 줄 "zigmini가 작업을 시작했습니다."를 유지할지.
  5. 표시에 도구 이름·지난 시간·도구 수를 보일지.
  6. 개선 38의 읽음 표시를 지금처럼 따로 둘지.
  7. main 메시지로 보이는 프리코멘트를 참조(왼쪽 밀기) 대상으로 할지.
- **이전 제안(2026-10-14 기록, 구조 전환 재검토로 대체):**
  1. 게이트웨이나 브리지가 모델과 관계없이 대체 표시를 합니다. main 턴이 N초(예: 8초) 넘게 돌았고, 도구 실행이 있었고, 보이는 글과 프리코멘트가 아직 없으면 짧은 시스템 줄 하나를 보내거나 웹·앱에 진행 표시를 띄웁니다. 턴당 한 번만 보냅니다.
  2. 브리지가 모델을 재촉합니다(두 번째 도구 호출 전에 프리코멘트 요구).
  3. 프리코멘트 없이 오래 돈 턴 수를 `/api/health`나 로그에 셉니다(측정만 함).
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수(구조 전환 재검토).
- **근거:** 사용자 요청(2026-10-14 00시 무렵 KST)과 main 전달 사실(작업 e0969650 명령 1), `host/omo-bridge/task-control.ts:86-89,157-162,165-181`, `src/work.ts:259-265`, `src/hub.ts:373-385,836-841`, `web/app.js:63-68,955-957,1281-1283`, `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:107`, `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:567`(모두 dev `e6ce703`).

### 80. Android 참조 밀기가 중간에 풀려 세로 스크롤로 전환됨

- **최신 증상(2026-10-23 KST, 사용자 보고, 재현 전):** 채팅 메시지를 참조하려고 가로로 끌면 드래그가 중간에 자주 풀리고 세로 스크롤로 전환됩니다. 사용자는 참조 밀기 동작이 불안정하다고 보고했습니다.
- **현재 원인:** 미확인입니다. 이번 요청에서 현재 폰의 설치 버전을 확인하지 않았습니다. 과거 beta.12 기록만으로 현재 폰에 버그 64 수정이 없다고 판단하지 않습니다.
- **향후 구현 요구사항(사용자 요청):**
  1. 가로 참조 드래그를 인식하면 제스처가 끝나거나 취소될 때까지 세로 스크롤을 잠급니다.
  2. 손가락을 누르고 드래그하는 동안에는 가로 드래그를 임의로 해제해 세로 스크롤로 넘기지 않습니다.
  3. 손가락을 떼거나 제스처가 취소되면 정상적인 세로 스크롤을 복구합니다.
  4. 참조 드래그 중이 아닐 때는 일반 세로 스크롤을 사용할 수 있어야 합니다.
- **영향 범위:** 사용자가 보고한 Android 채팅 메시지의 참조 밀기입니다. 실제 재현 범위와 원인은 아직 확인하지 않았습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수. 이번 변경은 기록만 하며 Android 구현·테스트·빌드·설치를 포함하지 않습니다.
- **추가 근거:** 2026-10-23 사용자 보고와 요구사항(엔진 5.1.44 준비 작업 명령 2).

#### 2026-10-14 당시 조사 기록

이하의 폰 버전, 포함 커밋, 원인 가설과 확인 제안은 당시 기록입니다. 현재 폰의 버전이나 현재 증상의 원인을 입증하지 않습니다.

- **당시 증상(사용자 보고만 있음, 재현하지 않음):** 2026-10-14 KST. 원문: "밀어서 참조 기능 아직도 버벅이는 이슈 있음. 패치 예정으로 등록해두고". 당시 기록의 폰은 `0.7.0-beta.12` APK(versionCode 14)를 썼습니다. 이 APK는 2026-10-13 07:26 KST에 작업 34496ece가 설치했습니다(main 알림 기준).
- **당시 beta.12의 포함 변경(확인됨, git):** `git merge-base --is-ancestor <커밋> v0.7.0-beta.12`로 확인했습니다. 태그 `v0.7.0-beta.12`는 `214e50c`(2026-10-13 00:59 KST)입니다.
  - 개선 34(메시지 행이 손가락을 따라감, dev `d8326e3`, 2026-10-11): beta.12에 들어 있습니다.
  - 개선 48(인식 거리 40.8dp, dev `9b031a8`, 2026-10-10): beta.12에 들어 있습니다.
  - [버그 64](#64-android-왼쪽-밀기-참조가-미는-도중에-풀려-자주-실패함) 수정(dev `6960750`, 2026-10-13 07:53): 당시 조사에서 beta.12에는 없고 dev에만 있다고 확인했습니다. 이는 당시 beta.12의 포함 여부이며 현재 폰의 수정 포함 여부는 아닙니다.
- **당시 원인 가설(미확인):** 아래 후보는 모두 **추정**입니다. 코드 위치는 dev `3616589` 기준입니다.
  1. 버그 64가 일부 원인일 수 있습니다. 폰의 beta.12에서는 400ms보다 천천히 밀거나, 밀기 중 새 메시지·스트리밍 답으로 목록이 자동 스크롤되면 밀기가 취소되고 행이 손가락이 눌린 채 제자리로 돌아갑니다. 사용자에게는 이것이 버벅임으로 보일 수 있습니다. 다음 APK 설치 뒤 다시 확인해야 합니다.
  2. 손가락이 움직일 때마다 `MessageRow` 전체가 재구성될 수 있습니다. `dragX`는 상태 값이고, 구성 단계에서 `animateFloatAsState(dragX, ...)`의 목표로 읽힙니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:927-929`). 그래서 포인터 이벤트마다 머리 줄과 `body()` 호출이 다시 실행될 수 있습니다. 답 메시지의 본문은 `SelectionContainer`(`AutoCopy.kt:28-37`) 안의 마크다운(`Tables.kt:34`, `Images.kt:146`)입니다. 본문이 건너뛰어지지 않으면 프레임마다 마크다운을 다시 그릴 수 있습니다. 오프셋 읽기 자체는 레이아웃 단계(`Screens.kt:933`의 `offset { }`)에서 합니다.
  3. 행이 손가락보다 한 프레임 늦을 수 있습니다. 밀기 중에도 `animateFloatAsState`가 `snap()` 명세로 목표 변경마다 애니메이션을 새로 시작합니다(`Screens.kt:929`). 이벤트는 `PointerEventPass.Final`에서 읽습니다(`Screens.kt:956`, `:964`).
  4. 스트리밍 답이 오는 동안 목록이 같이 움직일 수 있습니다. 마지막 답의 글 길이가 바뀔 때마다 목록을 맨 아래로 스크롤합니다(`Screens.kt:830`, `:835-841`). 이때 항목이 다시 구성되고 행이 손가락 아래에서 움직입니다.
  5. 제스처끼리 부딪힐 수 있습니다. 손가락이 세로로 touch slop(약 8dp)보다 많이 움직이면 밀기가 취소되고 행이 180ms 동안 돌아갑니다(`ReferenceSwipe.kt:20-22`, `Screens.kt:929`). `LazyColumn` 스크롤(`Screens.kt:857`)이 이벤트를 소비해도 취소됩니다. 본문의 `SelectionContainer` 길게 누르기 선택도 같은 손가락 이벤트를 받습니다(`AutoCopy.kt:35`).
- **영향 범위:** Android 앱 채팅의 왼쪽 밀기 참조(개선 33·34·48, 버그 64). 웹과 TalkBack "참조" 동작은 영향이 없습니다(추정).
- **당시 확인 제안(미실행, 현재 설치 지시 아님):**
  1. 버그 64 수정이 들어간 다음 APK를 폰에 설치합니다.
  2. 사용자가 같은 동작으로 버벅임이 남는지 확인합니다.
  3. 맥의 adb로 `adb shell dumpsys gfxinfo dev.zigmini.app reset`을 실행합니다.
  4. 조용한 채팅과 스트리밍 답이 오는 채팅에서 각각 왼쪽 밀기를 여러 번 합니다.
  5. `adb shell dumpsys gfxinfo dev.zigmini.app framestats`로 프레임 시간과 느린 프레임 비율을 기록합니다.
  6. 가능하면 Robolectric·Compose 테스트로 밀기 중 `MessageRow` 본문의 재구성 횟수를 셉니다.
- **관련:** 개선 34·48(출하, `CHANGELOG.md`의 `0.7.0-beta.12` 절), [버그 64](#64-android-왼쪽-밀기-참조가-미는-도중에-풀려-자주-실패함), [개선 33](#33-android-참조-버튼-제거와-왼쪽-밀기-전용-참조).
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 사용자 보고(2026-10-14 KST, 작업 58b06227), `git merge-base --is-ancestor` 결과(위), `Screens.kt:830,835-841,857,927-933,952-976`, `ReferenceSwipe.kt:20-22`, `AutoCopy.kt:28-37`(모두 dev `3616589`).

### 81. 세션 시작 직후 MCP 도구가 늦게 등록되면 OMO가 진행 중인 압축을 취소하고 다음 프롬프트를 거부할 수 있음

- **발견:** 2026-10-14 KST, 작업 b2e2fd57이 [버그 63](#63-계약-테스트-자동-임계-압축이-같은-커밋에서-간헐적으로-compaction-did-not-complete로-실패함)을 조사하다 찾았습니다. 사용자에게 알리지 않은 새 항목입니다.
- **증상(운영에서는 관찰되지 않음):** 문맥이 압축 임계를 넘은 세션에 프롬프트를 보낼 때, OMO가 프롬프트 전 압축을 시작합니다. 그 압축 중에 MCP 서버가 도구를 등록하면 압축이 취소되고 프롬프트가 `Context remains above the compaction threshold because compaction did not complete` 오류로 거부됩니다.
- **원인(메커니즘은 확인됨):** OMO 5.1.30 `senpi/dist/core/agent-session.js`의 `setActiveToolsByName`(3155-3204행)은 확장 바인딩이 끝난 뒤 활성 도구가 바뀌면 `abortCompaction()`을 부릅니다(3196-3199행). MCP 서버는 연결된 뒤 도구를 등록하므로 이 경로를 탑니다(`mcp/expose/tier-b.js`, `mcp/active-set.js`). 취소된 프롬프트 전 압축에는 대신 맡은 쪽이 없으므로 `_enforceCompactionBeforeProvider`가 프롬프트를 거부합니다(6358-6418행). 운영 OMO도 OMO 플러그인의 원격 MCP `grep_app`·`context7`과 로컬 `ast_grep`을 띄웁니다. 버그 63의 결정적 재현(MCP 등록 700ms 지연 + 요약 1.5초 지연)에서 이 순서로 프롬프트가 거부되었습니다.
- **영향 범위(추정):** 브리지·OMO 재시작 뒤 다시 연 큰 세션(main 세션 등)의 첫 프롬프트처럼, 세션이 열리고 몇 초 안에 프롬프트 전 압축이 도는 경우입니다. MCP 서버가 실행 중에 도구 목록을 바꾸는 경우에도 같은 취소가 생길 수 있습니다(확인하지 않음). 거부되면 게이트웨이는 main 채팅에 오류 줄을 보이고 입력을 다시 보내지 않습니다(`src/hub.ts:1292`, `continuityError`). 작업(work) 명령은 `rejected`로 기록됩니다(`src/work.ts:418`).
- **운영 발생 여부(2026-10-14 KST, 작업 b400e657, 확인됨): 0건.** 파일만 읽었고 운영 DB는 열지 않았습니다.
  1. 운영 OMO 로그 `~/.omo/agent/logs/session.log`·`session.log.1`(2026-09-25T14:00Z~2026-10-14, 운영 세션 파일과 sessionId가 맞음)의 `compaction_decision` 120건 중 `reason: pre_prompt`는 17건입니다. 9건은 `committed`, 8건은 `rejected`(`external-owner`, "the Claude Agent SDK owns compaction", 2026-09-25~10-03, 다른 원인)입니다. `aborted`(취소)된 프롬프트 전 압축은 0건입니다.
  2. 전체 기간의 `disposition: aborted`는 1건뿐입니다. 2026-10-04 04:42:21~22 KST의 `reason: extension` 압축입니다. 브리지 재시작(04:42:18 이전 브리지 종료, 04:42:22 새 브리지 시작, `logs/bridge-restart.log`)과 같은 순간이고, 새 브리지의 세션 재개(04:42:30~)보다 앞섭니다. 그러므로 종료로 끊긴 압축이며 도구 변경 취소가 아닙니다(추정, 근거는 시각).
  3. 브리지 재시작 8번(2026-09-28~2026-10-13 07:20) 뒤 10분 안의 압축 결정은 위 1건 외에 2건이고 모두 `committed`입니다(10-06 23:35 +501초, 10-10 10:51 +85초 main 세션 `threshold`). 2026-10-13 07:20 재시작 뒤에는 압축 결정이 없습니다.
  4. 문구 "compaction did not complete"·"above the compaction threshold"는 `logs/bridge.log`·`bridge-restart*.log`에 0건입니다. 운영 세션 파일(`omo-agent/sessions/`)의 일치 줄은 모두 도구 결과·대화·작업 보고 안의 인용입니다(버그 63 조사 등). 게이트웨이 컨테이너 로그(2026-10-13 01:01 KST 시작 뒤)에도 0건입니다.
  5. 한계: 게이트웨이 DB의 main `error` 이벤트와 작업 명령 `rejected` 기록은 직접 세지 않았습니다(운영 DB 접근 금지). OMO 로그에 프롬프트 전 압축 취소가 0건이므로 이 원인의 거부도 없었던 것으로 봅니다.
- **완화 결정(작업 b400e657):** 발생 0건이므로 코드와 운영 설정을 바꾸지 않고 기록만 합니다. 후보와 판단은 다음과 같습니다.
  - (a) 브리지·게이트웨이가 OMO 시작 뒤 MCP 등록이 끝날 때까지 첫 프롬프트를 늦추기: 원격 `grep_app`은 등록이 오지 않는 경우도 있어(버그 63 측정) 끝난 시점을 정할 수 없고, 고정 대기는 규칙 위반입니다. 하지 않음.
  - (b) 이 오류로 거부된 프롬프트를 한 번 다시 보내기: 거부가 사용자 메시지 저장 전인지(멱등인지) 확인되지 않았고, 게이트웨이는 중복 실행을 피하려고 자동 재전송을 하지 않는 정책입니다. 하지 않음.
  - (c) zgw OMO 패치(바인딩 뒤 MCP 등록이 압축을 취소하지 않게): OMO 교체가 필요하고 0건에 비해 비용이 큽니다. 업스트림 보고가 더 맞습니다.
  - (d) 운영 OMO의 원격 MCP(`grep_app`·`context7`) 끄기: 가장 싸지만 main·작업이 쓰는 문서 조회(`context7`) 기능이 없어지고 운영 설정을 바꿉니다. 0건이므로 권하지 않습니다.
  - 다시 볼 조건: OMO 로그에 `"reason":"pre_prompt"`와 `"disposition":"aborted"`가 함께 있는 `compaction_decision`이 생기거나, 채팅에 "compaction did not complete" 오류가 보이면 (d) 또는 (c)를 사용자에게 묻습니다.
- **담당:** 작업 b400e657(조사). **예정 버전:** 없음(코드 변경 없음). **상태:** 운영 0건 확인·관찰 유지. 배포·브리지 재시작·OMO 교체 불필요.
- **근거:** 5.1.30 `agent-session.js:3155-3204`, `:6290-6310`, `:6358-6418`, senpi `docs/rpc.md:1130`(바인딩 중 도구 변경만 예외), `omo-ai/plugin/extensions/omo.js`(`builtin-mcps`), `.omo/evidence/bug63-b2e2fd57/summary.md`(작업 b2e2fd57), `.omo/evidence/bug81-b400e657/summary.md`(작업 b400e657, 로컬 증거).

### 83. main 턴이 끝난 직후 main 세션이 주차되면 결정 정리(decision reconciliation)가 `unknown_session`으로 실패함

- **발견:** 2026-10-14 KST, 작업 b400e657이 버그 81을 조사하다 게이트웨이 컨테이너 로그에서 찾았습니다. 사용자에게 알리지 않은 새 항목입니다.
- **증상(확인됨):** 게이트웨이 로그에 `main decision reconciliation: ... error: get_entries: unknown_session`과 바로 뒤 `error: session_history_unavailable`이 2번 있습니다(2026-10-13 13:15:38 KST, 19:25:51 KST). 두 번 모두 몇십 ms 전에 `zgw.native_lifecycle` `session_parked`(main 세션 `rpc-1`, `rpc-165`)가 있습니다.
- **원인(추정):** `agent_settled`에서 게이트웨이가 `reconcileDecisionMain(conv)`을 비동기로 부릅니다(`src/hub.ts:1502-1504`). 그 사이 OMO가 main 세션을 주차하면 `get_entries`가 `unknown_session`을 돌려주고 이력 읽기가 실패합니다(`reconcileDecisionMain` `src/hub.ts:318`, `session_history_unavailable` `src/hub.ts:1919`; 컨테이너 스택의 행 번호는 운영 main 기준이라 다릅니다). 실패하면 `.then(() => this.decisions?.settled(owner.scope))`도 건너뜁니다.
- **영향(추정):** 그 턴의 결정(decision) 정리와 `settled` 알림이 한 번 빠질 수 있습니다. 사용자에게 보인 증상은 보고되지 않았습니다. 다음 턴에서 다시 정리되는지는 확인하지 않았습니다.
- **할 수 있는 일(결정하지 않음):** 주차된 세션이면 정리를 건너뛰고 다시 열린 뒤 정리하거나, `unknown_session`일 때 세션을 다시 열어 읽기.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `docker compose logs gateway`(2026-10-13T04:15:38.877Z, 10:25:51.891Z), `src/hub.ts:318`, `:1502-1504`, `:1919`(dev `d3cd252`).

### 95. Docker 운영에서 기기 등록 QR 만들기가 500으로 실패하고, 웹 설정 외부 접속도 저장하지 못함 (`/sbin/route` 없음, access 홈이 마운트 밖)

- **발견:** 2026-10-18 약 16:28 KST, 운영 0.7.0-beta.16(Docker 컨테이너). main이 기록을 요청했습니다(작업 35627d04). 사용자가 아직 모르던 원인입니다.
- **증상(확인됨, main 관찰):** 웹 설정 "기기 등록"이 "QR을 만들지 못했습니다 (http_500)"를 보입니다. "외부 접속"은 "지금: 고르지 않음"입니다. 게이트웨이 로그에는 `ENOENT: no such file or directory, posix_spawn '/sbin/route'`(`defaultRouteInterface` `src/enroll.ts:65` ← `accessUrl` ← `createEnrollToken` ← `handle` `src/main.ts:514`)와 `POST - /api/enroll/tokens failed`가 남았습니다. 스크린샷: `~/.zigmini-gateway/gateway-data/media/up-20261018T072819-ec97b8fb.png`.
- **원인(확인됨, 코드):**
  1. `accessUrl()`은 `<home>/access.json`이 있으면 그 `url`을 쓰고, 없으면 macOS 전용 `/sbin/route -n get default`로 기본 경로 인터페이스를 찾습니다(`src/enroll.ts:64-97`).
  2. 이 맥의 운영은 checkout·Docker 실행이라 setup 단계가 없고, setup이 쓰는 `access.json`도 없습니다(`~/.zigmini-gateway/gateway-data/`에 없음).
  3. 컨테이너는 Linux(`oven/bun:1`)라 `/sbin/route`가 없습니다. `Bun.spawnSync`가 예외를 던지고 `defaultRouteInterface()`가 잡지 않습니다. 그래서 `accessUrl()`이 null을 돌려주지 못하고, 이미 있는 503 `access_url_unknown` 처리(`src/enroll.ts:109`) 대신 500이 됩니다.
- **웹 설정 "외부 접속"(POST `/api/access`)으로 우회할 수 있는가(확인됨, 동작하지 않음):**
  1. `/api/access`와 `accessUrl()`은 둘 다 `runtimeHome()`을 씁니다(`src/main.ts:516,522`). 읽는 곳과 쓰는 곳은 같습니다.
  2. 그러나 `runtimeHome()`은 `ZIGMINI_HOME` → `ZGW_HOME` → `$HOME/.zigmini`입니다(`src/runtime/paths.ts:63-65`). `compose.yaml:11-27`과 `Dockerfile:14-19`는 둘 다 설정하지 않습니다(`deploy.sh:14`의 `ZGW_HOME`은 호스트 셸 변수이고 컨테이너에 넘기지 않습니다). 그래서 컨테이너 안 home은 `/data`(`compose.yaml:29` 마운트)가 아니라 `/home/bun/.zigmini`입니다(확인됨, 아래 3의 로그 경로). 이 폴더는 없고 마운트되지도 않습니다.
  3. `writeAccess()`는 폴더를 만들지 않고 `writeFileSync`만 합니다(`src/cli/access.ts:111-115`). main이 2026-10-18 확인했습니다(확인됨): 사용자가 "자기 도메인 https://redacted"을 넣고 "바꾸기"를 누르자 웹이 `실패: Unexpected token '<', "<!doctype "... is not valid JSON`을 보였습니다(스크린샷 `~/.zigmini-gateway/gateway-data/media/up-20261018T073037-2f6ae761.png`). 게이트웨이 로그는 `ENOENT: no such file or directory, open '/home/bun/.zigmini/access.json'` at `writeAccess`(`src/cli/access.ts:115`) ← `handleAccessApi`(`src/cli/access.ts:203`)와 `POST http://127.0.0.1:8700/api/access failed`입니다. 도메인 ping은 통과했고 쓰기에서 실패했습니다. 예외를 처리하지 않아 Bun 기본 HTML 오류 페이지가 돌아가고, 웹이 그것을 JSON으로 읽다가 실패합니다. 폴더가 있더라도 마운트 밖이라 컨테이너를 다시 만들면(`./deploy.sh`) 사라집니다.
  4. 선택별로 막힙니다. "같은 네트워크"(`lan`)는 `lanUrl()`이 같은 `defaultInterface()`를 불러 같은 `/sbin/route` 예외가 납니다(`src/cli/access.ts:74-75,86`, 확인됨). "Tailscale"은 컨테이너에 tailscale CLI가 없어 안내 문구로 거절합니다(`src/cli/access.ts:91-92,207-209`, 확인됨). "도메인"은 ping이 통과해도 3의 저장에서 막힙니다(확인됨).
  5. 결론: 지금 운영(Docker)에서는 웹 설정으로 우회할 수 없습니다(확인됨). Docker 운영에서는 `/api/enroll/tokens`, `/api/access`, APK 내려받기 링크(`src/main.ts:516,522,534,564`)가 모두 같은 access 홈 경로(`runtimeHome()`) 문제를 가집니다.
- **영향 범위:** npm 이전(Wave 7) 전까지 이 맥의 Docker 운영에서 기기 등록 QR을 만들 수 없습니다. 새 서명 키 APK로 폰을 다시 등록해야 하는 지금 사용자에게 직접 영향이 있습니다. 앱 내려받기 링크도 같은 `accessUrl()`을 쓰므로 같은 예외를 받을 것으로 봅니다(`src/main.ts:534,564`, 추정). npm 설치(macOS 호스트)에는 `/sbin/route`가 있어 해당하지 않을 것으로 봅니다(추정).
- **수정 방향(제안, 결정하지 않음):**
  1. `defaultRouteInterface()`에서 spawn 예외를 잡아 null을 돌려줍니다. 그러면 기존 503 `access_url_unknown`이 나옵니다.
  2. 주소를 모르면 "외부 접속을 먼저 고르세요" 같은 명확한 오류(예: 409 `access_not_set`)와 웹 안내를 보입니다. 지금 문구 "맥이 Wi-Fi에 연결되어 있는지 확인"(`web/enroll.js:19`)은 Docker 운영에서 원인과 맞지 않습니다.
  3. Docker 운영의 access 홈을 마운트된 데이터 폴더로 정합니다(예: compose에 `ZGW_HOME` 같은 명시 변수를 넣거나, legacy 레이아웃이면 `gateway-data`를 씁니다). 다른 경로(`runtimePaths`의 레이아웃 판정 등) 영향은 수정 때 확인합니다.
  4. `writeAccess()`가 폴더를 만듭니다.
  5. `/api/access`와 `/api/enroll/tokens`의 경로·파일 예외를 HTML 오류 페이지 대신 JSON 오류로 돌려줍니다. 웹은 그 오류를 읽어 안내합니다.
  6. Docker 운영(`/sbin/route` 없음, access 홈 없음) 회귀 시험을 추가합니다. 새 테스트의 20% 이상은 뮤테이션 감시 테스트로 지정합니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** dev `ffe6177`의 `src/enroll.ts:64-66,75-97,106-109`, `src/main.ts:514-522,534,564`, `src/runtime/paths.ts:63-65`, `src/cli/access.ts:74-75,86,91-92,111-115,203,207-209`, `compose.yaml:11-29`, `Dockerfile:14-23`, `deploy.sh:14`, `web/enroll.js:19`. 증상·로그와 웹 설정 우회 실패(`/home/bun/.zigmini/access.json` ENOENT)는 main의 관찰이고, 이 작업에서 운영 API·로그를 다시 조회하지 않았습니다.

### 97. 게이트웨이 작업 세션 안에서 `bun run test:all`을 돌리면 계약 테스트 절반이 실패함 (운영 환경 변수 상속)

- **발견:** 2026-10-18 KST, 작업 affaba2b의 dev 머지 전 검사. 사용자가 아직 모르는 문제입니다.
- **증상(확인됨):** 작업 세션에서 `bun run test:all`을 돌리면 단위 테스트는 통과하고 계약 테스트는 29 pass, 35 fail입니다. 오류는 `ENOENT ... <임시 홈>/gateway/secrets/omo-ws-token`(`test/contract/harness.ts:307`)입니다. 같은 트리에서 `ZGW_*`·`ZIGMINI_*`를 뺄 환경으로 돌리면 99 pass, 0 fail입니다.
- **원인(확인됨):** OMO 브리지가 작업 세션에 `ZGW_OMO_TOKEN_FILE`(운영 `~/.zigmini/secrets/omo-ws-token`) 같은 운영 변수를 넣습니다. 테스트 하네스는 `ZGW_HOME`·`ZIGMINI_HOME`만 덮어쓰고 `ZGW_OMO_TOKEN_FILE`은 남깁니다(`test/contract/harness.ts:273-283`). 그래서 시험 브리지는 운영 토큰 파일 경로를 쓰고, 하네스는 임시 홈에서 토큰을 찾습니다(`src/runtime/paths.ts:86`).
- **영향:** 작업 세션의 dev 머지 전 검사가 거짓 실패합니다. 이번 검사에서 운영 토큰 파일은 바뀌지 않았습니다(수정 시각 2026-09-25 그대로). 다른 `ZGW_*` 변수(예: `ZGW_MEDIA_HOST_DIR`)가 시험 프로세스에 운영 경로를 주는지는 확인하지 않았습니다.
- **우회:** `env $(env | grep -oE '^(ZGW|ZIGMINI)_[A-Z0-9_]*' | sed 's/^/-u /') bun test test/contract`.
- **수정 방향(제안, 결정하지 않음):** 하네스가 상속 환경에서 `ZGW_*`·`ZIGMINI_*` 운영 변수를 모두 지우고 필요한 값만 다시 넣습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `test/contract/harness.ts:63-71,273-283,307`, `src/runtime/paths.ts:86`(dev `9bbd77c`), 작업 세션 환경 변수 목록, 검사 로그 두 벌(실패·통과).

### 115. 개선 77의 뮤테이션 감시 테스트가 세대 라우터의 변이 하나를 잡지 못함

- **발견:** 2026-10-18 23:48 KST, 작업 1d84266e의 dev 머지 전 로컬 `bun run test:mutation`(시드 1627216342). 사용자는 아직 모릅니다.
- **증상(확인됨):** `test/mutation/runtime-generations.test.ts`가 24개 중 23개만 잡고 실패합니다. 살아남은 변이는 `src/omo/generations.ts:293`의 `liveness !== "exited" || gen.status === "ready" || this.generations.get(slot) !== gen`에서 두 번째 `||`를 `&&`로 바꾼 것입니다. 같은 시드로 다시 돌리면 같은 변이가 다시 나옵니다.
- **원인(추정):** 개선 77의 감시 테스트(`test/unit/runtime-generations*.guards.ts`)에 "준비되지 않은 세대가 이미 다른 세대로 바뀐 뒤 끝났을 때 아무것도 하지 않음"을 확인하는 경우가 없습니다. 작업 1d84266e는 `src/omo/generations.ts`를 바꾸지 않았습니다.
- **영향 범위:** 테스트만입니다. 운영 동작에는 영향이 없습니다. 무작위 시드가 이 변이를 고르면 `bun run test:mutation`이 실패하므로 다른 작업의 dev 머지 전 확인이 막힐 수 있습니다.
- **고칠 방법(제안):** 위 경우를 감시 테스트에 더하거나, 동등 변이라면 근거와 함께 제외 목록(`EQUIVALENT`)에 넣습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `.omo/evidence/1d84266e/mutation/2026-10-18T144804.746Z-runtime-generations-seed1627216342.json`(main 체크아웃), `.omo/evidence/1d84266e/mutation.log`. 재현(2026-10-19, 작업 182ee9fb, 버그 134 머지 뒤 줄 번호 `:356`): 시드 1646689420에서 같은 변이가 살아남아 23/24(`.omo/evidence/rotation-86-182ee9fb/mutation.log`, main 체크아웃).
### 120. 업데이트 대상 확인의 뮤테이션 감시 테스트가 엔진 리비전 조건의 변이 하나를 잡지 못함

- **발견:** 2026-10-19, 작업 65321ce9(공통 규칙 세 항목 이동)의 dev 머지 전 로컬 `bun run test:mutation`. 이 작업은 문서만 바꿨고 코드는 바꾸지 않았습니다. 사용자는 아직 모릅니다.
- **증상(확인됨):** `test/mutation/update-helper.test.ts`가 시드 2065263559에서 20개 중 19개만 잡고 실패합니다. 살아남은 변이는 `src/update/target.ts:57`의 `if (engine !== null && manifestText != null)`에서 `!==`를 `===`로 바꾼 것입니다. 같은 시드로 다시 돌리면 같은 변이가 다시 나옵니다.
- **원인(추정):** 감시 테스트에 "대상 패키지의 엔진 매니페스트 리비전이 엔진 고정값에 들어가는지"를 확인하는 경우가 없습니다. 그래서 리비전을 읽지 않거나 엔진 고정이 없는 패키지에서 잘못 읽어도 테스트가 통과합니다.
- **영향 범위:** 확인된 것은 감시 테스트의 빈틈뿐입니다. 운영 동작 결함은 확인되지 않았습니다. 이 시드가 다시 뽑히면 dev 머지 전 `test:mutation`이 막힙니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 작업 65321ce9 증거 `.omo/evidence/move-rules-65321ce9/mutation.log`, `mutation-repro.log`(main 체크아웃). 변이 기록 `.omo/evidence/mutation/*-update-helper-seed2065263559.json`(worktree `move-rules-65321ce9`).

### 123. 버그 118 수정의 세션 경로 재시도 대기시간 조건을 뮤테이션 감시 테스트가 잡지 못함

- **증상(확인됨):** 로컬 `bun run test:mutation`의 `test/mutation/runtime-generations.test.ts`에서 변이 하나가 살아남습니다. 변이: `src/omo/generations.ts:72`의 `hint > 0`을 `hint > 1`로 바꿈(number-shift). 시드 1939046677에서 23/24를 잡습니다.
- **원인(확인됨):** 버그 118 수정(dev `1befd57`)이 더한 재시도 대기시간 선택(OMO가 준 대기 힌트가 양수일 때만 쓰고, 아니면 `SESSION_PATH_RETRY_MS`)에 힌트가 정확히 1인 경우를 보는 감시 테스트가 없습니다. 같은 시드로 origin/dev 단독 트리에서도 재현됩니다(작업 256e74a3의 OMO 5.1.35 변경과 무관).
- **영향:** 힌트가 정확히 1ms일 때만 동작이 달라집니다. 운영 동작 영향은 확인되지 않았습니다. 로컬 뮤테이션 실행이 이 변이를 뽑으면 실패합니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `ZGW_MUTATION_SEED=1939046677 bun test test/mutation/runtime-generations.test.ts`(origin/dev `1befd57`, 작업 256e74a3 브랜치 모두 23/24).

### 128. 버그 118 수정의 세션 경로 재시도 마감 조건도 뮤테이션 감시 테스트가 잡지 못함

- **발견:** 2026-10-19, 작업 6381541c(버그 119)의 dev 머지 전 로컬 `test:mutation`. 사용자는 아직 모릅니다.
- **증상(확인됨):** `test/mutation/runtime-generations.test.ts`가 시드 409896619에서 24개 중 23개만 잡고 실패합니다. 살아남은 변이: `src/omo/generations.ts:249`의 `left <= 0`을 `left <= 1`로 바꿈(number-shift). 같은 시드로 다시 돌리면 같은 결과가 나옵니다. 버그 123(`:72`의 `hint > 0`)과는 다른 변이입니다.
- **원인(추정):** 재시도 마감까지 남은 시간이 정확히 1ms일 때를 보는 감시 테스트가 없습니다. 이 파일과 감시 테스트는 origin/dev와 같습니다(버그 119 변경과 무관).
- **영향:** 남은 시간이 정확히 1ms일 때만 동작이 달라집니다. 운영 동작 영향은 확인되지 않았습니다. 로컬 뮤테이션 실행이 이 변이를 뽑으면 실패합니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `ZGW_MUTATION_SEED=409896619 bun test test/mutation/runtime-generations.test.ts`(작업 6381541c 브랜치, origin/dev `2b7e2b5` 머지 트리, 23/24 두 번). 2026-10-20 작업 9095b627(버그 152·153)의 시드 54346597에서도 같은 변이가 살아남았습니다(23/24).

### 130. 업데이트 이관 반복문의 마감 경계 조건 변이 2개를 뮤테이션 감시 테스트가 잡지 못함

- **발견:** 2026-10-19, 작업 cb6ac0c0(버그 121 수정)이 `for (;;)` 반복문 안의 변이를 모두 새 실행기로 돌린 확인. 사용자는 아직 모릅니다.
- **증상(확인됨):** 아래 변이가 살아남습니다. 같은 확인에서 살아남은 `src/omo/generations.ts:249`의 `left <= 0` → `left <= 1` 변이는 [버그 128](#128-버그-118-수정의-세션-경로-재시도-마감-조건도-뮤테이션-감시-테스트가-잡지-못함)과 같습니다. 무작위 시드가 이 변이를 고르면 `bun run test:mutation`이 실패합니다.
  1. `src/update/handoff.ts:80`(`update-handoff`): `deps.now() >= deadline`을 `>`로 바꿈.
  2. `src/update/handoff.ts:155`(`update-handoff`): `now >= overlap.deadline`을 `>`로 바꿈.
- **원인(추정):** 감시 테스트가 현재 시각이 마감과 정확히 같은 경우를 보지 않습니다.
- **영향:** 마감 시각과 정확히 같은 경우에만 동작이 달라집니다. 운영 동작 결함은 확인되지 않았습니다. 무작위 시드가 고르면 dev 머지 전 `test:mutation`이 막힙니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `.omo/evidence/bug121-cb6ac0c0/loops.json`(main 체크아웃, dev `2b7e2b5` + 작업 cb6ac0c0 브랜치).

### 135. migrate-run 끝난 결과 읽기(`finishedOutcome`)의 논리 조건 변이를 뮤테이션 감시 테스트가 잡지 못함

- **발견:** 2026-10-19 19:01 KST, 작업 6d8ebd0d의 dev 머지 트리(`6929863`, dev `bf912b3` + 개선 132)에서 로컬 `bun run test:mutation`. 파일 75개 중 `cli-migrate.test.ts` 1개만 실패했습니다(시드 2044408421, 19/20). 같은 시드로 다시 돌려도 같은 결과가 나왔습니다.
- **살아남은 변이(확인됨):** `src/cli/migrate.ts:433` `state.done === true && typeof state.outcome === "string"` → `||`. 상태 파일에 `outcome`은 있고 `done`이 true가 아닌 경우를 감시 테스트가 확인하지 않습니다.
- **원인(추정):** 버그 102 수정의 감시 테스트 빈틈입니다. 실제 실행은 `finish`가 `done`과 `outcome`을 함께 쓰므로 운영 결함은 확인되지 않았습니다. 개선 132는 이 파일을 바꾸지 않았습니다.
- **영향:** 무작위 시드가 이 변이를 고르면 로컬 `test:mutation`이 실패해 dev 머지 전 검사를 막을 수 있습니다. 운영 동작 영향은 확인되지 않았습니다.
- **해결안(제안):** `{ "outcome": "rolled_back" }`처럼 `done`이 없는 상태 파일에서 `finishedOutcome`이 null을 돌려주는지 확인하는 감시 테스트를 더합니다.
- **담당:** 작업 `784504a7`, 명령 23. **예정 버전:** 미정. **상태:** 수정 완료·배포 대기. 기존 감시 검사에 `done`과 올바른 `outcome` 중 하나만 있는 상태 입력을 추가했습니다. 단위 28개와 같은 시드의 20/20 변이 검사가 통과했습니다. 제품 코드는 바꾸지 않았습니다. **근거:** main 체크아웃 `.omo/evidence/setup-hint-6d8ebd0d/test-mutation.log`, `mutation/*-cli-migrate-seed2044408421.json`, 이번 `.omo/evidence/gateway-provider-compaction/task-8-final/repairs/migrate.md`.

### 140. `test:mutation`의 `mutation-runner.test.ts`가 파일당 상한 300초에 가까워, 맥에 부하가 있으면 시간 초과로 실패함

- **발견:** 2026-10-20 00:27 KST, 작업 f8835f45(개선 138)의 dev 머지 트리(`2d89f1e`, dev `0a8c73f` + 개선 138)에서 로컬 `bun run test:mutation`. 사용자는 아직 모릅니다.
- **증상(확인됨):** 전체 실행에서 `mutation-runner.test.ts`가 `MUTATION_FILE_TIMEOUT limit=300s seed=380424766`으로 끊겼습니다(77개 파일 중 75 통과, 1 실패, 1 시간 초과). 같은 시드로 이 파일만 다시 돌리면 통과하지만 259초가 걸렸습니다(첫 묶음만 170초).
- **원인(추정):** 버그 133·137 수정(dev `0a8c73f`)으로 이 파일의 변이 실행이 샌드박스·감독 스크립트를 거치며 길어졌고, 파일당 상한(`ZGW_MUTATION_FILE_S`, 기본 300초)과의 여유가 줄었습니다. 전체 실행 때는 다른 파일 뒤에 돌아 더 느렸습니다.
- **영향:** 개발용 로컬 검사만 영향을 받습니다. dev 머지 전 `test:mutation`이 시드와 무관하게 가끔 실패합니다. 운영 동작은 바뀌지 않습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `.omo/evidence/manual-f8835f45/verify/mutation-2d89f1e.log`, `runner-rerun-2d89f1e.log`.

### 158. 남은 넘겨줄 목록 기록 때문에 끝난 세션이 다음 엔진 시작 때 다시 열림

- **증상:** `~/.omo/agent/rpc-host-daemon/3c495ce6536a605f/handover-parked/`(슬롯 b 소켓 폴더)에 기록 5개가 남아 있습니다. 이미 끝난 작업 세션과 지금 main이 들어 있습니다(2026-10-20 22:3x KST main 확인).
- **원인(추정, 엔진 코드로 일부 확인):** 기록은 다시 열기가 성공할 때만 지워지고, 그 슬롯 호스트가 다시 시작할 때만 읽힙니다(`host-handover-reopen.js`). 보존 세션은 유휴 정리 때도 park되어 기록에 남습니다(`host-handover-parked.js` 1~5행). 그래서 게이트웨이가 다시 쓰지 않을 세션이 다음 그 슬롯 시작 때 다시 열립니다. "게이트웨이 재시작 때 끝난 세션까지 다 여는 버그"와 같은 원인으로 봅니다(추정).
- **영향 범위:** 엔진 메모리와 프로세스. 버그 156 수정 뒤에는 되살아난 세션이 몫 0으로 남아 교체를 막지 않고 유휴 정리로 닫힐 수 있습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수. **근거:** 작업 6d4feacc 명령 4 보고.

### 159. rotation-hold 뮤테이션 감시 테스트가 닫기 확인 재시도 횟수 변이를 잡지 못함

- **증상:** `bun run test:mutation` 시드 819713001에서 `rotation-hold` 15/16, 시드 177504803에서도 같은 변이가 살아남음. `src/hub.ts`의 `maxAttempts ?? 3` → `?? 4` 변이가 살아남습니다. 같은 시드로 다시 실행해도 같습니다.
- **원인(추정):** 감시 테스트가 기본 재시도 횟수의 경계를 확인하지 않습니다. 이번 변경과 관계없는 기존 결함입니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수. **근거:** `.omo/evidence/mutation-rot-phantom-seed819713001/`(작업 6d4feacc).

### 160. update-helper 뮤테이션 감시 테스트가 엔진 대상 조건 변이를 잡지 못함

- **증상:** `bun run test:mutation` 시드 337882374에서 `update-helper` 19/20. `src/update/target.ts`의 `if (engine !== null && manifestText != null)` 비교 반전 변이가 살아남습니다.
- **원인(추정):** 감시 테스트가 엔진 값이 없는 경우와 있는 경우를 나누어 확인하지 않습니다. 이번 변경은 이 파일을 바꾸지 않았습니다(`git diff origin/dev -- src` 비어 있음).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수. **근거:** `.omo/evidence/mutation/2026-10-20T135824.251Z-update-helper-seed337882374.json`(작업 6d4feacc).
### 164. 브리지 OMO 고정 단위 테스트가 dev에서 실패함 (`omo/current`가 없을 때 오류 문구가 테스트 기대와 다름)

- **증상:** `test/unit/bridge-omo-pin.test.ts`의 "bridge without a pinned omo stops with the cause and never runs the omo on PATH"가 실패합니다. 테스트는 stderr에 `omo/current/node_modules/.bin/omo` 경로가 있기를 기대합니다. 브리지는 `omo/current`의 `realpathSync` ENOENT로 먼저 끝나고, 이 경로를 쓰지 않습니다.
- **원인(추정):** 개선 77의 런타임 슬롯 변경 뒤 `host/omo-bridge/bridge.ts`가 엔진 폴더를 정할 때 `omo/current`를 먼저 `realpathSync`로 읽습니다. 이 단계에서 원인 안내 없이 끝납니다. 작업 세션에서 실행하면 `ZGW_RUNTIME_ENGINE` 상속(버그 97)도 결과를 바꿉니다.
- **영향 범위:** dev의 `bun run test:all` 단위 테스트 1개. 운영 브리지는 `omo/current`가 있어 영향이 없습니다.
- **담당:** 미배정(후속 작업). **예정 버전:** 다음 beta. 0.8.0-beta.6은 사용자 허가로 이 실패 1건을 예외로 두고 발행했습니다. **상태:** 미착수.
- **근거:** 2026-10-21 작업 2c36709e. 현재 dev(`origin/dev`) 단독 실행에서도 같은 실패가 나옵니다. `ZGW_OMO_BIN`을 5.1.35-zgw.4 후보로 지정하고 `ZGW_RUNTIME_ENGINE`을 지워도 같습니다.

### 166. 앱 알림에서 확인함 질문을 열면 오류 문구가 보이고, 채팅에서 확인함을 다시 열어야 질문이 보임

- **증상:** 폰에서 확인함 질문 알림을 누르면 앱의 확인함 화면이 열리지만 질문 대신 오류 문구가 보입니다. 채팅 화면으로 돌아가 확인함 버튼을 다시 누르면 질문이 보입니다(2026-10-21 사용자 신고). 사용자가 본 정확한 문구는 아직 받지 못했습니다.
- **원인(확인됨, 코드):** 알림 탭은 `MainActivity.openTapped` → `AppModel.openNotification` → `setInboxOpen(true)`로 확인함을 엽니다. `setInboxOpen`은 소켓이 `OPEN`일 때만 목록을 불러옵니다. 앱을 새로 띄우거나, 백그라운드에서 연결이 끊겼거나, 알림의 게이트웨이가 활성 게이트웨이가 아니어서 `activate`로 새 연결을 시작하면 탭 순간에는 연결이 `OPEN`이 아닙니다. 이때 `InboxStatus`가 "게이트웨이 연결이 끊겼습니다. 목록은 마지막으로 받은 내용이고, 답변은 다시 연결된 뒤에 보낼 수 있습니다."를 보여 주고, 목록은 비어 있습니다(`activate`가 `InboxState()`로 비움).
- **원인(추정):** (1) 연결이 열리면 `onSocketState(OPEN)`가 `loadInbox(reset = true)`를 부르므로 정상이면 곧 목록이 차야 합니다. 연결 직후 첫 조회가 인증·HTTP 준비 전에 실패하면 "목록을 불러오지 못했습니다. …"가 남고, 화면을 다시 열 때(`setInboxOpen` 재호출)만 다시 불러옵니다. 사용자의 "다시 들어가야 보인다"는 이 경우와 맞습니다. (2) 알림의 결정 id가 교체·재발행된 옛 id이면 포커스가 안 맞을 수 있으나, 이 경우 오류 문구는 나오지 않습니다(포커스만 해제). 폰 로그로 어느 문구인지 확인해야 합니다.
- **영향 범위:** Android 앱의 알림 탭 → 확인함 진입. 질문 답변 자체와 게이트웨이, 웹은 영향이 없습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:451-458`(openNotification), `:905-908`(setInboxOpen의 OPEN 조건), `:915-937`(loadInbox 오류 → inboxError), `:591`(activate가 확인함 비움), `:618-625`(OPEN 시 재조회); `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:1425-1432`(InboxStatus 문구); `MainActivity.kt:120-130`(알림 인텐트 처리). 조사 작업 3f3f18a4. 운영 로그·폰 확인은 하지 않았습니다.

### 167. 보안검사의 내부 호스트 규칙이 APK 안의 공개 라이브러리 이름을 내부 호스트로 잡음 (오탐)

- **독립 검토 후 보정(B2):** `method_ids`를 선언으로 간주하던 원인을 확인했습니다. 같은 클래스의 `class_data_item` 안에 있는 실제 `encoded_method`와 유효한 prototype 참조를 확인하도록 수정했습니다. 선언 없는 참조는 계속 탐지하고 잘못된 참조는 입력 오류로 거부합니다. 긍정 fixture에는 직접·가상 메서드 선언을 넣었습니다. 근거: `scripts/dex-strings.ts`, `test/unit/private-dex.guards.ts`, `test/unit/private-dex.test.ts`. 보정의 독립 검토는 다음 노드에서 수행합니다.
- **증상(확인됨):** 0.8.0-beta.6 `bun scripts/release-pack.ts`의 tarball 보안검사가 1건으로 실패했습니다. 규칙은 `internal-host`, 위치는 `assets/android/zigmini.apk!classes.dex`입니다. 걸린 값은 구글 공개 라이브러리의 패키지 이름 Compose Material3 라이브러리의 내부 패키지 이름(`androidx.compose.material3` 뒤에 점과 `internal`이 붙은 이름)입니다. 소스·기록·APK 소스 검사는 0건입니다.
- **원인(확인됨):** DEX 전체 바이트에서 출력 가능한 문자열을 추출해 문자열 길이 바이트까지 본문에 붙입니다. 실제 MUTF-8 문자열도 컴파일러의 접근자 추적 메타데이터인데 네트워크 호스트로 분류합니다. 동결 APK의 문자열 58544는 클래스 6450, 타입 6658, 소스 파일 문자열 50341, 접근자 메서드 38935와 일치합니다. 특정 공개 패키지 예외 대신 DEX 문자열 경계와 선언 문맥을 확인해야 합니다.
- **영향 범위:** 릴리스 꾸러미 만들기(`release-pack`)가 매번 실패합니다. 개인정보 노출은 없습니다. 0.8.0-beta.6은 사용자 허가로 이 1건을 오탐 예외로 두고 `npm pack`으로 만든 같은 커밋의 꾸러미를 발행했습니다.
- **담당:** 진단 APK 보안 작업 17b62927. **예정 버전:** 미정. **상태:** 수정 완료·배포 대기.
- **근거:** 태그 `v0.8.0-beta.6`(46f57dd)의 `.omo/evidence/release/0.8.0-beta.6/pack.json`(커밋하지 않음), `bun scripts/secret-scan.ts --pack <tarball>` 결과 `byRule.internal-host: 1`. 2026-10-21 작업 e7090870.

### 178. DEX 실행 코드 바이트를 이메일 문자열로 오인함

- **독립 검토 후 보정(B1):** 문자열 테이블과 map 개수를 0으로 만들면 남은 민감 문자열을 숨길 수 있던 원인을 확인했습니다. 빈 입력에서도 헤더·map 일치와 남은 데이터 경계를 검사하도록 수정했습니다. 실제 DEX 및 ZIP CLI 회귀는 종료 코드 2를 요구하며, 정상 빈 DEX는 통과합니다. 근거: `scripts/dex-strings.ts`, `test/fixtures/private-dex.ts`, `test/unit/private-dex.guards.ts`. 탐지 규칙·허용 목록은 그대로이며 보정의 독립 검토는 다음 노드에서 수행합니다.
- **증상(확인됨):** 동결 계약 커밋 `94e98304`의 APK 검사에서 `classes6.dex`가 이메일 1건으로 실패합니다. 실제 값은 기록하지 않습니다.
- **원인(확인됨):** `scripts/private-strings.ts`의 `binaryStrings`가 DEX 실행 코드 영역까지 UTF-8/UTF-16으로 해석합니다. 후보의 바이트 위치 3772756은 `code_item` 영역이며, DEX 문자열 테이블에는 해당 이메일이 없습니다. 최초 도입 시점은 미확인입니다.
- **영향 범위:** 실제 APK의 필수 개인정보 검사. 문자열 데이터와 독립 ZIP 항목의 진짜 민감 값 탐지는 유지해야 합니다.
- **담당:** 진단 APK 보안 작업 17b62927. **예정 버전:** 미정. **상태:** 수정 완료·배포 대기.
- **근거:** `.omo/evidence/apk-security/debug-journal.md`; 동일 SHA-256 APK에서 기존 CLI 종료 코드 1, 전체 2건, secret 0건. 167번과 원인이 다릅니다. 176번 진단 작업과 별도 예약된 177번은 변경하지 않습니다.
- **수정 검증:** 같은 APK를 수정된 검사기로 검사하면 종료 코드 0, 발견 0건입니다. 관련 검사 96개와 컴파일러가 통과했고, 실제 DEX/바이너리/ZIP 민감 값은 계속 거부합니다. 새 DEX 변이 12개와 기존 개인정보·비밀 검사 변이 각각 12개를 모두 검출했습니다. 탐지 규칙과 허용 목록은 바꾸지 않았습니다.

### 168. 설치 마법사의 "게이트웨이 준비를 기다리는 중"에서 "health 응답 없음"만 계속 나옴

- **증상:** 다른 맥에 설치하는 중에 마법사가 "게이트웨이 준비를 기다리는 중"에서 멈추고, "아직 준비 중 (N초 경과): health 응답 없음"만 계속 나옵니다(2026-10-21 사용자 신고).
- **코드 동작(확인됨):** `src/cli/launchd.ts`의 `finishReady`가 `waitReady`를 부릅니다. `waitReady`는 1초마다 `http://127.0.0.1:<웹 포트>/api/health`(기본 8700)를 부르고, 응답의 `omo`가 `ready`이면 끝납니다. 상한은 `HEALTH_WAIT_MS` 600초(10분)입니다. 10분이 지나면 "게이트웨이가 600초 안에 준비되지 않았습니다. 로그: <홈>/logs"를 내고 종료 코드 1로 끝납니다. "health 응답 없음"은 HTTP 응답 자체를 받지 못했을 때(연결 거부, 요청 시간 초과)만 나옵니다. 게이트웨이가 떠서 엔진만 준비되지 않았다면 "HTTP 200, omo=…"가 나옵니다. 그래서 이 증상은 그 맥에서 게이트웨이 프로세스가 웹 포트로 응답하지 않는다는 뜻입니다.
- **원인(추정, 미확인):** (1) launchd 게이트웨이 프로세스가 시작 직후 죽고 다시 뜨기를 반복합니다(예: bun 실행 파일·패키지 경로 문제, 설정 오류, OMO 준비 실패로 인한 종료). (2) 다른 프로그램이 웹 포트를 이미 써서 게이트웨이가 열지 못합니다. (3) launchd 등록(bootstrap) 자체가 되지 않았습니다. 그 맥의 로그를 받아야 어느 것인지 정할 수 있습니다.
- **사용자 가설 "엔진(OMO)이 없으면 이 상태가 된다" 검사(확인됨, 가설 기각):** (a) `zigmini setup`은 launchd 시작 전에 `engineStep`(`src/cli/setup.ts:161-178`, 호출 `:270-271`)에서 `installEngine`(`src/engine/install.ts:274-300`)으로 엔진을 직접 내려받아 설치하고 기본 동작을 확인한 뒤 `omo/current`를 겁니다. 설치가 실패하면 "엔진 설치 실패: …"를 내고 준비 대기 전에 종료합니다. 사용자 맥에 OMO가 미리 깔려 있을 필요는 없습니다. (b) 격리 홈(임시 `ZIGMINI_HOME`, 포트 18768~18772, `omo/current` 없음, launchd 미등록)에서 게이트웨이와 브리지를 직접 띄웠습니다. 브리지는 "gateway OMO is not pinned: <홈>/omo/current/node_modules/.bin/omo does not exist"를 내고 종료 코드 1로 끝났습니다(`src/engine/omo-ai.ts:37-41`). launchd에서는 이 종료가 다시 띄우기 반복이 됩니다. 게이트웨이는 계속 살아 있었고 `/api/health`가 HTTP 200, `"omo":"disconnected"`로 응답했습니다. 그래서 엔진이 없을 때 마법사는 "HTTP 200, omo=disconnected"를 보여 주어야 하고 "health 응답 없음"은 나오지 않습니다. 신고된 증상의 원인은 엔진 없음이 아니라 게이트웨이 프로세스 쪽(아래 (1)~(3))으로 좁혀집니다.
- **개선 필요(확인됨):** 엔진이 없거나 깨졌을 때 브리지 오류 문구가 패키지 사용자가 쓸 수 없는 `./check-omo.sh <version> --accept`를 안내합니다. 마법사는 준비 대기 중 `omo=disconnected`가 이어지면 브리지 로그 마지막 줄을 보여 주고 "엔진이 없습니다. `zigmini setup --engine-only`로 설치하세요"처럼 엔진 없음을 알려야 합니다.
- **개선 필요(추정):** 10분 동안 "응답 없음"만 보여 주고 원인 힌트가 없습니다. 기다리는 중에 launchd 상태(프로세스 살아 있음, 마지막 종료 코드)와 로그 마지막 줄을 보여 주면 사용자가 바로 원인을 알 수 있습니다.
- **그 맥에서 확인할 명령:** `zigmini status`, `zigmini doctor`, `tail -n 100 ~/.zigmini/logs/gateway.log`, `launchctl print gui/$(id -u)/com.zigmini.gateway | grep -E 'state|last exit|pid'`, `lsof -nP -iTCP:8700 -sTCP:LISTEN`, `curl -sS http://127.0.0.1:8700/api/health`.
- **영향 범위:** 새 설치(`zigmini setup`)와 다시 시작(`zigmini start`·`restart`)의 준비 대기. 이미 동작 중인 운영 게이트웨이는 영향이 없습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수(엔진 없음 가설은 기각, 그 맥의 로그 필요).
- **근거:** `src/cli/launchd.ts:26`(HEALTH_WAIT_MS), `:315-317`(healthUrl), `:319-334`(waitReady, 문구 329행), `:336-344`(finishReady), `:565-574`(health 요청, 실패 시 null). 작업 6f632d5b. 엔진 없음 재현은 작업 0d1ae41e(2026-10-21, 격리 홈, 정리 완료). 그 맥에는 접속하지 않았습니다. 그 맥에서 엔진만 다시 설치하는 명령: `zigmini setup --engine-only --accept-license`.
- **진행(작업 52bc2c74, 2026-10-21):** 준비 대기 중 health 응답이 없으면 launchd 상태(pid, 마지막 종료 코드)와 게이트웨이 로그 마지막 줄을 보이고, `omo=disconnected`가 이어지면 브리지 로그 마지막 줄과 `zigmini setup --engine-only --accept-license`를 안내합니다(`src/cli/launchd.ts`). 원인은 그 맥의 로그가 없어 아직 확인하지 못했습니다. 상태는 미착수(원인)로 둡니다.

### 171. 설치 마법사에서 외부 접속을 고르지 않으면 앱 내려받기·폰 등록 QR이 "Wi-Fi를 확인하세요"로 실패하고 마법사가 끝남

- **증상:** 마법사에서 외부 접속을 고르지 않으면(빈 답) 마지막에 "앱 내려받기 QR을 만들지 못했습니다: 접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인하세요."가 나오고 마법사가 끝납니다(2026-10-21 사용자 신고).
- **원인(확인됨, 코드):** (1) 외부 접속 빈 답이면 `accessStep`이 null을 돌려주고 `access.json`을 쓰지 않습니다(`src/cli/setup.ts:212-216`). (2) 이때 `config.env`에 `ZGW_LAN_PORT`를 넣지 않습니다(`src/cli/setup.ts:296`, `appPortEnv` `src/cli/access.ts:118-120`). 게이트웨이의 앱 포트는 기본 0(꺼짐)입니다(`src/config.ts:54`). (3) `accessUrl`은 `access.json`이 없고 앱 포트가 0 이하이면 null을 돌려줍니다(`src/enroll.ts:75-95`). (4) 그래서 `POST /api/app/download-link`가 503 `access_url_unknown`을 돌려주고(`src/app-download.ts` 121행 근처), CLI가 이를 "접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인하세요."로 바꿉니다(`src/cli/pair.ts:13`, `:96`, `:110`). 폰 등록 QR도 같은 이유로 실패합니다(`src/enroll.ts:109`). Wi-Fi 안내는 이 경우 원인과 맞지 않습니다. 원인은 Wi-Fi가 아니라 "외부 접속 없음 = 폰이 맥에 붙을 주소가 없음"입니다.
- **마법사가 끝나는 것(확인됨):** `enrollStep`은 QR 실패를 안내만 하고 설치는 성공(종료 코드 0)으로 끝냅니다(`src/cli/setup.ts:319-334`). 서비스는 이미 떠 있으므로 끝나는 것 자체는 의도된 동작입니다. 문제는 안내가 틀린 것과, 폰을 쓸 수 없는 선택인데 QR을 시도하는 것입니다.
- **개선 방향(제안):** 외부 접속을 고르지 않았으면 QR 단계를 건너뜁니다. 대신 "폰 앱을 쓰려면 외부 접속을 먼저 고르세요: `zigmini setup --access <tailscale|lan|domain>`, 그 뒤 `zigmini pair --apk`, `zigmini pair`"를 보여 줍니다. `zigmini pair`도 `access_url_unknown`일 때 Wi-Fi 대신 같은 `--access` 안내를 보여 줍니다. Wi-Fi 안내는 `lan`을 골랐는데 사설 IP를 찾지 못한 경우에만 맞습니다. 설치 뒤 외부 접속 다시 고르기는 개선 170과 연결됩니다.
- **영향 범위:** 외부 접속을 고르지 않은 새 설치와 그 뒤의 `zigmini pair`. 웹(맥 안)은 영향이 없습니다.
- **그 맥에서 지금 할 일:** `zigmini setup --access lan`(같은 Wi-Fi의 폰) 또는 `--access tailscale`로 외부 접속을 정한 뒤 `zigmini pair --apk`, `zigmini pair`.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 위 파일:행. 작업 0d1ae41e(코드 확인만, 실행 재현 없음).
- **마법사 흐름(2026-10-21 사용자 결정):** QR 건너뛰기는 개선 169의 새 마법사 흐름 5단계에 들어갑니다.
- **수정(작업 52bc2c74, 2026-10-21):** 브랜치 `feat/setup-wizard-52bc2c74`. **상태:** 수정 완료·배포 대기(다음 beta).

### 172. OMO 모델 계정에 로그인하지 않으면 설치 뒤 게이트웨이가 안내 없이 멈춘 것처럼 보임

- **증상:** OMO 모델 계정에 로그인하지 않고 설치하면 게이트웨이가 그냥 멈춰 있는 것처럼 보입니다. 사용자는 무엇을 해야 하는지 안내를 받지 못합니다(2026-10-21 사용자 신고).
- **코드 동작(확인됨):** (1) 마법사는 엔진 설치 뒤 `providerCount`로 `<에이전트 폴더>/auth.json`의 제공자 수만 셉니다(`src/cli/setup.ts:287`, `src/model-accounts.ts:13-21`). (2) 0개이면 `loginHint` 한 줄("모델 계정에 로그인하세요: 터미널에서 `env OMO_CODING_AGENT_DIR=… <bun> <홈>/omo/current/node_modules/.bin/omo`를 실행한 뒤 `/login`")만 찍고 바로 다음 단계로 갑니다(`src/cli/setup.ts:145-149`, `:288`). 로그인을 기다리거나 다시 확인하지 않습니다. (3) 이 줄은 Notion·외부 접속 질문, 서비스 시작, 준비 대기 출력 사이에 묻힙니다. (4) 엔진 준비(`omo=ready`)는 로그인과 관계없습니다. 게이트웨이는 브리지와 프로토콜 정보 교환만 끝나면 ready가 됩니다(`src/omo/client.ts:137-160`). 그래서 마법사는 "설치를 마쳤습니다"로 끝납니다. (5) 웹 화면은 제공자가 0개일 때 머리줄에 "모델 계정에 로그인하세요"만 보입니다(`web/app.js:334`, `web/index.html:59`). 이 문구에는 로그인 방법이 없습니다.
- **원인(확인됨, 코드):** 마법사가 로그인 상태를 확인만 하고 로그인을 마칠 때까지 멈춰 안내하지 않습니다. 안내 명령도 사용자가 그대로 치기 어려운 긴 `env … bun …/omo` 명령입니다. `omo`는 엔진 폴더 안에만 설치되고 PATH에 없습니다(`src/engine/install.ts:148-157`).
- **원인(추정, 실행 재현 없음):** 로그인 없이 채팅을 보내면 모델이 없어서 main 턴이 답 없이 멈추거나 오류가 화면에 드러나지 않습니다. "멈춰만 있다"는 증상은 이 부분일 가능성이 큽니다. 실제 화면은 확인하지 않았습니다.
- **버그 168과의 관계(판단):** 같은 증상이 아닙니다. 168은 준비 대기 중 "health 응답 없음"(HTTP 응답 자체가 없음)입니다. 로그인이 없어도 health는 응답하고 `omo=ready`가 되므로(위 (4)), 로그인 없음은 168의 원인이 아닙니다. 다만 같은 맥에서 두 문제가 함께 일어났을 수는 있습니다.
- **개선 방향:** 개선 169의 새 마법사 흐름 3단계(OMO 실행·로그인 안내, 로그인 확인 뒤 다음 단계)로 고칩니다. 웹 머리줄 문구에도 로그인 방법을 넣습니다.
- **영향 범위:** 모델 계정이 없는 새 설치(공유 에이전트 폴더에 로그인 기록이 없거나 전용 에이전트 폴더를 쓰는 경우). 이미 로그인된 운영 게이트웨이는 영향이 없습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 위 파일:행. 작업 0b54dd13(코드 확인만, 실행 재현 없음).
- **수정(작업 52bc2c74, 2026-10-21):** 브랜치 `feat/setup-wizard-52bc2c74`. **상태:** 수정 완료·배포 대기(다음 beta).

### 184. Android 글꼴 1.5배에서 기존 헤더의 음성 답변 버튼이 화면 밖으로 나감

- **관찰 조건:** 개선 183의 작업 소유 API 36 arm64 에뮬레이터, 1080×1920 화면에서 시스템 `font_scale=1.5`를 설정했습니다.
- **최초 제보(미확정):** 기본 글꼴에서는 헤더 오른쪽의 음성 답변 버튼이 보이지만, 1.5배 글꼴 화면에서는 그 버튼이 화면 밖으로 나간다는 보고였습니다.
- **원래 음성 증상 재확인(작업 4848f076):** 기준 dev `55fd077`의 원본 헤더 APK를 API 36 arm64, 1080x1920, density 420 에뮬레이터에서 확인했습니다. 기본·1.5배 글꼴 모두 음성 버튼의 픽셀과 접근성 경계가 화면 안에 있습니다. 기존 TPS 확대글꼴 사진의 헤더에도 음성 아이콘이 보입니다. 원래 보고의 잘림은 재현되지 않았으며 원인은 미확정입니다.
- **구분:** 확인된 모델 선택 폭 부족은 새 버그 199입니다. 음성 버튼 잘림의 재현이나 같은 원인의 증거로 합치지 않습니다.
- **영향 범위:** 원래 음성 제보의 영향은 미확정입니다. 현재 원본 APK의 음성 버튼은 기본·확대글꼴에서 표시됩니다.
- **담당:** 작업 `4848f076` 확인. **예정 버전:** 미정. **상태:** 미확정(원본 APK에서 미재현). 수정 완료로 보고하지 않습니다.
- **추가 근거:** `.omo/evidence/ui-184-185/android-184/reproduction.md`, `original-font-1.0.png`, `original-font-1.5.png`, `original-test.xml`. 원본 테스트 실패 2건은 모델 선택에 관한 것입니다.
- **근거:** `.omo/evidence/turn-stats-183/android-default.png`, `android-large.png`, `android-large-bottom.png`의 실제 화면. 사진은 작업 소유 로컬 증거로 보존합니다. 번호 184는 main이 다른 예약과의 충돌이 없음을 확인했습니다.


### 202. UIAutomator 화면 XML의 비밀번호 필드 여부를 실제 암호로 오인함

- **증상(확인됨):** UI 작업의 원본 화면 XML 6개를 Git 검사 대상에 넣자 현재 파일 보안검사가 `credential-assignment` 267건으로 실패했습니다. 이 속성은 해당 노드가 비밀번호 입력칸인지 나타내는 불리언이며 실제 암호가 아닙니다.
- **원인(확인됨):** `scripts/secret-scan.rules.json:25`의 일반 대입 규칙은 XML 속성의 타입·용도를 구분하지 않습니다.
- **영향 범위:** UIAutomator 원본 화면 트리를 그대로 제출할 때의 보안검사. 실제 자격증명 탐지 기준은 변경하지 않습니다.
- **이번 작업 처리:** 원본 XML 18개를 로컬에 그대로 보존합니다. 제출용 `native-public.json`에는 전체 671개 노드의 좌표·텍스트·접근성 이름·동작 상태와 각 원본 해시를 담습니다. 관련 없는 플랫폼 메타데이터와 위 불리언 속성은 제출본에 넣지 않습니다. 검사 코드·허용 목록·표본·refs 범위는 바꾸지 않습니다.
- **담당 작업:** 미배정. 작업 `4848f076`은 발견과 증거 정리만 합니다. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `.omo/evidence/ui-184-185/security-evidence.md`, `android-184/native-public.json`, 최초 전체 검사 결과(2,434 통과·보안검사 1 실패). 200·201은 엔진 작업에 배정돼 있어 이 항목은 다음 미사용 번호 202로 기록했습니다.

### 177. Sonnet 요약 거절 뒤 비상 축약 수용, 시험 핵심 정보 유실

- **증상(확인됨):** 기존 격리 합성 시험에서 Sonnet 요약이 거절된 뒤 비상 축약본이 `accepted:true`로 적용됐고 오래된 시험 식별자가 활성 문맥에서 빠졌습니다. 원본 기록 보존과 다음 모델 입력의 정보 보존은 별개입니다. 운영 대화 전체에서 재현된다는 뜻은 아닙니다.
- **원인(확인됨):** 구독 전송이 구조화된 거절을 문자열로 바꾸고, 비상 축약 분류기가 거절 여부보다 재시도 금지 접두사를 먼저 인정했습니다. 분할 턴 요약도 원래 지속 조건을 충분히 보호하지 못했습니다. 최초 제공자 거절의 이유는 미확정입니다.
- **영향 범위:** 실패 뒤 활성 문맥을 축약하는 엔진 경로와 압축 진행·실패를 표시하는 게이트웨이 안내입니다. 직접 지정한 타사 요약 모델의 전송 범위도 설명해야 합니다.
- **담당 작업:** `gateway-provider-compaction`의 엔진 작업 1–4와 게이트웨이 작업 5–8. 기존 확인 작업 `7658f604`의 버그 177만 이어받았습니다. **예정 버전:** 미정. **상태:** 수정 완료·배포 대기(후보·연속성·웹·Android·실제 GPT/Claude의 명시된 범위, 최신 dev 포함 로컬 검사와 독립 후속 검토 통과). dev 통합·원격 SHA는 최종 인계에 별도로 기록합니다. 운영 배포는 하지 않았습니다.
- **게이트웨이 수정:** 요청 ID별 시작·종료 안내 중복을 막고 구조화된 실패만 안전한 복구 안내로 바꿉니다. 실제 취소와 요약 실패로 인한 확장 취소를 구분합니다. 이전 엔진의 원시 오류는 일반 실패로 표시하며 백그라운드 준비는 채팅에 표시하지 않습니다.
- **재시작 회귀 수정:** 독립 검사에서 작업 감시자가 재접속 뒤 압축 실패 원인을 잊는 누락을 확인했습니다. 기존 작업 관찰 기록에 안전한 실패 종류와 해제 상태를 남기도록 고쳤습니다. 실제 저장소 재열기 회귀 검사와 후보 게이트웨이의 정상·실패·대기 입력·재시작 검사가 통과했습니다.
- **엔진 수용 회귀:** 최종 크기 계산이 동시 대기 입력을 빠뜨리던 결함을 고쳤습니다. 저장 직전 최신 대기 입력 합집합과 실제 활성 모델을 함께 검사합니다. 후보의 운영 크기 경계 검사와 실제 연속성 검사가 통과했습니다. 합성 경계 검사를 실제 대화 전체의 의미 보존으로 해석하지 않습니다.
- **앱 모드 교정:** 명령 21의 사용자 허가로 실제 메인·작업 세션의 `open_session`에 기존 `promptSurface: "app"`을 지정했습니다. 동일 앱 입력에서 실제 GPT·Claude의 첫 답변이 고정된 네 필드 JSON과 일치했습니다. 원래 질문·엄격한 전체 답변 판정·후보 `.6` 바이트·모델 preset은 유지했습니다. 이전 terminal 통과·실패와 질문 변경 위반 기록도 보존했습니다.
- **최종 검토 차단 B1(2026-10-22):** 유휴 압축 적용도 사용자에게 완료될 때까지 기다리라는 안내를 저장·전송합니다. **원인(확인됨):** `armIdleApply()`는 유휴 상태를 확인하지만 `applyGeneratedCompaction()`은 적용 출처를 항상 `reason: "extension"`으로 전달합니다. 시작 이벤트에는 `blocking: false`도 없어 게이트웨이가 blocking 안내로 분류합니다. 실제 생산자 대신 `idle`/`speculative` 또는 `blocking: false`를 직접 주입한 기존 안내 검사가 이 경로를 놓쳤습니다.
- **B1 최초 검토 당시:** 유휴 적용의 시작·종료 안내가 대상이었습니다. 최초 독립 검토는 별도 문맥 손실이나 임의 제공자 전환을 지적하지 않았지만 B1 때문에 `REJECT`했습니다. 당시 dev 통합하지 않았습니다. 담당 작업 `784504a7`과 배정된 `.6` 후보, 최초 실패 증거를 보존합니다.
- **B1 교정(명령 33):** 유휴 적용 출처를 `applyGeneratedCompaction()`과 시작·종료 이벤트까지 전달해 게이트웨이가 비차단으로 분류하게 했습니다. 직접 실행한 요약과 실제 blocking 요약의 안내, 요청별 중복 방지, 실패 복구, 모델 선택 정책은 유지합니다. 별도 불변 후보는 `5.1.35-zgw.7`입니다. `.6` 후보, 최초 `REJECT` 검토와 이전 증거는 보존합니다. 기존 `.6` 실제 제공자 증거는 `evidence-reuse.md`의 변경되지 않은 의미·출처 경로에만 재사용하며 `.7` 실행으로 표시하지 않습니다.
- **B1 근거:** `.omo/evidence/gateway-provider-compaction/final-review-01.md`; 실제 `.6` 후보의 `core/extensions/builtin/compaction/index.js:108-138`, `speculative.js:303-325`, `core/agent-session.js:6177-6212`; `src/omo/client.ts:23-24`, `src/hub.ts:1835-1846`.
- **독립 후속 검토:** `c176fed7`에서 B1과 F1–F4 모두 `APPROVE`, 차단 사항 0건입니다. 기존 검토자의 정상 재개 실패를 보존하고 허가된 읽기 전용 대체 검토자 한 명이 판정했습니다. 고정 제출 파일·이력 검사도 통과했습니다. 새 보고서는 `.omo/evidence/gateway-provider-compaction/b1-command33/final-review-02.md`이며, 원래 `REJECT`와 `final-F*.md`는 그대로 남깁니다.
- **복구 조정 검증(2026-10-22):** 최신 dev 포함 트리의 전체 검사가 종료 코드 0으로 끝났습니다. 단위 2,280개 실행에서 실패 0건, 계약 128개 통과입니다. 새 전체 변이 첫 실행의 생존 3개는 기존 감시 단언만 보완했습니다. 동일 실패 시드의 28개 변이가 모두 제거됐고, 새 시드 `2196999886`의 전체 99묶음은 생존·묶음 시간 초과·누락 0으로 통과했습니다. 기록된 1,358개 변이 중 5개는 기존 판정 규칙에 따라 개별 시간 초과로 제거됐습니다. 제품·후보는 바꾸지 않았습니다. 최초 실패와 교정 후 증거는 모두 `b1-command33/`에 남깁니다. 기본 경로에 따로 저장된 영수증 1개를 포함한 총 영수증은 103개이며, 같은 독립 검토자가 이 집계 보완 후에도 승인을 유지했습니다.
- **B1 후보·native 확인(명령 33):** 별도 `.7` 후보의 기존 빌더·격리 설치 smoke와 61개 전체 파일 해시 결합을 통과했습니다. 실제 `.7` CLI→브리지→게이트웨이 검사 11개와 타입 검사가 통과했습니다. 유휴 성공·문맥 예산 거절의 대기 안내 저장·전송은 0개이고 수동·차단 안내와 중복 방지를 유지합니다. 초기 실행 경로 오류와 fixture 진입 조건 실패는 보존했으며 제품·후보를 바꿔 통과시킨 것이 아닙니다. 근거는 `.omo/evidence/gateway-provider-compaction/b1-command33/candidate-verification.md`와 `runtime-parent-handoff.json`입니다.
- **근거:** 원래 기록 `~/Developer/zigmini-gateway-wt/sonnet-compaction-7658f604/docs/patch-notes-next.md`의 버그 177과 `.omo/evidence/sonnet-compaction-7658f604/followup-REPORT.md`. 이번 수정은 `src/hub.ts`, `src/work.ts`, `src/work-watch.ts`, `src/omo/client.ts`, `test/unit/compaction-notices.guards.ts`와 `.omo/evidence/gateway-provider-compaction/`의 `attempt-07-parent/`, `attempt-07-ui/`, `attempt-09-bug182/`, `live-resume/04-anthropic-app/`, `live-resume/06-chatgpt-app/`, `app-surface-command21/`에 연결합니다.

## 개선 예정

버그가 아닌 개선 항목입니다. 번호는 위 목록에 이어서 붙입니다.

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 14 | 작업 감시자 개선: 대기 원인·하위 작업 수 복구·상태 표시 보강 (Herdr·DAG 조사 반영) | 미착수(사용자가 구현 보류) | 미정 | 미배정 |
| 26 | OMO 검증 전용 예약 활성화 | 코드 beta.9 출하, npm 구조 이전은 0.7.0-beta.15 출하, 예약 disabled/미등록 유지 | 활성화 미정(별도 허가) | 활성화 미배정 |
| 36 | [Android 지그 파티클의 흰 점 소폭 축소와 선명도 개선](#36-android-지그-파티클의-흰-점-소폭-축소와-선명도-개선) | 0.8.0-beta.2 출하(가장 밝은 흰 점 15% 줄임), 형님 화면 확인 대기 | 감소량 조정은 미정 | 작업 48d0a187 |
| 39 | [작업 완료 보고의 기계 확인 신호와 게이트웨이 재확인](#39-작업-완료-보고의-기계-확인-신호와-게이트웨이-재확인) | 미착수 | 미정 | 미배정 |
| 41 | [웹·앱 채팅 안 지도 표시 (카카오맵·구글 지도, 1단계 마커)](#41-웹앱-채팅-안-지도-표시-카카오맵구글-지도-1단계-마커) | 미착수 | 미정 | 미배정 |
| 44 | [새 테스트의 20% 이상을 뮤테이션 감시 테스트로 지정하고 실행마다 무작위 코드 변이로 검증](#44-새-테스트의-20-이상을-뮤테이션-감시-테스트로-지정하고-실행마다-무작위-코드-변이로-검증) | 일부 적용(43번 테스트) | 미정 | 미배정 |
| 66 | [게이트웨이 리소스 정리(GC)](#66-게이트웨이-리소스-정리gc) | 일부 0.7.0-beta.15 출하(보고와 확인 뒤 정리), 작업 카드·worktree·Docker·테스트 잔여 프로세스는 미착수(사용자 결정 필요) | 미정 | 나머지 미배정 |
| 77 | [게이트웨이 무중단 버전 업그레이드 (실행 세대 2개와 세션 이관)](#77-게이트웨이-무중단-버전-업그레이드-실행-세대-2개와-세션-이관) | 무중단 업데이트(실행 세대 2개, 네이티브 drain 이관)는 0.8.0-beta.1 출하. 필수 질문 바로 이관의 OMO 패치는 미완 | 0.8.0 | 작업 1b6ff6e0 |
| 112 | [GitHub Actions 결제가 막혔을 때 이 맥을 self-hosted runner로 CI 돌리기](#112-github-actions-결제가-막혔을-때-이-맥을-self-hosted-runner로-ci-돌리기) | 미착수 | 미정 | 미배정 |
| 129 | [게이트웨이 1개당 등록 기기 최대 3대 제한](#129-게이트웨이-1개당-등록-기기-최대-3대-제한) | 미착수 | 미정 | 미배정 |
| 144 | [main 세션 교체 기준 재정의 (시간 48시간, 강제 10MB 또는 압축 10회)](#144-main-세션-교체-기준-재정의-시간-48시간-강제-10mb-또는-압축-10회) | 미착수 | 미정 | 미배정 |
| 145 | [작업 상태 화면 카드 hover 상세의 말줄임(…) 없애기: 최대 4줄 높이와 세로 스크롤](#145-작업-상태-화면-카드-hover-상세의-말줄임-없애기-최대-4줄-높이와-세로-스크롤) | 미착수 | 미정 | 미배정 |
| 165 | 사용자 메시지 보안검사(엔진 전달 전 검사, 걸리면 보류하고 결과 카드로 보내기·보내지 않기, 설정 켜기·끄기) | 수정 완료·배포 대기. 앱은 다시 연결하면 보류 카드가 사라짐(웹은 다시 불러옴) | 다음 beta | 작업 779e5b0e |
| 169 | 설치 마법사 흐름 정리: 언어 선택, OMO 전역 설치, OMO 로그인 안내와 확인 | 수정 완료·배포 대기 | 다음 beta | 작업 52bc2c74 |
| 174 | 설치 마법사 끝에서 터미널 QR 대신 웹 설정 QR 안내 | 수정 완료·배포 대기 | 다음 beta | 작업 52bc2c74 |
| 170 | 설치 뒤 외부 접속(도메인·Tailscale·LAN) 다시 고르기를 쉽게 찾게 하기 | 미착수 | 미정 | 미배정 |
| 173 | 앱 작업 상태 화면(설정창)에서 게이트웨이 목록을 눌러 채팅 수동 전환 | 수정 완료·배포 대기 | 다음 beta | 작업 abcf5ade |
| 183 | 완료 응답의 엔진 실측 TPS·모델 처리 시간·캐시 적중률 표시 | 수정 완료·배포 대기 | 다음 beta | 작업 4e82ccb4 |
| 249 | [작업 상태창에서 쉬는 중·포그라운드·백그라운드 구분 (백그라운드는 머리 위 번개 파티클만 깜빡임)](#249-작업-상태창에서-쉬는-중포그라운드백그라운드-구분-백그라운드는-머리-위-번개-파티클만-깜빡임) | 미착수 | 미정 | 미배정 |
| 257 | [터미널 CLI 출력의 영어·한국어 선택(개선 253에서 뺀 범위)](#257-터미널-cli-출력의-영어한국어-선택개선-253에서-뺀-범위) | 미착수(기록만) | 1.0.0-beta.1 배포 뒤 다음 버전 | 미배정 |


### 249. 작업 상태창에서 쉬는 중·포그라운드·백그라운드 구분 (백그라운드는 머리 위 번개 파티클만 깜빡임)

- **요청(2026-11-01 사용자 지시):** 에이전트가 백그라운드 작업을 할 때는 작업 상태 파티클을 켜지 않습니다. 머리 위 번개 표시 파티클만 백그라운드 작업이 진행되는 동안 깜빡입니다. 사용자는 상태창만 보고 에이전트가 쉬는 중인지, 포그라운드 작업 중인지, 백그라운드 작업 중인지 구분합니다.
- **세 상태 정의:**
  - 쉬는 중: 차례가 끝났고 살아 있는 백그라운드 실행이 없습니다. 지금의 쉬는 모양을 그대로 씁니다.
  - 포그라운드: 차례 진행 중입니다. 기존 작업 상태 파티클을 그대로 씁니다.
  - 백그라운드: 차례는 끝났지만 분리 실행 eval 셀, 백그라운드 bash, monitor 같은 실행이 살아 있습니다. 작업 상태 파티클은 켜지 않고, 머리 위 번개 파티클만 깜빡입니다.
- **대상 화면:** 웹 작업 상태창과 Android 작업 상태창. main과 작업 세션 중 어디까지 적용할지는 미정입니다.
- **현재 동작(확인됨):** 작업 상태창의 활동 상태는 main 차례 진행 여부(`rt.running`)와 실행 중 작업 수만 봅니다(`src/hub.ts:573-585`). `rt.running`은 엔진 `agent_start`에서 켜지고(`src/hub.ts:2116-2118`) `agent_settled`에서 꺼집니다(`src/hub.ts:2245-2246`). 백그라운드 실행은 표시하지 않습니다. 이 항목은 결함 수정이 아니라 새 기능입니다.
- **필요한 데이터 경로:** (추정) 엔진 RPC의 `session_lifecycle`과 eval 셀 기능(OMO 5.1.48 `connection-handler.js:873`)으로 게이트웨이가 백그라운드 상태를 받을 수 있습니다. `waitingOn.background`에 eval 셀·bash·monitor가 모두 들어오는지는 확인하지 못했습니다.
- **담당 / 예정 버전 / 상태:** 미배정 / 미정 / 미착수.
- **근거:** 사용자 지시(작업 eb9be24a), `src/hub.ts:573-585`, `src/hub.ts:2116-2118`, `src/hub.ts:2245-2246`.

### 183. 완료 응답의 엔진 실측 TPS·모델 처리 시간·캐시 적중률 표시

- **요청:** 엔진이 측정한 완료 턴 통계를 웹과 Android 답변 옆에 작게 표시합니다.
- **변경 전 상태(확인됨):** 엔진 TPS 확장은 TUI 알림만 제공했고 게이트웨이의 구조화 전달과 채팅 표시는 없었습니다.
- **범위:** 엔진 완료 이벤트, 브리지 전달, 게이트웨이 식별자·저장·중복 방지, 웹·Android 메타데이터 표시. 본문·복사·알림에 통계를 넣지 않습니다.
- **측정:** 도구 실행 시간을 제외한 모델 처리 시간과 기존 생성 구간 계산을 보존합니다. 없는 측정값과 너무 짧은 생성 구간의 TPS는 생략합니다.
- **구현 중 화면 확인:** 320px 웹 화면에서 통계 줄이 기존 이동 버튼과 겹쳤습니다. 오른쪽에 버튼 공간을 확보하고 실제 화면 검사에 겹침 판정을 추가합니다.
- **구현 중 식별자 확인:** 같은 밀리초의 도구 응답 뒤에 본문 없는 최종 응답이 오면 앞 답변에 통계가 붙는 재현 검사가 실패했습니다. 엔진과 게이트웨이에서 턴 안의 어시스턴트 응답 순번까지 함께 비교하도록 고칩니다.
- **통합 검증 결함(확인됨):** 전체 변이 검사에서 패키지 시험의 TPS 자료 복사 누락, 변이 실행기 시험의 DEX 파서 복사 누락, 보안 감시 시험의 DEX 등록값 검사 누락이 드러났습니다. 필요한 복사 대상과 감시 사례를 추가했고 같은 시드의 재검사는 통과했습니다. TPS 영수증이 공통 규칙 영수증을 덮어쓰지 않도록 파일명도 분리했습니다. 제품 코드·엔진 후보·보안 판정 규칙은 바꾸지 않았습니다. 새 시드의 전체 검사는 별도 완료 조건입니다.
- **검증 근거:** `.omo/evidence/turn-stats-183/final-mutation-first-failure.md`에 최초 실패와 재검사를 보존합니다. `final-mutation.md`의 새 시드 전체 변이 103묶음은 통과했습니다. 추가 1회 허가 뒤 실제 구독 호출은 출력 419토큰으로 통과했고, 모델 처리 시간 488.209ms와 캐시 0%가 저장 이벤트와 일치했습니다. 500ms 미만 구간의 TPS는 규칙대로 생략했습니다. 전체 증거와 범위는 `final-gate-matrix.md`에서 구분합니다.
- **독립 검토:** 최종 구현 `0813823a`에 `APPROVE`, 차단 사항 0건입니다. `.omo/evidence/turn-stats-183/final-review.md`에 검토 원문과 증거 범위를 보존합니다. dev 반영과 운영 배포는 별개입니다.
- **담당:** 작업 4e82ccb4. **예정:** 다음 beta(compaction 작업과 공통 규칙 181을 함께 포함). **상태:** 수정 완료·배포 대기.
- **근거:** `.omo/evidence/turn-stats-183/plan.md`; 엔진 `core/extensions/builtin/tps.js`, 게이트웨이 `src/hub.ts`.

### 14. 작업 감시자 개선: 대기 원인·하위 작업 수 복구·상태 표시 보강 (Herdr·DAG 조사 반영)

- **배경:** 8번 항목의 감시자 한계 1·2를 푸는 방안입니다. 조사는 omo-herdr-dag 확장을 그대로 설치해도 두 한계가 풀리지 않는다고 결론 내렸습니다. 이 확장은 Herdr 환경 변수가 있는 세션에서만 켜지고, 게이트웨이의 RPC 작업 세션에는 그 환경 변수가 없습니다. 권장안은 범위를 좁힌 '아이디어 차용'(가)입니다. 감시자는 OMO가 이미 RPC로 보내는 데이터를 읽습니다(report.md 1절).
- **개선 내용:**
  1. **재연결 직후 하위 작업 수 복구**
     - 지금 감시자는 재연결 때 하위 작업 관측값을 비웁니다. 판정 함수는 모르는 수를 계산상 0으로 다룹니다(state-checkpoints.md 7절).
     - 수를 모르는 동안에는 '하위 작업 수 미확인'으로 두고, 0으로 판정하지 않습니다.
     - 호스트 브리지가 `.omo/senpi-task/tasks/*.json`을 부모 세션 ID로 걸러 pending·running 기록 수를 게이트웨이에 줍니다. 게이트웨이 컨테이너는 이 파일을 읽지 못합니다. 이 수는 실시간 수가 아니라 '저장 기록 기준 수'이므로 기록 시각과 함께 표시합니다.
     - DAG에 연결된 작업은 OMO의 `omo.dag.list`·`omo.dag.snapshot` 요청으로 복구합니다. 목록은 기본 100개, 최대 256개이고, 스냅샷 요청에는 run ID가 필요합니다.
     - senpi-task의 `activeCount`(대기 원인 수)로 하위 작업 수를 대신하지 않습니다. 이 값은 백그라운드 작업과 팀원만 세고, 감시자는 pending·running인 모든 작업을 셉니다.
     - 근거: report.md 1절 권장안 2~4, 3절 매핑표, 4절 한계 1.
  2. **대기 원인 읽기**
     - 이미 RPC로 오는 채널을 감시자가 읽게 합니다: 터미널 감시(`terminal_monitor_state`, 일시정지된 감시도 수에 들어감), 분리 실행 eval(`wake_source_state`), DAG(`omo.dag.updated`).
     - DAG는 끝나지 않은 run으로 대기를 판단할 수 있습니다. 단, 멈춘(paused) run은 스스로 깨어나지 않을 수 있습니다.
     - 백그라운드 작업·팀원·백그라운드 bash 세션의 대기 수는 OMO 내부에서만 보입니다. 브리지가 다시 보내야 합니다.
     - 하위 작업 수와 대기 원인 수는 따로 셉니다. 같은 작업을 두 채널에서 이중으로 세지 않습니다.
     - 근거: report.md 1절 권장안 1·2, 4절 한계 2의 표.
  3. **상태 표시 보강(표시만 바꿈, 고장 판정은 바꾸지 않음)**
     - 실패 원인 코드를 표시합니다. 코드는 task_error, task_interrupted, task_lost, task_cancelled, depth_denied, plan_unresolved, start_failed, residency_denied, resume_task_missing, resume_task_orphaned입니다. 작업·노드 실패, 저장된 작업 실패, 감시자의 고장을 나눠 보입니다.
     - 예약됨(scheduled)과 실행 중(running)을 구분합니다. 명령을 보낸 것만으로는 예약 신호가 아닙니다.
     - 활동 단계(첫 토큰 대기, 텍스트·생각, 도구 인자, 도구 실행, 재시도)와 정지 의심 경고를 덧붙입니다. 참고 기준은 omo-herdr-dag의 토큰 무응답 30초, 첫 토큰 대기 90초입니다. 도구 실행·재시도 단계에는 시간만으로 경고하지 않습니다.
     - 건너뛴 하위 단계(skipped)와 그 이유를 표시합니다.
     - 웹·앱 표시는 기존 카드 설명(`note`) 칸으로 요약을 보내는 방식부터 씁니다. 새 `waitingFor` 값, APK 배포, 전체 DAG 화면은 필수 조건이 아닙니다.
     - 근거: state-checkpoints.md 2절(실패 원인 코드), 6절(정지 의심·활동 단계), 7절(빌려 쓸 판정 근거), report.md 1절.
  4. **빌리지 않을 것**
     - 진행 중이 아닌 run을 모두 '완료 그룹'으로 묶는 규칙. running 노드가 없는 pending·paused·failed·cancelled run도 완료처럼 보입니다.
     - skipped를 대기(waiting)로 세는 요약 집계 규칙.
     - 연결 표시(`connected`)를 건강 상태로 쓰기. 이 표시는 소켓이나 모델 상태를 검사하지 않습니다.
     - 정지 의심을 실패로 바꾸기.
     - omo-herdr-dag의 `TaskData`를 권위 있는 하위 작업 목록으로 쓰기. 이 코드는 빈 스냅샷을 받아도 실행 중 작업을 지우지 않습니다(실행 반례 P1).
     - 근거: state-checkpoints.md 6절·7절, report.md 1절 권장안 5, 3절.
  5. **참고 사실(OMO 5.1.10 DAG 엔진)**
     - 노드 상태는 8종입니다: pending, blocked, scheduled, running, completed, failed, cancelled, skipped. paused는 노드 상태가 아니라 run 상태입니다.
     - 노드 상태의 판정 근거는 의존 노드의 결과와 하위 작업(task)의 결과뿐입니다.
     - 시간 제한으로 노드 상태를 바꾸는 규칙은 없습니다.
     - 근거: state-checkpoints.md 1절, 2절.
  6. **비용과 위험**
     - 핵심 작업량은 5~8.5일, 전체는 7~12.5일입니다. 항목별 값은 추정(ASSUMED)이고 측정값이 없습니다. 반론 검토는 활용안 사이의 작업량 순위가 근거 없다고 판정했습니다.
     - 브리지 확장(`host/omo-bridge/task-control.ts`)을 바꾸면 `restart.sh`로 브리지를 다시 시작해야 합니다. 이때 진행 중인 턴과 브리지 소유 OMO가 중단됩니다.
     - 새 `zgw.*` 계약이 생기고, OMO 업그레이드 때 이벤트 형태가 바뀔 위험이 있습니다.
     - 근거: report.md 5절.
- **확인하지 못한 것(report.md 7절):** 재연결 직후 각 채널의 초기 상태 복구를 실행하지 않았습니다. 작업 세션에서 `omo.dag.list`를 실제로 호출하지 않았고 코드만 읽었습니다. `activeCount`와 감시자의 pending·running 수가 같은지 확인하지 않았습니다.
- **사용자 결정이 필요한 것(report.md 7절):** 목표 순서, 브리지 재시작 시점, 수를 모를 때 상태 요청을 보류할지, 새 `waitingFor` 값과 APK 배포를 같은 묶음에 넣을지.
- **근거 문서:** `.omo/ulw-research/20261004-082452/report.md`(omo-herdr-dag 상태 추적 활용 조사, 1·3·4·5·7절), `.omo/ulw-research/20261004-082452/state-checkpoints.md`(OMO DAG 상태 판정 근거, 1·2·6·7절). 두 문서는 저장소에 커밋하지 않은 로컬 조사 파일입니다(main 체크아웃 `~/Developer/zigmini-gateway`).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수(사용자가 구현을 보류함).

### 26. OMO 임시 검증 전용 절차와 예약 재개 경계

- **요청:** 앞으로 04:00 버전 검증이 필요할 때도 ee398023처럼 패치와 교체 가능 여부까지만 검증합니다.
- **증상과 원인(확인됨):** 기존 `check.ts --nightly`는 테스트 통과 후 `applyVersion`에서 운영 링크와 `compat.json`을 바꾸고 native OMO를 재시작합니다. 검증 전용 요청과 기존 예약의 실행 범위가 다릅니다.
- **절차:** 상세 기준은 [임시 OMO 검증 전용 절차](../host/omo-check/patches/README.md#임시-omo-검증-전용-절차) 한 곳에 둡니다. 게이트웨이 코드·테스트 수정은 적용 전 사용자 컨펌이 필요합니다.
- **영향 범위:** 호스트 검증 엔트리와 게이트웨이의 예약 작업 생성·보고·질문 전달 계약. 버전·운영 OMO 변경은 없습니다. 예약은 비활성으로 유지합니다.
- **담당:** 작업 02e31b40(기존 문서), 작업 14bc7a50(검증 전용 예약 자동화).
- **예정 버전:** 검증 전용 코드는 0.7.0-beta.9. 예약 활성화 시점은 미정(별도 허가).
- **상태:** 기능 `a41b13a`와 native 알림 수정 `574b6c1`은 beta.9 출하 범위로 CHANGELOG에 기록했습니다. 이번 배포 허가는 서버 코드 배포만 포함하며 plist 교체·enable·bootstrap은 제외합니다. `com.zigmini.omo-check`는 disabled·미등록을 유지합니다. 검증 도구의 엔진 어댑터·실행 슬롯 이전(npm 배포 계획 Todo 13)은 0.7.0-beta.15에 출하했습니다([CHANGELOG](../CHANGELOG.md#070-beta15---2026-10-17)). 남은 일은 별도 허가 뒤 검증 전용 plist를 적용하고 예약을 활성화하는 것입니다.
- **추가 조건:** 04:00 최신 조회 결과를 마지막 검증 시도 버전과 비교합니다. 최초 기준은 기존 증거의 5.1.19입니다. 같은 버전 또는 조회 실패이면 새 검증을 시작하지 않습니다. 같은 버전의 실패·컨펌 대기는 기존 작업에서 처리합니다. 상세 알림·운영 변경 경계는 기준 문서에 둡니다.
- **근거:** work 02e31b40 사용자 확정 지시, work 788baa8c 예약 비활성 보고, beta.9 배포 work 95306d41 명령 1, `host/omo-check/check.ts`의 `main`·`applyVersion`·`installNightly`, CHANGELOG beta.9의 항목 25·26.

### 36. Android 지그 파티클의 흰 점 소폭 축소와 선명도 개선

- **증상·현재 불편(사용자 관찰):** 앱 작업 상태창의 지그 파티클에 흰 점이 너무 많아 보입니다. 사용자는 흰 점을 아주 조금만 줄이면 지그가 더 선명하게 느껴질 것 같다며 세부 표현을 다듬어 달라고 요청했습니다. 이 작업에서 실기기나 스크린샷으로 재현하지 않았습니다.
- **원인:** 미확인. 어떤 파티클 층이 흰 점이 많다는 인상을 만드는지 확인하지 않았습니다. `ParticleHub.kt`의 공전 파티클과 캐릭터 점 그리기 코드를 읽었지만, 사용자 관찰의 원인을 입증하지는 않습니다. 별도 원인 추정은 하지 않습니다.
- **개선 내용:** 지그를 더 선명하게 보이도록 흰 점을 **아주 조금만** 줄이고 세부 표현을 다듬습니다. 알아볼 수 있는 기존 지그 캐릭터와 공전·움직임, 전체 디자인은 보존합니다.
- **실행 방식(사용자 확정):** 향후 이 항목을 구현할 때는 기존 **피드백 모드** 스킬을 참고합니다. 사용자가 실시간으로 볼 수 있는 시각적 미리보기를 제공하고, 흰 점의 밀도와 세부 표현을 짧은 확인·수정 단계로 함께 조정합니다. 사용자의 시각적 확인을 받은 뒤에만 구현 변경을 dev에 통합합니다. 이 조건은 36번의 향후 구현에만 적용하며, 현재 문서 기록 작업에서 미리보기나 UI 구현을 시작하지 않습니다.
- **미정:** 정확한 감소량과 조정할 파티클 층은 피드백 과정에서 정합니다. 감소 비율이나 개수는 지금 지정하지 않습니다.
- **관련 항목:** [35번](../CHANGELOG.md#070-beta11---2026-10-10)의 공전 파티클 위치로 연결 끝점을 옮기는 작업과 별도 개선입니다. 흰 점을 줄이는 요청을 위성 연결 기준점 수를 줄이는 요청으로 해석하지 않습니다.
- **영향 범위:** Android 작업 상태창의 지그 파티클 세부 표현과 흰 점 밀도. 웹과 연결 끝점 배치는 이 항목의 변경 대상이 아닙니다.
- **근거:** 2026-10-08 사용자 요청(작업 `549a776e`, 명령 3) "패치 추가할거 또 있다. 앱에 작업 상태창 지그 파티클을 좀 더 디테일하게 다듬어줘. 지금 흰 점이 너무 많은거 같아서 아주 조금만 흰 점을 줄이면 더 선명하게 느껴질거 같음." 같은 작업 명령 4의 피드백 모드 선택: "그 작업 할 때는 나랑 그 보면서 작업하는 모드 그거 뭐였지? 그걸로 진행하자". 코드 참고: dev `36d41a4`의 `android/app/src/main/kotlin/dev/zigmini/app/ui/ParticleHub.kt:232-296`(공전 파티클·캐릭터 점 그리기).
- **기록 범위:** 요청과 향후 실행 방식만 기록합니다. 구현하지 않았으며 beta.10 출하 변경에 포함하지 않습니다.
- **담당:** 작업 48d0a187. **예정:** 감소량 조정은 미정. **상태:** 가장 밝은 흰 점의 15%를 그리지 않는 변경을 0.8.0-beta.2에 출하했습니다([CHANGELOG](../CHANGELOG.md#080-beta2---2026-10-19)). 형님의 화면 확인을 기다립니다. 확인 결과에 따라 감소량을 조정합니다.

### 39. 작업 완료 보고의 기계 확인 신호와 게이트웨이 재확인

- **필요(확인됨, 소스):** `completed`는 작업 보고 종류의 하나일 뿐입니다(`src/work.ts:9`). 게이트웨이는 이 보고를 받으면 다시 확인하지 않고 작업을 완료로 표시합니다. 완료 확인은 작업 안의 에이전트와 main의 판단에만 있습니다.
- **원인:** 확인됨(현재 설계). 게이트웨이에 완료 조건을 기계로 다시 확인하는 경로가 없습니다.
- **개선 내용(제안, 미구현):** `completed` 보고에 선택 항목 `done_signals`를 둡니다. 예: commit SHA가 origin/dev에 있음, 그 SHA의 CI 실행 결론, 파일 해시, 헬스 URL 상태, 명령 종료 코드 0. 게이트웨이가 이 신호를 직접 다시 확인하고, 작업 카드에 '검증됨' 또는 '미검증'을 표시합니다.
- **경계:** 자동 종료, 자동 취소, worktree 삭제는 하지 않습니다. 작업 감시자의 '자동 취소 없음' 원칙을 유지합니다. 신호가 없는 보고는 지금처럼 처리합니다.
- **영향 범위:** 게이트웨이 작업 보고 처리(`src/work.ts`), 작업 카드 표시(웹·앱), 보고 도구 설명.
- **근거:** `src/work.ts:9`. 참고: Dori `signals.ts:113-151`, `done-flow.ts:91-118`(REPORT.md 6.3·6.4·9.1절).
- **기록 범위:** 요청만 기록합니다. 구현하지 않았습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 41. 웹·앱 채팅 안 지도 표시 (카카오맵·구글 지도, 1단계 마커)

- **필요:** 채팅 답변 안에 지도를 넣어 바로 봅니다. 지금 마크다운 표와 코드 블록이 채팅 안에 보이는 것과 같은 방식입니다. 웹 채팅과 Android 앱에서 같게 보여야 합니다.
- **원인:** 해당 없음(새 기능 요청).
- **사용자 결정(2026-10-09):**
  - 채팅 메시지 안에 지도를 내장합니다. 웹과 앱이 같습니다.
  - 지도 제공자는 2개입니다. 국내는 카카오맵, 해외(해외 여행 때 사용)는 구글 지도입니다.
  - 정적 이미지가 아니라 움직이는 지도(이동·확대/축소)입니다.
  - 1단계는 마커만 표시합니다. 경로·길찾기는 하지 않습니다.
- **제안(미결정):**
  - 형식: 코드 펜스 ` ```map ` 블록에 JSON `{center, zoom, markers:[{lat,lng,label}]}`를 넣습니다. 선택 항목 `"provider"`를 둡니다.
  - `provider`가 없으면 위치로 고릅니다. 한국 안은 카카오맵, 한국 밖은 구글 지도입니다.
  - 블록을 해석하지 못하면 원문 텍스트를 그대로 보여 줍니다.
  - 좌표는 모델의 기억이 아니라 지오코딩 도구에서 얻습니다. 국내는 Kakao Local API, 해외는 Google Geocoding/Places를 씁니다.
  - 선택 기능: 지도를 누르면 카카오맵 또는 구글 지도 앱으로 엽니다.
- **제약(구현 때 확인 필요, 가격·한도는 기록하지 않음):**
  - 두 제공자 모두 사용자가 등록한 API 키가 필요합니다. 웹 도메인 `redacted`과 Android 패키지·서명 키를 등록해야 합니다.
  - Google Maps Platform은 결제 계정이 필요하고 사용량으로 과금합니다. 켜기 전에 현재 가격과 무료 사용량을 확인합니다.
  - 한국 안에서 구글 지도 데이터는 제한됩니다. 그래서 국내는 카카오맵을 씁니다.
  - 지도 타일·검색 요청은 본 장소를 제공자에게 보냅니다(개인정보).
  - 지도 SDK는 APK 크기를 늘립니다.
  - API 키는 커밋하지 않습니다. 배포 비밀 값으로 둡니다.
- **영향 범위:** 웹 채팅 마크다운 표시, Android 채팅 마크다운 표시, main 지침과 지오코딩 도구, 배포 비밀 값 설정.
- **근거:** 사용자 요청(2026-10-09) "게이트웨이에 지도도 내장되서 볼 수 있으면 좋을듯. 지금 md 양식으로 보이는 텍스트처럼 지도를 내장하는거지 앱에서도 동일하게!", main 제안 뒤 "구글, 카카오맵 2개와 움직이는 지도, 1단계 마커민 가능? 구글은 해외가서 쓰게".
- **기록 범위:** 요청만 기록합니다. 구현하지 않았습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 44. 새 테스트의 20% 이상을 뮤테이션 감시 테스트로 지정하고 실행마다 무작위 코드 변이로 검증
- **요청:** 사용자 최종 결정(2026-10-09) "그럼 진짜 뮤테이션 테스팅 방식으로 가고, 비중을 20%로 변경하자." 앞선 요청은 "테스트 케이스나 테스크 코드 같은거 준비할 때 뮤테이션 테스팅을 반드시 케이스 별로 30% 이상을 사용해라. 현재 관리중인 프로젝트 모든곳에 패치 예정으로 내용 추가해둬"였고, 비율과 정의는 최종 결정으로 바뀌었습니다.
- **원인:** 해당 없음(새 운영 규칙의 적용 요청).
- **규칙(전역 규칙 `~/.omo/agent/AGENTS.md` "작업 계획과 테스트 범위"의 뮤테이션 테스팅 항목):**
  1. 새로 작성하는 테스트 케이스의 20% 이상을 뮤테이션 감시 테스트로 지정합니다. 예: 100개를 쓰면 20개 이상입니다.
  2. 테스트를 실행할 때마다 새 무작위 시드로 대상 코드(변경한 파일 위주)의 변이를 정해진 수만큼 만듭니다. 변이는 코드 자체를 바꿉니다(비교 연산자 변경, 조건 반전, 문장 삭제, 반환값 변경 등).
  3. 감시 테스트가 잡지 못한 변이(살아남은 변이)가 있으면 실패로 처리합니다. 동작이 바뀌지 않는 동등 변이는 근거와 함께 제외 목록에 기록합니다.
  4. 시드와 만든 변이를 결과에 출력합니다. 같은 시드로 같은 변이와 같은 결과를 재현해야 합니다. 실행마다 변이 수와 시간에 상한을 둡니다.
  5. 도구는 프로젝트별 변이 도구(TS Stryker, Kotlin PIT, Python mutmut)를 쓰고, 실행 환경에서 동작하지 않으면 작은 변이 실행기를 만듭니다.
  6. 입력값만 무작위로 바꾸는 속성 기반 테스트는 뮤테이션 테스팅이 아니며 20% 기준에 넣지 않습니다.
- **실행 장소(사용자 결정 2026-10-09 "우선은 ci에서 빼고 로컬에서 dev 머지 전에 뮤테이션 테스트를 하도록 구성하자"):** 뮤테이션 테스트는 CI에서 돌리지 않습니다. CI와 기본 테스트 명령(`bun run test:all`, `bun test test/unit`, `./android/build.sh test`)은 일반 테스트만 돌립니다. 뮤테이션 테스트는 별도 명령 `bun run test:mutation`으로 두고, 단위 브랜치를 dev에 머지하기 전에 머지 결과 트리에서 로컬로 새 무작위 시드로 실행합니다. 시드는 `ZGW_MUTATION_SEED`로 밖에서 줄 수 있습니다. 시드, 만든 변이, 살아남은 변이는 `.omo/evidence/mutation/`에 남깁니다(`ZGW_MUTATION_EVIDENCE_DIR`로 바꿀 수 있음). CI 적용(개선 47)은 0.7.0-beta.15에 출하했습니다([CHANGELOG](../CHANGELOG.md#070-beta15---2026-10-17)). CI job `mutation`은 수동 실행(`workflow_dispatch`)에서 입력 `mutation`을 켰을 때만 커밋 SHA에서 정한 시드로 돌고, dev 머지 전 로컬 실행 규칙은 그대로 적용합니다.
- **기존 테스트 규칙과의 관계:** 시드가 정해지면 고른 변이와 결과가 정해집니다. 그래서 한 시드의 실행은 결정적이며, 시간 운에 기대는 통과는 생기지 않습니다. 실패한 시드는 그 시드로 다시 실행해 원인을 고칩니다.
- **현재 상태(확인됨):**
  - 작업 30e48d36 전(dev `57c0604`)에는 변이 도구가 없었습니다. `package.json` 개발 의존성은 `@types/bun`, `typescript`, `typescript-language-server`뿐이었고, CI job `unit`·`contract`·`android`에 변이 단계가 없었습니다. Android Gradle 설정에도 변이 도구(PIT)가 없었습니다.
  - StrykerJS(설정 문서 기준, 실행하지 않음): 기본 테스트 실행기는 명령 실행기이고 공식 실행기는 mocha·jasmine·karma·jest·vitest입니다. Bun용은 커뮤니티 플러그인만 있습니다. 실행마다 시드로 변이 일부를 고르는 설정이 없고 `mutate` 범위의 변이를 모두 돌립니다. 그래서 위 규칙 2·4를 그대로 맞출 수 없습니다.
  - 선택: 작은 자체 변이 실행기 `test/fixtures/mutation.ts`를 만들었습니다(작업 30e48d36). 대상 범위의 줄에 연산자 변경, 논리 연산 변경, 부정 제거, 불리언 반전, 상태 문자열 교체, 반환값 변경, 문장 삭제를 적용합니다. 시드로 정해진 수만 고르고, 변이마다 `src/` 사본을 만들어 감시 테스트를 그 사본의 모듈로 실행합니다. 사본은 항상 지웁니다. 무변경 사본으로 감시 테스트가 통과하는지 먼저 확인합니다(대조 실행).
  - 첫 적용: [43번](../CHANGELOG.md#070-beta11---2026-10-10) 수정의 테스트. 감시 테스트 8개, 후보 변이 74개, 실행당 12개(`ZGW_MUTATION_COUNT`), 시간 상한 60초, 동등 변이 제외 0개입니다. 명령은 `bun run test:mutation`입니다. 속성 기반 테스트(fast-check)는 별도이며 비율에 넣지 않습니다.
  - Android: PIT의 Android Gradle·Robolectric 호환성은 확인하지 않았습니다. 적용할 때 먼저 확인하고, 동작하지 않으면 같은 방식의 작은 실행기를 만듭니다.
- **남은 일:** 다른 변경의 새 테스트에 같은 방식을 적용합니다. 실행기를 여러 대상에서 같이 쓰도록 정리할지, CI 시간 상한을 어떻게 둘지는 미정입니다.
- **영향 범위:** 게이트웨이·브리지·호스트 스크립트와 Android의 새 테스트, 테스트 실행 시간.
- **근거:** 2026-10-09 사용자 요청과 최종 결정(작업 `30e48d36` 명령 1·6·7), 전역 규칙 `~/.omo/agent/AGENTS.md` "작업 계획과 테스트 범위", StrykerJS 설정 문서(https://stryker-mutator.io/docs/stryker-js/configuration/), `package.json`, `.github/workflows/ci.yml`.
- **담당:** 미배정(첫 적용은 작업 30e48d36). **예정:** 미정. **상태:** 일부 적용(43번 테스트), 그 밖은 미착수.
### 66. 게이트웨이 리소스 정리(GC)

- **요청:** 2026-10-13 사용자 요청. "게이트웨이에 gc같은 개념을 도입해야할 것 같은데, 방금 처럼 실행 중이 아닌 카드, 게이트웨이 업데이트 되면서 남은 불필요 프로세스 같은 리소스 정리가 되야할 듯함. 예정 작업에 추가해"
- **용어:** 이 항목에서 GC(garbage collection)는 더 쓰지 않는 리소스를 찾아 목록으로 보이거나 정리하는 기능입니다.
- **현재 상태(확인됨):**
  1. 게이트웨이에는 리소스를 주기적으로 검사하거나 정리하는 기능이 없습니다. 지금은 main이나 사용자가 발견할 때 손으로 정리합니다.
  2. 자동 정리는 버그 62의 `host/omo-bridge/rpc-host-gc.ts` 하나입니다. 이 스크립트는 `host/omo-bridge/restart.sh`가 브리지를 재시작할 때만 실행됩니다. 이 변경은 dev에만 있고 운영에는 아직 없습니다(버그 62 상태: 수정 완료·배포 대기).
  3. 상태 화면에서 사용자는 끝난 작업 카드만 지울 수 있습니다. `unknown`(확인 중) 카드는 지울 수 없습니다(`POST /api/work-status/dismiss`, CHANGELOG `0.7.0-beta.6`의 work-status 항목).
  4. `deploy.sh`는 배포마다 DB 백업(`gateway-data/backups/predeploy-<시각>.sqlite`)을 만들고 지우지 않습니다(`deploy.sh:80-90`).
- **오늘 관찰한 누적(2026-10-13 KST):**
  1. 실행 중이 아닌 작업 카드:
     - (확인됨, main 관찰) 작업 6개(320ae4df, 0679f605, 9f1a5700, d6540a89, b99a1652, f2108d5c)는 10-02~10-04에 시작한 작업입니다. 실행 중인 세션이 없는데 9~11일 동안 상태 화면에 `unknown`(이유 `runtime_not_running` 또는 `interrupt_unconfirmed`)으로 남았습니다. 사용자 결정에 따라 main이 취소 명령을 보낸 뒤에야 닫혔습니다.
     - (확인됨, `/api/work-status` 10:2x KST 조회) 5개는 `cancelled`이고 320ae4df는 `completed`입니다. 마지막 변경 시각은 10:21 KST입니다.
     - (확인됨, main 관찰) 릴리스 작업 a23a41e3은 beta.12 출하가 끝난 뒤 약 9시간 동안 "대기 중"으로 남았습니다. main이 브리지 전환을 직접 실행하고 이 작업에 알리지 않았기 때문입니다. 같은 조회에서 10:16 KST에 `completed`입니다.
  2. 업데이트와 테스트 뒤 남은 프로세스:
     - (확인됨, 버그 62) 10-13 00:30 KST에 OMO `5.1.10-zgw` RPC 호스트 데몬 쌍 4개(약 3.3GB)가 6~8일 동안 남아 있었습니다. 07:19 KST에 `5.1.19-zgw` 쌍 1개가 더 생겼습니다. main이 손으로 멈췄습니다. 정리 코드는 다음 브리지 재시작 때만 실행되고, 주기적으로 실행되는 정리는 없습니다.
     - (확인됨, 10:2x KST `ps` 조회) 지금 `host-lifecycle.js` 프로세스는 9개이고 모두 `5.1.30-zgw`입니다. 부모는 브리지의 OMO 자식(PID 5859)이고, 부모가 PID 1인 데몬은 없습니다. 프로세스마다 RSS는 약 38MB입니다. `~/.omo/agent/rpc/shards/`에는 `.meta.json` 143개와 `.sock` 9개가 있습니다. 메타 파일은 데몬이 끝나도 남습니다(크기는 작음).
     - (확인됨, 버그 65) 10-13 08:4x KST에 테스트의 가짜 `docker` 프로세스 3개가 약 17시간 동안 남아 있었고, main이 멈췄습니다. 10:2x KST 조회에서 남은 가짜 `docker`는 0개입니다.
  3. 그 밖의 누적(확인됨, 10:2x KST 읽기 전용 조회, 크기는 `du`와 `docker system df -v`):

     | 대상 | 개수 | 크기 | 비고 |
     | --- | --- | --- | --- |
     | worktree `~/Developer/zigmini-gateway-wt/` | 폴더 87개, git 등록 worktree 86개(브랜치 82, detached 4) | 6.6GB | 브랜치 82개 중 65개가 `origin/dev`에 병합됨(그중 64개는 `origin/main`에도). 17개는 dev에 병합되지 않음. 6개는 추적 파일에 커밋하지 않은 변경이 있음. 로컬 브랜치는 131개이고 그중 113개가 dev에 병합됨 |
     | 임시 폴더 `$TMPDIR/zgw*` | 26개(`zgw-contract` 11, `zgw-inbox-server` 4 등) | 131MB | `/tmp/zgw*` 32개는 따로 있음. `$TMPDIR` 전체는 2174개, 1.6GB이고 7일 넘은 항목이 905개(다른 프로그램 포함) |
     | OMO 버전 폴더 `~/.zigmini-gateway/omo/` | 9개(`5.0.1`, `5.1.10`, `5.1.10-zgw`, `5.1.13`, `5.1.17`, `5.1.19`, `5.1.19-zgw`, `5.1.30`, `5.1.30-zgw`)와 `.prior-beta10-f81f93f2` | 폴더마다 약 490~520MB, 합계 약 4.5GB | `current`는 `5.1.30-zgw`. `5.1.19-zgw`는 롤백용으로 유지(CHANGELOG `0.7.0-beta.12`) |
     | DB 백업 `~/.zigmini-gateway/gateway-data/backups/` | 63개(2026-09-26~2026-10-13) | 716MB | 최근 백업은 약 48MB. 보존 개수 규칙 없음 |
     | Docker 볼륨(Android 빌드) | `zigmini-android-gradle`, `zigmini-android-home`, `zigmini-android-m2` | 1.45GB, 259MB, 201MB | 빌드 캐시. `~/.gradle`은 없음(Android 빌드는 이 볼륨을 씀) |
     | Docker 이미지(게이트웨이) | `zigmini-gateway:dev`, `:previous`, `:continuity-60451b4`, `:work-inbox-qa` | 각각 약 370MB | 뒤의 두 태그는 12일 전 테스트용 이미지로 봄(추정). 태그 없는 이미지는 호스트 전체에 11개 |
     | Docker 빌드 캐시 | 682개 | 35.3GB(회수 가능 21.2GB) | 호스트 전체 값. 다른 프로젝트(zigmini-rader 등)를 포함하고 게이트웨이 몫은 미확인 |
     | `.omo/`(main 체크아웃) | `evidence` 항목 47개 | 203MB | 증거이므로 정리 대상이 아님 |

- **제안(결정하지 않음):** 게이트웨이에 GC 구성요소를 둡니다.
  1. 주기 검사: 읽기 전용으로 후보를 찾습니다. 후보마다 종류, 대상, 이유, 경과 시간, 크기를 적습니다.
  2. 종류별 안전 규칙: 모든 조건이 맞는 대상만 후보로 봅니다.
     - 작업 카드: 살아 있는 세션이 없음, 처리되지 않은 명령이 없음, 답을 기다리는 결정이 없음, 마지막 변경 뒤 N일이 지남. 카드 판정은 게이트웨이 프로세스 안에서 합니다(운영 DB를 다른 프로세스로 열지 않음).
     - 교체를 막는 끝나지 않은 작업(2026-10-13 사용자 요청 "이런 요소도 아까 작업 예정으로 추가한 gc 기능에 넣어야될듯하다"): 살아 있는 세션 없이 끝나지 않은 상태(`unknown`)로 남은 작업도 GC 후보입니다. 예는 확인되지 않은 취소 뒤 `interrupt_unconfirmed`로 남은 8caf68c4입니다. 이 작업은 main 세션 교체도 막습니다([버그 72](../CHANGELOG.md#080-beta4---2026-10-20)). GC는 이 작업을 닫거나 표시해서 바쁜 작업으로 세지 않게 합니다(방식은 아래 결정 7).
     - OMO 프로세스: 버그 62 `rpc-host-gc.ts`의 규칙을 다시 씁니다. 버전이 `omo/current`가 아님, 부모가 PID 1, 단위 밖 클라이언트가 없음. 신호는 SIGTERM만 씁니다.
     - 테스트 잔여 프로세스(버그 65 유형): 부모가 PID 1이고, 명령줄이 이미 없는 `$TMPDIR/zgw-*` 경로를 가리킴.
     - worktree: 브랜치가 `dev` 또는 `main`에 병합됨, 커밋하지 않은 변경이 없음(추적·미추적 파일 모두), 그 경로를 쓰는 작업이나 프로세스가 없음, N일이 지남. 정리는 `git worktree remove`(force 없음)와 `git branch -d`만 씁니다.
     - 임시 폴더: `zgw-*` 접두사, 여는 프로세스가 없음, N일이 지남.
     - OMO 버전 폴더: `current`가 아님, 롤백 대상이 아님, 그 버전의 프로세스가 없음.
     - DB 백업: 최근 N개 또는 N일 안의 백업은 유지함.
     - Docker: 게이트웨이 이미지 중 `dev`·`previous`가 아닌 태그. 다른 프로젝트와 같이 쓰는 빌드 캐시는 목록에만 보임.
  3. 동작 모드: 보고만 하기, 사용자 확인 뒤 실행, 자동 실행 중 하나를 종류별로 정합니다.
  4. 표시 위치: `./doctor.sh`, 상태 화면(예: 정리 후보 수), 이벤트 로그. 채팅 알림은 만들지 않습니다(사용자는 일상적인 알림을 원하지 않음).
  5. 바쁨 판정 표시: GC(또는 그 보고)는 게이트웨이가 세션 교체에서 "바쁨"으로 보는 것을 모두 보입니다. 끝나지 않은 작업, 미보고 업데이트, 열린 결정, 끝나지 않은 턴입니다. 그러면 사용자가 상태 화면에서 보는 유휴와 게이트웨이의 판단이 같아집니다. 지금은 상태 화면이 감시자 판정을, 교체 판단이 저장 상태를 써서 둘이 다릅니다([버그 72](../CHANGELOG.md#080-beta4---2026-10-20)).
  6. 절대 지우지 않는 것: 코드, 병합되지 않은 커밋이 있는 브랜치, 커밋하지 않은 변경이 있는 worktree, `.omo/evidence`, 운영 데이터(`gateway-data`의 운영 DB 등), 현재·롤백 OMO, 비밀 값. 현재 버전 프로세스에는 신호를 보내지 않고, SIGKILL은 쓰지 않습니다.
- **사용자 결정 필요(결정하지 않음):**
  1. 자동 정리와 보고 뒤 확인 중 어느 방식을 쓸지(종류별로 다를 수 있음).
  2. 유휴 기준: 작업 카드, worktree, 임시 폴더의 N일과 DB 백업·OMO 버전 폴더의 보존 수.
  3. 확인 중(`unknown`) 카드를 GC가 자동으로 닫아도 되는지. 2026-10-03 사용자 결정은 확인 중 카드를 손으로 지우지 못하게 하는 것입니다("지금처럼 못 비우게", CHANGELOG `0.7.0-beta.6`의 "which still cannot be cleared"). 자동 닫기는 이 결정과 충돌할 수 있습니다. 오늘 main처럼 취소 명령을 보내 닫는 방식도 선택지입니다.
  4. worktree 정리 범위: 병합된 브랜치만 정리할지, dev에 병합되지 않은 17개와 브랜치 삭제를 어떻게 다룰지.
  5. 실행 일정과 주기. 밤에는 알림을 보내지 않습니다(사용자 규칙, main 전달).
  6. Docker 빌드 캐시처럼 다른 프로젝트와 같이 쓰는 리소스를 대상에 넣을지.
  7. 확인되지 않은 취소 작업(`interrupt_unconfirmed`, 감시자 판정 "취소 명령 뒤 실행이 멈췄습니다")을 GC가 어떻게 다룰지. 3번은 확인 중 카드 전체의 자동 닫기를 묻고, 이 질문은 취소를 보낸 작업만 묻습니다.
     - (가) 자동으로 `cancelled`로 닫음: 세션 교체 차단이 바로 풀립니다. 작업 세션이 실제로 아직 무언가를 돌리면 그 결과를 놓칠 수 있습니다.
     - (나) 후보로만 보이고 사용자가 확인한 뒤 닫음: 작업 기록은 안전합니다. 확인 전까지 교체 차단이 남습니다.
     - (다) 닫지 않고 교체 판단에서만 빼기: 작업 기록은 `unknown`으로 남고 교체는 됩니다. 상태와 판단이 다른 문제는 남습니다.
- **관련 항목:** [버그 72](../CHANGELOG.md#080-beta4---2026-10-20)(끝나지 않은 작업이 main 세션 교체를 막음), [버그 62](#62-고아가-된-이전-버전-omo-rpc-호스트-데몬이-브리지-재시작과-omo-교체-뒤에도-남아-메모리를-차지함)(이전 버전 OMO 데몬, 정리 규칙의 출처), [버그 65](#65-buildsh-잠금-감시-테스트가-실패하면-가짜-docker-프로세스가-테스트-뒤에도-남음)(테스트 잔여 프로세스), 버그 16(대기 중으로 남는 카드, `0.7.0-beta.8`에서 수정, [CHANGELOG](../CHANGELOG.md#070-beta8---2026-10-05)), [개선 14](#14-작업-감시자-개선-대기-원인하위-작업-수-복구상태-표시-보강-herdrdag-조사-반영)(작업 감시자 개선), [8번](#8-작업-감시자의-알려진-한계와-이전-앱-호환)(작업 감시자 한계).
- **사용자 결정(2026-11-04, 모두 권장안, 정리 계획 `.omo/plans/housekeeping.md` Decisions):**
  - N-1 이름: 기능 전체는 "정리"(Housekeeping, 코드 `housekeeping`, API `/api/housekeeping`), 역할 A는 "상태 정리"(reconcile), 역할 B는 "회수"(gc). `/api/gc`·`/api/gc/clean`은 출시 버전 하나 동안 별칭으로 둡니다.
  - N-2 동작 방식: 후보는 사건(게이트웨이 시작, 업데이트 끝, 웹 "정리" 열기, `zigmini doctor`)에서 찾습니다. 회수는 사용자가 웹 목록에서 고른 것만 처리합니다. 예외로 이전 RPC 데몬과 부모 없는 시험 프로세스는 근거 규칙이 맞으면 자동으로 SIGTERM만 보냅니다. 주기 타이머와 밤 알림은 없습니다.
  - N-3 보존 기준: 지금 값(DB 백업 최근 10개·30일, 업데이트·임시 7일, 에이전트 휴지통 30일, OMO 현재·직전)을 유지하고, worktree는 7일입니다.
  - N-4 범위: worktree(dev에 병합, 변경 없음, 쓰는 곳 없음, 7일; 폴더는 휴지통으로 옮기고 `git worktree prune`, 로컬 브랜치는 남김)와 게이트웨이 Docker 이미지(`zigmini-gateway`, 태그가 `dev`·`previous`가 아니고 쓰는 컨테이너가 없음)를 넣습니다. 같이 쓰는 Docker 빌드 캐시는 크기만 보입니다.
  - 위 결정 1~7의 답: 1(방식)과 5(일정)는 N-2, 2(유휴 기준)는 N-3, 4(worktree)와 6(Docker 빌드 캐시)은 N-4, 3(확인 중 카드)과 7(확인되지 않은 취소)은 버그 282 결정(시간 제한 없이 근거로만 닫고, 모호하면 main을 거쳐 사용자 확인)을 따릅니다. 기본값(계획 작성자, 되돌릴 수 있음): 휴지통이 없는 체크아웃 설치는 DB 백업을 바로 지우고 감사 기록에 남깁니다(버그 286).
- **이번 수정 상태:** 정리(housekeeping) 작업 / 다음 beta / 수정 완료·배포 대기. 커밋(feat/housekeeping): d3018be7, 2a6d62f9, 8c428555, 829f8f74, 96edb021, 605bed1e, 947a9eaf, f6160f0b. 운영 안내: [`docs/operator.ko.md`의 "정리"](operator.ko.md#정리).
- **담당:** 출하 부분은 npm 배포 계획 Todo 24, 나머지는 미배정. **예정 버전:** 나머지는 미정. **상태:** 0.7.0-beta.15에 일부를 출하했습니다([CHANGELOG](../CHANGELOG.md#070-beta15---2026-10-17)). 후보는 DB 백업(최근 10개와 30일 안은 보존), npm 설치의 현재·직전이 아닌 OMO 버전 폴더, 7일 지난 업데이트 로그·요청 파일, 쓰는 프로세스 없는 7일 지난 `zgw-*`·`zigmini-*` 임시 폴더, 이전 버전 RPC 호스트 데몬입니다. 동작 모드는 보고와 사용자 확인 뒤 정리(`GET /api/gc`, `POST /api/gc/clean`, 웹 설정 '정리', `zigmini doctor`)입니다. 이 맥의 Docker 실행은 DB 백업 후보만 봅니다. 작업 카드(확인 중 카드, 확인되지 않은 취소 작업), worktree, Docker 이미지·캐시, 테스트 잔여 프로세스는 위 사용자 결정 1~7이 정해지지 않아 미착수입니다.
- **근거:** 2026-10-13 사용자 요청(작업 8cf2c0ef command 1). 2026-10-13 10:2x KST 읽기 전용 조회: `GET /api/work-status`, `ps -axo pid,ppid,etime,rss,command`, `git worktree list --porcelain`과 `git merge-base --is-ancestor`, `du -sh`, `docker system df -v`, `docker images`. `deploy.sh:80-90`. 작업 카드 6개와 a23a41e3의 경과 시간은 main 관찰입니다.

### 77. 게이트웨이 무중단 버전 업그레이드 (실행 세대 2개와 세션 이관)

- **요청:** 2026-10-13 사용자 요청. "그리고 가장 중요한 게이트웨이 무중단 버전 업그레이드 어떻게 적용할지 계획 세워봐라. 지난번 내 아이디어는 브리지인지 게이트웨이를 2개 띄워서 세션을 관리하는걸 새 버전으로 이관한뒤 이전 버전을 종료시키는 방법을 이야기 했었다."
- **현재 문제(확인됨):** 브리지 코드나 OMO 버전을 바꾸려면 `host/omo-bridge/restart.sh`로 브리지와 OMO를 함께 다시 뛰웁니다. 이때 진행 중인 OMO 턴과 하위 작업이 모두 끊깁니다. 대기 중인 필수 질문도 사라집니다(버그 69, 수정은 배포 대기). 10-13 07:20 재시작 전에 main이 작업을 멈추고 뒤에 다시 시작했습니다.
- **계획:** [`.omo/plans/gateway-zero-downtime-upgrade.md`](../.omo/plans/gateway-zero-downtime-upgrade.md).
- **권장안(계획 1·4절):** 브리지+OMO 쌍(실행 세대)을 다른 포트에 하나 더 뛰웁니다. 게이트웨이는 두 세대에 붙고, 새 세션은 새 세대에 엽니다. 기존 세션은 턴과 턴 사이(안전 지점)에서 닫고 같은 세션 파일을 새 세대에서 다시 엽니다. 모두 옮기면 이전 세대를 끕니다. 게이트웨이 컨테이너 2개안은 SQLite 단일 기록자 규칙 때문에 권장하지 않습니다.
- **단계(계획 6절):** 0 실험과 선행 배포(버그 32·69·62), 1 컨테이너 교체 끊김 줄이기, 2 슬롯 구조, 3 게이트웨이 다중 세대 연결, 4 세션 이관, 5 `upgrade.sh`와 배수 종료.
- **사용자 결정(2026-10-13, 작업 f3f6b2fe command 2):**
  1. 방식: "실행 세대 2개 방식 (Recommended)".
  2. 1단계 순서: "먼저 따로 (Recommended)". 컨테이너 교체 개선을 먼저 따로 출하합니다.
  3. 겹침 시간: "상황 따라 다르게 적용해야함, 리소스가 충분할 때는 6시간, 아닌 경우 1시간". "충분" 판정(메모리 압박 단계, 쓸 수 있는 메모리, 두 세대 RSS 합, 스왑 증가)은 계획 5.9절에 있습니다. 상태: 사용자 확정 (2026-10-13, "제안 기준 그대로 (Recommended)"); 0단계 실험 4의 메모리 실측 뒤 수치를 다시 맞춤.
  4. 필수 질문: "질문이 게이트웨이의 db로 적재되지 않나? 바로 이관 시킨뒤에 그걸 활용하는 방법은 없음?" 답: 가능합니다(계획 5.8절). 기본 처리를 "바로 이관 + DB 기록으로 재연결"로 바꿉니다. OMO 패치(`close_session`이 필수 질문에 중단 기록을 남김)와 게이트웨이의 이관 중 답 보관·재연결이 더 필요합니다.
- **남은 결정(계획 9절):** `check-omo.sh --accept`의 뜻, 자동 되돌리기 기준.
- **관련 항목:** [버그 32](#32-필수-질문-대기-중-omo가-두-번-재시작되면-질문을-다시-만들지-않음)·[69](#69-omo가-정상-종료sigterm로-재시작되면-대기-중인-필수-질문이-첫-재시작에서-사라짐)(선행 조건), [62](#62-고아가-된-이전-버전-omo-rpc-호스트-데몬이-브리지-재시작과-omo-교체-뒤에도-남아-메모리를-차지함)·[개선 66](#66-게이트웨이-리소스-정리gc)(이전 세대 정리, 겹침 중 GC 제외 규칙), [72](../CHANGELOG.md#080-beta4---2026-10-20)(이관은 끝나지 않은 작업에 막히지 않음), 버그 73(겹침의 위험 요인, 예방은 0.7.0-beta.15 출하, [CHANGELOG](../CHANGELOG.md#070-beta15---2026-10-17)), [개선 71](#71-음성-서버mlxstttts-없이-게이트웨이-실행-옵션과-웹앱-음성-기능-끄기)(`start.sh` 변경 순서).
- **예정 버전(사용자 결정 2026-10-13, 작업 f3f6b2fe command 3):** "무중단 업데이트 기능 추가했을 때 0.8.0의 베타로 버전 올리자".
  1. 무중단 업그레이드가 들어가는 첫 릴리스는 `0.8.0-beta.1`입니다.
  2. 그 전 릴리스는 `0.7.0-beta.N`을 유지합니다. 다음 미사용 번호는 `0.7.0-beta.13`입니다.
  3. Android `versionCode`는 버전과 관계없이 릴리스마다 계속 +1 합니다.
  4. 이 변경은 사용자가 정한 MINOR 올림(0.7 → 0.8)입니다. 1.0이 아닙니다.
- **담당:** 작업 1b6ff6e0. **예정 버전:** 0.8.0(남은 것). **상태:** 무중단 업데이트는 0.8.0-beta.1에 출하했습니다([CHANGELOG](../CHANGELOG.md#080-beta1---2026-10-18)). 계획 0절(npm·launchd 구조)과 0.6절(구현 결정)을 따릅니다. 이관은 이전 세대 OMO의 네이티브 drain(SIGUSR1)으로 합니다. 세션마다 자기 안전 지점에서 park되고 활성 세대에서 같은 세션 파일로 다시 열립니다. 하위 작업과 지속 모니터는 park 뒤에도 이어집니다(0단계 실험 E3). 남은 것: (1) 필수 질문에서 멈춘 세션을 바로 옮기는 OMO 패치(엔진 리비전 2, 브랜치 `feat/zero-downtime-77-engine` 593e32d)는 하지 않습니다. 사용자 결정(2026-10-18, 작업 4882cce2): "질문 답변이 필요한 상황은 무중단 업데이트 막아서 못하게해, 그리고 질문 답변해야 가능하다고 안내하는 식으로 풀어가고". 그 대신 답을 기다리는 확인함 질문(상태 pending·needs_review, main과 작업 모두, 확인함 배지와 같은 수)이 하나라도 있으면 게이트웨이가 `POST /api/update`를 409 `pending_questions`(질문 수와 제목)로 거절합니다. `--force`도 이 거절을 넘지 못합니다. 웹 설정의 업데이트 영역과 Android 버전 알림은 업데이트 버튼을 막고 "답을 기다리는 질문이 N개 있습니다…" 줄과 "확인함 열기" 버튼을 보입니다. `zigmini update`는 같은 문구와 질문 제목을 출력하고 끝납니다. 상태: dev 머지(작업 4882cce2). 경계: 업데이트가 시작된 뒤 새로 생긴 질문은 막지 않습니다. 그런 질문의 세션은 지금처럼 답을 받거나 최대 겹침 마감까지 이전 세대에 남고, 마감 뒤 새 세대에서 같은 질문이 다시 나오면 같은 결정 카드에 다시 묶입니다. 전달 중(submitted) 항목은 이미 답한 것이므로 막지 않습니다. (2) park와 재질문 사이(수 초)에 카드에 답하면 지금처럼 다시 확인을 안내합니다. (3) 0.8.0-beta.1로 가는 첫 업데이트는 이전 도우미가 실행하므로 한 번 끊깁니다.
- **근거:** 작업 f3f6b2fe command 1. 계획 문서 10절의 `origin/dev` c588b3b 파일·행과 설치본 OMO `5.1.30-zgw`의 `dist/modes/rpc/host-handoff.js`, `multi-session-host.js`, `session-drain.js`.

### 112. GitHub Actions 결제가 막혔을 때 이 맥을 self-hosted runner로 CI 돌리기

- **요청(사용자, 2026-10-18):** beta.17 PR #14의 CI가 결제 문제로 시작되지 않았을 때 "로컬 리소스를 활용할 수 있는 방법은 없음?"이라고 물었습니다. 사용자는 이번에는 로컬 검사로 머지를 허가했고, self-hosted runner는 개선 항목으로 기록하는 선택지를 골랐습니다.
- **배경(확인됨):** PR #14(run 39118329532)와 main push(run 39120376015)의 unit·contract·android job이 "The job was not started because recent account payments have failed or your spending limit needs to be increased"로 시작되지 않았습니다. 대신 PR 머지 대상 커밋 `7bf23d1`에서 같은 검사를 이 맥에서 돌렸습니다(PR #14 코멘트).
- **방식(제안):**
  1. 이 맥을 저장소의 self-hosted runner로 등록합니다(별도 사용자 계정이나 폴더).
  2. `.github/workflows/ci.yml`의 `runs-on: ubuntu-latest` job을 runner 라벨로 고르거나 대체 job을 둡니다. Ubuntu 전용 단계(Android SDK 설치 등)는 macOS에 맞게 바꿉니다.
  3. GitHub 문서는 self-hosted runner 사용을 무료로 적습니다(https://docs.github.com/en/billing/concepts/product-billing/github-actions). 결제 실패 상태에서도 self-hosted job이 시작되는지는 확인하지 않았습니다(미확인).
- **위험:** runner는 운영 게이트웨이와 같은 맥에서 저장소 코드를 실행합니다. 공용 무거운 명령 잠금(`/tmp/zgw-heavy.lock`)과 운영 `ZGW_*`·`ZIGMINI_*` 변수 격리(버그 97)를 함께 적용해야 합니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.

### 129. 게이트웨이 1개당 등록 기기 최대 3대 제한

- **요청(사용자, 2026-10-19):** "1개의 게이트웨이는 최대 3개의 기기까지만 등록 가능하게 리밋을 추가하자. 보안을 위해서 너무 많은건 안돼겠어, 그리고 4번 째 기기를 연결하려고하면 기존 연결을 끊어야 연결할 수 있다고 안내 문구 띄우기."
- **이유:** 보안. 한 게이트웨이에 너무 많은 기기가 붙지 않게 합니다.
- **현재(확인됨, main 보고):** 기기 수 제한이 없습니다. 이 맥의 게이트웨이에는 승인된 기기가 2대 있습니다. 등록 경로는 세 가지입니다.
  1. QR 등록 토큰 교환(`POST /api/enroll/exchange`, `src/enroll.ts`, store의 `enrollDevice`).
  2. 앱의 붙여 넣기 등록(`zigmini://enroll` 문구). 1과 같은 교환을 씁니다.
  3. 예전 4자리 코드 페어링(대기(pending) 기기 → 승인, `src/main.ts`의 `/api/devices`).
- **요구:**
  1. 승인된 기기가 3대이면 게이트웨이는 4번째 기기의 등록을 모든 등록 경로에서 거절합니다.
  2. 앱은 "기존 연결을 끊어야 새 기기를 연결할 수 있습니다"는 뜻의 안내 문구를 보입니다. 웹, `zigmini setup`, `zigmini pair`에서 등록을 시작하는 곳이 있으면 같은 안내를 보입니다.
- **미정(구현 때 결정):**
  1. 기기를 끊는 방법과 위치(웹 기기 관리, 앱 연결 관리, CLI).
  2. 대기(pending) 기기를 3대에 넣는지.
  3. 이미 3대를 넘은 설치가 업데이트될 때의 처리.
  4. 제한 숫자를 설정으로 바꿀 수 있게 할지.
  5. QR 토큰을 만들 때 미리 막을지, 토큰을 교환할 때 막을지.
- **영향 범위(추정):** 게이트웨이(등록 교환·승인 경로), Android 앱(거절 안내 표시), 웹(기기 관리). 새 APK와 npm 발행·운영 업데이트가 필요합니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.

### 144. main 세션 교체 기준 재정의 (시간 48시간, 강제 10MB 또는 압축 10회)

- **요청(사용자, 2026-10-19):** "교체 조건 재정의 해보자. 시간 기준 - 세션 시작한 지 48시간 초과로 시간 좀 늘리고, 강제 교체 - 10mb에 닿거나, 압축 10번으로 바꾸고, 직접 교체는 유지. 이걸로 패치 예정에 추가해"
- **지금 값(확인됨, dev `72c574a`):**
  1. 시간 기준: 세션 시작 뒤 6시간(`src/hub.ts` `ROTATE_MAX_AGE_MS`, 설정 `ZGW_SESSION_MAX_AGE_MS` 기본값 `src/config.ts:75`). 조용한 시간 20분(`ROTATE_IDLE_MS`, `ZGW_SESSION_IDLE_MS` `src/config.ts:76`)과 지난 교체 뒤 사용자 메시지 1건 이상이 함께 필요합니다.
  2. 강제 교체: 세션 파일 50MB(`FORCE_ROTATE_MAX_BYTES`) 또는 압축 10회(`FORCE_ROTATE_UPDATE_COMPACTIONS`). 열린 작업·질문이 있어도 교체합니다.
  3. 직접 교체(manual).
- **바꿀 값:**
  1. 시간 기준: 6시간 → 48시간 초과.
  2. 강제 교체 크기: 50MB → 10MB.
  3. 강제 교체 압축 10회: 그대로.
  4. 직접 교체: 그대로.
- **사용자가 말하지 않은 조건(그대로 둠, 바꿀지는 구현 때 확인):** 조용한 시간 20분, 지난 교체 뒤 사용자 메시지 1건 이상.
- **관련:** 2026-10-13 사용자 확정값(50MB 또는 압축 10회, 20MB·48시간 후보 제외)을 이번 요청이 바꿉니다. 버그 72·86 수정(dev `72c574a`)과 연결됩니다. 약 40만 토큰 압축 시작 기준(OMO 설정, 미적용)은 별도입니다.
- **영향 범위(확인됨):** 게이트웨이 상수와 설정 기본값(`src/hub.ts:65-70`, `src/config.ts:75`). 교체 사유 문구는 값에서 만들므로 따라 바뀝니다(`src/hub.ts:1375-1377`). README와 `docs/operator`의 영어·한국어 판에는 교체 기준 설명이 없습니다(`README.md:189`의 6시간은 업데이트 세대 교체 대기 시간으로 다른 값입니다). 기준 값을 고정한 테스트가 있으면 함께 바꿉니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.

### 145. 작업 상태 화면 카드 hover 상세의 말줄임(…) 없애기: 최대 4줄 높이와 세로 스크롤

- **요청(사용자, 2026-10-19):** "작업 상태창에서 카드 hover해서 볼때 ... 처리한거 시발 어떻게 보라는거냐? 그거 볼 수 있게 height 최대값은 텍스트 4줄 높이까지 두고 그 이상으로 텍스트가 넘치면 상하 스크롤 생기게 처리하도록 패치 예정에 추가해"
- **증상:** 웹 작업 상태 화면에서 작업 카드에 마우스를 올리면 상세(`.ws-tip`)가 나옵니다. 상세의 글자가 "…"로 잘립니다. 사용자는 잘린 내용을 볼 방법이 없습니다.
- **잘리는 곳(확인됨, dev `72c574a`):**
  1. 상세 둘째 줄(작업 상태 사유, `.ws-tip-note`)은 서버가 먼저 자릅니다. 작업 감시자가 작업 보고 요약과 오류 메시지를 80자로 자르고 "…"를 붙입니다(`src/work-watch.ts:124-127` `shorten`, 사용처 `:199` 오류, `:213` "보고: …"). 그래서 웹이 상세를 넓혀도 80자 뒤는 보이지 않습니다.
  2. 상세 상자(`web/style.css:475-476` `.ws-tip`)에는 높이 상한과 스크롤이 없습니다. 상세 첫 줄(작업 제목)은 자르지 않고 그대로 넣습니다(`web/workstatus.js:360-372` `showTip`, 연결 `:522-525`).
  3. 카드 자체의 제목은 2줄로 줄이고 끝을 "…"로 자릅니다(`web/workstatus.js:224-256` `fitLabel`과 줄 나누기). 이 잘림은 상세가 보완하는 대상입니다.
- **요구:**
  1. 상세에서 말줄임을 없애고 글자를 모두 보입니다. 서버의 80자 자르기(1번)도 상세에 전체 글이 가도록 바꿔야 합니다. 방식(전체 글을 따로 보내기 또는 자르는 길이 늘리기)은 구현 때 정합니다.
  2. 상세 높이 최대값은 글자 4줄 높이(`line-height` × 4)입니다.
  3. 4줄을 넘으면 그 영역에 세로 스크롤이 생깁니다. 가로로는 줄바꿈합니다.
  4. 상세는 지금 `pointer-events: none`이라 마우스로 스크롤할 수 없습니다. 스크롤할 수 있게 상세에 마우스를 올려도 닫히지 않도록 바꿔야 합니다.
- **개선 143과의 관계:** 서로 다른 화면과 다른 처리 방식입니다.
- **Android 앱(확인됨, 포함 여부 미정):** 앱 작업 상태 화면도 카드 제목을 2줄로 자르고(`android/app/src/main/kotlin/dev/zigmini/app/ui/WorkStatus.kt:586-596`, `maxLines = 2`, `TextOverflow.Ellipsis`), 아래 설명 줄을 1줄로 자릅니다(같은 파일 `:405-411`). 앱이 서버의 80자 메모를 그대로 보이므로 1번 잘림도 같습니다. 앱을 이 항목에 넣을지는 미정입니다.
- **미정:** 터치 기기(모바일 웹, 앱)에는 hover가 없습니다. 누르면 상세를 여는 방식 등이 필요한지 미정입니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.

### 169. 설치 마법사 흐름 정리: 언어 선택, OMO 전역 설치, OMO 로그인 안내와 확인

- **사용자가 정한 흐름(2026-10-21):** "마법사에서 언어 선택 기능 추가하고 bun으로 omo 전역에 설치하고, omo 실행해서 계정 로그인하라는 코멘트 보여주고 이렇게 정리하면 될듯". 정리한 단계 순서는 다음과 같습니다.
  1. 언어 선택: 시작 때 영어·한국어 중 하나를 고릅니다. 그 뒤 모든 안내를 고른 언어로 보입니다(아래 기존 내용).
  2. 엔진 설치: 지금처럼 게이트웨이 전용 엔진을 `<홈>/omo/<버전>`에 설치하고 `omo/current`를 겁니다.
  3. OMO 전역 설치와 로그인: `bun add -g omo-ai@<고정 버전>`으로 `omo` 명령을 PATH에 둡니다. "터미널에서 `omo`를 실행하고 `/login`으로 모델 계정에 로그인하세요"를 보여 줍니다. 마법사는 `auth.json`의 제공자가 1개 이상이 될 때까지 기다리거나 Enter로 다시 확인합니다. 로그인을 확인한 뒤 다음 단계로 갑니다(버그 172).
  4. Notion 토큰, 외부 접속 선택(도메인·Tailscale·LAN 또는 고르지 않음), 서비스 시작과 준비 대기.
  5. QR: 외부 접속을 골랐으면 앱 내려받기·폰 등록 QR을 보입니다. 고르지 않았으면 QR을 건너뛰고 "폰 앱을 쓰려면 `zigmini setup --access <tailscale|lan|domain>` 뒤 `zigmini pair --apk`, `zigmini pair`"를 안내합니다(버그 171). 나중에 외부 접속을 다시 고르는 곳은 개선 170에서 웹 설정·`status`·`doctor`에 둡니다.
- **전역 설치와 지금 엔진 설치의 차이(확인됨, 코드):** 지금 마법사는 `installStock`이 `bun add --cwd <임시 폴더> --exact --ignore-scripts omo-ai@<버전>`으로 엔진 폴더 안에만 설치합니다(`src/engine/install.ts:148-157`, `:274-286`). 필요하면 패치한 `<버전>-zgw`를 쓰고 `omo/current`로 고정합니다. 게이트웨이 브리지는 이 고정 엔진만 씁니다. 이 설치는 PATH에 `omo`를 두지 않습니다. 그래서 로그인 안내가 긴 `env OMO_CODING_AGENT_DIR=… <bun> <홈>/omo/current/node_modules/.bin/omo` 명령이 됩니다(`src/cli/setup.ts:145-149`).
- **둘 다 필요한가(판단):** 둘 다 둡니다. 게이트웨이 실행에는 고정 엔진(2단계)이 필요합니다. 전역 `omo`로 바꾸면 버전 고정과 zgw 패치가 깨집니다. 전역 설치(3단계)는 사용자가 `omo`를 쳐서 로그인하게 하는 용도입니다. 로그인 기록은 에이전트 폴더의 `auth.json`에 있으므로 두 설치가 같은 기록을 씁니다.
- **전역 설치의 주의점(확인됨/추정):** (1) 확인됨: 엔진은 `OMO_CODING_AGENT_DIR`로 에이전트 폴더를 받습니다(`src/engine/omo-ai.ts:68`). 전용 에이전트 폴더(`--agent-dir`)를 쓰면 전역 `omo`를 그냥 실행해서는 다른 폴더에 로그인됩니다. 이때는 같은 환경 변수를 붙인 명령을 안내해야 합니다. (2) 추정: 전역 버전은 고정 엔진과 같은 stock 버전으로 맞춥니다. 다르면 로그인 기록 형식이 어긋날 수 있습니다. (3) 추정: 이미 전역 `omo`가 있으면 덮어쓸지 물어야 합니다.
- **미정:** 로그인 확인을 기다릴 시간 상한, 로그인 없이 건너뛰기 허용 여부, 비대화 설치(`--non-interactive`)에서의 동작.

- **요구:** 설치 마법사(`zigmini setup`)를 시작할 때 영어와 한국어 중 하나를 고르고, 그 뒤 안내 문구를 고른 언어로 보입니다(2026-10-21 사용자 요청: 다른 환경에 설치해 보니 절차가 모두 한국어임).
- **현재(확인됨):** 마법사 문구는 `src/cli/setup.ts`, `src/cli/access.ts`, `src/cli/launchd.ts`, `src/cli/main.ts`(도움말) 등의 코드 안에 한국어 문자열로 바로 들어 있습니다. 언어 설정이나 번역표(i18n)는 없습니다.
- **개선 94와의 관계(확인됨):** 개선 94는 문서(`README.md`, `docs/operator.md` 등)를 영어 기본·`.ko.md` 한국어 판으로 나눈 것입니다. CLI 문구는 바꾸지 않았습니다. 문서 문장을 그대로 가져다 쓸 수는 없고, CLI 문구를 메시지 표로 모은 뒤 영어 판을 새로 써야 합니다. 설치 안내 문서는 이미 영어가 있으므로 마법사 첫 화면에서 영어 문서 위치를 안내할 수는 있습니다.
- **미정:** 고른 언어를 저장할지(예: 설정 파일), `--lang` 옵션을 둘지, 웹·앱 화면까지 넓힐지.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `src/cli/setup.ts:201-242`(외부 접속 단계 문구), `:312`(완료 문구), `src/cli/launchd.ts:329-342`. 작업 6f632d5b.
- **수정(작업 52bc2c74, 2026-10-21):** 브랜치 `feat/setup-wizard-52bc2c74`. **상태:** 수정 완료·배포 대기(다음 beta).

### 174. 설치 마법사 끝에서 터미널 QR 대신 웹 설정 QR 안내

- **요구(2026-10-21 사용자):** "터미널은 폰트나 이런저런 이유로 깨져서 카메라로 인식이 안됨, 이걸 터미널에서 굳이 띄우지말고 웹에서 설정 들어가서 찍으라는 안내로 변경해."
- **수정:** `zigmini setup` 끝에서 QR을 그리지 않고 http://127.0.0.1:<웹 포트> 의 '설정' → '앱 내려받기'·'기기 등록'에서 찍으라고 안내합니다. 외부 접속이 없으면 `zigmini setup --access <tailscale|lan|domain>` 안내를 먼저 보입니다. `zigmini pair`, `zigmini pair --apk`는 그대로 둡니다.
- **담당:** 작업 52bc2c74. **예정 버전:** 다음 beta. **상태:** 수정 완료·배포 대기.

### 170. 설치 뒤 외부 접속(도메인·Tailscale·LAN) 다시 고르기를 쉽게 찾게 하기

- **요구:** 설치 때 외부 접속을 고르지 않았을 때, 나중에 도메인·Tailscale·LAN을 다시 고르는 기능이 필요합니다(2026-10-21 사용자 요청).
- **현재(확인됨):** 기능은 이미 있습니다. `zigmini setup --access tailscale`, `zigmini setup --access lan`, `zigmini setup --access domain --domain https://<주소>`로 언제든 바꿉니다. 옵션 없이 `zigmini setup`을 다시 돌리면 저장된 선택이 없을 때 다시 묻습니다. 다만 고르지 않았을 때 안내는 마법사 한 줄("폰은 나중에 `zigmini setup --access`로 엽니다")과 도움말뿐입니다. 웹 설정 화면에는 바꾸는 곳이 없습니다.
- **개선 내용(안):** (1) 웹 설정 화면에 외부 접속 선택·변경 추가. (2) `zigmini status`·`doctor`에 현재 외부 접속과 바꾸는 명령 표시. (3) 문서에 "나중에 외부 접속 바꾸기" 절 추가. 범위는 미정입니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `src/cli/setup.ts:201-230`(외부 접속 단계, 214행 안내), `src/cli/main.ts:45-46`(도움말 `--access`), `src/cli/access.ts:12`(선택지). 작업 6f632d5b.

### 173. 앱 작업 상태 화면(설정창)에서 게이트웨이 목록을 눌러 채팅 수동 전환

- **요청(사용자, 2026-10-21):** "앱 설정창에서 게이트웨이 목록 클릭해서 채팅창 수동전환도 가능하게 기능 추가해." 설정창은 채팅 헤더의 지그(작업 상태 보기)를 누르면 채팅 대신 보이는 작업 상태 화면(`UiState.statusOpen`)입니다.
- **개선 내용:** 작업 상태 화면 위쪽에 게이트웨이 목록(아이콘, 이름, 지금 쓰는 게이트웨이의 연결됨·연결 끊김)을 보입니다. 다른 항목을 누르면 연결 화면과 같은 `AppModel.selectGateway`로 전환하고, 전환이 작업 상태 화면을 닫습니다. 지금 쓰는 항목을 누르면 아무것도 하지 않습니다. 게이트웨이가 1개이면 고를 것이 없으므로 목록을 숨깁니다. 다른 게이트웨이의 채팅 연결 상태는 앱이 갖고 있지 않아 "눌러서 전환"으로 보입니다.
- **영향 범위:** Android 앱만. 연결 관리 화면, 알림 탭 전환은 그대로입니다.
- **담당:** 작업 abcf5ade. **예정 버전:** 다음 beta. **상태:** 수정 완료·배포 대기.
- **근거:** `android/app/src/main/kotlin/dev/zigmini/app/ui/StatusGateways.kt`, `StatusGatewaysScreenTest`, `StatusGatewaysGuardTest`, `StatusGatewaysMutationTest`.

### 175. 웹 설정과 앱 작업 상태에서 앱 알림 수준 선택

- **요청(2026-10-21):** "확인함 알림만"(기본), "모든 답장 알림"(확인함 포함) 두 가지를 웹과 앱에서 고릅니다.
- **증상:** 확인함 알림만 받을지 에이전트의 완성 답장마다 받을지 선택할 공통 설정이 필요합니다.
- **원인(확인됨):** 기존 앱 알림에는 확인 요청 경로만 있고 개별 main·작업 답장을 선택하는 공통 설정이 없었습니다. 작업 답장은 main 채팅과 별도 네이티브 경로를 사용합니다.
- **범위:** 게이트웨이별 영속 설정, 웹 설정, Android 작업 상태 화면. main·작업의 개별 완성 답장을 한 번씩 알립니다. 사용자 메시지와 스트리밍 조각은 제외합니다. 일정·외부 명시 알림과 진동 전용 정책은 유지합니다.
- **구현:** 게이트웨이 DB에 두 모드와 답장 식별·기기별 수신 확인을 저장합니다. 웹과 앱은 같은 API와 변경 이벤트를 사용합니다. 완료된 작업의 마지막 답장도 재시작 후 복구합니다. 앱은 게이트웨이별 처리 기록으로 재전송의 중복 진동을 막습니다.
- **담당:** 작업 48a3b820. **예정 버전:** 다음 beta. **상태:** 수정 완료·배포 대기.
- **근거:** `src/reply-notifications.ts`, `web/notifications.js`, `android/app/src/main/kotlin/dev/zigmini/app/ui/NotificationSettings.kt`. 검증 근거는 `.omo/evidence/notification-level-48a3b820/`에 기록합니다.

### 181. 기본 공통 규칙과 매 요청 공통 규칙을 나누고 ASD-STE100 원칙 적용

- **증상:** 설치별 규칙에만 있는 명확한 글쓰기 원칙은 다른 설치의 에이전트에 전달되지 않습니다.
- **원인(확인됨):** 패키지의 `assets/agent/gateway-rules.md`에 ASD-STE100 글쓰기 원칙이 없었습니다. 설치별 `rules.md`는 패키지에 포함되지 않습니다.
- **개선 내용:** 짧은 능동문, 문장마다 핵심 사실이나 행동 하나, 명시적인 주체·대상·행동, 같은 명칭, 전문 용어·약어 설명, 실행 순서와 선행 조건을 공통 규칙에 적습니다. 결과와 계획, 완료·미완료·차단 원인·다음 행동, 사실과 추정을 구분합니다. 허가·확인·변경은 주체와 대상을 명시합니다.
- **요청별 규칙:** 기본 공통 규칙과 별도 파일인 `assets/agent/gateway-request-rules.md`에서 관리합니다. 현재 내용은 ASD-STE100 작성 원칙을 따르라는 항목 하나입니다. 사용자 응답용 모델 요청마다 한 번 적용하고 대화 기록에는 별도 메시지로 저장하지 않습니다. 도구 후속 요청, 새 턴과 재시도에서도 누적되지 않도록 구현·검사합니다. 내부 압축이나 다른 목적의 호출에는 넣지 않습니다.
- **로딩과 전달:** 두 파일은 확장 초기화 때 독립적으로 읽습니다. 기본 규칙은 이후 요청에도 시스템 지시문의 바탕으로 유지합니다. 요청 규칙은 기존 `before_provider_request` 훅에서 응답 생성 요청에만 붙입니다. 기존 세션에서 파일을 즉시 다시 읽지 않습니다.
- **엔진 조건:** `5.1.35-zgw.5` 후보는 기존 `streamKind`를 요청 훅으로 전달하고 Claude 구독의 최종 SDK 옵션에도 같은 훅을 연결합니다. GPT/OpenAI 지시문과 Claude full·preset·override 모드를 처리합니다. Claude 요청 지시문은 `snapshot: false`로 저장하지 않습니다.
- **영향 범위:** 모든 설치의 main 답변, 작업 보고, 프리코멘트와 확인함 질문. 사용자가 요청하거나 설정한 언어를 사용하며, 특정 언어나 개인 설정을 공통으로 강제하지 않습니다.
- **적용 조건:** 해당 릴리스를 설치하고 새 세션이 공통 규칙을 읽은 뒤 적용합니다. 그 전에는 기존 설치별 글쓰기 원칙을 유지합니다. 설치 후에는 중복된 ASD-STE100 안내만 수동으로 지울 수 있으며 응답 언어와 다른 개인 설정은 유지합니다. 자동 재작성은 하지 않습니다.
- **담당:** 작업 d7b6cc2e. **예정 버전:** 다음 배포(번호 미배정). **상태:** 수정 완료·배포 대기.
- **근거:** `assets/agent/gateway-rules.md:22`, `src/agent-rules.ts:41`, `src/agent-request-rules.ts`, `host/omo-bridge/task-control.ts`, `host/omo-check/patches/omo-5.1.35-request-rules.patch`. 운영 설명은 `docs/operator.md`와 `docs/operator.ko.md`의 에이전트 규칙 파일 절이며, 검사 증거는 `.omo/evidence/shared-writing-181/`입니다.

### 231. 형식 검증 도구 도입 검토

- **요청(2026-10-30 사용자):** "지금 정리해준 형식 검증에 대한 툴 내용을 나중에 포함할 수 있게 패치 예정이나 리드미 중 적절한 곳에 추가해." 아직 도입 전의 개선 후보이므로 이 절에 적습니다.
- **내용:** 형식 검증(formal verification)은 설계나 코드가 규칙을 지키는지 수학적으로 검사하는 방법입니다. 테스트는 고른 입력만 확인하지만, 형식 검증은 가능한 모든 경우를 탐색하거나 증명합니다. 도구별 특징은 다음과 같습니다.

  | 도구 | 용도 | 특징 | 난이도 | 비용·라이선스 |
  |---|---|---|---|---|
  | TLA+(TLC·Apalache) | 동시 실행 설계 검사 | 모든 실행 순서를 탐색하고, 반례를 단계별로 보입니다 | 중간 | 무료. TLA+ 도구(TLC) MIT, Apalache Apache 2.0 |
  | Lean 4 | 수학·순수 함수 증명 | 엄격하고 AI 도구와 잘 맞습니다 | 높음 | 무료. Apache 2.0 |
  | Coq(Rocq) | 완전 증명과 코드 추출 | 증명한 코드를 다른 언어로 추출합니다 | 매우 높음 | 무료. LGPL 2.1 |
  | Z3 | SMT 자동 풀이기 | 조건식의 해나 반례를 자동으로 찾습니다 | 낮음~중간 | 무료. MIT |
  | Dafny | 코드와 명세의 자동 검증 | 검증한 코드를 JS 등으로 변환합니다 | 중간 | 무료. MIT |
  | Alloy | 데이터·관계 규칙의 반례 탐색 | 작은 범위에서 규칙 위반 예를 자동으로 찾습니다 | 낮음 | 무료. MIT |

  SMT 풀이기는 논리식이 성립하는 값을 찾거나 성립하지 않음을 보이는 프로그램입니다.
- **이 프로젝트의 적용 후보:**

  | 도구 | 후보 대상 |
  |---|---|
  | TLA+ | 에이전트 지식 폴더 잠금과 세션 교체 잠금 인계, 대화 요약과 새 세션 교체, 작업 명령 전달과 재시작 복구, 무거운 명령 슬롯 상한, 앱 재연결과 메시지 순서 |
  | Alloy | 에이전트 정의 규칙, 공통 기본값 덮어쓰기 순서, 쓰기 가능 폴더 권한 |
  | Z3 | 경로 검사와 보안검사 패턴의 빈틈 |
  | Dafny | 경로 검사, 메모 상한 같은 작은 핵심 함수. 변환된 코드의 가독성 때문에 신중히 씁니다 |
  | Lean 4·Coq | 현재 권장하지 않습니다 |

- **새 프로젝트의 선택 기준:** 동시 실행 설계는 TLA+, 데이터와 권한은 Alloy, 틀리면 안 되는 작은 함수는 Dafny 또는 Lean 4, 규칙 엔진은 Z3를 씁니다.
- **비용:** 도구는 모두 무료입니다. 실제 비용은 모델 작성·유지 시간과 AI 사용량입니다.
- **권장 순서:** TLA+를 먼저 도입하고, 다음에 Alloy를 도입합니다.
- **근거:** 라이선스는 2026-10-30에 각 공식 GitHub 저장소의 라이선스 파일로 확인했습니다(`tlaplus/tlaplus` MIT, `apalache-mc/apalache` Apache-2.0, `leanprover/lean4` Apache-2.0, `rocq-prover/rocq` LGPL-2.1, `Z3Prover/z3` MIT, `dafny-lang/dafny` MIT). Alloy(`AlloyTools/org.alloytools.alloy`)의 `LICENSE` 파일은 Apache 2.0 본문을 담고 있지만, 첫 줄에 "아직 유효하지 않고 현재 코드는 MIT"라고 적혀 있습니다. 그래서 MIT로 적고, 도입할 때 다시 확인합니다.
- **영향 범위:** 설계 검사용 모델 파일과 개발 절차만 추가됩니다. 제품 코드와 운영 동작은 바뀌지 않습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.

### 257. 터미널 CLI 출력의 영어·한국어 선택(개선 253에서 뺀 범위)

- **배경:** 개선 253은 서버가 보내는 고정 문구만 번역했고, 터미널 CLI 출력(`src/cli/**`, `src/update/cli.ts`)은 범위에서 뺐습니다. 2026-11-01 확인함 질문이 30분 동안 답을 받지 못해 권장안대로 정했습니다: 지금은 기록만 하고, 1.0.0-beta.1 배포 뒤 다음 버전에서 고칩니다.
- **이미 두 벌인 것(확인됨, 코드):** 설치 마법사(`zigmini setup`)와 도움말·권한 안내·옵션 오류는 `src/cli/messages.ts`의 영어·한국어 문구표(`message()`)를 씁니다. 동의·엔진 라이선스 모듈의 한국어 출력은 `localize()`가 영어로 바꿉니다. 이 문구표를 쓰는 파일은 `setup.ts`, `access.ts`, `launchd.ts`(일부), `main.ts`, `pair.ts`입니다.
- **아직 한국어 한 벌인 것(확인됨, 코드):** `zigmini doctor`의 상태 표시("정상"·"이상"·"경고" 등)와 점검 설명(`src/cli/doctor.ts`, 한국어 줄 43개), `zigmini rotate-main`의 도움말과 결과(`src/cli/rotate-main.ts`, 45개), `zigmini migrate`의 안내(`src/cli/migrate.ts`, 45개), `launchd.ts`의 옛 실행 방식 거부·`config.env` 형식 오류(26개), `zigmini update`의 옵션 오류와 결과 줄(`src/update/cli.ts`, 15개). 줄 수는 주석을 뺀, 한글이 들어 있는 줄입니다.
- **언어 결정 차이(확인됨, 코드):** CLI는 `language` 파일이 없으면 `LC_ALL`·`LC_MESSAGES`·`LANG`을 보고 한국어를 고를 수 있습니다(`src/cli/messages.ts`의 `resolveLanguage`). 서버는 파일이 없으면 영어입니다(개선 253). 고칠 때 두 규칙을 맞출지 정합니다.
- **방법(제안):** 남은 문구를 `src/cli/messages.ts` 문구표로 옮기고, 각 명령은 `resolveLanguage`로 언어를 고릅니다. 기계가 읽는 값(`ok=`, `rolledBack=` 같은 결과 키), 로그, 엔진에 보내는 글은 바꾸지 않습니다. `doctor` 출력을 읽는 스크립트나 테스트가 한국어 표시에 기대는지 먼저 확인합니다.
- **담당:** 미배정. **예정 버전:** 1.0.0-beta.1 배포 뒤 다음 버전. **상태:** 미착수(기록만).
- **근거:** 개선 253의 "뺀 범위", `src/cli/messages.ts:1-168`, `src/cli/doctor.ts:26`, `src/cli/rotate-main.ts:42`, `src/cli/migrate.ts:27`, `src/cli/launchd.ts:32`, `src/update/cli.ts:32`. dev `013d7d02` 기준.

## 운영 메모 (제품 버그 아님)

### npm 이전 뒤에도 설정이 옛 세션 폴더와 개발 체크아웃을 가리킴

- **상황(확인됨, 읽기 전용):** 이 맥의 `~/.zigmini/config.env`와 새 plist에 `ZGW_OMO_SESSION_DIR=~/.zigmini-gateway/omo-agent/sessions`와 `ZGW_OMO_CHECK_CWD=~/Developer/zigmini-gateway`가 있습니다.
- **세션 폴더(의도된 설계, 확인됨):** `zigmini migrate`가 일부러 옛 경로를 씁니다(`src/cli/migrate.ts` 머리말 "the OMO session folder keeps its old absolute path because the DB stores it", `configUpdates`의 `ZGW_OMO_SESSION_DIR`). DB는 작업마다 세션 파일의 절대 경로를 저장합니다(`src/store.ts`의 `sessionPath`, 새 작업은 `src/work.ts`에서 `sessionDir` 아래에 만듦). 그래서 `~/.zigmini-gateway/omo-agent/sessions`를 지우면 지금 작업과 모든 지난 작업의 세션 기록을 잃습니다. 이 폴더는 지우지 않습니다. 새 홈으로 옮기려면 DB의 경로까지 바꾸는 별도 이전 도구가 필요합니다(미착수, 사용자 결정).
- **검증 cwd(의도된 설계, 확인됨):** `ZGW_OMO_CHECK_CWD`는 compose의 기본값(`compose.yaml:16`)에서 왔고, OMO 버전 사전 검증 작업의 작업 폴더입니다(`src/main.ts`의 `OmoCheckScheduler`, `src/omo-check.ts`). 이 작업은 저장소의 `host/omo-check/patches/README.md` 절차를 따르므로 개발 체크아웃이 필요합니다. 체크아웃을 지우면 그 검증 작업만 실패합니다. 게이트웨이 실행에는 영향이 없습니다.
- **PATH:** 버그 98입니다.
- **근거:** 작업 3204d80e의 코드 확인(dev `9bbd77c`).

### 맥 adb 서버(포트 5037)로 무선 페어링·연결이 실패함

- **증상:** 맥에서 2026-09-26부터 떠 있는 adb 서버(포트 5037)는 휴대폰 무선 페어링·연결에서 `No route to host` 또는 `protocol fault`로 실패합니다. 작업 셸에서 띄운 별도 서버(`adb -P 5038`)는 성공합니다.
- **원인:** 추정. macOS 로컬 네트워크 권한(미확인).
- **현재 우회:** `android/README.md`의 별도 포트 adb 서버 절차(`adb -P 5038`)를 씁니다. 쓴 5038 서버는 작업 뒤 끕니다.
- **근거:** 배포 작업 837b46be, 릴리스 작업 2eb14a0d, 앱 설치 작업 9368a061 보고.
