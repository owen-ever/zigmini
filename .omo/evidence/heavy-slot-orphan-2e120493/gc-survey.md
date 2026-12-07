# GC(housekeeping) 조사 보고: heavy-slots 고아 슬롯 폴더

대상: ~/Developer/zgw-wt/fix-heavy-slot-orphan-2e120493 (origin/dev 상태). 읽기 전용 조사입니다. 소스·DB·운영 API·~/.zigmini/heavy-slots는 건드리지 않았습니다.
표기: CONFIRMED는 파일:행으로 확인한 것입니다. ASSUMED는 읽지 않았거나 실행으로 확인하지 않은 추정입니다. 아래 행 번호는 모두 이 worktree 기준입니다.

## 0. 구조 요약

- 인터페이스 `Collector<D>`는 `src/housekeeping/types.ts:8-21`에 있습니다. 필드는 name, role("reconcile"|"gc"), triggers, confirmation("auto"|"operator"|"operator_via_main"), reversibility, 선택 auditKeeps, 메서드 find/judge/act입니다. CONFIRMED (types.ts:1-21).
- 엔진은 `src/housekeeping/engine.ts`입니다. `scan(trigger)`는 트리거가 맞는 수집기만 돌리고 find 후 judge를 합니다. `confirmation === "auto"`이고 verdict가 act인 항목만 바로 act합니다 (engine.ts:90-107, 특히 96-101). 그 밖의 항목은 보고만 합니다. `clean(selection, actor)`는 운영자가 고른 id나 수집기만 act합니다 (engine.ts:109-136).
- 등록은 `src/housekeeping/registry.ts:54-66`입니다. 수집기 하나는 파일 하나와 이 배열의 한 줄입니다 (registry.ts:50-53). 기본 8종은 `GC_COLLECTORS` (registry.ts:37)이고 `gcCollector(rule)` 팩토리가 만듭니다 (collectors/shared.ts:114-148).
- 휴지통 이동은 `src/housekeeping/trash.ts:44-59`입니다. `/usr/bin/trash`, 없으면 Finder(osascript) 순서이고, 둘 다 없으면 `db-backup`만 영구 삭제하며 나머지는 실패합니다 (trash.ts:36-51).
- 웹 라벨은 `web/i18n/gc.js:3-17`에 수집기마다 `gc.<이름>` 키로 있습니다. CONFIRMED.
- 버그 282는 GC 수집기가 아니라 reconcile(작업 상태 정리)입니다 (CHANGELOG.md:450, 452). GC의 reconcile-work 수집기가 그 판정을 보여줄 뿐입니다 (collectors/reconcile-work.ts:30-34). CONFIRMED.

## 1. 수집기 표 (현재 등록된 것 전부)

공통: 표의 "실행 시점"은 수집기의 `triggers`입니다. 웹 `GET /api/housekeeping`은 `scan("web_open")`을, `?trigger=doctor`는 `scan("doctor")`를 돌립니다 (api.ts:136-139). `POST /api/housekeeping/clean`은 운영자 정리입니다 (api.ts:142-145). 게이트웨이 시작 때 `scan("start")` (main.ts:1279), 업데이트 결과 이벤트 때 `scan("update_end")` (main.ts:1254), 작업 종료·정리 때 `scan("work_event")` (main.ts:443-444)가 돕니다. 타이머 스케줄은 없습니다 (api.ts:97-98 주석, promise 체인만). "운영자 확인 필요"는 confirmation이 operator 계열이면 예, auto면 아니오입니다.

`gcCollector` 8종은 triggers가 start, update_end, web_open, doctor입니다 (shared.ts:112). 그런데 confirmation이 operator(데몬만 auto)여서 start/update_end 스캔은 목록만 만들고 지우지 않습니다 (shared.ts:126, engine.ts:96). 8종 모두 npmOnly=true입니다 (db-backup만 false). 체크아웃(Docker) 설치에서는 find가 빈 목록입니다 (shared.ts:117).

