# 소유 자원 정리

CONFIRMED. 모든 시험·타입·변이·컨테이너 명령은 execution.md의 완료 구독에서 종료했다.
추가 서버, SDK 세션, 모델, 브라우저, helper는 시작하지 않았다.
2026-11-08의 `docker ps -a --filter name=t3-mutable-` 결과는 빈 목록이었다.
공유 이미지와 부모/다른 작업의 자원은 변경하지 않았다.

## Trash 대상

이동 전에 정확한 경로와 inode를 조회했다. 상대 `..` 경로나 영구 삭제는 사용하지 않았다.

| 소유 경로 | 이동 전 inode |
| --- | --- |
| `/tmp/t3-mutable-red-pjTYt8` | 336437149 |
| `/tmp/t3-mutable-green-fctA2E` | 336444446 |
| `/tmp/t3-mutable-unit-SLFd9e` | 336453332 |
| `/tmp/t3-mutable-type-TWt4C4` | 336455097 |
| `/tmp/t3-mutable-linux2-RAF4L7` | 336455676 |
| `/tmp/t3-mutable-type2-CtMxYw` | 336455931 |
| `/tmp/t3-mutable-mutation-JsZBQv` | 336455944 |
| `/tmp/t3-mutable-direct-final-9FEzru` | 336462465 |
| `/tmp/t3-mutable-type-final-VlHvaW` | 336462483 |
| `/tmp/t3-mutable-linux-final-mUV7FL` | 336462996 |
| `/tmp/t3-mutable-mutation-final-UUq3bl` | 336463009 |

추가 대상은 자체 생성한
`~/Developer/zigmini-gateway-wt/collaboration292-mutable-core-5b22e7fc/node_modules`
symlink 하나다. 링크 대상인 부모/원 저장소 의존성 폴더를 이동하지 않았다.
그 링크는 기존 의존성 재사용용이었으며 설치나 package 변경은 없었다.

## 열린 descriptor 관측

`mon_1A0ZVJ1SDF0YQ3V1`의 `lsof -nP +D`는 11개 root를 모두 확인했다.
소유 Bun/Node/test/helper handle은 관측되지 않았다.
유일하게 비소유 `com.apple`, PID88481이 Linux root와 bin directory 및 추출 Bun 파일을 열고 있었다.
fd는 1197r/1911r/3028r, inode는 각각 336455676/336455690/336455691이다.
파일 크기는 88465160 bytes였다. 이 시스템 프로세스를 종료하지 않았으며,
모든 host descriptor가 닫혔다고 주장하지 않는다.

## 실제 이동 결과

- 완료 구독: `mon_TGEX8AD4XKQVF4ZN`, terminal `bash_26`.
- 시각: `2026-11-08T12:29:50Z`.
- 공통 clean env, heavy test 슬롯과 부모 resource-observed.sh, perl 300초를 사용했다.
- `/usr/bin/trash`에 위 11개 root와 symlink의 정확한 경로를 전달했다.
- `TRASH_EXIT=0`, `WORK_EXIT=0`, monitor exit0.
- fixture와 실패 산출물도 폴더째 Trash로 보존했다. evidence와 tool-owned 원시 로그는 이동하지 않았다.
- Trash 뒤 존재 여부나 inode를 재조회하지 않았다.

PRE/POST pressure1, memory free54%, swap total4096.00M/used2766.94M/free1329.06M였다.
disk available은 92836200→92836068 KiB였다.
큰 Bun PRE→POST RSS_KB/CPU%:
18457 698656/1.7→698656/2.1,
25353 751216/2.3→753408/33.0,
39337 3986784/16.6→3986864/13.0,
39486 156512/8.8→156512/5.5.
fseventsd56958은 6176/1.2→6176/2.2였다.

운영 DB/서비스 접근, 모델 호출, 계정 변경, commit/merge/push는 없었다.
테스트가 사용한 DB는 기존 fixture의 격리된 임시 DB뿐이다.
