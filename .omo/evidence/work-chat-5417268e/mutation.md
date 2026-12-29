# 뮤테이션 시험 (작업 5417268e, 개선 883)

기능을 연 합친 브랜치 `test/kit-20261229`에서 2026-12-29 17:19~18:05 KST에 돌렸습니다. 명령은 `bun run heavy mutation --clean-env -- bun run test:mutation --base <커밋>`이고, 실행마다 새 무작위 시드를 씁니다. 바꿀 자리의 기준 줄 5,233개를 모두 찾았고 빠진 것은 0개입니다.

## 1. 이 작업이 바꾼 줄 (기준 `2d57a249f`, 48개 파일)

41개 통과, 7개 실패. 실패한 파일은 다음과 같습니다. 제품의 결함은 없었고, 시험이 느슨하거나 시험의 준비가 틀렸습니다.

| 파일 | 시드 | 잡은 수 | 까닭 |
|---|---|---|---|
| compaction-failure-log | 423920157 | 14/16 | 홈 폴더를 ~로 바꾸는 두 자리를 보는 시험이 없었음 |
| default-font-web | 2075085943 | 17/20 | 스타일 파일 세 개의 형식을 보는 시험이 없었음 |
| update-parked-work | 1425393357 | 15/16 | 업데이트가 끝난 작업의 답을 자를 때의 시험이 없었음 |
| work-chat | 71555987 | 10/12 | 여러 조각으로 온 글, 번호가 빠진 봉투의 시험이 없었음 |
| work-instruction-done | 1856826601 | 131/135 | main이 안 읽은 글이 있을 때의 닫기, 멈춘 답 뒤의 상태를 보는 시험이 없었음 |
| work-user | 1656792057 | 16/24 | 글이 스스로 나가는지, 화면에 바로 알리는지 등 여덟 자리 |
| worktodo-web | 1227514699 | 시작하지 못함 | 시험이 읽는 파일 두 개를 복사 목록에 넣지 않음 |

## 2. 표본이 아니라 모든 자리를 바꿔 본 결과

표본은 바꿀 수 있는 자리의 일부만 봅니다. 그래서 이 작업의 시험은 모든 자리를 한 번씩 바꿔 봤습니다.

| 파일 | 처음 | 시험을 더한 뒤 |
|---|---|---|
| work-chat | 95/103 | 101/101 |
| work-todo | 79/82 | 82/82 |
| work-user | 105/119 | 118/119. 남은 하나(`src/work.ts`의 `this.schedule(workId)`)는 시험을 고친 뒤 손으로 바꿔 잡히는 것을 확인 |
| workchat-web | 표본 19/20 | 108/108 (시드 632997267) |
| worktodo-web | - | 40/40 (시드 1431658192) |
| workpage-pane-web | - | 83/86 (시드 1923465103). 남은 셋은 시험을 더한 뒤 하나씩 손으로 바꿔 모두 잡히는 것을 확인 |
| default-font-web | - | 29/29 (시드 2007251064) |
| update-parked-work | - | 27/27 (시드 717999456) |
| work-instruction-done | 131/135 | 135/135 (시드 1706656920) |

## 3. 시험을 더한 뒤 (기준 `c059273b0`, 10개 파일)

| 파일 | 시드 | 잡은 수 | 결과 |
|---|---|---|---|
| compaction-failure-log | 648078367 | 16/16 | 통과 |
| default-font-web | 1296153632 | - | 실패 |
| update-parked-work | 467197017 | 16/16 | 통과 |
| work-chat | 1533627814 | 12/12 | 통과 |
| work-instruction-done | 1706656920 | 135/135 | 통과 |
| work-todo | 181081074 | 12/12 | 통과 |
| work-user | 572232618 | 24/24 | 통과 |
| workchat-web | 801976075 | 19/20 | 실패 |
| workpage-pane-web | 449322203 | 16/16 | 통과 |
| worktodo-web | 2036199573 | 16/16 | 통과 |

실패한 두 파일은 2번의 표에서 모든 자리를 훑어 통과했습니다. default-font-web은 복사 목록에 스타일 파일을 더했고, workchat-web은 질문 카드 뒤의 줄을 보는 시험을 더했습니다.

## 4. 리뉴얼의 마지막 커밋을 합친 뒤 (기준 `39fb645b3`, 11개 파일)

| 파일 | 시드 | 잡은 수 | 결과 |
|---|---|---|---|
| agent-collaboration-f3 | 2219429080 | - | 통과 |
| agent-collaboration-notice | 5개 | - | 통과 |
| chat-overflow-web | 1307396695 | 10/10 | 통과 |
| conn-lost-web | 652610701 | 11/12 | 실패 |
| default-font-web | 754907615 | 20/20 | 통과 |
| head-avatar-web | 1163365409 | 11/11 | 통과 |
| manual-layout | 740015628 | 2/2 | 통과 |
| sendmode-web | 2057421890 | 24/24 | 통과 |
| workchat-web | 1890573749 | 20/20 | 통과 |
| workpage-pane-web | 2049860051 | 16/16 | 통과 |
| worktodo-web | 1009218699 | 16/16 | 통과 |

