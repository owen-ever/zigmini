# 버그 1065 (게이트웨이와 웹): 초기화된 한도가 "0% 남음"으로 남던 문제

기준 커밋은 beb9e9923입니다. 커밋은 하지 않았습니다. 앱(Android)은 이 보고의 범위가 아닙니다.

## 1. 원인 (확인됨: 코드와 재현)

아래 줄 번호는 beb9e9923의 것입니다.

1. 웹은 값을 10분에 한 번만 물었습니다(`web/app.js:4912`, `web/app.js:4921`). 한도가 초기화되어도 묻는 때가 바뀌지 않았습니다.
2. 게이트웨이도 읽은 값을 10분 동안 그대로 주었습니다(`src/usage.ts:624`). 그래서 웹만 고치면 옛 값을 다시 받습니다.
3. 펼친 창은 초기화 시각이 지난 값도 그대로 그렸습니다. 남은 시간은 "0m"이 되었습니다(`web/usage.js:301`).

옛 코드의 화면에서 재현했습니다. 초기화 1.5초 뒤에 "0%"와 "0m"이 보입니다.

## 2. 고친 것

아래 줄 번호는 지금 코드의 것입니다.

- **게이트웨이** (`src/usage.ts:607` `reusable`): 가지고 있는 값을 읽은 뒤에 한도가 하나라도 초기화되었으면 다시 읽습니다.
- **묻는 때** (`web/usage.js:155` `usageAgainAt`, `web/app.js:4924` `refreshUsage`): 웹은 초기화 5초 뒤에 한 번 묻습니다. 마지막으로 읽은 때부터 65초가 지나기 전에는 이 이유로 묻지 않습니다.
- **타이머** (`web/app.js:4905` `watchReset`): 있던 타이머 하나를 넓혔습니다. 앞으로 올 시각만 기다립니다.
- **화면** (`web/usage.js:311` `column`, `web/usage.js:353` `windowRow`): 초기화된 한도는 퍼센트, 채움, 표시선 없이 "초기화됨"으로 나옵니다. 상세 보기에는 새 값을 아직 읽지 못했다는 글이 나옵니다. 5시간, 주간, 모델별 주간이 모두 같습니다.
- 접은 줄의 경고 표시와 펼친 창은 같은 함수(`web/usage.js:141` `hasReset`)로 판단합니다. 그래서 두 화면이 다르게 보이지 않습니다.
- `GET /api/usage`의 답 모양, `/usage` 명령, 접은 줄의 숫자는 그대로입니다.

## 3. 제공 회사를 보호하는 곳

보호는 게이트웨이의 `UsageReader` 한 곳에 있습니다. 모든 웹 페이지와 폰이 이곳을 거치기 때문입니다.

- **한 번만 읽습니다.** 초기화 뒤에 읽은 값에는 읽은 때보다 늦은 그 초기화 시각이 없습니다. 그래서 옛 값이 다시 오거나, 읽기가 실패하거나, 429가 와도 10분 안에는 더 읽지 않습니다.
- **1분에 한 번을 넘지 않습니다.** 제공 회사가 어떤 초기화 시각을 주어도 초기화 때문에 읽는 것은 1분에 한 번까지입니다(`src/usage.ts:601` `RESET_LOOK_MS`).
- **같은 순간의 요청은 한 번의 읽기를 함께 씁니다.**

## 4. 시험

새 시험은 7개(게이트웨이 4, 웹 3)이고, 웹의 기존 시험 2개를 새 동작에 맞게 고쳤습니다. 모두 뮤테이션 감시 시험입니다. 실제 시간을 기다리는 시험은 없습니다.

| 확인 | 결과 |
| --- | --- |
| 새 시험을 beb9e9923 코드에서 실행 (`before.sh`) | 9개 실패, 46개 통과. 실패한 것은 새 시험 7개와 고친 시험 2개입니다. |
| 지금 코드에서 VERIFY의 시험 6개 파일 | 142개 통과, 실패 0 |
| `tsc --noEmit` | 종료 코드 0 |
| 바뀐 줄의 뮤테이션, `src/usage.ts` | 시드 775259598, 14개 중 14개 잡음 |
| 바뀐 줄의 뮤테이션, `web/usage.js`와 `web/app.js` | 시드 1263083439, 38개 중 38개 잡음 |
| 모든 뮤테이션 시험이 대상 코드를 찾는지 | 5838곳 확인, 못 찾은 곳 0 |

