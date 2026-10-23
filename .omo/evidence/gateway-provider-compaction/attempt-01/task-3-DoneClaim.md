# Task 3 DoneClaim

## 최종 fit 부모 후속 검사

독립 검사가 최종 문맥에서 동시 대기 입력을 빼고 크기를 검사하는 결함을 재현했습니다. 부모는 해당 검사와 실제 routed model 경계, 기존 Cursor 비유휴 제한을 수정했습니다. 기존 비동기 검사 뒤 최신 대기 입력의 identity-dedup 합집합을 만들고, 저장 직전 동기 검사와 실제 설치에 같은 합집합을 사용합니다. 원래 입력과 동시 새 입력을 되돌리거나 줄이지 않습니다.

최신 증거는 `../attempt-04/task-3-provenance.json`, `task-3-accepted.json`, `task-3-preserved.json`, `task-3-fit-followup.md`입니다. 기존 `attempt-01`, 실패한 변이를 담은 `attempt-02`, guard 보완과 재검사 기록인 `attempt-03`은 과거 입력의 증거로 보존합니다.

여섯 경계 회귀는 수정 전에 모두 실패했습니다. 수정 뒤 이전 엔진 검사를 포함한 223개가 통과했습니다. 변이 검사에서 non-assistant 결과 검사가 빠진 점을 찾았고, 해당 guard를 추가한 최종 task3 검사 78개와 실제 타입 검사도 통과했습니다. 실패 시드 `306305378` 재검사와 새 시드 `170095284`는 각각 8/8 검출, 생존 0입니다. 원래 실패한 7/8 결과는 삭제하지 않았습니다.

패치 문맥에 복사된 업스트림 공백을 제거하기 위해 영행 문맥 형식을 정규화했습니다. 네 모듈의 실제 출력 바이트는 같음을 확인했습니다. 최종 패치 SHA-256은 `c1b0c9c41e9387bab3ec1224f2be080d59d9b0c05c231e05104691416a700b9e`입니다. 최종 표현에서도 78개 검사와 새 시드 `1705184655`의 변이 8/8 검출을 통과했습니다.

최종 staged 파일·전체 reachable Git 이력·패키지의 고정 보안검사 3개가 통과했습니다. 소유 프로세스 0개를 확인한 뒤 임시 소스·home/tmp/cache·local lock을 모두 제거했습니다. 이 보고서를 포함하는 원자적 후속 커밋이 최종 소스와 증거를 묶습니다. 독립 delta 확인 전까지 task4는 시작하지 않습니다.

## 이전 부분 출력 수정 기록

최신 커밋은 `264bfc1e00ebbfaa400108d4de4347c3c6a8ff93`입니다.
제목은 `fix(engine): stop compaction retries after partial output`입니다.
최초 task3 커밋 `a3099ef8e62558c973416d1cd13276a72070f8f0` 위에 검증된 후속 커밋으로 추가했습니다. 기존 커밋을 amend하지 않았습니다.

최신 preservation 패치 SHA-256은 `17995b01598c9e98aa55baf70a4f7b97dcd7ced85d18fa684be1f9bf63165773`입니다.

`!getSummaryText(attempt)`가 tool·thinking·공백 text 출력을 무출력으로 오인하는 결함을 실제 producer에서 재현했습니다. 제품 변경은 `attempt.content.length === 0` 조건 한 줄입니다. 내용 블록이 하나라도 있으면 재시도하지 않습니다. 빈 블록 배열일 때의 기존 동일 모델 재시도 한도는 바꾸지 않았습니다.

- `HTTP 503`과 toolCall·toolUse·비어 있지 않은 thinking·공백 text: 수정 전 각각 요청 4회, 수정 후 요청 1회·재시도 0회입니다.
- 실제 무출력 일시 오류 대조군: 요청 4회·재시도 3회를 유지합니다.
- 무출력이라도 재시도 억제 접두사가 있으면 요청 1회·재시도 0회입니다.
- 모든 실패에서 이전 작업 문맥·source-ID 기록·pending 입력 보존을 독립 검사했습니다. 성공 checkpoint·SDK 무효화·자동 계속 실행은 0입니다.

