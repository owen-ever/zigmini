# Task 1 DoneClaim

## 결과

승인된 작업 1은 초기 커밋 `6a0762715a8c359041ad4f8d094b5168aca88c7f`와 부모가 마친 후속 커밋 `c5bc126`으로 완료했습니다. 아래 초기 검사 기록은 보존합니다. 최종 기준은 다음 후속 결과입니다.

- 미등록 제공자가 Claude/GPT 형태의 모델 ID를 써도 현재 모델을 유지합니다. 명시한 다른 제공자 모델은 그대로 사용합니다.
- 최종 대상 단위 검사 88개, 실제 타입 검사, 고정 파일·이력·패키지 보안검사 3개가 모두 통과했습니다.
- 새 변이 시드 `4063377976`에서 8/8을 탐지했습니다. 생존 변이는 없습니다. 새 기능 검사 74개 모두 guard입니다.
- `.5` 원본·후보 manifest 쌍은 36개입니다. 초기 보고의 35개 표기는 오기입니다.
- 작업자 검사 2회는 슬롯 대기에서 시간 제한이 끝났습니다. 부모는 이 결과를 통과로 세지 않았습니다. 후속 검사의 실행 제한은 슬롯 획득 뒤 시작하도록 분리했습니다.
- 부모가 인계한 임시 루트와 캐시를 삭제했습니다. 잔여 소유 프로세스는 0개입니다.
- 최종 패치 SHA: `9277d3d8bfb59a56f4c39e84cf68a66cb058309dfe0007fd3ff347858d38cdcd`. 자세한 명령·검사·정리는 `task-1-provider-boundary.md`, 출처는 `task-1-source-provenance.json`에 있습니다.

## 초기 커밋 기록

- 제목: `feat(engine): select compaction models within the active provider`.
- 기준 커밋: `a547f246ff9a787bee9795b173dc2700424f7930`.
- 작업 공간: `~/Developer/zigmini-gateway-compaction-784504a7-model`.
- 작성자: `owen-ever <215776236+owen-ever@users.noreply.github.com>`.
- 엔진 입력: `5.1.35-zgw.5`. 원본/후보 manifest 해시 36쌍을 모두 확인했습니다. 설치된 .4를 .5 입력으로 사용하지 않았습니다.
- 이 보고서는 자기 자신의 커밋 해시를 포함하므로 커밋 이후의 인계 산출물로 남깁니다. 보고서 검사 입력 목록도 인계 산출물입니다. 코드 커밋은 한 개입니다.

## 변경 파일

- `host/omo-check/patches/omo-5.1.35-compaction-model.patch`: 현재 제공자 자동 선택, 명시 설정 실패, 입력 용량, 요청 시점 인증, SDK 소유권, 요청/관측 메타데이터.
- `test/fixtures/engine-compaction-model.ts`: 작업 전용 로더. 실제 수정 전 엔진 함수에 설치기 patcher를 적용합니다. 실제 resolver, 확장 wiring, 설정 병합, 요약 생성, request preparation을 실행합니다. registry/auth/provider 경계만 합성합니다.
- `test/fixtures/engine/compaction-model/`: 수정 전 소스 구간 25개와 `sources.json`. 파일 목록, 줄 번호, 구간 해시 및 원본/.5 전체 파일 해시는 sources.json에 있습니다. 이미 적용된 .5 변경을 포함하는 구간은 .5를 입력 기준으로 명시했습니다.
- `test/unit/engine-compaction-model.test.ts`, `test/unit/engine-compaction-model.guards.ts`: 기능 검사 69개.
- `test/mutation/engine-compaction-model.test.ts`: 기존 fixture runner를 사용하는 별도 무작위 코드 변이 검사.
- `CHANGELOG.md`: Unreleased에 작업 1 변경과 후속 엔진 출하 필요성을 기록했습니다.
- 이 폴더의 `task-1-journal.md`, `task-1-selection.json`, `task-1-rejected.json`, `task-1-source-provenance.json`, `task-1-mutation-seed4206023458.json`, `task-1-mutation-seed4233789175.json`: 재현, 선택/실패 assertion, 출처, 변이 증거.

## 확인한 동작

