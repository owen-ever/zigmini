# COMMAND21 B1 수리 시도

2026-11-08. 이 시도는 기존 mutable 증거와 거절된 DoneClaim을 덮어쓰지 않는다.
전체 T3/T4 수락은 OPEN이다. 구현 전에 다음 검증 범위를 고정했다.

## 기준과 소유권

- 실제 eval: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
- 작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-mutable-core-5b22e7fc`.
- 브랜치: `feat/collaboration292-mutable-core-5b22e7fc`.
- HEAD: `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`.
- 수정 전 core SHA256: `f3277202b04d1a088f1c2beedc1a6ef912688f97a17437c9809b082e84235f5a`.
- 부모 검토: `../mutable-review-command21-b1.md` (부모 실행 트리).
  독립 재현 2026-11-08T12:36:02Z의 원 오류 전파=true, admission=0,
  dispose 후 descriptor open=true, probe cleanup=true, filesystem mutations=0을 보존한다.
- 읽은 계약: 부모 계획 T3/T4, snapshot-boundary-accepted.md 전체,
  T4 extension/core-required.md 전체. 기존 mutable/inputs.json의 계약 해시를 대조한다.
- 제품 변경은 file-core.ts의 constructor root fstat와 directory chain 등록 전 fstat
  소유권 경계뿐이다. API/소비자/Store/문서/공유 노트/Git은 변경하지 않는다.

## 검증 계획

담당자는 이 수리 세션이다. 기존 runner/의존성/이미지를 재사용한다.
모든 시험은 실제 파일과 코어를 사용하며 고정 대기나 시간 운에 의존하지 않는다.

| 단계 | 명령/대상 | 선행조건과 통과 기준 |
| --- | --- | --- |
| RED | `bun test test/unit/agent-collaboration-mutable-core.test.ts -t "mutable B1"` | 원 core 유지. constructor/첫 directory/둘째 directory의 첫 fstat에서 결정적 오류 주입. 실제 획득된 fd를 오류 전에 기록하고 dispose 뒤 누수가 assertion으로 드러나야 한다. |
| GREEN/회귀 | `bun test test/unit/agent-collaboration-mutable-core.test.ts test/unit/agent-collaboration-artifacts.test.ts test/unit/agent-api.test.ts test/unit/agent-files.test.ts` | 원 오류 객체 유지, admission0, 파일 bytes/metadata/경로 불변. 수리 대상 fd 전부 닫힘. 기존 immutable publication 포함 전부 통과. |
| 타입 | `bun run typecheck` | 기존 부모 node_modules만 임시 연결. 설치/업그레이드 없음. exit0. LSP 불가이면 정확한 오류를 보존. |
| 실제 소스 변이 | `bun run test:mutation agent-collaboration-mutable-core` | 기존 runner, fresh seed, constructor/ancestor close 삭제 변이 필수. control pass, assertion kill만 인정, survivors0. 새 사례의 20% 이상 감시. |
| Ubuntu | 기존 task-3/platform 하네스에서 `bun test test/unit/agent-collaboration-mutable-core.test.ts -t "mutable B1"` | 기존 Ubuntu24.04 arm64/glibc와 로컬 Bun 이미지, network none/read-only. 신규 descriptor 실패와 admission 거절 사례 전부 통과. |

기존 whole-platform ABI 매핑은 변경하지 않으므로 역사적 broad suite는 재실행하지 않는다.
기존 publication mutation의 앵커를 바꾸지 않으면 그 증거도 재사용한다.
직접 회귀는 core 입력이 바뀌므로 이번 시도에서 다시 실행한다.

## 자원과 정리

각 명령은 별도 `/tmp/t3-b1-<label>-XXXXXX` root와 home/cache/tmp/runtime을 사용한다.
clean `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`으로
`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> --`에 들어간다.
slot 이후 HOME/cache/ZIGMINI_HOME/ZGW_HOME은 해당 임시 root에 고정한다.
부모 `.omo/ulw-execute/resource-observed.sh`가 명령마다 PRE/POST disk,
fseventsd, 큰 Node/Bun, memory/swap을 기록한다. pressure2는 exit90으로 중단한다.
각 명령은 perl alarm300초와 완료 monitor340초로 제한한다.
변이는 파일270/전체290초 기존 runner 제한도 적용한다.

RED probe는 누수 fd를 먼저 계수한 뒤 finally에서 직접 닫아 시험 자신이 누수를 남기지 않는다.
기존 fixture/runner의 정리 정책은 바꾸지 않는다. 이 시도의 임시 root는 작업 종료 뒤
정확한 경로를 나열하고 `/usr/bin/trash`로 폴더 단위 이동한다.
Ubuntu 추출 helper와 시험 container는 소유 이름만 정리한다.
임시 node_modules symlink도 자체 생성한 경우에만 Trash한다.
모니터는 명령 종료로 끝난다. 운영 DB/서비스나 모델 API는 사용하지 않는다.

## 소유권 판정

현재 fstatSync 전에 획득한 root/ancestor fd가 정리 대상에 들어가지 않는 두 경계를
명시적으로 고친다. 검증 이전 chain 등록을 위한 가짜 stat, 별도 파일 계층,
범위 밖 refactor 대신 획득자에게 예외 시 close 책임을 둔다.
외부 프로세스 race 제한과 T4의 SDK queue/freeze/drain 책임은 기존 계약 그대로다.
