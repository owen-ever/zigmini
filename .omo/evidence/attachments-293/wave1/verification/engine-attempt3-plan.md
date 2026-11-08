# Engine attempt3 독립 E2 재검증

대상은 생산자 `task-5/attempt-4/done-claim.json`입니다.
검증자는 `chatgpt-subscription / gpt-6-astra`에서 직접 실행합니다.
작업 폴더는 `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`입니다.
승인 계획 SHA256은 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`입니다.
현재 실행 계획 SHA256은 `679633a74266686c409d765806259220291f255f98d2a440a4fa672b0eef33d8`입니다.
미커밋 생산자 source-set SHA256은 `7038b3b9dcd7f85fa466b21a627993e14ca4b0f9b7761ef9779d944696695a8d`입니다.

## 검증 범위

1. 기존 계약 명령에서 `-t "E2 "`로 새 회귀 3개만 실행합니다.
   기존 14개 계약과 native queue/replay/compaction, 취소, stale epoch,
   HTTP abort, injection 구조 증거는 동일 모듈 해시를 대조하고 재사용합니다.
2. 독립 입력으로 실제 후보 resolver와 실제 loopback HTTP adapter를 실행합니다.
   무이미지와 이미지 수 불일치는 dispatch 0회여야 합니다.
   일관된 두 페이지 OCR 조각은 cursor/source/grant/digest를 보존해야 합니다.
   누락된 cursor, 잘못된 digest/grant/content mode, 빈 text, UTF-8 초과를 거절해야 합니다.
   공급자 응답 ACK는 의미 이해 증거로 세지 않습니다.
3. 새 변경 guard 3개를 정상 소스에서 확인하고 새 무작위 seed의 실제 코드 변이로 검증합니다.
   변이는 검증 전용 경로에 apply_patch로 작성합니다. 생산자 코드와 설치된 엔진은 고치지 않습니다.
   생존 변이는 실패입니다. 기존 4개 guard 증거는 보존합니다.
4. 기존 fingerprint 명령으로 새 후보 전체 tree/executable/source identity를 확인합니다.
   16개 소스, 14개 출시 기준 파일, 84개 pristine/patched manifest 대상의 해시를 전후 대조합니다.

## 실행과 통과 기준

모든 시험은 이 작업 폴더에서 다음 wrapper를 사용합니다.
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="${TMPDIR:-/tmp}" LANG=en_US.UTF-8 bun run heavy <kind> -- perl -e 'alarm shift; exec @ARGV' <bound> bun test/fixtures/attachments/engine/run.ts <command>`

계약/독립 probe/fingerprint는 test 슬롯, 변이는 mutation 슬롯입니다.
시험 한도는 각각 180/120/180/120초입니다.
기존 run.ts의 pre/post 자원 기록과 정확한 exit/raw stdout/stderr를 보존합니다.
모든 실행은 완료 모니터가 붙은 추적 가능한 background 실행입니다.
자원 부족이나 선행조건 실패는 실행 성공으로 세지 않습니다.
모델 호출, SDK 내부 실제 원격 호출, PDFKit/Vision, T6 인증과 cursor 권한은 실행하지 않습니다.

## 정리와 판정

검증 probe는 임시 파일 없이 loopback 서버를 finally에서 닫습니다.
변이 파일은 검증 증거로 보존하며 실행 상태를 만들지 않습니다.
생성된 임시 runtime root가 있으면 정확한 소유 root만 Trash로 옮깁니다.
기존 engine-attempt1/2와 원래 실패 로그를 변경하지 않습니다.
모든 명령 종료와 소스 동결을 확인한 뒤 `engine-attempt3.json`을 저장합니다.
`engine.json` 갱신을 마지막 authored action으로 수행합니다.
producer/다른 worktree/root ledger/운영 경로 수정과 commit/merge/push는 없습니다.
