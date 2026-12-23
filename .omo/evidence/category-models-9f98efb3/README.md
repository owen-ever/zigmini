# 하위 작업의 Opus 5.6·Sonnet 5.6 전환 증거 (개선 687, 작업 9f98efb3, 2026-12-22)

엔진 패치 세 개(판 23)의 확인 기록입니다. 가짜 제공자는 이 맥의 로컬 서버입니다. 계약 시험 엔진(판 14 기준에 격리 후보 패치)에서 실제 하위 작업 도구를 불렀습니다.

- `omo-5.1.79-category-models.patch`: 종류별 모델 표와 기본 모델 값
- `omo-5.1.79-table-model-missing.patch`: 표가 고른 모델이 "그 모델은 없다"로 거절될 때 다음 모델로 넘어가기
- `omo-5.1.79-child-engine.patch`: `SENPI_BIN`이 패치된 엔진 파일을 가리키게 하기

## 1. 모델 표 (`omo doctor --models`, 격리 홈, 가짜 로그인 값, 요청 없음)

- 파일: `doctor-before-*.txt`, `doctor-after-*.txt`
- 고치기 전은 681·682만 있는 엔진, 고친 뒤는 세 패치가 있는 엔진입니다. 제공자는 Claude 구독과 Anthropic API 키를 따로 봤습니다.
- `omo doctor --models`는 하위 작업의 시작 확인을 거치지 않습니다. 그래서 이 출력만으로는 실제로 뜨는 모델을 알 수 없습니다(아래 2).

## 2. 실제 하위 작업: 고치기 전과 패치별 비교

| 엔진 | 파일 | `unspecified-high`가 답한 모델 | 5.6이 404일 때 워크풀 작업자 |
| --- | --- | --- | --- |
| 681·682만 | `contract-before-681-682-only.txt` | Opus 5.5 | 5.5만 물음 |
| 세 번째 패치 없음 | `contract-without-child-engine.txt` | Opus 5.5 | 5.5만 물음 |
| 두 번째 패치 없음 | `contract-without-table-model-missing.txt` | Opus 5.6 | 5.6을 한 번 묻고 멈춤 |
| 세 패치 모두 | `contract-after.txt` | Opus 5.6 | 5.6이 404, 5.5가 답함 |

- 시작 확인의 거절 기록: `start-check-before-task-record.json`(`requested_model` 5.6, `model_refusals` 5.6, `resolved_model` 5.5). 그 기록의 401은 가짜 토큰의 거절입니다.
- 새 지킴 시험의 고치기 전 실패: `guards-before-681-682-only.txt`(표), `child-engine-before.txt`(시작 확인 목록).
- 보통의 하위 작업은 두 번째 패치가 없어도 5.5가 답합니다. 원래 엔진의 하위 작업 도구가 다음 모델로 자식을 새로 띄웁니다. 처음에 엔진 세션 하나만 띄워 보고 "하위 작업이 실패한다"고 본 것은 틀렸습니다. 그 재현은 `session-404-*.json`(API 키)과 `subscription-model-not-found-*.json`(구독, SDK의 요청 함수만 바꿈)이고, 범위는 엔진 세션 하나입니다.

## 3. 사용자가 직접 적은 모델

- 파일: `user-model-404-revision-22.txt`, `user-model-404-after.txt`
- 판 22(2.7.0-beta)의 패치에서 `omo.json`의 종류 설정에 Opus 5.6을 적으면 요청 없이 실패합니다. 하위 작업 요청에 `explore`와 Opus 5.6을 적은 경우는 5.6이 답합니다.
- 적은 모델이 404로 거절될 때의 규칙은 판 22와 고친 엔진에서 같습니다. 표에 없는 모델은 오류로 끝나고, 표에 있는 모델은 표의 다음 모델로 넘어갑니다.

## 4. `SENPI_BIN`으로 뜨는 자식의 실행 파일

- 파일: `child-process-files-before.json`, `child-process-files-after.json`, `memory-reflection-process.txt`
- 인물 질문과 깨우기는 플러그인의 함수를 직접 불러 자식을 실제로 띄우고, 프로세스 목록에서 실행 파일을 읽었습니다. 기억 정리는 `agent-memory-background` 계약 시험이 도는 동안 읽었습니다.

