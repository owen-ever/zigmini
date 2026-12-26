# 버그 829: 다른 프로그램을 엔진으로 보는 문제의 재현

- 실행: 2026-12-26 KST, 작업 8fe87398. 기준은 dev `80743c5a9`, 고친 뒤는 이 브랜치의 제품 코드입니다.
- 같은 스크립트를 고치기 전과 뒤에 한 번씩 돌렸습니다. 스크립트는 임시 폴더의 격리 홈을 쓰고, 신호는 스크립트가 직접 띄운 프로세스에만 보냅니다. 운영 홈과 운영 엔진은 쓰지 않았습니다.
- 되돌리기: `systemEngineStore()`의 `copy()`와 `putBack()`을 실제 `ps`, `lsof`, 신호로 실행했습니다. launchd만 가짜입니다. 저장소의 스키마를 14에서 22로 올려서 되돌리기가 일어나게 했습니다.
- 옛 엔진 정리: `rpc-host-gc.ts stop`을 그대로 실행했습니다. 대상 프로세스는 부모가 없는(부모 pid 1) 상태로 띄웠습니다.
- `grep`과 `vim`은 진짜 프로그램입니다. `pgrep -f`는 바로 끝나므로, 같은 명령 글자를 단 `tail -f /dev/null`로 대신했습니다(stand-in). 정리 쪽의 `vim`도 같은 방법의 대역입니다.

## 고치기 전

    before: engine=runs, grep=runs, vim=runs, pgrep -f (stand-in)=runs, command-keeper=runs
    copy refused: null
    rollback put the store back: true schema 14
    rollback signals: engine SIGTERM, grep SIGTERM, vim SIGTERM, pgrep -f (stand-in) SIGTERM, command-keeper SIGTERM
    after rollback: engine=gone, grep=gone, vim=gone, pgrep -f (stand-in)=gone, command-keeper=gone
    cleanup exit 0
    이전 버전 RPC 호스트 데몬 정리 (현재 5.1.188-zgw, 현재 버전 데몬 0개는 건드리지 않음)
      유지 5.1.79-zgw pid 71925(host) 경과 00:01 RSS 1MB 부모 1: 답이 없어 일하는 중인지 모름, 지금은 정리 안 함(게이트웨이가 다시 보고 멈춘 것만 끔)
      중지함 5.1.79-zgw pid 71921(child) 경과 00:01 RSS 15MB 부모 1
      중지함 5.1.79-zgw pid 71923(child) 경과 00:01 RSS 1MB 부모 1
    after cleanup: real child of a host=gone, pgrep -f (stand-in)=gone, vim (stand-in)=runs

되돌리기가 다섯 프로그램을 모두 끝냈습니다. 정리는 진짜 하위 프로세스와 함께 `pgrep -f` 대역도 끝냈습니다.

## 고친 뒤

    before: engine=runs, grep=runs, vim=runs, pgrep -f (stand-in)=runs, command-keeper=runs
    copy refused: null
    rollback put the store back: true schema 14
    rollback signals: engine SIGTERM
    after rollback: engine=gone, grep=runs, vim=runs, pgrep -f (stand-in)=runs, command-keeper=runs
    cleanup exit 0
    이전 버전 RPC 호스트 데몬 정리 (현재 5.1.188-zgw, 현재 버전 데몬 0개는 건드리지 않음)
      중지함 5.1.79-zgw pid 72528(child) 경과 00:01 RSS 15MB 부모 1
    after cleanup: real child of a host=gone, pgrep -f (stand-in)=runs, vim (stand-in)=runs

되돌리기는 엔진만 끝냈고, 저장소도 스키마 14로 돌아왔습니다. 정리는 진짜 하위 프로세스만 끝냈습니다.