conn-lost-web에서 살아남은 하나는 좁은 화면의 경계 640px를 641px로 바꾼 것입니다. 폭이 641px인 화면은 늘 rail 상태이고(`web/pages.js:31`), 바로 위의 rail 규칙이 같은 모습을 그립니다. 어떤 화면에서도 차이를 볼 수 없으므로 까닭과 함께 제외 목록에 넣었습니다. 그 뒤 모든 자리를 훑은 결과: 22/22 (시드 1738310025).

## 5. 리뉴얼이 나중에 바꾼 줄과, 전수 테스트에서 찾은 고침 둘 (42개 파일)

2026-12-29 19:11~19:21 KST, 커밋 `628f77e5a`. 리뉴얼이 자기 뮤테이션(`b5b07513e`) 뒤에 바꾼 줄을 보는 파일과, 전수 테스트에서 찾은 두 고침(`src/store.ts`의 조회, 버그 893)을 보는 파일입니다. 바꿀 자리의 기준 줄 5,234개를 모두 찾았습니다. 40개 통과, 2개 실패(586초).

| 파일 | 시드 | 잡은 수 | 결과 |
|---|---|---|---|
| access-restart | 1657798591 | 20/20 | 통과 |
| accounts-web | 204376394 | - | 실패 |
| agent-collaboration-admission | 1461124495 | - | 통과 |
| agent-collaboration-cancel | 3943535183 | - | 통과 |
| agent-collaboration-f3 | 1511349141 | - | 통과 |
| agent-collaboration-f4 | 3987599228 | - | 통과 |
| agent-collaboration-final-reply | 293997344 | - | 통과 |
| agent-collaboration-gaps-counterexample | 2070824831 | - | 통과 |
| agent-collaboration-gaps-engine | 1935061366 | - | 통과 |
| agent-collaboration-gaps-http | 720861966 | - | 통과 |
| agent-collaboration-gaps-race | 1823009243 | - | 통과 |
| agent-collaboration-gaps-restart | 266695878 | - | 통과 |
| agent-collaboration-lineage | 1446668435 | - | 통과 |
| agent-collaboration-questions | 2207863820 | - | 통과 |
| agent-collaboration-read | 1090440193 | - | 통과 |
| agent-collaboration-recovery | 3618490937 | - | 통과 |
| agent-collaboration-results | 802983194 | - | 통과 |
| agent-collaboration-stop | 2033778045 | - | 통과 |
| agent-collaboration-store | 683797167 | - | 통과 |
| agent-collaboration-terminal | 2412419249 | - | 통과 |
| agent-collaboration-tool-permission | 519218044 | - | 통과 |
| agent-control | 94188893 | - | 통과 |
| agent-isolation-t04 | 1094481796 | 12/12 | 통과 |
| agent-isolation-t23 | 922420396 | 16/16 | 통과 |
| agent-tool-client-origin | 1977634841 | 13/13 | 통과 |
| android-release-signing | 613134247 | 10/10 | 통과 |
| bootstrap-page-web | 450303526 | 24/24 | 통과 |
| bridge-plist-sync | 1795431253 | 20/20 | 통과 |
| cli-access | 694787897 | 20/20 | 통과 |
| fonts-web | 927227829 | 24/24 | 통과 |
| fonts | 1251324448 | 16/16 | 통과 |
| gateway-hosts | 1581727594 | 20/20 | 통과 |
| introduction | 1355574377 | 4/4 | 통과 |
| misc-text | 302327229 | 8/8 | 통과 |
| onboarding-server | 1226685091 | - | 실패 |
| package-shape | 822254805 | 20/20 | 통과 |
| page-origin | 480368797 | - | 통과 |
| profile-prompt | 1902542943 | 16/16 | 통과 |
| release-pack | 2147123297 | 20/20 | 통과 |
| setup-wizard | 526214076 | 24/24 | 통과 |
| test-server-address | 1697219465 | 12/12 | 통과 |
| work-detail | 1435717173 | 16/16 | 통과 |

실패한 두 파일과 그 뒤에 한 일입니다. 제품의 결함은 없었습니다.