## 5. 기존 하위 작업 시험

- 파일: `existing-child-tests-after.txt`
- 새 엔진에서 계약 시험 8개 파일의 46개가 통과했습니다(종료 코드 0). 재개, 취소, 등록 에이전트의 도구 권한, 기억 시험이 들어 있습니다.

## 6. 바깥 요청

- 계약 시험과 재현은 가짜 제공자만 씁니다. 다른 서버로 가는 요청은 로컬 차단 서버가 거절하고 기록하며, 기록이 있으면 시험이 실패합니다. 마지막 계약 시험과 재현에서 0건입니다.
- 이 차단을 넣기 전에 돌린 계약 시험 두 번은 가짜 구독 토큰을 실제 Claude 서버로 보냈고, 서버가 401로 거절했습니다. 진짜 로그인 정보와 유료 요청은 쓰지 않았습니다. 엔진이 `PATH`의 더 새 Claude Code를 고르고, 하위 작업 호스트가 `CLAUDE_CODE_EXECUTABLE`을 받지 않아서 생긴 일입니다. 지금 시험은 엔진 사본의 Claude Code를 가짜 제공자에 연결합니다.

## 7. 구독 로그인으로 보낸 실제 요청 (20:56~20:57 KST, 10개 중 8개에 1번씩)

- 파일: `live-subscription-per-category.json`
- `unspecified-high`, `writing`, 검토 에이전트 2개, `visual-engineering`, `artistry`는 `claude-opus-5-6`이, `unspecified-low`와 QA 에이전트는 `claude-sonnet-5-6`이 답했습니다. 오류 0건, 모두 구독 경로입니다. `visual-engineering`과 `artistry`는 Fable이 첫 순서라서 Fable을 빼고 확인했습니다.
- 표가 바뀐 종류와 에이전트는 10개입니다. 나머지 2개(`plan-consultant`, `plan-reviewer`)는 실제 요청으로 확인하지 않았습니다. 표의 순서는 `doctor-after-*.txt`와 지킴 시험으로 확인했습니다.
- 로그인은 개선 682의 방식대로 access token만 환경 변수로 넘겼습니다. 토큰이 남은 파일은 0개입니다.
- 이 요청은 두 번째 패치의 중복 검사 하나를 빼기 직전의 엔진으로 돌았습니다(아래 8). 모델을 고르는 표는 같습니다.

## 8. 뮤테이션 (새 무작위 시드, 로컬)

- 파일: `mutation/`(공식 실행), `mutation-full-sweep/`(변이 후보 전체)
- 공식 실행(`07c797298`): 6개 파일 중 5개 통과. `engine-5179-table-model-missing`이 시드 1319566234에서 실패했습니다.
- 후보 전체: `category-models` 152/152(시드 1606779553), `child-engine` 5/5(시드 712926275), `table-model-missing` 53/55(시드 692793541). 살아남은 2개는 같은 자리의 변이입니다. 그 조건(`"builtin"===I.source`)은 결과를 바꾸지 않는 중복 검사여서 코드에서 뺐습니다.
- 고친 뒤 `table-model-missing` 52/52(시드 1173181929). 살아남은 변이 0개입니다.
- 새 시험은 지킴 23개, 계약 8개, 뮤테이션 감시 10개입니다. 뮤테이션 감시는 41개 중 10개(약 24%)입니다.

## 9. 최종 시험 (`a3af6665a`, 21:32:30~22:52:59 KST)

- 파일: `test-all-a3af6665a.txt`
- 묶음의 시험 커밋 `4f9077787`과 버그 454의 수정 `5f44a8ae4`를 합친 커밋입니다.
- `bun run test:all` 종료 코드 0. 8269개 통과, 0개 실패, 2개 건너뜀. 시험 파일 616개가 모두 돌았고, 시험 뒤 작업 폴더가 깨끗합니다.
- 중복 검사를 뺀 엔진의 계약 시험(`category-models`) 8개도 여기서 통과했습니다.
- 첫 실행(`0b3afe459`)은 도중에 멈췄습니다. `doc-tests.test.ts`의 목록에 새 지킴 시험이 없어 실패할 것이었기 때문입니다. `cb7d44fd5`에서 이유와 함께 예외 목록에 넣었습니다.