자동 모드는 현재 세션 제공자의 사용 가능 snapshot에서 Sonnet/Luna 후보를 고릅니다. 현재 Sonnet/Luna를 먼저 유지하고, 일반 Luna는 fast보다 먼저 검사합니다. 등록 순서는 같은 우선순위 안에서 유지합니다. 알 수 없는 계열은 현재 모델만 사용합니다. 타사 catalog, 소진 상태, 알려진 비활성/필터 모델, 비-chat 모델로 조용히 넘어가지 않습니다.

명시 provider/model은 타사도 허용합니다. 빈 값, 형식 오류, 등록되지 않은 모델은 invalid_model입니다. 인증 없음/만료, quota, org_denied, model_unavailable은 합성 경계에서 구분했습니다. 실패 뒤 다른 모델 dispatch는 없었습니다. 기본 core 인증 준비도 만료 오류를 삼키지 않습니다.

global → trusted project → runtime 설정 병합과 auto의 상위 고정값 덮어쓰기를 실행했습니다. 저장 기본값이 아니라 세션 모델을 사용하며, 세션 모델 변경 후 다음 압축이 새 모델을 사용했습니다. 설정 쓰기 0을 확인했습니다.

실제 요청 배열에서 초기 user, assistant tool call, tool result를 비교했습니다. 작은 후보에는 원문을 줄여 보내지 않고 같은 제공자의 큰 후보를 선택했습니다. 시스템·도구·요약 제어문·출력 여유를 용량에 포함했고, 정확한 경계와 후처리로 커진 요청의 dispatch 전 거부를 검사했습니다. 현재 대화 모델의 최종 적용 fit 경계는 바꾸지 않았습니다.

선택 훅은 동기입니다. 비동기 인증 완료 전 dispatch는 0입니다. SDK-owned auto/threshold/overflow/extension stand-down, manual 예외, resumeMode off 및 명시 override를 검사했습니다. requestedModel과 responseModel 기반 observedModel을 분리했고, 관측 필드가 없을 때 선택값을 관측값으로 만들지 않습니다. streamKind는 auxiliary입니다.

기존 .5 요청 규칙 검사 14개도 통과했습니다. 이 패치는 요청 규칙 파일, Claude async onPayload 구현, snapshot:false 설정을 바꾸지 않습니다. 전체 실제 gateway/SDK 요청에서의 exactly-once 전달 증명은 후속 통합 게이트입니다.

## 명령과 결과

모든 긴 실행은 native monitor와 deadline을 사용했습니다. heavy 슬롯은 실제 공용 home에서 얻었고, 자식만 아래 환경으로 격리했습니다. 검증 때 사용한 임시 루트는 `/tmp/zgw-compaction-model-fwf5lp`이며 지금은 삭제됐습니다.

```sh
cd ~/Developer/zigmini-gateway-compaction-784504a7-model
TASK_TMP=/tmp/zgw-compaction-model-fwf5lp
# 아래 각 COMMAND 앞에 사용한 공통 실행 형식:
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy TYPE -- \
  env -i PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin \
  HOME="$TASK_TMP/home" TMPDIR="$TASK_TMP/tmp" \
  BUN_INSTALL_CACHE_DIR="$TASK_TMP/cache" COMMAND
```

| TYPE | COMMAND 및 추가 환경 | 결과 |
| --- | --- | --- |
| test | `bun test test/unit/engine-compaction-model.test.ts` (초기 패스) | exit 0, 65 pass |
| test | `bun install --frozen-lockfile --ignore-scripts` | exit 0, 잠금 의존성 10개 복원. lockfile 변경 없음 |
| test | `bun test test/unit/engine-compaction-model.test.ts test/unit/engine-request-rules.test.ts` (최종) | exit 0, 83 pass, 0 fail: 새 검사 69 + 기존 .5 검사 14 |
| test | `bun run typecheck` (최종) | exit 0, 실제 TypeScript 7.0.2 tsc |
| mutation | `ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/gateway-provider-compaction/attempt-01" bun test test/mutation/engine-compaction-model.test.ts` | exit 0, 최종 seed 4233789175, 8/8 killed, survivor 0 |
| test | `/bin/sh -c 'USER="$(id -un)"; export USER; exec bun test test/unit/private-strings.test.ts -t "every file git tracks|every commit, tag|files npm would pack"'` | exit 0, 3 pass, finding 0. 표의 세로줄 앞 escape는 Markdown 표시용이며 실제 정규식에는 escape를 넣지 않음 |
| 해당 없음 | `git diff --cached --check` | exit 0 |
| 해당 없음 | 승인된 author로 `git commit -m "feat(engine): select compaction models within the active provider"` | exit 0; 위 정확한 SHA |

