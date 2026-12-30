# 합친 커밋의 웹과 서버 뮤테이션 (작업 f4f8f4e3)

- 대상: 커밋 `8f80c794c`(웹과 서버의 수정 일곱 개). 바탕은 8735b5c40입니다.
- 시각: 2026-12-30 12:05:01 ~ 12:12:42 KST. 시드는 파일마다 새로 뽑았습니다.
- 명령: `bun run heavy mutation --clean-env -- sh -c 'bun run test:mutation --base 8735b5c40; ZGW_MUTATION_COUNT=9999 bun run test:mutation follow-web.test.ts day-lines-web.test.ts agent-tool-blocked-web.test.ts'`
- 뮤테이션 테스트 556개 파일의 기준 줄 5322개를 모두 찾았습니다(없는 것 0개).
- 바뀐 줄을 감시하는 55개 파일 가운데 54개가 통과했고 1개가 실패했습니다. 세 파일의 모든 자리는 모두 통과했습니다.

## 살아남은 변이 하나

`outbox-web`, 시드 1031718808: `web/app.js`의 `renderOutbox`에서 두 번째 `changed = true`를 지운 변이입니다. 이 줄은 8735b5c40에도 있던 줄이고 이번 수정들이 바꾸지 않았습니다. 작업 8f3d9769가 시드 487150772에서 먼저 찾아 노트에 적기로 했습니다. 이번 수정들이 바꾼 줄에서는 살아남은 변이가 없습니다.

합치기 전에 살아남았던 세 변이(`refreshToolPermissions`의 `&&`, `web/follow.js`의 `box.height > 0`, `arrangeRows`의 거르는 줄)는 이번 실행에서 모두 잡혔습니다.

## 파일별 결과

| 범위 | 파일 | 시드 | 결과 |
|---|---|---|---|
| 바뀐 줄 | access-restart | 1986426298 | 통과 |
| 바뀐 줄 | accounts-api | 1427802322 | 통과 |
| 바뀐 줄 | accounts-change-notice | 628182616 | 통과 |
| 바뀐 줄 | accounts-service | 666317280 | 통과 |
| 바뀐 줄 | agent-collaboration-f3 | 249869558 | 통과 |
| 바뀐 줄 | agent-collaboration-notice | 3688171311, 3448668694, 447730842, 1430535662, 2399953389 | 통과 |
| 바뀐 줄 | agent-draft-reopen | 63865104 | 통과 |
| 바뀐 줄 | agent-model-web | 946026644, 39075224 | 통과 |
| 바뀐 줄 | agent-tool-blocked-web | 810585100 | 통과 |
| 바뀐 줄 | agent-tool-web | 1521381105 | 통과 |
| 바뀐 줄 | app-download | 517354457 | 통과 |
| 바뀐 줄 | blockcopy-web | 268708562 | 통과 |
| 바뀐 줄 | bridge-plist-sync | 1859220680 | 통과 |
| 바뀐 줄 | chat-labels-web | 1123924897 | 통과 |
| 바뀐 줄 | chat-overflow-web | 604657416 | 통과 |
| 바뀐 줄 | chat-steps-web | 1035430865 | 통과 |
| 바뀐 줄 | cli-access | 1723241032 | 통과 |
| 바뀐 줄 | cli-pair | 94067351 | 통과 |
| 바뀐 줄 | cli-setup | 181800698 | 통과 |
| 바뀐 줄 | conn-lost-web | 148158549 | 통과 |
| 바뀐 줄 | consent | 1701449528 | 통과 |
| 바뀐 줄 | day-lines-web | 1584410829 | 통과 |
| 바뀐 줄 | default-font-web | 1038138670 | 통과 |
| 바뀐 줄 | enroll-web-page | 8975453 | 통과 |
| 바뀐 줄 | follow-web | 1687557289 | 통과 |
| 바뀐 줄 | gateway-hosts | 1279043183 | 통과 |
| 바뀐 줄 | head-avatar-web | 1207742188 | 통과 |
| 바뀐 줄 | heavy-slots-web | 1109897938 | 통과 |
| 바뀐 줄 | look-web | 710345797 | 통과 |
| 바뀐 줄 | manual-layout | 640344198 | 통과 |
| 바뀐 줄 | motion-web | 1526980126 | 통과 |
| 바뀐 줄 | onboarding-server | 853763667 | 통과 |
| 바뀐 줄 | outbox-web | 1031718808 | 실패 |
| 바뀐 줄 | owner-guard | 748433154, 1168752201 | 통과 |
| 바뀐 줄 | pages-web | 1500735094 | 통과 |
| 바뀐 줄 | question-card-markdown-web | 1136146302 | 통과 |
| 바뀐 줄 | question-input-split-web | 359812752 | 통과 |
| 바뀐 줄 | question-multiline-web | 2137325235 | 통과 |
| 바뀐 줄 | rows-web | 326121738 | 통과 |
| 바뀐 줄 | scheduled-runs-web | 935694309 | 통과 |
| 바뀐 줄 | sendmode-web | 1883178150 | 통과 |
| 바뀐 줄 | settings-i18n-web | 1775935289 | 통과 |
| 바뀐 줄 | setup-wizard | 184404664 | 통과 |
| 바뀐 줄 | slash-ime | 2069188805 | 통과 |
| 바뀐 줄 | tooltip-web | 591126266 | 통과 |
| 바뀐 줄 | tour-web | 644950030 | 통과 |
| 바뀐 줄 | usage-web | 21104333 | 통과 |
| 바뀐 줄 | voice-mic-web | 1840623206 | 통과 |
| 바뀐 줄 | voice-web | 330305201 | 통과 |
| 바뀐 줄 | windows-phone | 249461715 | 통과 |
| 바뀐 줄 | windows-setup | 312836760 | 통과 |
| 바뀐 줄 | workchat-web | 1149450471 | 통과 |
| 바뀐 줄 | workpage-pane-web | 1521401011 | 통과 |
| 바뀐 줄 | workpage-web | 1935363990 | 통과 |
| 바뀐 줄 | worktodo-web | 1497210323 | 통과 |
| 모든 자리 | agent-tool-blocked-web | 2045758999 | 통과 |
| 모든 자리 | day-lines-web | 167408938 | 통과 |
| 모든 자리 | follow-web | 1701842551 | 통과 |