| id | 자원 | 쓰레기 판단 | 동작 | 운영자 확인 | 실행 시점 | 근거 |
|---|---|---|---|---|---|---|
| db-backup | 백업 폴더의 `*.sqlite` 파일 | 최근 10개 밖이고 30일 넘음 | 휴지통(휴지통 도구가 없으면 영구 삭제) | 필요 | 시작·업데이트 끝·웹 열기·doctor, 정리는 API | db-backup.ts:5-25, shared.ts:16-17, trash.ts:48-50 |
| agent-trash | `agents/.trash` 아래 보관된 에이전트 폴더 | 이름 시각 또는 mtime이 30일 넘음 | 휴지통 | 필요 | 위와 같음 | agent-trash.ts:6-28, shared.ts:20 |
| omo-version | `omo/` 아래 엔진 버전 폴더 | omo/current 대상이 아니고, 직전 엔진이 아니고, 폴더 경로로 실행 중인 프로세스가 없음 | 휴지통 | 필요 | 위와 같음 | omo-version.ts:5-32 |
| update-file | `<홈>/update/`의 `*.log`, `request*.json` | mtime 7일 넘음 | 휴지통 | 필요 | 위와 같음 | update-file.ts:5-25, shared.ts:18 |
| temp-dir | `$TMPDIR`의 `zgw-*`, `zigmini-*` 폴더 | mtime 7일 넘음, 명령줄에 이름 없음, lsof로 열린 파일 없음 | 휴지통 | 필요 | 위와 같음 | temp-dir.ts:5-28, shared.ts:19 |
| rpc-daemon | 옛 버전 RPC 호스트 데몬 프로세스 | `rpc-host-gc.ts list --json`이 verdict "stop"으로 판정 | SIGTERM (SIGKILL 없음) | 불필요(auto) | 시작·업데이트 끝·웹 열기·doctor에서 자동 | rpc-daemon.ts:4-39, shared.ts:140-144 |
| agent-file-trash | `agents/.file-trash/<id>/` 삭제된 지식 파일 | 파일 이름 속 삭제 시각이 30일 넘음 | 휴지통 | 필요 | 위와 같음 | agent-file-trash.ts:6-36 |
| agent-drafts | `agents/.drafts`, `.drafts-trash`의 `*.json` | 초안 updatedAt(없으면 mtime)이 30일 넘음 | 휴지통 | 필요 | 위와 같음 | agent-drafts.ts:6-43 |
| orphan-test-process | 테스트가 남긴 프로세스 | 현재 사용자 프로세스, 명령줄이 `$TMPDIR/zgw-*`나 `zigmini-*`를 가리킴, ppid 1, 그 임시 폴더가 모두 없어짐, 게이트웨이·브리지·OMO 아님 | SIGTERM | 불필요(auto) | 시작·업데이트 끝·웹 열기·doctor | orphan-test-process.ts:8-12, 59-64, 70-75 |
| worktree | 작업이 쓴 repo의 linked git worktree | origin/dev에 병합됨, 변경·미추적 파일 없음, 사용 프로세스 없음, 진행 중 작업 없음, 폴더 7일 넘음 | 폴더를 휴지통으로 옮기고 `git worktree prune` (브랜치는 안 지움) | 필요 | 웹 열기·doctor | worktree.ts:8-23, 149-154 |
| work-worktree | zgw_merge로 알린 브랜치의 worktree | 알린 작업이 모두 끝나고 위와 같은 규칙 성립 | `git worktree remove`(--force 없음)와 prune | 불필요(auto) | 시작·work_event·웹 열기·doctor | worktree.ts:17-20, 225-231 |
| docker-image | `zigmini-gateway:<tag>` 이미지 | 보호 태그(dev, previous, <none>)가 아니고 컨테이너가 안 씀 | `docker rmi` | 필요 | 웹 열기·doctor | docker-image.ts:9-10, 89-94, 113-125 |
| docker-build-cache | Docker 빌드 캐시 | 판단 없음. 크기만 표시 (다른 프로젝트와 공유) | 없음. 항상 keep | 해당 없음 | 웹 열기·doctor | docker-build-cache.ts:4-23 |
| reconcile-work | WorkRouter가 쥔 정리 판정(닫음/확인 대기) | 메모리의 판정이 아직 유효함 | 상태 변경 없음. 운영자가 고르면 `confirm_through_main` 오류 | main이 확인 | work_event·시작·웹 열기 | reconcile-work.ts:30-50, engine.ts:123-128 |
| attachment-cleanup | 쓰지 않는 첨부 파일 | 서비스가 목록에 올린 행, grants·readers·preparing·uncertain이 0 | 휴지통 | 필요 | 웹 열기·doctor | attachment-cleanup.ts:16-30 |
| agent-collaboration | 요청이 더는 보관하지 않는 협업 산출물 | 서비스가 목록에 올린 행 | 휴지통 | 필요 | 웹 열기·doctor | agent-collaboration.ts:15-27 |

