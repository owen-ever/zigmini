# T3 검증 범위와 진행 기록

상태: 구현 전, 부분 진행. DoneClaim이 아니다.

## 고정 입력

- 구현 기준: `e52ed56c4e35b0df9db20bc988f86622ea90bf18`.
- 기준 tree: `6a148f6ac476b62bbdc510dcd068e9a2cf052664`.
- 원 승인 계획: `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`.
- 실행 계획: `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`.
- 승인 계약: `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`.
- command13/closure.json의 confirmed, T2 finalization attempt6과 verification을 재사용한다. T2 검사를 재실행하지 않는다.
- 실제 환경: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
- 공유 helper 최초 작성자는 command10 기준 T4이다. S8.3의 기술 계약은 유지한다.

## 구현과 소유 경계

`src/agent/artifacts.ts`는 완성 바이트의 독립 봉인, Store stage/result 소비,
읽기 grant의 시작/최종 release, 일반 source copy, 보호된 명시 Trash를 소유한다.
작은 공통 file-core는 기존 API 업로드와 아티팩트의 이름 정제·exclusive 생성에 함께 사용한다.
gateway는 모델이 제시한 host path를 읽지 않는다. 실제 snapshot 소비부만 T4 확정 경계에 연결한다.
외부 293 metadata/export/동기 eligibility/reader와 294 authority/access/outcome은 실제 제공이 필요하다.
fixture port 시험은 이 제공자의 실제 구현 또는 native E2E 완료가 아니다.

## 지정 검사

담당자는 T3 구현자다. 각 검사는 이 작업트리의 현재 입력에서 실행한다.

| 범주 | 명령 | 입력과 통과 기준 |
| --- | --- | --- |
| 직접 단위 | `bun test test/unit/agent-collaboration-artifacts.test.ts` | 실제 소유 임시 FS/격리 Store, 완성 bytes와 SHA 일치, grant/fence 거부, 실패 시 승인 manifest 없음 |
| 영향 회귀 | `bun test test/unit/agent-api.test.ts test/unit/agent-files.test.ts` | 기존 upload/download/이름/충돌/clone/Trash 계약 유지 |
| 타입 | `bun run typecheck` | 현재 코드와 직접 시험의 타입 오류 0, 종료 0 |
| 변이 | `bun run test:mutation agent-collaboration-artifacts` | 새 seed, 실제 source 변이, 유한 sample, survivor 0, 실제 killedBy watcher 비율 20% 이상 |

모든 heavy 명령은 부모의 `.omo/ulw-execute/resource-observed.sh`를 재사용한다.
wrapper SHA256은 `c322bcce69fae1b787aa15e579731dfe63eaa69bd7190613ba0c6649de144248`이다.
명령마다 별도 임시 root/home/cache, `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`,
`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test|mutation -- env ZIGMINI_HOME=... ZGW_HOME=... bash <부모 wrapper> perl -e 'alarm shift; exec @ARGV' 300 <명령>`을 사용한다.
변이는 기존 runner의 파일/전체 시간과 sample 수도 제한한다.
실제 PRE/POST의 disk, fseventsd, 개별 큰 Node/Bun, memory/swap/pressure를 원시 로그로 보존한다.
실행은 background/monitor로 하며 pending run을 중복 실행하지 않는다.

## 필수 사례

1. 10 MiB/file, 10 files, 100 MiB operation의 경계와 초과.
2. 한글/Unicode·충돌 suffix·실제 저장 이름·기존 파일 보존.
3. 봉인 digest readback, 원본 변경과 사본 독립, overwrite 거부.
4. symlink·dangling/ancestor link·hardlink·특수 파일·조상 rename 검출.
5. 중간 write/fsync/publish 실패, 미완성 파일의 manifest 제외.
6. 잘못된 request/grant, stale lifecycle/authority/binding, release 직전 revoke.
7. scoped 입력의 서버 producedBy/inputArtifactIds와 source copy 제외.
8. live grant/reader/pending stage/unknown 보호와 명시 Trash/tombstone.
9. writer/snapshot은 exact barrier로 제어한다. 실제 T4 채널이 없으면 native 검증 미실행으로 남긴다.

고정 sleep/polling과 상태 주입은 사용하지 않는다. red/failure 로그를 보존한다.
test:all, 무관한 suite, 브라우저, 모델 호출, 운영 접근, commit/merge/push는 실행하지 않는다.

## 정리

각 fixture는 descriptor/Store 연결/owned runtime을 finally에서 닫는다.
명령 종료 뒤 소유 PID/handle과 열린 파일을 확인하고, 정확한 소유 임시 root를 먼저 기록한 뒤 macOS Trash로 이동한다.
공용 mutation runner의 기존 격리/정리 계약은 바꾸지 않는다.
node_modules는 부모의 기존 설치를 가리키는 로컬 링크만 만들었으며 stage하지 않는다.

## 발견한 공유 경계

CONFIRMED: `src/store.ts:1216-1226`은 agent_path stage를 항상 source_copy로 기록한다.
N4를 보존하려면 scoped 실행의 path 재입력을 막거나 명시 scoped publication 계보를 유지해야 한다.
제안 hunk: `assertAgentStage`의 agent_path 분기에서 originRequestId의 scoped 입력이 있으면
`scoped_path_requires_artifact`(403)로 거절하고 명시 scoped publication/재전달을 사용한다.
Store는 읽기 전용이다. 부모의 one-writer 배정 전 수정하지 않는다.
부모 주소로 task_send/thread_send 전달은 not_found였으므로 전달 완료로 주장하지 않는다.
독립 파일 봉인은 진행한다.

## 자체 검토에서 확인한 직접 회귀와 최소 검증 변경

`AgentApi.tree`가 경로만으로 출처를 붙이면 사본 삭제 후 같은 이름으로 업로드한 파일도
collaboration-copy가 되는 결함을 확인했다. `origin-red-confirmed.log`가 실제 API 실패 증거다.
앞선 `origin-red.log`는 fixture의 새 에이전트 정책 행 누락 때문에 실패했으며 제품 red로 계산하지 않는다.
수정은 materialization 때 얻은 실제 dev/ino/birthtime identity를 기존 event에 기록하고
tree가 같은 물리 파일인지 비교하는 것이다. 이 값은 표시 출처이며 scope/권한/taint 원장이 아니다.
rename/Trash 복원은 origin을 유지하고 같은 경로의 새 upload는 origin을 물려받지 않는다.

직접 시험은 `agent-collaboration-artifacts-api.guards.ts` 한 건을 추가한다.
기존 agent-api mutation 등록의 추출된 이름 정제·번호 suffix 앵커 두 개도 file-core로 옮긴다.
관련 등록은 같은 artifacts mutation 명령 안에서 enumerate하여 실제 앵커 유효성을 확인한다.
출처 표시 변이를 mandatory sample로 추가하여 최종 sample 상한은 9개다.
검증 명령 범주는 기존 primary unit, 영향 API/files, typecheck, artifacts mutation뿐이다.
앞선 통과·실패와 정리 영수증은 보존하고 이 변경의 새 실행 및 새 임시 root를 별도로 기록한다.
