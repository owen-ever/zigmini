# 증거: 버그 679 수정(이전 도구로 옮긴 설치의 음성 "설치됨" 오판정)

- 작업: eee21a09, 2026-12-22 KST. 브랜치 `fix/voice-installed-679-eee21a09`, 기준 origin/dev `8f4b94ffe`.
- 운영자 결정: 2026-12-22 확인함 카드 「679 수정」 답 "지금 고침 (추천)". 설치 여부를 파일 이름이 아니라 실제 설치 결과로 판정하고, 이전 도구는 다른 파일 이름을 씁니다.
- 원인(작업 6f3f3efc가 확인): `.omo/evidence/backup-voice-6f3f3efc/README.md`, 노트 679.
- 운영 게이트웨이, 운영 홈의 음성 폴더, 운영 DB는 건드리지 않았습니다. 실제 음성 설치(약 8GB)는 하지 않았습니다.

## 고친 내용

| 곳 | 전 | 뒤 |
| --- | --- | --- |
| 설치 판정(`src/voice/install.ts` `voiceInstalled`) | `installed.json`이 있으면 설치됨 | `installed.json`이 설치기 모양(`uv`, `models.stt`, `models.tts`, `installedAt`이 문자열)이고 uv, STT·TTS 서버 파일, `fetch-models.py`, 두 모델 폴더가 모두 있어야 설치됨 |
| 게이트웨이 설치 상태·설치 요청(`VoiceInstaller.installed`) | 파일 존재 | `voiceInstalled` |
| 음성 켜기 막기(`VoiceSetting`, `src/main.ts`) | 파일 경로를 받아 존재 확인 | 판정 함수를 받음(`() => voiceInstalled(voiceFiles)`) |
| `zigmini doctor`(`systemDoctorDeps`) | 파일 존재 | `voiceInstalled` |
| `zigmini migrate`(`src/cli/migrate.ts`) | 계획을 `<홈>/voice/installed.json`에 씀 | 계획을 `<홈>/voice/migrate-plan.json`에 씀(`VoiceLayout.migratePlan`) |
| 설치 마지막(`installVoice`) | `installed.json`을 덮어씀 | 그 파일이 설치기 모양이 아니면(옛 계획) `migrate-plan.json`으로 옮긴 뒤 씀. 그 이름에 파일이 있으면 건드리지 않음 |
| 끝난 단계 건너뛰기(`installVoice`) | uv만 파일을 다시 확인 | 단계마다 남기는 파일(`stepFiles`)이 없으면 그 단계만 다시 돎 |

- doctor 경고는 새로 더하지 않았습니다. 판정이 같아져서 "음성 켜짐 + 설치 안 됨"이면 기존 「음성 설치」 경고가 나옵니다(`src/cli/doctor.ts` `voice.install`). "음성 꺼짐 + 설치 안 됨"은 새 설치와 같은 정상 상태입니다.
- 끝난 단계 다시 확인은 판정을 바꾸면서 생기는 빈틈을 막습니다. 판정만 바꾸면, 모델을 지운 홈에서 설치를 눌러도 상태 파일의 "끝난 단계"를 보고 아무것도 받지 않고 끝납니다(확인됨: 시험 `a-finished-step-whose-files-are-gone-runs-again`이 고치기 전 "a deleted model"에서 실패).

## 고치기 전 실패, 고친 뒤 통과 (단위·감시 시험)

명령: `bun test test/unit/voice-install.test.ts test/unit/cli-migrate.test.ts`(깨끗한 환경). 고치기 전은 같은 worktree에서 `src` 변경만 되돌린 상태입니다.

- 고치기 전(`guards-before.txt`): 48 통과, 7 실패.
  - 버그 그대로의 실패 4개:
    - `a-home-with-only-the-old-migrate-plan-can-install-voice-and-keeps-the-plan`: "bug 679: the old plan is not an install"(옛 계획만 있는 홈을 설치됨으로 봄)
    - `a-finished-step-whose-files-are-gone-runs-again`: "a deleted model"(모델이 없는데 설치됨)
    - `doctor-on-an-npm-install-judges-the-voice-folder-like-the-gateway`: doctor가 옛 계획만 있는 홈을 설치됨으로 봄
    - `migrate copies data, secrets, engine and voice plan ...`: `migrate-plan.json` 없음(계획을 `installed.json`에 씀)
  - 새 API 때문의 실패 3개: `voiceInstalled` 없음 1개, `VoiceSetting` 둘째 인자가 파일 경로라서 판정 함수를 못 받음 2개.