보충(CONFIRMED): 첨부와 협업 수집기는 의존성이 선택입니다 (registry.ts:63-64). main.ts는 둘 다 넘깁니다 (main.ts:142-143).
참고(ASSUMED): `docs/operator.ko.md:286`의 공용 잠금 `/tmp/zgw-heavy.lock`은 `scripts/mutation-run.ts`의 다른 잠금입니다. 이것이 폴더이고 7일 넘게 방치되면 temp-dir 규칙(temp-dir.ts:14)에 걸릴 수 있습니다. 실제 형태는 읽지 않았습니다.

## 2. GC는 heavy slot을 보는가: 아니오 (CONFIRMED)

근거 grep(대소문자 무시, `heavy[-_ ]?slot|heavySlot`):

- 대상 `src/housekeeping`, `src/gc.ts`, `src/cli/doctor.ts`, `web/i18n/gc.js`, `.omo/plans/housekeeping.md`: 일치 0건. (이 grep의 출력에는 docs/operator.md:573, 578, 580 세 줄만 나왔고, 그것은 운영 문서입니다. GC 소스·웹·계획서에서는 없습니다.)
- 저장소 전체에서 `heavy-slot|heavy-slots|heavySlot`이 나오는 소스는 `src/main.ts`, `src/heavy-slots.ts`, `src/work-status.ts`, `host/heavy-slot.ts`, `host/omo-check/*` 정도입니다. 하우스키핑 폴더에는 없습니다.
- 게이트웨이가 슬롯 폴더를 읽는 곳은 `HeavySlotWatch`뿐입니다. 읽기 전용이고 2초마다 읽습니다 (main.ts:320, 시작 main.ts:1258, 정지 main.ts:1289, `src/heavy-slots.ts:46-82`). 이 읽기는 pid 없는 폴더를 그냥 건너뜁니다 (`src/heavy-slots.ts:139`, `slotOwner`가 null이면 continue). 지우지 않습니다 (`src/heavy-slots.ts:115` 주석 "without reclaiming anything").
- 간접 접촉 가능성: temp-dir(`$TMPDIR`의 `zgw-*`)와 agent 폴더 수집기는 `<런타임 홈>/heavy-slots`를 root로 삼지 않습니다. 슬롯 폴더는 어떤 `roots`에도 없습니다 (`GcRoots` shared.ts:38-46, main.ts:115-116). CONFIRMED.

슬롯 폴더 쓰기와 지우기는 `host/heavy-slot.ts`만 합니다 (docs/patch-notes-next.md:2948이 같은 내용을 적고 있고, 코드는 아래).

관련 코드(CONFIRMED):

- `claim`: 임시 폴더 `.claim-<이름>-<pid>`에 pid 파일을 쓰고, info.json을 쓴 뒤 슬롯 이름으로 rename합니다 (host/heavy-slot.ts:63-79).
- `reap`: 슬롯을 읽어 owner가 null이거나 살아 있으면 건너뜁니다 (host/heavy-slot.ts:106-108). 즉 pid 없는 폴더는 회수하지 않습니다. 조사 요청의 배경과 일치합니다. 죽은 owner일 때만 `.reap-<이름>` 가드를 잡고 지웁니다 (host/heavy-slot.ts:109-121).
- `tryAcquire`는 매번 먼저 `reap`을 부릅니다 (host/heavy-slot.ts:144). 그래서 pid 없는 `total-1`이 남으면 `claim`이 rename에 실패하고 대기자는 계속 기다립니다.
- `release`는 `ownerOf(...) === pid`일 때만 `rmSync(recursive)`를 합니다 (host/heavy-slot.ts:165-169). 폴더 안 파일을 지우는 순서가 보장되지 않으므로, 도중에 끊기면 info.json만 남는 상태가 생길 수 있습니다 (ASSUMED. 재현은 하지 않았고, 요청 배경의 설명을 따랐습니다).

## 3. 설계 후보

공통 전제:

