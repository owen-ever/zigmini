# Command22 R1 검증 실행

CONFIRMED: 같은 T6 검증자이며 실제 프로세스는
`chatgpt-subscription/gpt-6.1-sol`이다. 새 agent/graph는 만들지 않았다.

고정 입력은 `../producer/r1/final-manifest.json`,
SHA-256 `6e0f7238f61642e07f68990800c7e402c0b4f9e78e3c57920da79061ce7bdc93`다.
22개 파일 hash가 일치했다. 기존 c739 manifest와 V1 원 기록은 보존한다.

## 실행 전 결정한 범위

새 실행은 `bun test test/contract/work-routing.contract.test.ts` 한 번뿐이다.
R1이 실제 native controller와 gateway bind 경로를 바꿨으므로 실행한다.
이 실행은 이전 V1 PRE를 복원하거나 과거 결과를 교체하는 실행이 아니다.

실제 USER/LOGNAME을 보존하는 env -i, 실제 HOME의 공용 heavy test 슬롯,
부모 resource-observed.sh를 사용한다. 슬롯을 얻은 뒤 별도 root 아래에
HOME/runtime/cache/TMPDIR를 만든다. 실제 고정 SDK 경로는
`~/.zigmini/omo/5.1.51-zgw.4/node_modules/.bin/omo`다.
inner work limit는300초, monitor deadline은1800000ms이며 슬롯 대기와
작업 한도를 구분한다. 종료 후 소유 최상위 root만 Trash로 옮긴다.
기존 harness/시험/제품은 수정하지 않는다.

통과 기준은13개 실패0, exit0, 원 PRE/POST의 timestamp·memory·swap·pressure·
filesystem·fseventsd/큰 Bun 행, 원 종료와 Trash exit0이다.
실패하면 원 증거를 보존하고 수정이나 동일 입력 재시도를 하지 않는다.

직접32/0, API의 변경 없는31개와 보정한1개, 타입과 fresh mutation은 R1
생산자 증거를 재사용한다. pending-main-users는 Store/Hub와 시험/guard가
불변이고 변경된 native module을 사용하지 않으므로 기존8/0을 재사용한다.
test:all/scanner 및 다른 전체 suite는 실행하지 않는다.

## 원 등록과 출력 수집

Monitor registration: Monitor started with ID: mon_M8NEE90QTQ1HC1RW
Original terminal ID: bash_1
Description: T6 R1 fixed work-routing regression and full resources

이 bash_1은 이번 등록 결과에서 얻은 새 R1 terminal이다. 이전 V1의
동일 숫자 handle이나 mon_ alias를 임의 재사용하지 않았다.

원 자원 행을 구독한 monitor filter:

```text
^(RESOURCE_|[0-9]{4}-[0-9]{2}-[0-9]{2}T|SHELL_PID=|The system has |System-wide memory free percentage:|vm\.swapusage:|kern\.memorystatus_vm_pressure_level:|Filesystem |/dev/|PID PPID |\s*\d+\s+\d+\s+\d+\s+\S+\s+/|T6_R1_|OWNED_ROOT_TO_TRASH=|WORK_EXIT=|\s*\d+ (pass|fail)|Ran \d+)
```

첫 log cursor를 읽기 전에 아래 filter로 대화 본문을 포함하는 두 trace를
제외한다. 실행·assertion·원 buffer는 바꾸지 않고 반환할 출력만 줄인다.
PRE/POST 및 모든 실제 resource row는 이 filter를 통과한다.

```text
^(?!COLD_MAIN_PUBLISH_TRACE |ORDINARY_TOOL_DIALOG_TRACE ).*$
```

monitor 등록 직후 이 원장을 보존했다. 원 자원 이벤트와 종료 출력은
`command22-r1-work-routing.raw.log`에 즉시 보존한다.
