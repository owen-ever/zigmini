# Checkpoint - work 3b1a99ff (개선 18 → 17), command_seq 2 정지 지점

- 작업 폴더: `/Users/janos/Developer/zigmini-gateway-wt/web-last-msg-3b1a99ff`
- 브랜치: `feat/web-last-msg-3b1a99ff` (기준 origin/dev `aa5cb28`). 커밋 0개. dev 머지·push 없음.

## 완료(미커밋 변경)
- 18: `web/lastsent.js`, `web/lastsent.d.ts`, `web/index.html`(`#last-sent`, 헤더 바로 아래), `web/style.css`(`.last-sent` 한 줄 말줄임, `.open` 펼침), `web/app.js`(`setLastSent`/`toggleLastSent`, renderEvent `message.user`, clearMessages 초기화). hover는 `title` 툴팁, 클릭·Enter·Space로 펼침(모바일용). seq가 더 큰 메시지만 교체(이전 기록 페이지가 덮지 않음).
- 17: `web/recall.js`, `web/recall.d.ts`, `web/app.js`(recall 상태, rememberSent, keydown 처리는 슬래시 메뉴가 닫혔을 때만, trusted input과 전송 시 reset).
- 단위 테스트: `test/unit/lastsent-web.test.ts`, `test/unit/recall-web.test.ts` 7 pass. `tsc --noEmit` 통과.
- 브라우저 QA 스크립트: `.omo/evidence/web-last-msg-3b1a99ff/web-qa.ts`(일회용 게이트웨이 + 헤드리스 Chrome, 임시 프로필).

## 미완료
1. QA 하네스: 첫 Enter 전송이 완료되지 않음(제품 결함인지 하네스 문제인지 미확정). 1차 실행에서 두 번째 Enter에는 전송되었고 말줄임·위치·초안 복원·여러 줄·슬래시·Ctrl+E·모바일 펼침은 기대대로였음. 다음: 실패 시 출력하도록 넣은 상태 덤프(conn/omo/transition)로 원인 확인.
2. 18과 17을 별도 커밋으로 분리(app.js의 recall 부분은 17 커밋), 각 커밋에 CHANGELOG Unreleased와 patch-notes 상태(수정 완료·배포 대기, 예정 beta.10) 갱신.
3. 최신 dev 머지 트리에서 `bun run test:all`, 독립 검토 1회, dev 머지·push, CI 확인, 완료 보고.

## 정리 상태
- QA 실행은 끝났고 finally에서 Chrome 종료, 임시 프로필·게이트웨이 루트 삭제를 출력으로 확인함.