- 슬롯 이름 규칙은 `<kind>-N`, `total-N` (host/heavy-slot.ts:55-61)이고, 보조 폴더는 점으로 시작합니다. 판정은 이 이름만 대상으로 해야 합니다.
- "pid 없음"은 release 도중에도 잠깐 생길 수 있습니다 (`rmSync recursive`가 진행 중인 짧은 구간, ASSUMED). 그래서 어떤 후보든 폴더 mtime 하한(예: 10분 이상)을 둬야 합니다. 임계값은 제안이고 근거 데이터는 없습니다.
- 같은 판정 규칙을 두 곳에 복붙하지 않도록, 분류 함수(`pid 없음`, `pid 죽음`, `살아 있음`, `이름 형식`)를 `src/heavy-slots.ts`에 두고 `host/heavy-slot.ts`의 `reap`과 GC가 같이 쓰는 것이 맞습니다. `src/heavy-slots.ts`는 이미 `host/heavy-slot.ts:27`이 import하고 패키지에도 들어 있습니다 (4절).

### 후보 A: 보고 전용 수집기 (권장)

- 동작: `heavy-slot` 수집기를 등록하고, find는 슬롯 폴더를 읽어 "pid 없음" 또는 "owner 죽음"인 슬롯 폴더만 후보로 올립니다. judge는 항상 `keep`(예: `why: "reaped_by_heavy_slot_tool"`)을 돌려줍니다. docker-build-cache가 같은 방식의 선례입니다 (docker-build-cache.ts:4-23). triggers는 `["web_open", "doctor"]`, confirmation은 `operator`, reversibility는 `irreversible`로 두면 act 경로를 쓸 일이 없습니다.
- 인터페이스: `Collector<HeavySlotDeps>` (types.ts:8-21). `find`는 읽기 전용입니다 (types.ts:16). 등록은 registry.ts:54-66에 한 줄과 `RegistryDeps` (registry.ts:39-48)에 선택 deps 한 칸, `web/i18n/gc.js:3-17`에 라벨 한 줄을 더하는 것이 전부입니다.
- 장점: 슬롯을 지울 수 없어서 살아 있는 claim과 경쟁할 일이 없습니다. 소유자는 `host/heavy-slot.ts`의 `reap` 하나로 유지됩니다. 폴더가 없는 설치에서는 빈 목록입니다. 웹과 doctor에서 문제를 볼 수 있습니다.
- 위험: 표시만 하므로 막힌 대기자는 여전히 `reap` 수정에 의존합니다. 운영자가 보고도 고칠 수단이 이 화면에는 없습니다 (직접 처리나 후보 B가 필요). doctor 집계(doctor.ts:182-183, `gcTotal` 313)가 keep 항목을 세는지는 읽지 않았습니다 (ASSUMED). 후보가 "열린 후보 수"에 섞이면 곤란하므로, 구현할 때 이 집계 코드를 먼저 확인해야 합니다.
- 휴지통 의미: 해당 없음(act 없음).

### 후보 B: 죽은/pid 없는 슬롯 폴더를 GC 휴지통으로 옮기는 수집기

- 동작: A의 find에 더해 judge가 폴더 mtime 하한과 재검사(pid 파일 없음 또는 owner 죽음, `.reap-*` 가드 없음, `.claim-*` 임시 폴더 없음)를 하고, 통과하면 `act`로 휴지통 이동합니다. confirmation은 `operator`로 두어 운영자가 고를 때만 지웁니다.
- 인터페이스: `Collector<D>`를 직접 구현(worktree.ts:149 방식). `gcCollector`를 쓰려면 `GC_KINDS`(shared.ts:13)와 `GcKind`에 항목을 더하고 `GcRoots`(shared.ts:38-46)에 root를 더해야 하므로 변경이 큽니다. `deps.remove(path, kind)`(shared.ts:62)도 kind 타입에 묶여 있습니다.
- 장점: 막힌 슬롯을 운영자가 웹에서 바로 풀 수 있습니다.
- 위험 (CONFIRMED는 코드 근거가 있는 것만):
  1. 살아 있는 claim과의 경쟁(TOCTOU): judge와 act 사이에 다른 프로세스가 같은 이름으로 새 claim을 rename해 넣을 수 있습니다. `claim`의 rename은 이름이 비어 있어야 성공합니다 (host/heavy-slot.ts:71-74). GC가 지운 직후라면 새 claim이 성공하고, 지우기 직전에 성공했다면 GC가 살아 있는 슬롯을 휴지통으로 보냅니다. `reap`은 가드 폴더로 이것을 막지만 (host/heavy-slot.ts:82-84 주석, 109-121), GC는 그 가드를 모릅니다. 가드를 재사용하려면 `claim`/가드 이름 규칙을 export해야 하는데, 그러면 소유자가 둘이 됩니다.
  2. 이중 소유: 수정되는 `reap`이 pid 없는 폴더를 회수하게 되면 GC 후보 B는 거의 항상 이미 지워진 뒤입니다 (이점 소멸). 둘이 동시에 같은 폴더를 건드리면 순서 문제가 생깁니다.
  3. 휴지통 의미: 잠금 폴더를 `~/.Trash`로 옮기면 파일이 남아 쓰레기 줄 뿐이고, 같은 이름(`total-1`)이 쌓이면 Finder가 "total-1 2" 식으로 이름을 바꿉니다. 보존할 데이터가 없는 잠금 폴더에는 복구 가치가 없습니다. 또 `/usr/bin/trash`가 없는 환경은 Finder 경로로 가는데, 이 맥에서 Finder 삭제가 암호를 묻는 사례가 기록돼 있습니다 (메모리 노트 `finder-applescript-trash-password-prompt`, 이 보고에서는 내용을 읽지 않음, ASSUMED). 설치마다 `trash` 유무가 달라 동작이 갈립니다 (trash.ts:36-51).
  4. 이 수집기를 `confirmation: "auto"`로 두는 것은 권하지 않습니다. 살아 있는 슬롯을 지울 수 있고 지우면 그 사실이 복구되지 않습니다.
