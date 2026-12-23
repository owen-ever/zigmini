# 명령을 맡은 프로그램이 10초 동안 답하지 않을 때 (명령 117)

| 물음 | 확인한 것 | 근거 |
| --- | --- | --- |
| 작업(AI)이 받는 글 | 고치기 전에는 두 갈래였습니다. 프로세스가 확인되면 "still running", 확인하지 못하면 "was cut". 다시 붙은 명령은 붙은 시각을 시작 시각으로 적으므로, 두 번째 업데이트부터는 돌고 있어도 "was cut"이 될 수 있었습니다. | 엔진 `terminal/restore.js`, `terminal/orphan-reaper.js`의 `confirmOwner`(허용 차이 2초), `terminal/runtime-session.js:82` |
| 고친 뒤의 글 | 프로세스가 없을 때만 "was cut"이라고 합니다. 그 밖에는 "닿지 못했고 아직 돌고 있을 수 있음, 그 프로세스가 끝나기 전에는 다시 시작하지 말 것"과 프로세스 번호를 알립니다. | `omo-5.1.79-command-keeper.patch`의 `restore.js`, `restore-digest.js` |
| 나중에 다시 붙는지 | 붙지 않습니다. 붙지 못한 명령은 새 엔진의 기록에 남지 않습니다. | 엔진 `terminal/terminal-manifest.js`의 `persistRestored` |
| 끝없이 남는지 | 남지 않습니다. 아무도 붙지 않은 지 15분이 지나면 SIGTERM, 5초 뒤 SIGKILL로 끝냅니다. 늦게 받은 연결 요청은 이미 끊긴 연결이므로, 끊김을 본 때부터 15분을 다시 셉니다. 명령과 연결이 모두 없어지면 프로그램도 끝납니다. | `src/keeper/keeper.ts:29, 72-76, 153-170, 185-187`, 가드 "704 a command that nobody opens again is stopped after 15 minutes" |
| 막지 못하는 경우 | 프로그램이 영영 멈춘 상태(예: SIGSTOP)면 스스로 15분을 세지 못합니다. 코드에서 그렇게 되는 길은 찾지 못했습니다. | 코드 읽기 |

# 되살리기가 도중에 끝날 때 이미 붙인 명령 (명령 118)

명령을 감시보다 먼저 붙이면서 생긴 물음입니다. 세션을 옮길 때 엔진은 세션의 배경 목록에 있는 명령만 다음 엔진에 남기고(`terminal/session-bundle.js`의 `handOver`), 나머지는 끝냅니다.

| 끝나는 길 | 고치기 전 | 고친 뒤 |
| --- | --- | --- |
| 세션이 닫히는 중에 되살리기를 그만둠 | 붙인 명령이 목록에 없어 옛 엔진과 함께 끝남 | 목록에 들어감. 옮기면 남고, 닫으면 끝남 |
| 되살리기의 오류(예: 대화 파일을 읽지 못함) | 목록에 들어감 | 같음 |
| 이미 바뀐 세션의 오류(stale context) | 목록에 들어가지 않음 | 목록에 들어감 |
| 엔진이 갑자기 꺼짐 | 연결이 끊기고 저장된 기록은 그대로라, 다음 엔진이 15분 안에 다시 붙음 | 같음 |

등록 에이전트의 명령은 명령을 맡은 프로그램에 맡기지 않으므로(`terminal/tools/spawn.js`), 허락을 기다리는 길에는 붙일 명령이 없습니다.
가드 "747 a restore that is given up still takes the commands it brought back into the session"은 고치기 전 패치에서 실패했습니다(2026-12-24 03:34 KST, 붙인 명령 `[]`).