- 고친 뒤(`guards-after.txt`): 55 통과, 0 실패.
- 타입 검사와 관련 단위 시험(무거운 명령 슬롯 test): `bun x tsc --noEmit` 통과, `voice-install`, `cli-migrate`, `voice-setting`, `cli-doctor`, `voice-web` 5개 파일 130 통과, 0 실패.

## 격리 게이트웨이의 실제 API 응답

- 방법: `qa-api-before.txt`, `qa-api-after.txt`의 첫 줄. worktree에서 시험 틀(`test/contract/question-notifications.harness.ts`)로 게이트웨이를 띄웠습니다. `BUN_INSTALL_GLOBAL_DIR=<worktree>`로 npm 설치로 판정되게 했습니다. 격리 홈, 격리 포트, launchd 접두사 `com.example.qa679`를 썼습니다. 내려받기는 닫힌 포트의 프록시로 막았습니다. 확인 스크립트는 저장소 밖 임시 폴더에 두었고 커밋하지 않았습니다.
- 두 홈: "옮긴 홈"은 이전 도구의 `voicePlan`을 `<홈>/voice/installed.json`에 쓴 홈입니다(옛 이전 도구와 같음). "새 홈"은 음성 폴더가 없는 홈입니다. 두 홈 모두 음성 설정은 꺼짐입니다.

| 확인 | 옮긴 홈, 고치기 전 | 옮긴 홈, 고친 뒤 | 새 홈, 고치기 전 | 새 홈, 고친 뒤 |
| --- | --- | --- | --- | --- |
| 웹 `GET /api/settings/voice/install`의 `installed` | true | false | false | false |
| 앱 포트(등록 기기) `GET /api/settings/voice/install`의 `installed` | true | false | false | false |
| 웹 `PUT /api/settings/voice` `{enabled:true}` | 200 `{enabled:true}` | 409 `voice_not_installed` | 409 `voice_not_installed` | 409 `voice_not_installed` |
| `/api/health`의 `voice` | on | off | off | off |
| 웹 `POST /api/settings/voice/install` | 409 `already_installed` | 202, uv 단계에서 실패(내려받기 막음) | 202, 같은 실패 | 202, 같은 실패 |
| 끝난 뒤 음성 폴더 | `installed.json` | `installed.json`(설치가 끝나지 않아 옮기지 않음) | 없음 | 없음 |

- 고치기 전 옮긴 홈에서는 음성 켜기가 받아들여졌습니다. 코드 흐름상 이때 게이트웨이는 시험 접두사의 STT·TTS 에이전트를 없는 uv로 등록합니다(`src/main.ts` `syncVoiceAgents`, `src/voice/agents.ts`). 실행 뒤 `launchctl print gui/<uid>/com.example.qa679.{stt,tts}`는 둘 다 "Could not find service"였습니다. 등록이 실패했는지, 등록된 뒤 빠졌는지는 확인하지 않았습니다.
- 정리: 격리 홈은 매 경우 휴지통으로 옮겼습니다. 첫 고치기 전 실행은 확인 스크립트의 결함(409에도 설치 끝을 기다림)으로 멈췄습니다. 스크립트를 고친 뒤 다시 돌린 결과가 `qa-api-before.txt`입니다. 두 번째 실행 뒤 임시 폴더에 격리 홈 이름의 폴더 하나가 빈 `logs/stt.log`, `logs/tts.log`만 가진 채 남아 있었습니다(12:27 KST). 이것도 휴지통으로 옮겼습니다. 누가 만들었는지는 확인하지 않았습니다(추정: 고치기 전 옮긴 홈에서 음성을 켤 때의 에이전트 등록). 남은 시험 프로세스는 없습니다(`pgrep` 확인).

## 뮤테이션 감시 (새 무작위 시드)

