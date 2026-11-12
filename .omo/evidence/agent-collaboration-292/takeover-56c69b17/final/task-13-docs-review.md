# 작업 13 문서 검토 (읽기 전용)

- 대상: worktree `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc`, HEAD 16d24b34
- 기준: `.omo/plans/agent-collaboration-292.md:505-515` (작업 13 Acceptance: 영어/한국어 문서의 실제 사전 라벨 일치)
- 검토 범위: `docs/manual.md:426-447`, `docs/manual.ko.md:426-447`, `CHANGELOG.md` Unreleased의 협업 항목, `web/i18n/*.js`, `src/security-check.ts`, `src/hub.ts`
- 실행하지 않은 것: 시험, 게이트웨이, 코드·문서 수정, 커밋

## 판정: FAIL (불일치 4건)

## 일치를 확인한 항목 (CONFIRMED)

- 영어판과 한국어판 2.13은 같은 15개 항목을 같은 순서로 다룹니다.
- 2.13의 굵은 라벨은 모두 사전 문자열과 정확히 같습니다. 예: `web/i18n/agents.js:67` "Agents it may ask", `:72` "Collaboration copy", `:79`/`:198` 상태 라벨, `:91` "Cancel request", `:96`/`:215` "Recheck"/"다시 확인", `web/i18n/main.js:152` "Stop"/"중단".
- 검출 예시 "Token / API key: 1"과 "토큰·API 키 1건"은 `src/security-check.ts:76`의 종류 라벨과 `web/i18n/decisions.js:32`/`:77`의 형식과 같습니다.
- Android 시스템 줄 문구는 `src/hub.ts:305` 등의 문자열과 같습니다.
- 결과 없이 끝난 요청의 마지막 답(`manual.md:442`, `manual.ko.md:442`), 파일 읽기 검토 카드(`:440`), Q-07 허가 보류(`:438`, 도구 사용 허가 카드가 그 요청만 멈춤)는 현재 코드 설명과 맞습니다.

## 불일치

1. `CHANGELOG.md:7` (F3 manual QA 항목): 버튼 이름을 "Check again"으로 적었습니다. 실제 라벨은 `web/i18n/agents.js:96`의 "Recheck"입니다.
   수정: `without a reload or "Check again"`을 `without a reload or **Recheck**`로 바꿉니다.

2. `docs/manual.md:435`, `docs/manual.ko.md:435` (카드 항목): D1 실시간 갱신이 빠졌습니다. `CHANGELOG.md:7`에 따르면 열린 웹 화면은 이제 이후 상태와 결과 글을 새로 고침 없이 받습니다.
   수정: 영어판 끝에 "An open page updates the card as the state and result change, without a reload." 한국어판 끝에 "열린 화면에서는 상태와 결과가 바뀌는 대로 카드가 새로 고침 없이 바뀝니다."를 넣습니다.

3. `docs/manual.md:438`, `docs/manual.ko.md:438` (나에게 온 질문 항목): F4-1이 빠졌습니다. 내가 시작한 요청에서 상대 에이전트의 답을 받은 뒤 이어지는 실행에서도 허가가 필요한 도구 호출은 owner의 **Tool access request** 카드를 만들고, 허용하면 그 호출을 한 번 실행하고 에이전트가 한 번 이어집니다(`CHANGELOG.md:9`). 이 카드의 출처 줄 라벨 `web/i18n/decisions.js:13` "Request from a collaboration you started"/"내가 보낸 협업 요청의 의뢰"와 "Request from collaborating agent {name}"/"협업 에이전트 {name}의 의뢰"도 문서에 없습니다.
   수정: 영어판에 "After the other agent replies to a request you started, a tool call that needs permission in the agent's next run also shows a **Tool access request** card, marked **Request from a collaboration you started**. Allowing it runs that call once, and the agent continues once." 한국어판에 "내가 보낸 요청에 상대 에이전트가 답한 뒤 이어지는 실행에서 허가가 필요한 도구 호출도 **도구 사용 허가** 카드를 만들고, 카드에는 **내가 보낸 협업 요청의 의뢰**라고 나옵니다. 허용하면 그 호출을 한 번 실행하고 에이전트가 한 번 이어집니다."를 넣습니다. 한국어 카드 제목 라벨은 사전과 한 번 더 대조합니다.

4. `docs/manual.md:430`, `docs/manual.ko.md:430` (누가 누구에게 물을 수 있나요 항목): D2 세션 기준 도구가 빠졌습니다. 294 엔진에서 관리 에이전트는 협업 도구(`zgw_agent_request`, `zgw_agent_result`, `zgw_agent_requests`, `zgw_agent_cancel`, `zgw_agent_files`)에 대해 **Tool access request** 카드를 받지 않습니다(`src/agent/tool-delivery.ts`, `CHANGELOG.md:8`). 지금 문서만 읽으면 협업 도구도 허가 카드가 필요하다고 오해할 수 있습니다.
   수정: 영어판에 "The collaboration tools themselves need no **Tool access request**; every other tool still needs your grant. A blocked agent gets none of them." 한국어판에 "협업 도구 자체에는 **도구 사용 허가**가 필요 없습니다. 다른 도구는 여전히 허가가 필요합니다. 차단된 에이전트는 협업 도구를 받지 않습니다."를 넣습니다.

## 남은 확인

- `src/agent/tool-delivery.ts`의 baseline 목록은 CHANGELOG 문장을 근거로 적었고, 파일 본문은 이번 검토에서 직접 읽지 않았습니다 (GUESS 수준, 수정 전 대조 필요).
- README·operator 문서는 계획이 "필요 시"로만 적어 검토하지 않았습니다.
