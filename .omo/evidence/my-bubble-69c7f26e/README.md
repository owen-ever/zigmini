# 개선 963의 증거: 내 말풍선에 마크다운을 적용하고, 친 글자를 그대로 지키기

작업 69c7f26e, 2026-12-31 KST. 기준은 origin/dev `0ae61a9df`입니다. 이 작업은 dev에 머지하지 않습니다. 전체 시험(`test:all`)과 Android 전체 시험은 다음 버전의 묶음에서 한 번 돌립니다.

## 원인

| 자리 | 고치기 전 | 근거 |
|---|---|---|
| 앱 채팅, 앱 작업의 대화 | 친 글자를 그대로 보임 | `ChatScreen.kt`의 `Bubble`이 `rememberTyped`(`Theme.kt`)를 씀 |
| 웹 채팅, 웹 작업의 대화 | 마크다운으로 보이지만 답의 규칙을 써서 글자가 사라짐 | `web/app.js`의 `textBlock`이 첫 버전부터 `renderMessage`를 부름 |

일부러 뺀 까닭의 기록은 커밋, CHANGELOG, 노트, 매뉴얼에 없습니다.

## 확인한 것

| 확인 | 방법 | 결과 |
|---|---|---|
| 웹 새 시험, 고치기 전 규칙 | `web-red.ts` | 9개 중 6개 실패 (`web-red.txt`) |
| 웹 새 시험, 고친 뒤 | `web-red.ts` | 9개 모두 통과. 공유 시험 표 63개와 XSS 시험이 들어 있음 |
| 앱 화면 시험, 고치기 전 코드 | `run-app.sh` | 13개 중 12개 실패. 그중 5개는 새 태그가 옛 코드에 없어서 실패함. 통과한 1개는 전에도 되던 동작(마크다운이 아닌 글자는 친 그대로) |
| 앱 시험, 고친 뒤 | `run-app.sh … around` | 첫 실행: 30개 클래스 332개 중 331개 통과. 실패한 1개는 시험의 준비가 잘못되어 두 시험으로 나눠 고침 |
| 앱 화면 시험과 규칙 시험, 다시 | `run-app.sh` | 화면 시험 13개와 규칙 시험 10개 모두 통과. 첫 실행 뒤로 제품 코드는 바꾸지 않음 |
| 앱 화면 그림, 고치기 전과 뒤 | `run-app.sh` | 344, 416, 884폭과 두 배 글자, 밝은 테마와 어두운 테마, 작업의 대화. 말풍선 밖으로 나간 것 없음 |
| 타입 검사 | `bun run typecheck` | 통과 |
| 웹 단위 시험(웹, 문서, 도식 관련 106개 파일) | `bun test` | 1,919개 통과, 실패 0개 |
| 웹 화면, 고치기 전과 뒤 | `web-shots.ts` | 그림 16장. 360, 884, 1440폭에서 말풍선 밖으로 나간 것 0개, 페이지 오류 0개. 긴 코드는 말풍선 안에서 스크롤됨(360폭에서 내용 498px, 보이는 폭 290px). 보내는 중인 글과 저장된 글의 HTML과 높이가 같음 (`web-shots.json`) |
| 웹의 넓은 표, 고치기 전과 뒤 | `web-shots.ts … wide-360-light` | 360폭에서 표의 내용 863px, 보이는 폭 292px. 말풍선과 페이지는 넘치지 않음. 고치기 전에는 표를 좁혀 낱말이 끊겼음 (`web-shots-wide-360-light.json`) |
| 문서와 매뉴얼 시험(5개 파일) | `bun test` | 47개 통과, 실패 0개 |
| 웹 뮤테이션 | `bun run test:mutation` | 대상 코드 5,423곳을 모두 찾음. 바뀐 파일을 감시하는 시험의 변이 138개를 모두 잡음 (`mutation/`) |
| 웹 뮤테이션, 새 규칙의 모든 변이 | `ZGW_MUTATION_COUNT=500 bun run test:mutation typed-web` | 142개를 모두 잡음. 시험의 주소를 바꾼 뒤 다시 돌린 기록 (`mutation/2026-12-31T022255.047Z-typed-web-seed809541872.json`) |
| 앱 뮤테이션, 바뀐 줄을 감시하는 네 시험 | `run-app-mutation.sh` | 첫 실행에서 `TypedMessage`의 변이 6개가 살아남음. 1개는 시험의 빈틈(마지막 줄이 인용인 글)이라 시험을 더함. 5개는 동작이 바뀌지 않는 변이라 이유와 함께 제외함. 다시 돌려 31개를 모두 잡음 (`mutation/android-typed-message-20261231-110844-seed122051297762.txt`). `Link`, `CopyBlocks`, `QuestionMarkdown`은 첫 실행에서 통과 |

## 다시 돌리는 방법

- 웹 그림: `bun run heavy test --clean-env --limit 10 -- bun .omo/evidence/my-bubble-69c7f26e/web-shots.ts <그림을 둘 폴더>`
- 앱 시험과 그림: `bun run heavy android --clean-env --limit 40 -- bash .omo/evidence/my-bubble-69c7f26e/run-app.sh <결과를 둘 폴더> [around]`
- 앱 뮤테이션: `bun run heavy mutation --clean-env --limit 30 -- bash .omo/evidence/my-bubble-69c7f26e/run-app-mutation.sh`
- 다른 작업과 겹치는 자리: `bun .omo/evidence/my-bubble-69c7f26e/overlap.ts <worktree 이름>...`

## 적어 둘 것

- 웹 그림은 Aside에서 이 작업이 연 탭으로만 찍었습니다. 복사와 붙여 넣기는 하지 않았습니다. 앱의 복사 시험은 Robolectric의 가짜 클립보드로 했습니다.
- git 가드가 명령 하나를 막았습니다. 훅 경로 설정을 읽는 줄이 들어 있었기 때문입니다. 필요 없는 줄이라 그 줄만 빼고 나머지를 돌렸습니다.
- 보안검사 두 개의 범위가 다릅니다(확인됨, 코드). 11시 9분의 `zigmini scan`은 0건이었지만, 11시 10분의 커밋 검사는 새 시험 파일과 뮤테이션 기록에서 지어낸 메일 주소 8건을 찾아 커밋을 막았습니다.
  - `zigmini scan <저장소>`는 Git이 추적하는 파일과 Git 객체만 봅니다(`src/security/repo-scan.ts`의 `scanTracked`, `git ls-files -z`). 스테이징하지 않은 새 파일은 읽지 않고, 읽지 않았다는 말도 하지 않습니다.
  - 커밋 검사는 스테이징한 내용을 봅니다(`src/security/git-guard.ts`가 부르는 `stagedEntries`). `zigmini scan --scope staged`가 같은 범위를 봅니다.
  - 고친 방법: 시험의 주소를 예약 주소(example.com)로 바꾸고, 그 뮤테이션을 다시 돌려 기록을 바꿨습니다. 검사 규칙과 허용 목록은 고치지 않았습니다.
- 내 글을 작게 보여 주는 다른 자리: `small-places.md`
- 묶음에서 겹칠 자리: `overlaps.md`
