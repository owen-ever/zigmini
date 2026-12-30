# `bun run test:all`이 `android/`에서 읽는 것 (작업 f4f8f4e3, 2026-12-30)

앱만 고치는 수정이 늦게 끝나므로, 서버와 웹의 수정을 모은 커밋 T에서 `test:all`을 먼저 돌립니다. 나머지 앱 수정을 합친 마지막 커밋 F에서 무엇을 다시 돌려야 하는지 정하려고 이 목록을 만들었습니다.

## 찾은 방법

- `test/unit`, `test/contract`, `test/fixtures`, `test/preload.ts`, `scripts/`의 코드에서 `android/`, 나눠 적은 `"android"`, `.kt`, `ScreensStrings`, `build.gradle`을 찾고, 한 줄씩 읽어 실제 저장소의 파일을 읽는 것만 남겼습니다. 임시 폴더에 지어낸 `android/`를 만드는 테스트와 사용자 에이전트 글자는 뺐습니다.
- 저장소 전체를 훑는 테스트는 `ls-files`, `Glob`, `readdirSync`로 찾았습니다.
- 테스트를 돌리며 연 파일을 추적하지는 않았습니다. 코드로만 찾은 목록입니다.

## 정해진 파일을 읽는 테스트

| 파일 | 읽는 테스트(`test/unit/`) |
|---|---|
| `android/build.sh` | `android-build-lock`, `android-ci-parity`, `android-docker-preflight`, `android-mutation-evidence`, `android-release-signing` |
| `android/app/build.gradle.kts` | `android-release-signing` |
| `android/core/src/test/resources/diagram-conformance.json` | `diagram-format`, `diagram-web` |
| `android/core/src/test/resources/compaction-envelopes.json` | `hub` |
| `android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt` | `agent-tool-copy` |
| `android/core/src/main/kotlin/dev/zigmini/core/strings/AppStrings.kt` | `enroll-web` |

## 넓게 읽는 테스트

| 읽는 것 | 테스트(`test/unit/`) |
|---|---|
| 앱의 글 폴더 전체(`android/core/.../strings/`) | `version-particle` |
| 앱의 제품 코드 전체(`android/app/src/main`, `android/core/src/main`), 저장소의 모든 추적 파일, 닿는 모든 커밋 | `private-strings`(개인정보와 비밀 값 검사) |
| 추적하는 스크립트 파일(`android/`에서는 `*.kts`와 `*.sh`) | `no-real-trash` |
| 추적하는 모든 문서(`android/*.md`)와 그 링크 | `doc-links` |
| 추적하는 파일의 목록과 코드가 문서를 가리키는 곳 | `doc-tests` |

앱의 화면 코드를 읽는 것은 `private-strings` 하나입니다. 코드가 하는 일을 보지 않고, 개인정보와 비밀 값이 있는지만 봅니다. 계약 테스트(`test/contract`)는 `android/`의 파일을 읽지 않습니다. 타입 검사는 `src`, `test`, `host`만 봅니다.

## F에서 하는 것

`git diff --name-only T F`로 바뀐 파일을 보고, 맞는 줄을 모두 합니다.

| 바뀐 것 | F에서 하는 것 |
|---|---|
| `src/`, `host/`, `web/`, `scripts/`, `assets/`, `package.json`, 설정 파일 | `test:all`을 처음부터 다시 |
| `test/`의 테스트 파일(`*.test.ts`, `*.guards.ts`)만 | 바뀐 파일과 그것을 import하는 테스트 파일 모두, 그리고 타입 검사. 바뀐 뮤테이션 테스트는 새 시드로 다시 |
| `test/fixtures`처럼 여러 테스트가 함께 쓰는 파일 | 그것을 쓰는 테스트 파일 모두. 가리기 어려우면 `test:all`을 다시 |
| 문서 | `test/doc-tests.json`의 테스트 |
| 무엇이든(늘) | 위의 두 표에 있는 테스트 15개 파일 모두, 그리고 모든 뮤테이션 테스트가 대상 코드를 찾는지 한 번 |

`test:all`은 도는 동안 폴더의 파일이 바뀌면 실패합니다(`scripts/tree-check.ts`). 그래서 T만 담은 폴더에서 돌리고, 앱 수정은 다른 폴더에서 합칩니다.
