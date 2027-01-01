# 접힌 옆 띠의 5시간 제한 소진 표시, 웹 (개선 1062, 작업 b50d8c68, 2027-01-01 KST)

기준은 `fix/three-small-b50d8c68`(f7cfe929d 위)입니다. 계정과 숫자는 모두 지어낸 것입니다. 커밋은 하지 않았습니다.

## 1. 바뀐 것

접힌 옆 띠의 사용량 숫자는 기본 에이전트의 모델이 쓰는 계정의 주간 한도입니다. 그래서 5시간 제한을 100% 쓴 계정은 접힌 화면에서 보이지 않았습니다. 이제 그런 계정이 하나라도 있으면(어느 제공사든) 사용량 타일의 오른쪽 위에 경고 삼각형 하나가 붙습니다.

| 파일 | 내용 |
| --- | --- |
| `web/usage.js:143` | `usageReached(data, now)`: 5시간 제한에 닿은 계정 목록 `[{ provider, number, resetsAt }]`. 패널에 `reached()` 추가(`:453`) |
| `web/insight.js:155-204` | 띠가 `reached`와 시계(`now`)를 받습니다. `usageTile`이 표시와 문장을 붙이고, `reachedSaid`가 계정 하나의 문장을 만듭니다 |
| `web/app.js:4885-4887, 4895-4909` | `renderSide`가 목록을 띠에 넘기고, `watchReset`이 가장 가까운 초기화 시각에 타이머 하나를 겁니다 |
| `web/insight.css:130, 137` | 타일에 `position: relative`, 표시는 `.strip-reached`(절대 위치, 위와 오른쪽에서 3px, `--warn`) |
| `web/icons.css:60` | Lucide `triangle-alert` 추가(다른 아이콘과 같은 방식의 마스크) |
| `web/i18n/insight.js:67-68, 181-182` | `strip.usage.reached`, `strip.usage.reached.open` (영어, 한국어) |
| `web/usage.d.ts`, `web/insight.d.ts` | `UsageReached`, 패널의 `reached()`, 띠의 `reached`와 `now` |
| `web/DESIGN.md:55-58, 194-198` | 띠의 표시와 그 규칙 |
| `docs/manual.md:53`, `docs/manual.ko.md:53` | 접힌 사용량 설명에 한 문장씩 |
| `test/unit/usage-web.guards.ts` | 새 가드 2개(`:276`, `:299`), 가짜 시계(`:85`), 감시 기준 2개(`:875`, `:889`) |
| `test/unit/insight-web.guards.ts` | 새 가드 2개(`:278`, `:292`), 감시 기준 1개(`:373`), 기존 가드의 `render` 호출에 `reached: []` |
| `test/preview/pages-server.ts` | `&reset=<초>`: `usage=ultra`에서 5시간 제한이 초기화될 때까지의 시간(없으면 전과 같은 84분) |

`test/mutation/`의 파일과 `*.test.ts` 파일은 고치지 않았습니다. 감시 기준은 가드 파일에서 읽기 때문입니다.

## 2. 동작

- 세는 계정: 5시간 창(단일 모델의 것이 아닌, 길이 18,000초)이 100%이고, 값을 보여 주는 상태(`ok`, `stale`)인 계정. 제공사는 가리지 않습니다. 100%는 패널이 0% 남음으로 보여 주는 반올림 값입니다.
- 세지 않는 것: 모델별 창, 주간 창, 길이가 다른 창, 그 창이 없는 계정, 값을 보여 주지 않는 상태(`failed`, `sign_in`, `not_shared`)의 계정. 상태 판정은 패널이 쓰는 `gapOf`를 그대로 부릅니다.
- 초기화 시각이 지금과 같거나 지났으면 세지 않습니다. 초기화 시각이 없는 창은 다음 답이 올 때까지 셉니다.
- 표시는 계정이 여러 개여도 하나입니다. 타일 안의 아이콘, 이름, 숫자는 움직이지 않습니다(표시는 절대 위치).
- 한도에 닿은 계정이 없으면 띠의 마크업은 전과 같습니다. 노드도 속성도 글자도 늘지 않습니다.
- 타이머는 `renderSide`가 돌 때마다 하나로 다시 걸립니다. 닿은 계정이 없거나 초기화 시각을 아는 계정이 없으면 타이머가 없습니다. 기다릴 시간이 타이머 한도(2^31-1 밀리초, 약 24.8일)보다 길면 그 한도만큼만 기다립니다. 한도를 넘는 값은 브라우저가 곧바로 실행하므로, 시계가 크게 늦은 기기에서 옆 칸을 쉬지 않고 다시 그리게 되기 때문입니다.
- 페이지는 원래 30초마다 옆 칸을 다시 그립니다(`web/app.js:493-498, 555-560`). 타이머는 표시를 그 주기가 아니라 초기화 시각에 맞춰 없애는 역할입니다.

