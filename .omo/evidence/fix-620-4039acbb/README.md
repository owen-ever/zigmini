# 작업 4039acbb: 버그 620 수정 (맥 웹 Claude 브라우저 로그인 안내)

2026-12-17 KST. 운영자 결정(확인함 「웹 안내 결함」): "지금 고침".

## 고친 곳

| 파일 | 바꾼 내용 |
| --- | --- |
| `src/accounts/engine-methods.ts` | `ClaudeLoginMethod` 형식(`browser`, `copy_code`, `CLAUDE_LOGIN_METHODS`의 id) |
| `src/accounts/types.ts` | 로그인 보기(`LoginView`)에 `method` 추가 |
| `src/accounts/service.ts` | `answer`가 Claude 방식 선택의 답을 `claudeMethod`로 알아보고 로그인 상태에 남김, `snapshot`이 내보냄 |
| `web/accounts.js` | `browserLogin`, `sparePrompt`. Browser 방식이면 맨 위 줄이 승인 안내, 코드 질문은 닫힌 `details`(예비 칸) 안 |
| `web/i18n/accounts.js` | `accounts.login.browser`, `accounts.login.spare`(영어·한국어) |
| `web/style.css` | 예비 칸 모양 |
| `web/accounts.d.ts` | 형식 선언 |

폰 앱(Copy code 고정)과 Copy code 방식 화면은 바꾸지 않았습니다.

## 고치기 전 실패와 고친 뒤 통과

| 시험 | 고치기 전 (`red-before-fix.txt`) | 고친 뒤 (`green-after-fix.txt`) |
| --- | --- | --- |
| 웹 guard `login-a-claude-browser-login-says-approve-at-the-address-and-keeps-the-code-prompt-as-a-spare` | 실패: 줄이 "The sign-in asks:", `spare` 없음 | 통과 |
| 웹 guard `panel-a-claude-browser-login-shows-the-approve-line-and-the-link-and-folds-the-code-field-as-a-spare` | 실패: 줄이 "The sign-in asks:" | 통과 |
| 서비스 guard `answer: the Claude method the select picked stays in the login view ... (bug 620)` | 실패: 보기에 `method` 없음 | 통과 |

고친 뒤 계정 관련 단위 시험 4개 파일 107개가 모두 통과했습니다. 새 시험 3개는 모두 뮤테이션 감시 시험입니다(웹 `MUTATION_REGIONS`에 `browserLogin`, `sparePrompt`, 서비스 `answer` 영역에 `claudeMethod`, `snapshot` 추가).

## 화면 확인 (격리 게이트웨이, 실제 엔진)

- 구성: 이 worktree의 게이트웨이·브리지, 계약 엔진 5.1.79-zgw.18(운영과 같은 판), 실제 HOME, 임시 게이트웨이 홈·에이전트 폴더·엔진 기억 폴더, 빈 포트. 실행 스크립트는 저장소 밖 `~/Documents/zigmini-output/tmp/4039acbb/isolated-gateway.ts`(작업 d561970e 스크립트를 따름)입니다.
- HOME·키체인 조건: `runs/home-keychain-condition.txt`. 운영 엔진·브리지와 격리 엔진 모두 HOME·USER가 실제 사용자 것과 같고, 기본 키체인은 `~/Library/Keychains/login.keychain-db`입니다.
- 브라우저: Aside CLI(`aside repl`, 1순위). 작업이 연 탭만 쓰고, 한 번 실행이 끝날 때 탭이 닫힙니다. 끝난 뒤 격리 주소의 탭이 남지 않은 것을 확인했습니다.
- 순서: 설정 → 「모델 계정」 → Claude "계정 추가" → 이름 질문 빈 답 → "Browser login (default)" → 캡처 → "로그인 취소".
- 결과: `runs/screen-before.txt`, `runs/screen-after.txt`. 캡처 이미지(`screen-before-ko.jpg`, `screen-after-ko.jpg`, `screen-after-ko-open.jpg`)는 이 폴더에만 있고 커밋하지 않습니다(`.gitignore`의 `.omo/**/*.jpg`). 이미지에는 취소한 로그인의 주소 쿼리가 보입니다.
- 운영 키체인: "Claude Code-credentials" 항목 이름 3개가 확인 전후 같습니다(로그인은 두 번 모두 취소).

## dev 머지 전 검사

| 검사 | 대상 | 결과 | 기록 |
| --- | --- | --- | --- |
| 뮤테이션(바뀐 파일 감시, 새 시드) | 3f428914 (수정 + origin/dev 54f267f3) | 7개 파일 통과, 변이 497개 모두 잡음, 살아남은 변이 0. 새 코드 줄(서비스 298·299줄, 웹 161·178·482·486줄)의 변이도 잡음 | `runs/mutation-fresh-seed.raw.txt`, `.omo/evidence/mutation/` 의 시드 9547003, 2077991259, 823086174, 1216197223, 1547239505, 1025439682, 752883556 파일 |
| test:all (`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all`) | cb7ba23c (수정 + origin/dev 54f267f3 + 버그 617·618 c18281e5) | 종료 0. 단위 공유 420·단독 5 failed=none, 계약 공유 151·단독 3 failed=none(601개 중 600 통과, 1 건너뜀), 트리 검사 clean | `runs/test-all-cb7ba23c-summary.txt` |
| merge-check (`zigmini merge-check --tested cb7ba23c --target origin/dev`) | origin/dev a636aa17을 합친 74a66d08 | 종료 0, `docs_only`(파일 5개: 617·618 증거 4개와 CHANGELOG 순서) | 아래 |
| 뮤테이션 대상 찾기 | 74a66d08 | 같은 7개 파일 선택, `MUTATION_ANCHORS checked=3153 missing=0` | 아래 |

```
MERGE_CHECK_SUMMARY {"verdict":"docs_only","files":5,"docs":5,"code":[],"versions":[]}
```

시험 중 운영 홈(`~/.zigmini`)에 생긴 파일은 `heavy-slots`(무거운 명령 슬롯), `cache/node-compile-cache`, `cache/security-scan`, `git-guard/state`, `data`, `logs`, `run`뿐입니다. 시험 홈(`zgw-test-*`)처럼 보이는 새 폴더는 없습니다. `heavy-slots` 밖의 파일은 운영 게이트웨이·엔진과 다른 작업의 git 명령이 만든 것으로 추정합니다(시험은 `--clean-env`와 격리 홈으로 돕니다). 확인하지는 않았습니다.