- 정리하면 B는 A의 장점에 실행 수단을 붙이지만, 소유자 이중화와 경쟁 위험이 큽니다. 꼭 필요하면 act가 `rmSync`가 아니라 슬롯 도구가 쓰는 같은 `reap` 함수를 부르는 형태(호출만 하고 판정은 슬롯 도구에 위임)가 안전합니다. 그러려면 `host/heavy-slot.ts`는 패키지에 안 들어가므로 (4절) 분류·회수 로직을 `src/`로 옮겨야 합니다. 이는 이번 수정 범위를 넘으므로 권하지 않습니다.

### 후보 C: doctor 점검 항목(읽기 전용)

- 동작: `zigmini doctor`에 "heavy 슬롯" 항목을 추가해, 슬롯 폴더에 pid 없음 또는 죽은 owner의 폴더가 있으면 개수와 이름을 알려줍니다. 지우지 않습니다.
- 인터페이스: GC 수집기가 아니라 doctor의 deps 패턴입니다. `gcCandidates` 같은 선택 함수 필드(doctor.ts:58-60)와 항목 추가(doctor.ts:182-183, `items.push({ id, label, status, detail })`)를 따릅니다. 실제 항목 구조는 doctor.ts:85, 205 부근에 더 있습니다 (전체는 읽지 않음, ASSUMED).
- 장점: GC 인터페이스와 웹 라벨을 건드리지 않습니다. 운영자가 터미널에서 바로 봅니다. 패키지 `src/`만 바꿉니다.
- 위험: 웹 GC 화면에는 안 나옵니다. doctor는 필요할 때 사람이 돌려야 하므로 상시 감지가 아닙니다.

### 권장

1순위는 A(보고 전용)이고, 소유자는 `host/heavy-slot.ts`의 `reap` 수정 하나로 둡니다. 분류 함수를 `src/heavy-slots.ts`에 두어 `reap`과 A가 함께 쓰게 하면 규칙이 갈라지지 않습니다. 시간이 부족하면 C가 더 작은 대안입니다. B는 권하지 않습니다.

## 4. 패키징