단위/타입/변이 monitor outer deadline은 각각 150000 ms입니다. 보안검사는 600000 ms입니다. 변이 묶음 내부 상한은 120000 ms이며 실제 코드 후보 11개 중 최대 8개만 선택합니다. 선택된 8개 ID와 전후 코드, 판정은 최종 seed JSON에 있습니다. 동등 변이 제외는 없습니다. 같은 seed는 같은 후보 순서와 표본을 만듭니다. 기능 검사 69개 모두 guard이며, mutation driver까지 포함하면 69/70(98.6%)입니다. 기본 unit/CI 명령에는 mutation을 넣지 않았습니다.

## 실패와 해결

- 초기 typecheck exit 127: checkout의 node_modules가 없었습니다. 승인된 locked restore 후 tsc가 통과했습니다.
- LSP: TypeScript 7.0.2에 tsserver.js가 없습니다. JSON용 Biome도 설치돼 있지 않습니다. 새 의존성을 추가하지 않았으며 저장소의 실제 tsc를 사용했습니다.
- 초기 mutation exit 1: 기존 안전 정리기가 worktree 안의 임시 경로를 거부했습니다. 안전 코드를 바꾸지 않고 허용된 소유 /tmp 루트를 사용했습니다.
- 요청 model을 관측값으로 잘못 표시하던 중간 구현은 regression red pass에서 exit 1로 재현했습니다. responseModel을 사용한 최종 코드에서 통과했습니다.
- 첫 보안검사 exit 1: env -i가 USER를 제거해 Bun userInfo가 일반 문자열 unknown을 반환했습니다. private-list 분류 finding이 tracked 5183개, history 28906개 발생했습니다. 값은 기록하지 않습니다. 실제 OS 사용자명만 복원한 같은 검사에서 0건으로 통과했습니다. 실제 비공개 목록이나 자격 파일은 열지 않았습니다.
- 검사 skip, assertion 약화, allowlist, 보안검사 코드 변경은 없습니다.

## 정리 영수증

- 종료 시 소유 임시 루트를 참조하는 프로세스: 0.
- initial worktree temp root와 소유 /tmp home/tmp/cache 루트: 삭제 완료.
- 모든 test/mutation/commit monitor: 종료됨. 지속 watcher, 브라우저, 서버를 만들지 않았습니다.
- 디스크 여유: 실행 전후 45 GiB. 종료 시 fseventsd RSS: 12736 KiB. 다른 작업의 Bun 프로세스에는 조치하지 않았습니다.
- 잠금 파일대로 복원한 node_modules는 worktree에 남겼습니다. 새 의존성, 전역 설치, 서비스 교체는 없습니다.
- 작업 코드, commit, fixture와 정제한 증거는 보존했습니다.

## 후속 게이트와 통합 주의사항

이 보고서는 작업 1의 단위 검증 완료만 주장합니다. task 3의 공통 실패/수용 경계, task 4의 intent/remote payload, task 6의 manifest 연결과 실제 후보 build, task 7의 production geometry RPC/runtime/UI/Android/live 호출, task 8의 최신 dev 통합과 전체 검사, 독립 최종 review는 여기서 실행하지 않았습니다. main/dev merge, push, 설치 엔진 변경, gateway 버전 변경도 하지 않았습니다.

후속 패치는 이 패치의 최종 해시를 입력으로 사용해야 합니다. 변경된 실제 모듈은 agent-session.js, extensions/runner.js, extensions/types.d.ts, compaction/lane-policy.js, compaction/speculative.js, compaction/speculative-summary.js 및 core/compaction/compaction.js입니다. 정확한 전체 경로와 입력/출력 SHA는 task-1-source-provenance.json에 있습니다. 전체 .5 입력에 patch를 적용한 7개 모듈의 구문 검사도 통과했습니다. 공유 fixture loader와 manifest는 수정하지 않았습니다.

결정: 동기 snapshot 선택과 비동기 request preparation을 분리했습니다. 인증 확인을 동기 API에 넣거나 자동 타사 fallback을 유지하는 방안은 채택하지 않았습니다. responseModel이 없는 제공자의 실제 응답 모델은 관측되지 않은 것으로 취급합니다. 합성 provider 경계 검증을 실제 계정의 entitlement나 실제 요약 품질 증명으로 확대하지 않습니다.