- **onboarding-server**(시드 1226685091): 시작하지 못했습니다. 설정 화면이 이제 글꼴 파일도 주는데, 시험의 복사 목록에 그 파일이 없었습니다. 목록에 더한 뒤 모든 자리를 훑어 192/192를 잡았습니다(시드 1031700480).
- **accounts-web**(시드 204376394): 살아남은 하나는 결과가 같은 변이입니다. `i === at`를 앞에서 이미 가르므로 `i > at`와 `i >= at`가 달라지는 입력이 없습니다. 까닭과 함께 제외 목록에 넣었습니다. 모든 자리를 훑자 324/327이었고(시드 2049309225), 남은 셋은 계정의 번호와 상태 표시를 보는 시험이 없어서였습니다. 시험을 더한 뒤 세 변이를 하나씩 손으로 넣어 모두 잡히는 것을 확인했습니다. 더한 뒤에 327곳 전체를 다시 훑지는 않았습니다.

버그 893의 고침이 바꾼 줄은 따로 모든 자리를 훑었습니다. agent-isolation-t04 17/17, agent-control 5/5입니다. agent-control은 처음에 4/5였고, 링크를 거친 쓰기를 보는 시험을 더했습니다.

## 6. 버그 895가 바꾼 줄 (기준 `c08fd2a3a`)

2026-12-30 00:24~00:37 KST. 바뀐 줄을 보는 파일 7개와, 새로 쓴 코드를 함께 쓰게 된 head-avatar-web을 돌렸습니다.

| 파일 | 시드 | 잡은 수 | 결과 |
|---|---|---|---|
| follow-web | 1090477939 | 12/12 | 통과 |
| workchat-web | 626523223 | 19/20 | 실패, 아래에서 고침 |
| conn-lost-web | 1809608 | 12/12 | 통과 |
| outbox-web | 2114191061 | 24/24 | 통과 |
| head-avatar-web | 1836746982 | 11/11 | 통과 |
| chat-overflow-web | 661262520 | 10/10 | 통과 |
| agent-collaboration-f3, agent-collaboration-notice | 159144329 등 | 모두 | 통과 |

살아남은 하나는 "새 글" 단추가 스크롤 신호 바로 뒤에 숨어 있는지를 보는 시험이 없어서였습니다. 제품의 결함은 아니었고 시험을 더했습니다.

그다음 표본이 아니라 모든 자리를 훑었습니다. 경계 값이 핵심인 코드라, 크고 작음을 바꾸는 변이와 숫자를 바꾸는 변이도 더했습니다.

| 코드 | 처음 | 시험을 더한 뒤 |
|---|---|---|
| `web/follow.js`와 `web/app.js`의 스크롤 줄 | 기본 변이 26/27, 경계 변이를 더해 58/67 | 62/67. 남은 5개는 결과가 같은 변이 |
| `web/workchat.js`의 스크롤 줄 | 10/10 | 10/10 |

- 더한 시험: 글을 보내면 맨 아래로 감(F25), 1px만 올리는 이동(F26), 움직임 없이 글만 짧아짐(F15), 더 위에 내 글이 없을 때의 ▲(F23).
- 결과가 같은 5개: 바로 앞에서 1px 안의 움직임을 이미 걸러 내므로 0과 비교하는 자리를 조금 바꿔도 달라지는 입력이 없습니다. 까닭과 함께 `test/mutation/follow-web.test.ts`의 제외 목록에 있습니다.

마지막으로 새 시드로 다시 돌렸습니다: follow-web 12/12(시드 1279075058), workchat-web 20/20(시드 1708760885).

## 7. 저장소에 넣지 않은 기록

변이 기록 JSON 네 개는 보안검사에 걸려 넣지 않았습니다(시드 423920157, 801976075, 632997267, 1708760885. 규칙 `email` 1건, `internal-host` 9건). 결과는 위의 표에 있고, 같은 시드로 다시 만들 수 있습니다.

## 8. 밤에 합친 뒤 (2026-12-30)

2026-12-30 04:43 KST, 코드는 패키지의 `5eeaf558b`와 같습니다. 작업 채팅의 줄과 합치면서 손으로 푼 곳만 돌렸습니다. 다른 작업의 줄은 각 작업이 돌립니다.

| 대상 | 시드 | 잡은 수 |
|---|---|---|
| `web/workchat.js` (workchat-web) | 1012485082 | 20/20 |
| `web/workpage.js` (workpage-pane-web) | 1675081524 | 16/16 |
| `web/workpage.js` (workpage-web) | 184187278 | 16/16 |
| `web/worktodo.js` (worktodo-web) | 240260402 | 16/16 |

- 앵커 검사: 뮤테이션 시험 555개 파일, 감시할 자리 5,283개, 못 찾은 것 0개.
- 앱에서 손으로 넣은 한 줄(`Pages.kt`의 `closed()`에 있는 `test = null`): 그 줄을 빼면 `AccountsModelTest` 20개 가운데 `leavingTheScreenDropsATestAndItsLateResult` 하나만 실패합니다.
