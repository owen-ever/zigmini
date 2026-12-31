# 다음 버전의 묶음에서 겹칠 자리 (개선 963, 작업 69c7f26e)

2026-12-31 11시 무렵(KST)의 각 worktree를 커밋하지 않은 변경까지 넣어 쟀습니다. 다른 작업이 그 뒤에 코드를 바꿨으면 `overlap.ts`를 다시 돌리십시오.

- 방법 1: `overlap.ts`로 파일마다 세 갈래 합치기(`git merge-file`)를 했습니다.
- 방법 2: 다른 작업이 더한 줄에서, 이 작업이 모양을 바꾼 함수(`Bubble`, `AnswerCode`, `markdownBlocks`, 웹의 `draw.text`, `textBlock` 등)를 새로 부르는 곳을 찾았습니다. 일곱 작업에서 0건입니다.
- 합친 트리를 컴파일하거나 시험하지는 않았습니다.

## 손으로 합칠 곳

| 파일 | 겹치는 작업 | 합치는 방법 |
|---|---|---|
| `CHANGELOG.md` | 모든 작업 | `Unreleased`의 항목을 모두 남깁니다 |
| `docs/patch-notes-next.md` | 대부분의 작업 | 표의 줄과 절을 모두 남깁니다. 이 작업은 "개선 예정"의 963 하나입니다 |
| `test/preview/pages-server.ts` | ad94535b | 2곳. `mineEvents`와 `workTodoList`는 둘 다 남깁니다. `work.chat.page`를 보내는 줄은 이 작업의 세 번째 값 `choices.has("mine")`을 쓰고, 그 아래에 ad94535b의 `work.todo.open` 분기를 남깁니다 |

제품 코드에서 손으로 합칠 곳은 없습니다.

## 저절로 합쳐지지만 같은 자리를 바꾸는 곳

### 2d9848ce 「글을 드래그해서 선택하면 복사」

| 파일 | 이 작업 | 2d9848ce | 합친 뒤 볼 것 |
|---|---|---|---|
| 앱 `AutoCopy.kt` | 바꾸지 않음 | `CopyOnSelect`가 창마다 하나, 메시지마다 하나로 됨 | 이 작업의 `CopyTyped`(`TypedMessage.kt`)가 `CopyOnSelect`를 감싸 `LocalClipboard`만 바꿉니다. 말풍선을 모두 고르면 친 원문이 복사되어야 합니다 |
| 앱 `CopyButton.kt` | `AnswerCode`, `AnswerQuote`에 `inBubble` | 복사 버튼과 알림 | 말풍선 안 코드의 복사 버튼은 코드만 복사해야 합니다 |
| 앱 `ChatScreen.kt` | `Bubble`과 부르는 곳 | 모델 고르기, 새 세션 버튼 등 | 없음 |
| 앱 `WorkTalkPage.kt` | `Bubble`을 부르는 두 곳, `WaitingRow`의 `serverUrl` | 작업 상세의 `CopyOnSelect(pane = true)`, `ToolStep` | 없음 |
| 웹 `app.js`, `style.css` | `ownText`, `.msg.mine` 규칙 | `setupAutoCopy()`, `.copy-toast` 옮김 | 웹에서 마우스로 고른 글은 보이는 글자가 복사됩니다(전과 같음) |

합친 트리에서 돌릴 시험: `MyBubbleMarkdownScreenTest`, `AutoCopyGuardTest`, `EveryScreenCopyTest`, `ChatCopyTest`.

### ad94535b 「붙인 그림의 미리보기」

| 파일 | 이 작업 | ad94535b | 합친 뒤 볼 것 |
|---|---|---|---|
| 웹 `workchat.js` | `userRow`의 글 한 줄(`draw.ownText`) | `thumb`, `drawTray` | 없음 |
| 앱 `WorkTalkPage.kt` | `WaitingRow`의 글과 매개변수 | 같은 `WaitingRow`의 사진 줄 | 두 변경이 바로 붙어 있습니다. 사진 아래에 마크다운 말풍선이 보여야 합니다 |
| `test/unit/workchat-web.guards.ts` | 흉내 화면에 `ownText` | `world`, `png`를 밖으로 내보냄 | 없음 |

합친 트리에서 돌릴 시험: `typed-web`, `workchat-web`, `WorkTalkScreenTest`.

### 그 밖

- 050525fe, cc737d8a, 6b75c18b, 54601804: 매뉴얼, `DESIGN.md`, `web/app.js`, `ChatScreen.kt`의 다른 자리. 저절로 합쳐집니다.
- 52664c6d, 5b1f1075: 함께 바꾼 파일은 문서뿐입니다.