살아남은 변이와 제외한 변이는 없습니다. 옛 코드에서 실패한 시험 중 `usageAgainAt`의 시험은 그 함수가 아직 없어서 실패한 것입니다.

기존 시험 하나는 접은 줄의 경고 표시에 관한 것입니다. 타이머가 이제 모든 한도를 기다리므로, 시험 자료의 주간 한도에서 초기화 시각을 뺐고 5초 뒤의 기다림을 더했습니다. 표시가 초기화 시각에 사라진다는 확인은 그대로입니다.

기록: `runs.txt`, `../mutation/`.

## 5. 그림

`~/Documents/zigmini-output/three-more-fda6c2bd/web/`에 29장이 있습니다. 모두 지어낸 계정이고, 초기화 약 2초 뒤의 화면입니다.

- `before-*`, `after-*`: 한국어와 영어, 밝은 화면과 어두운 화면, 1440px(`desktop`, 크게 본 `panel`)와 320px(`phone`)
- `*-details-*`: 상세 보기
- `after-check-ask-panel`: 아래 요청 확인 때의 화면

29장을 모두 직접 보았습니다. 넘치거나 겹친 곳은 없습니다. 칸의 높이는 전과 같은 48px입니다. 320px 영어 상세 보기에서는 안내 글이 두 줄이 되어 그 줄만 17px 높아집니다.

`runs.txt`의 "usage-bar is too wide"는 그림의 문제가 아닙니다. 표시선을 누르기 쉽게 넓힌, 보이지 않는 자리입니다. 바꾸기 전 화면에서도 똑같이 나옵니다.

실제 브라우저에서 요청도 세었습니다. 초기화 5.006초 뒤에 한 번 물었고, 새 값(98%)이 바로 나왔습니다. 그 뒤 10초 동안 더 묻지 않았습니다.

브라우저는 1순위인 Aside CLI(`aside repl`)를 썼습니다. 직접 연 탭만 썼고 모두 닫았습니다.

## 6. 확인하지 않은 것

- 실제 제공 회사의 값으로는 확인하지 않았습니다. 제공 회사가 초기화 직후에 새 값을 주는지는 모릅니다. 옛 값을 주면 다음 읽기까지(최대 10분) "초기화됨"으로 보입니다.
- 웹을 연 기기의 시계가 게이트웨이보다 5초 넘게 빠르면 너무 일찍 물을 수 있습니다. 이때도 "초기화됨"으로 보이고, 새 값은 10분 안에 나옵니다. 코드로 본 것이고 재현하지는 않았습니다.
- 접은 줄의 숫자는 주간 한도가 초기화되어도 새 값이 올 때까지 옛 숫자입니다. 정한 설계대로입니다.
- 전체 시험(`test:all`), Android 시험, 개인정보 검사(`zigmini scan`)는 돌리지 않았습니다. 쓴 파일에서 홈 절대경로와 사용자 이름만 찾아보았고 없었습니다.

새로 찾은 다른 버그는 없습니다.

## 7. 다른 브랜치와의 충돌

`fix/gpt-login-legacy-60a70beb`와 겹치는 파일 10개를 임시 사본에서 `git merge-file`로 합쳐 보았습니다. 충돌은 0입니다. 합친 코드로 시험을 돌리지는 않았습니다.

## 8. CHANGELOG 제안

```
- **A usage limit that has reset no longer stays at "0% left" (bug 1065).** The page read the usage every ten minutes, and the gateway kept what it had read for ten minutes, so after a reset the open usage panel went on showing the old percent and "0m".
  - At the reset the cell now says "Reset" with an empty bar instead of the old percent. Five seconds later the page asks again and shows the new value. This holds for the 5-hour limit, the weekly limit and the weekly limit of a model, and in the details, too.
  - The gateway reads the providers once for a reset, however many pages and phones are open, and never more than once a minute for that reason. If a provider still gives the old value or refuses, the next read comes after the usual ten minutes.
  - Compatibility: nothing to do. `GET /api/usage` and `/usage` are unchanged.
```