- 새 시험은 모두 감시 시험(`test/unit/voice-install.guards.ts`의 `GUARDS`, `test/unit/cli-migrate.guards.ts`의 `GUARDS`)입니다. 단위 시험과 뮤테이션 실행이 같은 감시를 씁니다. 새 감시 4개와 바꾼 감시 3개(음성 2, 이전 도구 1)가 모두 뮤테이션 감시라서 비율은 100%입니다(규칙 20% 이상).
- 새 코드의 변이 영역을 더했습니다: `readInstalledMarker`, `stepFiles`, `stepPresent`, `voiceInstalled`(`src/voice/install.ts`), 바뀐 `VoiceSetting` 생성자, `systemDoctorDeps`의 `voiceInstall`(`src/cli/doctor.ts`). `installVoice`의 옛 계획 옮기기는 기존 `installVoice` 영역 안에 있습니다.
- 실행: 최신 origin/dev(`07d5b1369`)를 합친 `4c27d2e7`에서 `bun run heavy mutation --clean-env -- env ZGW_MUTATION_EVIDENCE_DIR=<이 폴더>/mutation bun run test:mutation`. 바뀐 파일을 감시하는 13개 파일을 골랐습니다(`mutation/*-mutation-select.json`).
- 결과: 13개 파일 모두 통과, 살아남은 변이 0, 135초(`MUTATION_RUN files=13 passed=13 failed=0`). 파일별 시드와 변이는 `mutation/*-seed<시드>.json`에 있습니다. 같은 시드는 `ZGW_MUTATION_SEED=<시드>`로 다시 돌릴 수 있습니다.

| 파일 | 시드 | 잡힘/표본(후보) |
| --- | --- | --- |
| voice-install | 1699626007 | 16/16 (149) |
| voice-setting | 1314655193 | 16/16 (81) |
| cli-migrate | 1226539089 | 20/20 (223) |
| cli-doctor | 1696361035 | 20/20 (157) |
| settings-text | 215278974 | 8/8 (26) |
| access-restart | 2113493105 | 20/20 (62) |
| bridge-plist-sync | 1586119544 | 17/17 (17) |
| cli-access | 1025800959 | 20/20 (130) |
| onboarding-server | 1762827319 | 24/24 (195) |
| setup-wizard | 307477990 | 24/24 (24) |
| update-check | 1863663192 | 16/16 (134) |
| accounts-api(웹 로그인 작업 4) | 1854227877 | 133 중 살아남음 0 |
| accounts-web(웹 로그인 작업 7) | 1356710358 | 64/64 |

- voice-install 표본에 든 새 코드 변이 3개(`readInstalledMarker`의 형식 검사 뒤집기, `return null` 바꾸기, `voiceInstalled`의 `&&` 뒤집기)는 새 감시가 잡았습니다. 동등 변이 목록(EQUIVALENT)은 바꾸지 않았습니다.

## 브랜치 다시 만들기 (main 지시 17)

- 까닭: 이 브랜치에 678 작업(3ce20281)의 시험 커밋 `d67b31ce`(엔진 판 22에 사용량 해제 패치를 더한 것)가 합쳐져 있었습니다. 2.7.0-beta가 판 22를 먼저 배포해서, 그 내용이 이 브랜치로 dev에 들어가면 안 됩니다.
- 방법: 그때의 origin/dev `04e505f43` 위에 이 작업 커밋 두 개만 다시 얹었습니다. 코드는 `676a96159`(옛 `f3d68b39`), 증거는 `d202d7959`(옛 `81a0725d`)입니다. 그다음 origin/dev `cb891beec`(2.7.0-beta 배포 증거)를 합쳤습니다. 옛 머리 `a4aecd02`는 로컬 백업 브랜치로 남겼습니다(push 안 함).
- 확인: `git diff --name-only origin/dev...HEAD`에는 이 작업 파일 10개와 이 증거 폴더만 있습니다. `host/omo-check/`, `test/fixtures/agent-isolation-candidate*`, `test/unit/engine-*`, `test/mutation/engine-*`는 없습니다.
- 수정 전후 단위 시험을 다시 만든 브랜치에서 한 번 더 돌렸습니다(`guards-before-r2.txt`, `guards-after-r2.txt`). 결과는 같습니다. 고치기 전 48 통과 7 실패(같은 7개 감시), 고친 뒤 55 통과 0 실패입니다.
- 위 뮤테이션 실행(`4c27d2e7`)과 격리 게이트웨이 확인은 다시 만들기 전 트리에서 했습니다. 이 작업의 소스·시험 파일 8개(`src/cli/doctor.ts`, `src/cli/migrate.ts`, `src/main.ts`, `src/voice-setting.ts`, `src/voice/install.ts`, `test/unit/cli-migrate.guards.ts`, `test/unit/cli-migrate.test.ts`, `test/unit/voice-install.guards.ts`)는 다시 만든 뒤에도 같습니다(`git diff 4c27d2e7 676a96159 -- <8개>`가 비어 있음).
