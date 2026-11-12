# 소유 자원 정리 원장

2026-11-06. 다음 여섯 root만 이 실행에서 생성했다. 모든 `lsof +D`의 종료 코드는 1이지만, 전체 출력에는 Linux Bun 사본을 읽는 비소유 `com.apple` PID 88481의 DIR 2개와 REG 1개가 있다. 종료 코드만 보고 열린 항목이 없다고 판정하지 않는다. 다른 다섯 root에는 출력 항목이 없다. 컨테이너 조회에서 `t3-platform-*` 항목이 없다. wrapper PID 5838, 7814, 16511, 16585, 16623, 16735와 mutation runner PID 16744는 모두 종료됐다. 소유 시험의 열린 descriptor는 확인되지 않았다. 비소유 시스템 프로세스는 종료하지 않는다. 근거: monitor `mon_ZFDGHJQP7PV3SXY0` / `bash_9`.

Trash 대상:

1. `/tmp/t3-platform-runtime-DxYFea`
2. `/tmp/t3-platform-linux-before-eVP5tP`
3. `/tmp/t3-platform-linux-after-txM00P`
4. `/tmp/t3-platform-macos-x3RMju`
5. `/tmp/t3-platform-type-2cbLyk`
6. `/tmp/t3-platform-mutation-YDoa3b`

이 root의 경로는 자원 영수증이다. 시험 로그는 root 밖의 tool-owned 원시 아티팩트와 이 platform 폴더에 남아 있다. 바이너리 사본을 포함한 여섯 폴더 전체만 `/usr/bin/trash`로 이동한다. 공유 이미지·다른 작업 폴더·운영 데이터·증거는 삭제하지 않는다.

기존 mutation runner가 자체 생성한 mutant tree는 기존 supervisor의 종료/정리 계약을 그대로 사용했다. 그 구현은 수정하지 않았다.

상태: CONFIRMED 완료. 2026-11-06T04:55:59Z, monitor `mon_D4YKFX1ABQECF420` / `bash_11`, `TRASH_EXIT=0`, `WORK_EXIT=0`. 소유 root 여섯 개를 한 번에 Trash로 이동했다. 이동 성공 뒤 불필요한 재조회는 하지 않았다. 비소유 `com.apple` descriptor의 후속 상태는 주장하지 않는다.