## 3. 아이콘과 까닭

- Lucide `triangle-alert`, 14px, `--warn` 색, 타일의 위와 오른쪽 가장자리에서 3px 안쪽입니다. 앱과 같습니다(부모 작업이 알려 준 값).
- 경고 삼각형은 색이 아니라 모양으로 "주의"를 알립니다. 저장소에 이미 있는 `circle-alert`는 연결 끊김 같은 오류(`--danger`)에 쓰고 있어서, 오류가 아닌 "한도 소진"에는 다른 모양이 맞습니다. 모래시계와 시계 아이콘은 14px에서 바늘과 무늬가 뭉개집니다.
- 표시는 버튼이 아니고 `aria-hidden`입니다. 뜻은 타일의 이름과 팁이 말합니다.
- 움직임은 없습니다.

## 4. 문장

정해 주신 문장을 그대로 넣었고 고치지 않았습니다. 기존 문장 끝에 마침표가 없어서 그 뒤에 ". "을 넣고 잇고, 계정 사이는 공백입니다(앱과 같음).

- 이름(`aria-label`): `사용량: 84% 남음. ChatGPT 1번 계정이 5시간 제한을 다 썼습니다. 18:43에 초기화됩니다.`
- 팁(`title`, 페이지가 `data-tip`으로 옮김): `사용량: 84% 남음. 기본 에이전트의 모델이 쓰는 ChatGPT 1번 계정(가장 최근에 쓴 계정)의 주간 한도. ChatGPT 1번 계정이 5시간 제한을 다 썼습니다. 18:43에 초기화됩니다.`
- 영어: `Usage: 84% left. ChatGPT account 1 has used all of its 5-hour limit. It resets at 18:43.`

`{time}`은 `stamp`의 값입니다. 같은 날이면 `18:43`, 다른 날이면 날짜가 붙습니다(`1월 2일 00:30`, `Jan 2, 00:30`). 영어에서 "It resets at Jan 2, 00:30."은 조금 어색하지만 패널의 기존 문장 "Read at {time}"과 같은 꼴이어서 그대로 두었습니다.

## 5. 확인과 결과

### 5.1 새 가드 (4개, 모두 뮤테이션 감시 대상)

| 가드 | 보는 것 |
| --- | --- |
| usage-web `an account has used up its five-hour limit …` | 다른 제공사의 계정도 셈, 답의 순서, 반올림 100%, 모델 창·주간 창·값 없는 상태는 세지 않음, `stale`은 셈, 초기화 시각 1ms 전과 정각과 1ms 뒤, 답이 없을 때 |
| usage-web `the strip's mark … goes away at the reset by the page's one timer …` | 실제 패널, 실제 띠, `web/app.js`의 실제 `renderSide`와 `watchReset`을 가짜 시계로 돌림. 타이머는 하나, 가장 가까운 초기화 시각, 그 시각에 새 요청 없이 표시가 사라짐, 초기화 시각이 없으면 타이머 없음, 너무 먼 시각은 2,147,483,647ms. 기본 에이전트의 모델은 Claude이고 닿은 계정은 ChatGPT입니다 |
| insight-web `while no account is at its five-hour limit the strip is what it was …` | 띠의 마크업 전체를 옛 코드의 마크업과 비교 |
| insight-web `an account at its five-hour limit puts one mark …` | 표시 하나(계정 1개와 3개), 표시의 모양, 두 언어의 이름과 팁, 시각 없는 문장, 다른 날의 날짜, 숫자가 없는 타일 |

