# 버그 968: 엔진이 원래 OMO의 업데이트를 안내함 (작업 9bc7933e, 2026-12-31 KST)

패치는 `host/omo-check/source/omo/updated-with-zigmini.patch`입니다. 엔진은 아직 묶지 않았습니다. 작업 310cfef5가 버그 965와 함께 한 번만 묶습니다.

## 시험 방법

- 임시 폴더에 엔진 설치를 흉내 냅니다. 실행 파일은 엔진 원본에 패치를 붙인 진짜 파일입니다.
- 가짜 npm이 모든 요청에 5.1.190을 답하고, 요청 주소를 적습니다. 우리 엔진은 5.1.188입니다.
- `npm`, `bun` 같은 설치 프로그램은 불린 내용만 적는 가짜입니다.
- 홈도 임시 폴더입니다. 실제 npm, 인터넷, `~/.zigmini`, `~/.omo`는 쓰지 않습니다.
- `current` 링크가 있는 설치(맥)와 없는 설치를 따로 봅니다. 윈도우에서 엔진은 링크가 없는 설치와 같은 길로 갑니다(`versioned-install.js:33`).

## 고치기 전과 뒤

| 명령 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 터미널 화면의 새 버전 확인 | npm을 읽고 5.1.190을 새 버전으로 봄 | npm을 읽지 않고 새 버전도 없음 |
| `omo update`(맥) | npm을 읽고 `bun install`을 시작함. 종료 코드 1 | 안내만 보여 줌. 파일이 바뀌지 않음. 종료 코드 1 |
| `omo update`(링크가 없는 설치) | npm을 읽고 `npm i -g omo-ai@5.1.190`을 시작함 | 위와 같음 |
| SDK의 `install.update` | npm을 읽고 설치를 시작함 | 오류 `unsupported`와 같은 안내 |
| `omo doctor` | `Latest: 5.1.190`, `Update: npm i -g omo-ai@beta` | `Update: zigmini update` |
| 파일이 빠진 엔진 | `reinstall with: npm i -g omo-ai@beta` | `zigmini stop`, `~/.zigmini/omo` 삭제, `zigmini setup` |

## 뮤테이션

- 새 시드 1278748397: 변이 5개를 모두 잡음(`mutation/engine-source-omo-updated-with-zigmini-seed1278748397.json`).
- 후보 16개 전부(시드 1835425352): 모두 잡음(`mutation/engine-source-omo-updated-with-zigmini-seed1835425352.json`).
- 첫 실행(시드 857339137의 5개, 시드 1054622562의 16개)도 모두 잡았습니다. 그 뒤 엔진 형식 검사 때문에 `update()`의 받는 값을 고쳐서 다시 돌렸습니다. 위의 두 파일은 다시 돌린 결과입니다.
- 제외한 변이는 없습니다.

## 묶은 엔진에서 확인할 것 (310cfef5)

아래는 엔진을 묶은 뒤에만 확인할 수 있습니다. 홈, 포트, launchd 접두사, `BUN_INSTALL`을 운영과 나눈 격리 설치에서 합니다.

1. `omo`를 터미널에서 띄웁니다. 가짜 npm이 더 높은 버전을 답하게 합니다. "Update Available" 상자가 없고 `omo-ai`의 dist-tags 요청도 없어야 합니다. 가짜 npm은 `BUN_OPTIONS=--preload=<fetch를 바꾸는 파일>`로 넣습니다.
2. `omo update`, `omo update --dry-run`, `omo update --help`를 실행합니다. 두 언어의 안내가 나오고 종료 코드가 1이어야 합니다. `omo` 폴더의 파일은 바뀌지 않아야 합니다.
3. 묶은 `omo-ai/sdk`에서 `createOmoSdk().install.update()`를 부릅니다. 표시(`PI_CODING_AGENT`, `AI_AGENT`, `CI`)가 없으면 `unsupported`, 있으면 `sender_not_allowed`여야 합니다.
4. `omo doctor`를 실행합니다. `Update: zigmini update`가 나오고 `Latest`가 없어야 합니다.
5. 묶은 `omo-ai`에서 `omo-ai@beta`를 찾습니다. `plugin/extensions/omo-onboarding-scan.js`와 `bin/lib/package-paths.js`에 없어야 합니다. 변경 기록(`plugin/CHANGELOG.md`)에는 남습니다.
6. 엔진 사본에서 `plugin/runtime`의 파일 하나를 지우고 그 기능을 부릅니다. 안내에 `zigmini stop`으로 시작하는 순서가 나와야 합니다.
7. 실제 윈도우에서 2번을 한 번 확인합니다.