최종 `bun test test/unit/engine-compaction-preservation.test.ts`는 71개 통과, `bun run typecheck`는 종료 코드 0입니다. 이전 엔진 guard 146개를 포함한 묶음도 216개가 통과했고, 그 뒤 억제 접두사 guard 1개를 추가한 최종 71개 검사를 통과했습니다. 실제 retry 모듈의 timer만 microtask 시계로 대체했습니다. 생산자·분류기·retry loop·공통 적용 함수를 복제하지 않았습니다.

새 변이 시드 `3595647934`에서 코드 변이 8개를 모두 검출했습니다. 생존·timeout kill은 0입니다. 특히 content 길이 조건 반전은 새 toolCall producer 검사에서 검출했습니다. 거절 플래그가 이미 true인 오류의 중복 transient 플래그 변이 1개는 근거와 정확한 ID를 남겨 동등 변이로 제외했습니다. 새 동작 검사 71개 모두 mutation guard이며 driver까지 포함하면 71/72, 98.61%입니다. 앞선 실패 시드 `3110802813`의 결과도 보존했습니다.

고정 보안 테스트 19개와 최종 출하 목록 스캔을 통과했습니다. 보안 발견은 0건입니다. 소유 프로세스 0개를 확인하고 후속 임시 루트 `/tmp/zgw-mutant-task3-review-JEPLGlp3`를 삭제했습니다. 실제 제공자 호출은 없습니다.

상세 명령·재현·판정 근거는 `task-3-partial-output-review.md`, 최신 해시는 `task-3-provenance.json`, 변이 결과는 `task-3-mutation-seed3595647934.json`, 정리는 `task-3-cleanup.json`에 있습니다. 기존 패치·manifest·gateway/TPS·설치본과 소유권은 바꾸지 않았습니다. task4·6·7·8의 이후 게이트는 아래 기록과 같이 열려 있습니다.

## 최초 task3 완료 기록

아래는 최초 커밋 시점의 기록입니다. 최신 커밋·패치 해시·검사 수는 위 후속 수정 절을 기준으로 합니다.

승인된 task3의 비파괴 압축 실패 처리와 공통 수락 경계를 구현했습니다.

- 커밋: `a3099ef8e62558c973416d1cd13276a72070f8f0`
- 제목: `fix(engine): retain working context when compaction fails`
- 작성자: `owen-ever <215776236+owen-ever@users.noreply.github.com>`
- 브랜치: `fix/compaction-preservation`
- 작업 트리: `~/Developer/zigmini-gateway-compaction-784504a7-preservation`
- 입력 커밋: `36dddb53b1c668979f5e992480ba9167dd9d7360`
- 기반 엔진: `5.1.35-zgw.5`
- preservation 패치 SHA-256: `e9f82da786358cf66a880f3523b57188dd975b5ccb714c8462d8e91856ed389b`

코드·테스트·증거·CHANGELOG를 검증된 원자적 커밋 하나에 넣었습니다. 이 DoneClaim은 해당 커밋과 정리 완료를 확인한 뒤 작성한 로컬 인계 문서입니다. 자기 커밋 SHA를 기록하므로 해당 커밋에는 포함하지 않았습니다.

## 변경 파일

- `host/omo-check/patches/omo-5.1.35-compaction-preservation.patch`
- `test/fixtures/engine-compaction-preservation.ts`
- `test/fixtures/engine/compaction-preservation/`
- `test/unit/engine-compaction-preservation.test.ts`
- `test/unit/engine-compaction-preservation.guards.ts`
- `test/mutation/engine-compaction-preservation.test.ts`
- `CHANGELOG.md`의 `Unreleased`
- 같은 증거 폴더의 `task-3-*` 파일

