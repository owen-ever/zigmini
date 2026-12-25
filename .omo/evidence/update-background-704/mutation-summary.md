# 뮤테이션 기록 (2026-12-24 KST, 새 무작위 시드)

첫 실행은 `6038f43c8`에서 01:20-01:38에 돌았습니다(52개 묶음). 살아남은 변이는 가드를 더하거나 필요 없는 줄을 지워 막았습니다. 둘째 실행은 7a5c98a4까지 합친 코드에서 04:26-04:39에 돌았습니다. 둘째 실행에서 살아남은 세 개도 가드를 더해 막았고, 그 세 묶음은 모든 변이를 돌렸습니다(148개). 거기서 남은 두 개를 막은 뒤 엔진 `update-background` 묶음의 모든 변이 64개를 다시 돌려 0개가 살아남았습니다.

대상 줄 확인: `MUTATION_ANCHORS checked=3881 missing=0 unchecked=49`. 읽지 못한 49개 가운데 이 묶음이 바꾼 파일을 보는 시험은 따로 찾아 돌렸거나 7a5c98a4의 기록에 있습니다. `src/voice/install.ts:182`의 변이는 이 묶음이 바꾸지 않은 파일입니다(`mutation-survivor-not-mine.md`).

## 둘째 실행(합친 코드)

| 시험 | 시드 | 변이 | 살아남음 |
| --- | --- | --- | --- |
| command-keeper | 205237259 | 16 | 0 |
| generation-recovery | 2051248399 | 20 | 0 |
| keep-records | 1663197044 | 16 | 1 |
| local-request | 852315705 | 2 | 0 |
| main-move | 1426020918 | 16 | 1 |
| message-line | 1444202464 | 16 | 0 |
| rpc-host-gc | 2044788848 | 12 | 0 |
| runtime-generations | 2036339222 | 24 | 0 |
| update-handoff-health | 646508235 | 12 | 0 |
| update-handoff | 29283490 | 24 | 0 |
| update-parked-work | 269277672 | 16 | 0 |
| work-recovery | 1765929879 | 16 | 0 |
| keep-records | 519809838 | 36 | 0 |
| main-move | 1280726328 | 48 | 0 |
| security-baseline | 260236845 | 20 | 0 |
| engine-5179-command-keeper | 351252658 | 6 | 0 |
| engine-5179-one-binding | 539398751 | 6 | 0 |
| engine-5179-run-resume-repeat | 980900198 | 6 | 0 |
| engine-5179-table-model-missing | 1678218242 | 4 | 0 |
| engine-5179-task-send-lane | 67198653 | 8 | 0 |
| engine-5179-update-background | 1233546170 | 64 | 0 |
| engine-5179-update-background | 632792683 | 64 | 2 |
| engine-5179-update-background | 634873554 | 6 | 1 |

## 첫 실행

| 시험 | 시드 | 변이 | 살아남음 |
| --- | --- | --- | --- |
| access-restart | 204188558 | 20 | 0 |
| agent-isolation-t23 | 710644059 | 16 | 0 |
| bridge-plist-sync | 1363349458 | 19 | 0 |
| cli-access | 1420256256 | 20 | 0 |
| cli-doctor | 1097477355 | 20 | 0 |
| cli-launchd | 74041000 | 20 | 0 |
| command-keeper | 975448420 | 16 | 0 |
| generation-recovery | 1041656380 | 20 | 0 |
| git-guard-recheck | 172058210 | 16 | 0 |
| harness-mcp-isolation | 123019238 | 4 | 0 |
| keep-records | 1898456182 | 16 | 3 |
| left-parks | 979403308 | 13 | 0 |
| main-move | 2112450795 | 16 | 0 |
| onboarding-server | 676544318 | 24 | 0 |
| reconcile-work | 461109793 | 20 | 0 |
| required-question-resume | 186434703 | 15 | 0 |
| runtime-generations | 2065485079 | 24 | 1 |
| schema-guard | 2057443249 | 16 | 0 |
| service-watch | 1043835925 | 20 | 0 |
| settings-text | 1156511712 | 8 | 0 |
| setup-wizard | 617947063 | 24 | 0 |
| update-handoff | 359038109 | 24 | 1 |
| update-helper | 1897099938 | 20 | 0 |
| update-parked-work | 63101668 | 16 | 0 |
| update-text | 933827213 | 8 | 0 |
| updater-rerun | 100828300 | 7 | 0 |
| voice-install | 780418952 | 16 | 1 |
| work-recovery | 402390699 | 16 | 0 |
| engine-5179-command-keeper | 1727198877 | 6 | 0 |
| engine-5179-run-resume-repeat | 2001798868 | 6 | 0 |
| engine-5179-table-model-missing | 1234860300 | 4 | 0 |
| engine-5179-task-send-lane | 351198406 | 8 | 0 |
| engine-5179-update-background | 2047699249 | 6 | 0 |
| web-onboarding-login-task-4 | 798456686 | - | 0 |
