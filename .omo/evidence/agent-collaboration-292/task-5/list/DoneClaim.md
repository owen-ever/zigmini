# Task 5 list-identifiers evidence

상태: 목록 source/unit/mutation 증거 준비 완료. Endpoint acceptance는 `verify-combined-api`에 남겼다. 이것은 T5 전체 완료 주장이 아니다.

## 변경

- `src/agent/list.ts` 응답에 안정 agent `id`와 보이는 conversation `convId`를 추가했다.
- 이름, 설명, 인코딩된 conversation link를 유지했다.
- 기존 hidden/trashed 제외 동작과 definition body 비노출 guard를 유지했다.
- contract는 생성 응답의 agent/conversation ID와 목록의 ID 및 link를 대조한다.
- mutation runner에 agent ID와 conversation ID source-swap 변이를 추가했다.

## 재현 및 검증

변경 전 명령:

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/agent-list-tool.test.ts test/contract/agent-list-tool.contract.test.ts`

원시 결과: 기존 unit guard 2개와 실제 `/internal/agent-list` contract가 `id`와 `convId` 누락으로 실패했다.

초기 구현 검증은 `7 pass`였지만 acceptance 증거에서 제외했다. 실제 호출 순서가 resource wrapper → heavy slot이었고 wrapper snapshot에 `SLOT_KIND=unset`이 기록됐다.

그때 실제 실행한 명령:

`env -u ZIGMINI_HOME -u ZGW_HOME bash ~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/ulw-execute/resource-observed.sh bun run heavy test -- bun test test/unit/agent-list-tool.test.ts test/contract/agent-list-tool.contract.test.ts`

### Corrected unit run

실제 순서: outer `bun run heavy test` slot → `resource-observed.sh` → `env -i` unit process.

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bash ~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/ulw-execute/resource-observed.sh /bin/bash -c 'set -u; root=$(mktemp -d /tmp/zgw-t5-list-unit-final.XXXXXX); mkdir -p "$root/home" "$root/runtime/zigmini" "$root/runtime/gateway" "$root/tmp" "$root/cache"; env -i HOME="$root/home" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$root/tmp" XDG_CACHE_HOME="$root/cache" ZIGMINI_HOME="$root/runtime/zigmini" ZGW_HOME="$root/runtime/gateway" LANG=en_US.UTF-8 bun test test/unit/agent-list-tool.test.ts'`

결과: `6 pass`, `0 fail`, `SLOT_KIND=test`, pressure `1`, `TEMP_TRASH_EXIT=0`. HOME/runtime/cache/TMPDIR은 임시 root 아래였고 USER/LOGNAME은 실제 환경에서 전달했다. `env -i`가 상속된 ZGW/ZIGMINI 변수를 제거했다.

### Corrected mutation run

실제 순서: outer `bun run heavy mutation` slot → `resource-observed.sh` → `env -i` mutation runner.

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bash ~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/ulw-execute/resource-observed.sh /bin/bash -c 'set -u; root=$(mktemp -d /tmp/zgw-t5-list-mutation.XXXXXX); mkdir -p "$root/home" "$root/runtime/zigmini" "$root/runtime/gateway" "$root/tmp" "$root/cache"; env -i HOME="$root/home" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" PATH="$PATH" TMPDIR="$root/tmp" XDG_CACHE_HOME="$root/cache" ZIGMINI_HOME="$root/runtime/zigmini" ZGW_HOME="$root/runtime/gateway" ZGW_MUTATION_TMP_BASE="$root/tmp" ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/agent-collaboration-292/task-5/list" LANG=en_US.UTF-8 bun run test:mutation agent-list-tool'`

결과: fresh seed `160535676`, `5/5` killed, survivor `0`, `MUTATION_RUN passed=1 failed=0`, `SLOT_KIND=mutation`, pressure `1`, `TEMP_TRASH_EXIT=0`. JSON 증거는 `2026-11-08T152642.463Z-agent-list-tool-seed160535676.json`이다. 두 ID source-swap mutation 모두 machine-output guard에 의해 제거됐다.

첫 corrected mutation 시도는 `set -u` 상태에서 unset `LANG`을 참조해 종료 코드 `127`로 실패했다. 시도한 정확한 root `/tmp/zgw-t5-list-mutation.EjJypr`는 macOS Trash로 옮겼다. 앞선 endpoint 시도들은 API 파일 작성 중 문법 오류 또는 pressure `2` gate 때문에 완료되지 않았으며 acceptance로 세지 않았다.

## 입력 해시

기준 commit: `04a712d2981edb75434cdec0369a099ced67f24b`.

목록 source/test hash 및 마지막으로 관측한 API source hash는 `ready-for-combined.json`에 기록한다. API 파일은 다른 작성자 소유이며 움직이는 중이어서 목록 writer가 final endpoint input을 고정하지 않는다.

## Combined endpoint handoff

- 잔여 명령: `bun test test/contract/agent-list-tool.contract.test.ts`.
- 담당: `verify-combined-api`, final frozen `src/main.ts`와 API writer 입력에서 실행.
- 필수 assertion: 생성 응답의 agent `id`와 conversation `convId`가 목록 항목과 각각 일치하고, `link`가 그 `convId`를 encode한 값이어야 한다.
- Endpoint 상태: pending, 미검증. 목록 writer는 moving API input을 재실행하지 않았다.
- 목록 writer의 실행과 watcher는 모두 끝났다. 현재 활성 owned execution/monitor는 0개다.