커밋 파일 86개의 정확한 목록은 `task-3-shippable.txt`에 있습니다. 기존 request-rules·model·refusal 패치, compat/manifest, gateway/TPS 코드와 설치된 프로그램은 바꾸지 않았습니다.

## 결과

정상 stop, 거절 없음, 도구 호출 없음, 파싱 뒤 비어 있지 않은 본문을 텍스트 요약의 수락 조건으로 사용합니다. core 기본 요약도 같은 응답 검사를 거칩니다. 실패하면 이전 작업 문맥을 줄이는 checkpoint·emergency·overflow 복구를 실행하지 않습니다.

실패 이벤트는 `accepted:false`와 분류된 failure를 전달합니다. 실제 취소 신호가 있을 때만 `aborted:true`입니다. 수동 호출자가 받는 오류에도 failure 종류를 보존합니다. 실패 시 성공 checkpoint·성공 이벤트·SDK 무효화 호출·자동 계속 실행은 0입니다.

manual·threshold·overflow 정상 결과와 native endpoint·Responses v2·WebSocket 결과가 실제 공통 적용 경계를 통과했습니다. native 결과는 텍스트가 아닌 envelope 계약을 유지합니다. 원격 전송 후 quota/HTTP429·watchdog timeout·malformed 실패는 각각 remote=1, text=0, accepted=0입니다. 전송 전 부적격일 때만 같은 모델의 텍스트 경로를 선택합니다.

기존 작업 문맥, source-ID별 원본 기록, pending 입력을 독립 비교했습니다. stale revision, 현재 모델 fit, breaker 재진입, 실패한 idle warm 인계, 동시 append와 pending identity 중복 제거를 검사했습니다. 실패한 warm 요청을 새로운 요약 요청으로 대체하지 않습니다.

## 실행 명령과 종료 코드

아래 검사에는 shared heavy 슬롯과 native monitor를 사용했습니다. 운영 `ZIGMINI_*`, `ZGW_*`, `OMO_RPC_*`, `SENPI_RPC_*` 제어 환경을 제거했습니다. 임시 경로는 작업이 소유한 `/tmp/zgw-mutant-task3-2K4OmPMk`였습니다.

| 명령 | 종료 코드 | 증거 |
| --- | --- | --- |
| `bun install --frozen-lockfile` | 0 | 잠금 의존성 10개 복원, package/lock 변경 없음 |
| `ZGW_COMPACTION_BASELINE=1 bun test test/unit/engine-compaction-preservation.test.ts -t 'when length fails'` | 1, 예상 실패 | 수정 전 length 부분 요약 수락 재현 |
| `bun test test/unit/engine-compaction-preservation.test.ts test/unit/engine-compaction-model.test.ts test/unit/engine-compaction-refusal.test.ts test/unit/engine-request-rules.test.ts` | 0 | 해당 단계 203개 통과, 기존 엔진 guard 146개 포함 |
| `bun test test/unit/engine-compaction-preservation.test.ts` | 0 | 최종 65개 통과 |
| `bun run typecheck` | 0 | 실제 TypeScript 7 `tsc --noEmit` |
| `bun scripts/mutation-run.ts engine-compaction-preservation` | 0 | 최종 시드 238513311, 변이 8/8 검출 |
| `bun scripts/secret-scan.ts --pack .omo/evidence/gateway-provider-compaction/attempt-01/task-3-shippable.txt --out .omo/evidence/gateway-provider-compaction/attempt-01/task-3-security.json` | 0 | 최종 출하 파일 86개, 발견 0건 |
| `bun test test/unit/private-strings.test.ts` | 0 | tracked/history/package/APK-source 보안 테스트 19개 통과 |
| `git diff --cached --check` | 0 | 커밋 전 공백 검사 통과 |