- GC는 npm 패키지 `zigmini`에 들어 있습니다 (CONFIRMED). `package.json:8-12`의 `files`가 `bin/`, `src/`, `web/`, `host/`를 포함하고 하우스키핑은 `src/housekeeping/**`입니다. `web/i18n/gc.js`도 `web/` 아래입니다. 제외 목록(package.json:13-22)에 하우스키핑은 없습니다.
- 모든 설치에서 시작합니다 (CONFIRMED). main.ts가 항상 `housekeepingRegistry(...)`를 만들고 (main.ts:132-144), 엔진을 만들며 (main.ts:145), 시작 때 `housekeepingScan("start")`를 부릅니다 (main.ts:1279). 선택 설정은 없습니다. 다만 수집기 대부분은 설치 종류가 npm일 때만 일합니다. `installKind()`는 Bun 전역 설치 폴더 또는 `<홈>/generations/` 아래에서 실행될 때만 `npm`이고 그 밖은 `checkout`입니다 (`src/runtime/install-kind.ts:27-32`). `npmOnly` 수집기는 체크아웃에서 빈 목록입니다 (shared.ts:100-101, 117).
- `heavy-slots` 폴더가 없는 설치(한 번도 `bun run heavy`를 안 쓴 사용자)에서의 동작: 슬롯 폴더는 `host/heavy-slot.ts`만 만듭니다 (`mkdirSync(dir, {recursive: true})`, host/heavy-slot.ts:143, 200). 게이트웨이의 `readHeavySlots`는 `readdirSync` 예외를 잡고 빈 스냅샷을 돌려줍니다 (`src/heavy-slots.ts:116-122`). 슬롯 수집기를 새로 만든다면 같은 방식(읽기 실패는 빈 목록)이어야 하고, 이는 다른 수집기도 같습니다. `deps.list`가 null을 돌려주면 find가 빈 목록입니다 (예: update-file.ts:11-12, shared.ts:51-52). 따라서 폴더가 없는 설치에서는 새 수집기가 항목 0개, 오류 0개로 조용합니다 (CONFIRMED는 위 패턴까지이고, 새 코드의 실제 동작은 구현해 봐야 압니다). 그리고 폴더를 만들어 주는 코드는 넣지 않아야 합니다.
- 슬롯 폴더 경로: 감시는 `heavySlotsDir(process.env)` (main.ts:320, `src/heavy-slots.ts:19-21`)로 `runtimeHome(env)/heavy-slots`를 읽습니다. GC의 `gcRoots.home`은 `runtimePaths().home` (main.ts:114-116)입니다. 두 값이 같은 홈을 가리킨다고 가정하지만 (ASSUMED) 코드로 같음을 확인하지는 않았습니다. 새 수집기는 감시와 같은 함수 `heavySlotsDir`를 쓰는 편이 안전합니다.
- `"!host/heavy-slot.ts"`의 의미 (package.json:16): `files`에 `host/`가 있고 그 뒤 `!` 항목이 일부를 뺍니다. `host/heavy-slot.ts`는 패키지에서 빠집니다 (패턴 의미는 CONFIRMED, 실제 `npm pack` 내용물은 돌려 보지 않았으므로 ASSUMED). 같은 목록이 `host/launchd/`, `host/omo-bridge/restart.sh`, `host/omo-check/*.ts` 등 개발·운영자 도구를 뺍니다 (package.json:13-22). 반면 `package.json:62`의 스크립트 `"heavy": "bun host/heavy-slot.ts run"`은 package.json에 남지만 가리키는 파일이 설치본에 없습니다 (ASSUMED로, 설치본에서 `heavy`를 쓸 일은 없습니다). `host/heavy-slot.ts`는 `../src/heavy-slots.ts`를 import합니다 (host/heavy-slot.ts:27). `src/heavy-slots.ts`는 `src/` 안이라 패키지에 들어 있습니다. `docs/patch-notes-next.md:2962`도 "슬롯 표시는 패키지에 들어 있다"고 적습니다. 그러므로 이번 `reap` 수정(`host/heavy-slot.ts`)은 npm 사용자에게 배포되지 않고, 이 저장소 체크아웃에서만 효력이 있습니다. `src/heavy-slots.ts`나 GC 수집기를 바꾸면 모든 설치에 배포됩니다.

## 5. 요약

1. GC는 수집기 16종이고, heavy-slots는 어떤 수집기의 대상도 아닙니다 (CONFIRMED, 2절).
2. pid 없는 슬롯은 `reap`이 건너뛰고 (host/heavy-slot.ts:107-108) 감시 코드도 건너뜁니다 (src/heavy-slots.ts:139). 그래서 GC나 다른 코드가 정리하는 경로가 없습니다.
3. 권장: `reap`에서 pid 없는 폴더를 회수하고(나이 하한 포함), GC에는 필요하면 보고 전용 수집기(후보 A)만 추가합니다. 분류 로직은 `src/heavy-slots.ts` 하나로 모읍니다.
4. 배포 영향: `host/heavy-slot.ts` 수정은 npm 설치본에 안 들어갑니다. `src/` 수정(분류 함수, 수집기)은 들어갑니다.
