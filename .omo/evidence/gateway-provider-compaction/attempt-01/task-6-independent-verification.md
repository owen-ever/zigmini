confirmed

# Task 6 독립 확인 (범위 한정 단위/후보 확인, 최종 게이트 검토 아님)

## 대상

- 작업 트리: `~/Developer/zigmini-gateway-compaction-784504a7-package`, 브랜치 `build/compaction-package`
- 커밋 `51dd43f32c8e9bd4f226b57bf685df0504f94c7f`, 트리 `7c14388d058a5beed12e8524804388707f360842` (직접 `git rev-parse`로 확인, DoneClaim과 일치)
- 후보: `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6` (task7용으로 유지)
- manifest SHA256 `0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949` (직접 `shasum`, 일치)
- 계획 SHA256 `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14` (직접 계산, DoneClaim과 일치)

## 기준표

| 기준 | 결과 | 근거 |
| --- | --- | --- |
| DoneClaim 존재 | 통과 | 파일을 읽었음. 추적되지 않은 커밋 후 문서이며 DoneClaim이 그렇게 밝힘 |
| 커밋/트리 SHA | 통과 | 직접 `git rev-parse` |
| `git --no-pager diff --check HEAD^ HEAD` | 통과 | 종료 코드 0 직접 실행 |
| 커밋 파일 | 통과 | `git diff --stat`: 21개 파일, 3603 추가 14 삭제 |
| manifest 개정 6, upstream 핀 | 통과 | revision 6, omo 5.1.35, senpi 2026.10.16. 이전 manifest와 upstream, pristine, entrypoint, patchRoot가 동일 |
| 패치 순서 | 통과 | 기존 5개가 앞 순서 그대로, 뒤에 model, refusal, preservation, intent 순 (총 9개) |
| 패치 SHA | 통과 | 직접 계산한 4개 신규 SHA가 DoneClaim 표와 일치. 기존 5개 패치 파일은 이 커밋의 diff에 없음 |
| 파일 목록 | 통과 | 61개. 경로 정렬됨. 모든 original/patched 값이 64자리 hex |
| 전체 original 해시 | 통과 | 기존 36개의 original은 전부 이전 manifest와 동일. 신규 25개 추가. 직접 `verifyHashes(pristine, manifest, "originalSha256")`가 통과 |
| 후보 final 해시 | 통과 | 직접 `verifyHashes(후보, manifest, "patchedSha256")`가 통과 (61개) |
| 기존 파일의 patched 변화 | 통과 | 기존 36개 중 5개만 변함 (agent-session.d.ts, agent-session.js, stream.js, runner.js, types.d.ts). 압축 패치가 같은 파일을 바꾸므로 예상된 변화 |
| 후보 실행파일 경계 | 통과 | `node_modules/.bin/omo`가 `../omo-ai/bin/omo.js` 상대 링크. launcher 영수증의 CLI는 번들이 아닌 `node_modules/@code-yeongyu/senpi/dist/cli.js` |
| 패치된 비번들 그래프 | 부분 확인 | 영수증이 nodes 1745, edges 5915, 그래프 SHA를 기록하고 manifest 런타임 노드 SHA가 manifest와 맞음. 그래프를 다시 계산하지는 않음 |
| .5 증거와 소스 보존 | 통과 | 기존 manifest 36개 original이 불변. 기존 5개 패치 목록·순서가 prefix로 보존됨. 기존 request-rules와 phantom 테스트는 개정 6에 맞춰 prefix와 영수증 연결 방식으로 갱신됐고 약화되지 않음 |
| 패키지 불일치 음성 테스트 | 통과 | `task-6-mismatch.json`: original, order, final 세 경우 모두 rejected, published false, partials 0 (사유 `engine_hash_mismatch`, `patch_context_mismatch`) |
| sparse fixture가 전체 original 해시를 주장하지 않음 | 통과 | `engine-compaction-package.hashes.json`의 전체 파일 영수증은 후보 빌드 출력에서 만든 것이고, DoneClaim과 diff에 sparse 값이 manifest에 들어간 흔적이 없음 |
| 테스트 완화/skip 없음 | 통과 | 신규 테스트·fixture에서 `skip`, `.only`, `todo(` grep 결과 0건. 수정된 3개 기존 파일은 기대값만 6/prefix로 바뀌고 검사는 더 많은 항목을 비교 |
| 단위/타입체크 영수증 | 통과 | 최종 입력 기준 57 passed 0 failed, 53 passed 0 failed, package 6 passed + typecheck 종료 0, private-strings 19 passed |
| 첫 실행 실패 이력 | 확인됨 | 첫 묶음 56 passed 1 failed(fixture realpath 비교). 수정 후 같은 묶음이 통과. 실패 기록을 숨기지 않음 |
| 뮤테이션 영수증 | 통과 | 시드 2598681711과 3360341402, 둘 다 8/8 검출. JSON의 "survived" 한 줄은 통과 대조군이며 변이 아님. 시드와 변이가 JSON에 있음 |
| 보안 영수증 | 통과 | `task-6-security.json`: 규칙 26, 발견 0, skip 0 (최초 20개 파일 팩). DoneClaim은 최종 21개 파일 재검사도 0건이라고 기록 |
| 출력 제한 | 통과 | 각 명령에 150초(보안 600초) deadline이 `task-6-checks.json`에 있음 |
| 정리 | 통과 | `task-6-cleanup.json`: cleanup 종료 0, 소유 프로세스 0. 직접 확인 결과 `/tmp/zgw-compaction-task6-784504a7`에는 `omo`만 남음. 내 확인 명령은 모두 종료 |
| git 상태 | 통과 | 추적 파일 변경 없음. 미추적은 DoneClaim 하나뿐 |

## 직접 검사한 증거

- 계획 SHA, 커밋/트리, manifest SHA, `git diff --check`, 패치 SHA 9개, manifest 구조와 이전 manifest 대비 비교.
- 기존 `verifyHashes`(`src/engine/install.ts:89`)로 후보(patched)와 pristine(original) 재계산. 둘 다 오류 없음.
- 후보 JSON의 launcher, chain(9단계), pins 구역, `task-6-checks.json`, `task-6-mismatch.json`, 뮤테이션 JSON, 보안 JSON, 정리 JSON.
- 신규 가드 파일들의 skip/only 검색과 수정된 기존 테스트 3개의 diff.

## 한계와 열린 항목

- 기존 통과한 전체 테스트 묶음과 뮤테이션은 같은 입력이므로 다시 실행하지 않았습니다. 영수증만 확인했습니다.
- 그래프 노드/엣지 수와 그래프 SHA는 다시 계산하지 않았습니다. 후보 전체 트리 SHA(`bda5d536...`)도 다시 계산하지 않았습니다.
- `.5` 트리 불변 해시(`1bb52133...`)와 pristine(`18b50295...`)의 현재값 재계산은 하지 않았습니다. `verifyHashes`로 pristine original 61개 일치는 확인했습니다.
- 구체적 우려사항은 없습니다. 위 항목은 범위 한정 확인에서 의도적으로 제외한 것입니다.
- 런타임, 실제 provider 호출, UI, gateway/RPC 연속성(task7), 최종 게이트 검토, dev 통합은 여전히 열려 있습니다.

## 정리

- 내가 만든 임시 스크립트 `/tmp/zgw-verify6-check.ts`는 삭제했고, 시작한 명령 세션은 모두 종료했습니다.
- 후보 `5.1.35-zgw.6`은 task7을 위해 의도적으로 유지합니다. 제품 코드, 실제 패키지, 운영 서비스는 변경하지 않았습니다.