최종 단위·타입 검사의 전체 명령은 다음과 같습니다. 증거 디렉터리는 작업 트리 기준으로 표시했습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_OMO_BIN \
  -u SENPI_RPC_CLIENT_CAPABILITIES -u SENPI_RPC_HOST_CLEANUP_PATHS \
  -u SENPI_RPC_HOST_DAEMON_DIR -u SENPI_RPC_HOST_GENERATION \
  -u SENPI_RPC_HOST_INSTANCE_ID -u SENPI_RPC_HOST_PUBLIC_SOCKET \
  -u SENPI_RPC_HOST_SCRATCH_DIR -u SENPI_RPC_HOST_WATCH_FD \
  -u SENPI_RPC_HOST_WATCH_PPID -u SENPI_RPC_SESSION_IDLE_EVICTION_MS \
  TMPDIR=/tmp/zgw-mutant-task3-2K4OmPMk \
  ZGW_COMPACTION_EVIDENCE_DIR="$PWD/.omo/evidence/gateway-provider-compaction/attempt-01" \
  bun run heavy test -- sh -c 'bun test test/unit/engine-compaction-preservation.test.ts && bun run typecheck'
```

원격 또는 모델 API 호출은 없습니다.

변이는 기존 실행기를 사용했습니다. shared 슬롯을 받은 뒤 `ZGW_HEAVY_LOCK=.omo/task3-temp/mutation.lock`, `ZGW_MUTATION_FILE_S=150`, `ZGW_MUTATION_TOTAL_S=150`을 적용했습니다. 내부 한도는 120초, child 한도는 10초, 표본은 최대 8개입니다. 최종 control은 306ms였습니다. 20개 후보에서 8개를 뽑았으며 모두 assertion으로 검출했습니다. 생존·timeout kill·동등 변이 제외는 모두 0입니다. 새 동작 테스트 65개 전부를 guard로 사용합니다. mutation-driver까지 포함한 비율은 65/66, 98.48%입니다.

LSP는 TypeScript 7에 tsserver가 없어 시작하지 못했습니다. 실제 tsc를 대신 실행했습니다. 초기 loader·fixture 입력·임시 경로·보안 검사 실패와 수정 내용은 `task-3-verification.md`에 기록했습니다. 테스트나 보안 규칙을 약화하지 않았습니다.

## 증거와 정리

- `task-3-accepted.json`: 정상 수락 9개.
- `task-3-preserved.json`: 실패/취소 54개와 breaker/context handoff 2개.
- `task-3-provenance.json`: pristine에서 .5의 36개 manifest 파일 재구성 및 task1 → task2 → task3 입력·출력 해시.
- `task-3-mutation-seed238513311.json`: 최종 변이와 검출 assertion. 이전 시드 167199628의 증거도 보존했습니다.
- `task-3-security.json`: 최종 보안 발견 0건.
- `task-3-verification.md`: 실행 결과와 수정 이력.
- `task-3-cleanup.json`: 정리 영수증.

검사 프로세스와 일회성 monitor는 모두 종료했습니다. 소유 프로세스는 0개입니다. `.omo/task3-temp`와 `/tmp/zgw-mutant-task3-2K4OmPMk`를 삭제했고, 두 경로가 없음을 확인했습니다. 브라우저·서버·운영 서비스·운영 DB를 열지 않았습니다. 읽기 전용 소스 후보, 작업 트리와 증거는 보존했습니다.

## 이후 열린 게이트

task4의 지속 조건 보존, task6의 manifest·후보 엔진 구성, task7의 실제 gateway/RPC/UI/Android/provider 검사는 남아 있습니다. task8의 통합 `test:all`, 독립 검토, dev 통합과 push도 부모 작업 범위입니다.

이 작업은 실제 모듈과 좁은 합성 외부 경계의 증거입니다. 실제 제공자 답변 회상, 운영 크기의 자동 RPC geometry, 실제 resident SDK 상태 변경, UI 또는 후보 패키징을 통과했다고 주장하지 않습니다. main/dev 머지·push, 버전 변경과 운영 배포는 하지 않았습니다.
