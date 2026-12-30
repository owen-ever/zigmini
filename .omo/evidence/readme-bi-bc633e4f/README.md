# 개선 935: 리드미를 연보라 BI에 맞게 새로, 짧게 쓰기 (작업 bc633e4f)

바탕: 이번 배포의 마지막 코드 `da9a45ef8`(가지 `feat/last-four-4e3c382b`). 제품 코드는 바꾸지 않았습니다. 두 번째 시안은 `efc03a2d4`, 세 번째 시안은 `8ee20aa3f`입니다.

## 길이

같은 방식으로 잰 한국어판의 보이는 글자 수입니다(공백, 태그, 주소를 뺌).

| 판 | 글자 수 | 그림 |
|---|---|---|
| 공개된 것(`origin/main`) | 4,309 | 6 |
| 두 번째 시안 | 4,376 | 8 |
| 세 번째 시안 | 1,372 | 3 |
| 네 번째 시안 | 1,411 | 4 |

## 리드미에서 옮기거나 지운 것

| 내용 | 한 일 | 지금 있는 곳 |
|---|---|---|
| 문제 알리기, 보안 문제 신고, 기여 | 옮김 | `docs/operator.md`의 "Reporting problems and contributing" |
| 음성 모델의 이름 | 옮김 | `docs/setup.md`의 "Voice" |
| 작동 방식: 게이트웨이, 브리지, 엔진, 포트 | 지움 | `docs/operator.md`의 첫 절과 "Architecture" |
| 보안검사가 찾는 값, `zigmini scan` | 지움 | `docs/setup.md`의 "Security check", `docs/security-check.md` |
| Git 보안검사 가드, 헤비슬롯, 예약 실행의 스크립트 | 지움 | `docs/manual.md`의 2.8 |
| 고장 카드 | 지움 | `docs/manual.md`의 2.7 |
| 폰의 접속 방식, 등록, 알림 | 지움 | `docs/setup.md`의 "External access"와 "Phone registration", `docs/manual.md`의 4 |
| Bun, Git for Windows, 지원하지 않는 컴퓨터, 윈도우에서 안 되는 것 | 지움 | `docs/setup.md`, `docs/setup-windows.md` |
| 라이선스의 자세한 글 | 지움 | `NOTICE`, `THIRD_PARTY_NOTICES.md` |
| 프로젝트 상태(베타) | 지움 | `docs/operator.md`의 "Versions" |

대화가 AI 회사로 간다는 것은 읽는 사람에게 중요해서 리드미에 한 줄로 남겼습니다.

## 확인한 것

| 확인 | 방법 | 결과 |
|---|---|---|
| 문서를 읽는 시험 | `bun test`로 `test/doc-tests.json`의 여섯 파일 | 102개 통과, 0개 실패 |
| 그림 파일이 있는지 | `test/unit/doc-links.test.ts`가 `<img src>`와 `<source srcset>`도 읽음. 없는 그림 두 개를 넣은 자료에서 둘 다 찾음 | 통과 |
| npm 페이지 | `zigmini`와 `better-auth`의 실제 npm 페이지를 읽음(2026-12-30 18:02 KST) | `img`의 상대 주소는 GitHub 주소로 바뀜. `picture`와 `source`의 전체 주소는 그대로 남음 |
| GitHub에서 보이는 모습 | 로그인하지 않은 새 프로필의 headless Chrome으로 공개 저장소의 페이지를 열고, 글 자리에 이 리드미를 넣어 찍음. 로그인한 브라우저는 화면에 계정이 나와서 쓰지 않음 | 두 언어, 밝은 화면과 어두운 화면에서 봄 |

## 소개 영상

`docs/images/intro.gif`는 작업 d01d1008이 만든 `zigmini-intro.gif`와 같은 파일입니다(6,487,117바이트, sha256 `a7c8827683e43d8582f85d324131467caa9607bfff7a90c67784d587a7d7ef6d`). "이렇게 씁니다"의 그림을 대신합니다. 쓰지 않게 된 `flow-*.svg` 네 장은 지웠습니다.

`npm pack --dry-run`의 목록에는 이 파일이 없습니다. `package.json`의 `files`가 `docs/`에서 매뉴얼 두 개만 넣습니다. npm은 `img`의 상대 주소를 GitHub 주소로 바꾸므로, npm 페이지에서는 main에 머지된 뒤부터 보입니다.

움직임은 두 언어, 밝은 화면과 어두운 화면, 컴퓨터 폭(1280)과 폰 폭(390)에서 확인했습니다(2026-12-30 22:14 KST). 3.5초마다 영상 자리만 찍어 견줬고, 여덟 곳 모두 장면이 서로 달랐습니다. 영어판의 밝은 화면에서는 여섯 장면을 눈으로 보았습니다.

## 화면 사진

화면 그림 하나에 웹의 작업 현황과 폰의 확인함을 겹쳤습니다. 화면 속의 이름과 일은 지어낸 것입니다. 웹은 `test/preview/pages-server.ts`의 화면이고, 폰은 앱의 `ZigApp`을 그린 것입니다. 폰은 작업 상세의 자리를 가립니다.

| 그림 | 찍은 코드 | 까닭 |
|---|---|---|
| 영어, 웹 부분 | `da9a45ef8` | 938이 상태 이름을 바꿈: In progress, Not responding, Done |
| 한국어, 웹 부분 | `75f782c65` | `da9a45ef8`로도 찍어 견줌. 다른 곳은 움직이는 지그와 번개, 활동 시각뿐이라 바꾸지 않음 |
| 두 언어, 폰 부분 | `75f782c65` | 938이 바꾼 확인함의 글("In progress", "Done")은 이 사진에 나오지 않음. 아래 메뉴의 크기와 간격은 그대로임(`Frame.kt`의 `BAR_ITEM`) |

리드미에는 대화 화면 사진이 없습니다. 그래서 936과 937(대화의 프로필과 시각)이 바꾼 모습은 나오지 않습니다. 왼쪽 메뉴의 작은 프로필에 입이 없는 것은 `web/DESIGN.md`가 정한 모습입니다.

## 지그의 모습 그림

운영자가 세 번째 시안에 그림 하나를 더 넣어 달라고 했습니다. 두 번째 시안의 그림을 되살렸습니다. 한국어 그림은 `efc03a2d4`의 것과 같은 파일이고, 영어 그림은 이름 세 개만 바꿨습니다: Running은 In progress, Completed는 Done, Not connected는 Disconnected.

그림의 이름 여덟 개를 `c0a6756f4`의 사전과 견줬습니다. 일곱 개는 `web/i18n/workstatus.js`의 상태 이름과 같고, Disconnected는 `web/i18n/insight.js`의 `workpage.offline`과 같습니다.

## 찾아서 고친 결함

대표 그림의 별이 투명한 상태에서 모이기 시작했습니다. 움직임의 첫 장면만 나오는 곳에서는 지그가 없는 로고가 보였습니다. 지금은 지그의 점 대부분과 얼굴이 처음부터 제자리에 있고, 나머지 별만 자리를 옮깁니다.

## 배포와 함께 맞아야 하는 문장

작업에 직접 말하기(883, 928), 화면 사진의 별 지그(934), 영어 상태 이름(938)은 아직 배포되지 않았습니다. 이 리드미는 그 기능이 든 배포와 함께 main에 들어가야 합니다.