감시 기준에 넣은 함수: `web/usage.js`의 `usageReached`, `web/app.js`의 `watchReset`, `web/insight.js`의 `reachedSaid`. `usageTile`과 `usageSaid`는 이미 감시 대상입니다.

### 5.2 시험 실행

`../update-stall/check.sh`가 웹 시험과 타입 검사를 함께 돌렸습니다. 결과는 `../update-stall/check.txt`에 있습니다.

- 고치기 전 페이지에서 새 가드 3개가 실패했고, "막힌 계정이 없으면 전과 같은 마크업" 가드는 통과했습니다.
- 고친 페이지에서는 모두 통과했습니다.
- 바뀐 줄의 변이는 `web/usage.js`와 `web/app.js` 16개, `web/insight.js` 5개이고 모두 잡았습니다(`../mutation/`).

### 5.3 커널 안의 가벼운 확인 (공식 실행이 아님)

작업 세션의 JS 커널에서 가드 모듈을 불러 `web/` 사본에 돌렸습니다. 프로세스를 띄우지 않았고 메모리는 처음에 53MB 늘었습니다.

| 확인한 것 | 결과 |
| --- | --- |
| 가드 47개(insight 13, usage 34)를 f7cfe929d의 `web/`에서 | 새 가드 3개 실패, 나머지 44개 통과. "전과 같은 마크업" 가드는 옛 코드에서 통과 |
| 같은 가드를 고친 `web/`에서 | 47개 통과 |
| 새 줄의 변이 19개(저장소 변이 도구의 연산자: `===`, `&&`, 관계 연산자, 숫자, `return` 줄 삭제)를 손으로 하나씩 넣고 | 19개 모두 가드가 잡음 |
| 시간대 다섯 곳(UTC, 뉴욕, 서울, 키리바시, 상파울루) | 각각 47개 통과 |
| 편집 도구가 알려 주는 TypeScript 오류 | 가드 두 파일, `.d.ts`, `pages-server.ts`에서 없음(`tsc` 실행은 아님) |

### 5.4 실제 브라우저 (Aside CLI, `strip-runs.txt`)

`bun .omo/evidence/three-small-b50d8c68/web/strip-web.ts <그림 폴더>` 한 번(47초, 본 프로세스 최대 메모리 125MB)의 결과입니다.

| 확인한 것 | 결과 |
| --- | --- |
| 한도에 닿은 계정이 없을 때 띠의 HTML, 전과 후 | 같음. 한국어·영어, 밝은·어두운 화면(`usage=ok`) 4건과 5시간 제한이 아예 없는 자료(`usage=unlimited`) 1건 |
| 표시가 있을 때와 없을 때 타일과 그 안의 아이콘·이름·숫자 | 위치와 크기가 같음(타일 52×74, 아이콘 18×18) |
| 표시의 자리 | 14×14, 타일의 위에서 3px, 오른쪽에서 3px. 가운데 아이콘이 끝나는 곳에서 시작 |
| 표시의 대비, 밝은 화면 | 타일 위 3.96:1, 마우스를 올렸을 때 3.76:1, 눌렀을 때 3.39:1 |
| 표시의 대비, 어두운 화면 | 7.07:1, 4.88:1, 3.90:1 |
| 팁 | 마우스를 올리면 타일 왼쪽에 열리고, 글은 `data-tip`과 같음(두 언어, 두 테마) |
| 저절로 사라짐(`&reset=10`) | 9.7초 기다린 뒤 초기화 시각 2ms 뒤에 표시가 사라짐. 그동안 `/api/usage` 요청은 1건 그대로, 타일과 띠의 위치와 크기는 그대로, 이름과 팁에서 계정 문장이 빠짐 |
| 페이지 오류 | 모든 상태에서 없음 |

브라우저는 1순위인 Aside CLI(`aside repl`)만 썼습니다. 제가 연 배경 탭만 썼고 모두 닫았습니다. 페이지를 제 페이지 안의 1440×900 프레임에 넣어서 탭의 크기는 바꾸지 않았습니다. 복사와 붙여넣기는 하지 않았습니다.

### 5.5 그림

`~/Documents/zigmini-output/three-small-20270101/web/`에 48장이 있습니다.

- 전체 화면 24장(1440×900): `<before|after>-<none|reached|tip>-<ko|en>-<light|dark>.png`
- 오른쪽 위를 두 배로 키운 24장(920×660): `close/` 아래 같은 이름
- `none`은 아무도 한도에 닿지 않음, `reached`는 ChatGPT 1번 계정이 5시간 제한에 닿음, `tip`은 같은 상태에서 팁이 열림

48장을 모두 보았습니다. 고칠 곳은 없었습니다. `none`은 전과 후가 같고, `reached`와 `tip`의 후 그림에만 표시가 있습니다.

Aside의 캡처는 어떤 형식을 요청해도 JPEG입니다. 그래서 그림은 JPEG를 PNG로 다시 저장한 것이고, 압축 흔적이 조금 있습니다.

## 6. 확인하지 못한 것

- `test:all`. 다음 묶음에서 한 번 돌립니다.
- 실제 게이트웨이와 실제 계정. 미리보기 서버의 지어낸 자료만 썼습니다.
- Chromium 계열이 아닌 브라우저(Safari, Firefox).
- 화면 읽기 프로그램의 실제 음성. `aria-label`의 글자만 확인했습니다.
- 실제 브라우저에서의 다음 경우: 다른 제공사의 계정이 닿은 경우, 계정 여러 개, 초기화 시각이 없는 창, 24.8일보다 먼 시각. 가드로만 확인했습니다.
- 띠가 보이는 다른 폭(641~1279px)과 저사양 모드의 그림. 띠의 코드는 같습니다.
- 앱 쪽. 다른 노드의 범위입니다.

## 7. 다른 두 작업과의 머지

두 작업의 작업 폴더 파일을 읽어(쓰지 않음) 임시 사본에서 3방향 병합을 시험했습니다(`git merge-file`, 기준은 각 작업의 HEAD이고 둘 다 이 브랜치의 조상입니다). 충돌은 0건입니다.

| 작업 | 파일 | 그쪽이 고친 곳 | 제가 고친 곳 | 시험 결과 |
| --- | --- | --- | --- | --- |
| gpt-login-legacy-60a70beb | `web/usage.js` | `parseAccount`의 반환 줄, `gapOf`의 첫 줄 | `usageSummary` 뒤의 새 함수, 패널의 마지막 `return` 줄 | 충돌 없음 |
| | `web/usage.d.ts` | `UsageAccount`에 `signInAgain` | `UsageReached`, 패널과 함수 선언 | 충돌 없음 |
| | `web/i18n/insight.js` | `usage.note.not_shared.again` | `strip.usage.reached*` | 충돌 없음 |
| | `test/unit/usage-web.guards.ts` | 상세 화면 가드의 두 줄 | 머리말, `rig`, 새 가드 2개, 감시 기준 | 충돌 없음 |
| | `docs/manual.md`, `docs/manual.ko.md` | 모델 계정 절 | 53줄 | 충돌 없음 |
| easy-setup-47ca2c5d | `web/app.js` | import, 모델 선택, 첨부, 접속 설정, 둘러보기 시작 | `renderSide`와 그 뒤의 `watchReset` | 충돌 없음 |
| | `web/DESIGN.md` | 132줄, 파일 끝 | 55~58줄, 194~198줄 | 충돌 없음 |
| | `docs/manual.md`, `docs/manual.ko.md` | 66줄 뒤, 317~321줄, 642~650줄 등 | 53줄 | 충돌 없음 |
| | `test/preview/pages-server.ts` | 머리말(10~11줄 뒤), import, `/api/settings/language`, 요청 처리, 소켓 첫 답 | 머리말 5~6줄, `usage()`의 시그니처와 한 줄, `/api/usage` 줄 | 충돌 없음 |

가장 가까운 곳은 `pages-server.ts`입니다. 머리말은 4줄, `api()`의 `case` 줄은 6줄 떨어져 있습니다. 어느 한쪽이 그 사이 줄을 더 고치면 여기서 충돌이 납니다.

뜻이 맞물리는 곳이 하나 있습니다. gpt-login-legacy는 `gapOf`가 `not_shared.again`을 돌려주게 합니다. `usageReached`는 `gapOf`의 값이 `null`이 아닌지만 보므로, 합친 뒤에도 그 계정은 세지 않습니다.

## 8. CHANGELOG 문단 (영어, 웹 쪽)

```markdown
- **The folded side column shows when an account has used up its 5-hour limit** (improvement 1062, work b50d8c68). Its usage number is the weekly limit of the account that the default agent's model uses. Why it matters: an account stopped by its 5 hours looked fine there, and an account of another provider could not be seen at all.
  - A small warning triangle now stands in the upper right corner of the usage number while at least one account, of any provider, is at 100% of its 5-hour limit. It is one mark for any number of accounts. The number, its meaning and its place are as before.
  - Point at the number to read which accounts they are and when each limit resets, for example "ChatGPT account 1 has used all of its 5-hour limit. It resets at 18:43." A screen reader reads the same words after the name of the number.
  - The mark goes away by itself at the reset time, even when the page gets no new answer and nobody touches it. A limit that names no reset time keeps the mark until the next answer.
  - Not counted: the limit of a single model, the weekly limit, and an account that shows no values (not read, sign-in needed, limits not shared). A value kept from an earlier read counts, because the panel shows it, too.
  - When no account is at its 5-hour limit, the folded column is exactly what it was.
  - Compatibility: nothing to do. `GET /api/usage` is unchanged.
```

## 9. 작업 중 발견한 것 (고치지 않음)

1. **펼친 사용량 패널은 5시간 제한이 초기화된 뒤에도 옛 값을 보여 줍니다.** (확인됨, 코드 흐름. 브라우저에서 재현하지는 않았습니다.)
   - 증상: 초기화 시각이 지나면 접힌 띠의 표시는 사라지지만, 칸을 펼치면 5시간 줄은 다음 읽기까지 "0% 남음, 0m"입니다.
   - 원인: 패널은 30초마다 다시 그리지만(`web/app.js:555-560`) 값은 10분에 한 번만 읽습니다(`web/app.js:4912`의 `USAGE_EVERY_MS`). 지난 시각은 `untilParts`가 0으로 만듭니다(`web/usage.js:98-104`).
   - 영향: 최대 10분. 게이트웨이도 읽은 값을 10분 보관하므로(`web/DESIGN.md:190`) 더 길 수 있습니다(추정).
   - 고칠 수 있는 길: 초기화 시각에 한 번 다시 읽기. 게이트웨이의 보관 시간과 함께 정해야 해서 손대지 않았습니다.
2. **이웃 작업(개선 1060)의 그림은 이름만 `.png`인 JPEG입니다.** (확인됨)
   - 근거: `file ~/Documents/zigmini-output/usage-5h-20270101/web/web-1440-ko-light-reached-folded.png`의 답이 "JPEG image data"입니다.
   - 원인: `.omo/evidence/usage-5h-1060-52e55d9e/usage-session-web.ts`는 `tab.screenshot({ type: "png" })`의 결과를 `.png`로 씁니다. Aside CLI 1.26.906은 `type`이나 `format`과 관계없이 JPEG를 줍니다(캡처의 첫 바이트가 `ffd8ffe0`).
3. **Aside CLI 1.26.906의 동작** (확인됨, 다른 작업에도 쓸모 있는 사실)
   - `aside repl`은 표준 입력의 첫 줄만 실행합니다. 둘째 줄부터는 버립니다. 한 줄짜리 세션이 끝나면 그 세션이 연 탭도 닫힙니다.
   - 요소 캡처(`locator().screenshot()`)는 요청한 요소보다 사방으로 8px 넓게 찍습니다.
   - 탭의 `cdp` 값은 비어 있고, 프레임 객체에는 `waitForFunction`이 없습니다.
   - 탭의 원래 크기는 1440×900, 배율 1이었습니다.
