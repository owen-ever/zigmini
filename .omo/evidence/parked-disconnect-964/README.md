# 버그 964: `test:parked`에서 엔진과의 연결이 끊긴 일 (작업 52664c6d, 2026-12-31)

원인은 모릅니다. 여기에는 본 것과, 다시 일어났을 때 까닭을 적는 도구만 있습니다.

| 실행 | 때(KST) | 결과 | 연결 끊김 | 메모리 |
| --- | --- | --- | --- | --- |
| `bun run test:parked`, 41개 파일을 한 프로세스에서 | 08:14~08:36 | 194개 통과, 3개 실패 | 30번째 파일에서 1번 | 명령 전체에서 최대 9.4GB(헤비슬롯 기록) |
| 실패한 파일만 | 08:46~08:49 | 59개 통과, 실패 0 | 없음(끝날 때 시험이 스스로 닫은 것뿐) | 시험 프로세스가 0.9GB쯤 |

코드는 두 번 모두 `88123801a`이고, 엔진은 `0.0.5-beta`(5.1.188을 고친 것)입니다.

## 끊긴 순간의 기록 (첫 번째 실행)

```text
(pass) QA-S-refactor-H flow
agent tool bind failed (<대화>): omo_disconnected
agent startup warnings failed (<대화>): omo_not_connected
error: timeout waiting for S28F Q1S28FOPEN prompt sent: {"requests":[],"blocked":[],"errors":[]}
(fail) QA-S-gpt-image-gen-H flow [181280.36ms]
error: extension_request: session_not_attached
(fail) QA-S-bun-H flow [21.31ms]
error: extension_request: session_not_attached
(fail) QA-S-computer-use-H flow [7.71ms]
```

이 파일 뒤의 11개 파일은 모두 통과했습니다.

## 도구

- `run.ts`: `test:parked`와 같은 준비를 하고 같은 41개 파일을 한 프로세스에서 돌립니다. 파일 이름을 주면 그 파일만 돌립니다.
- `trace.ts`: `run.ts`가 시험에 먼저 읽힙니다. 연결이 뜻밖에 끊기면 `TRACE_UNASKED` 줄에 코드, 까닭, 메모리, 시험 프로세스가 가장 오래 멈칫한 시간을 적고, 그때의 프로세스 목록과 엔진 기록을 기록 폴더에 복사합니다.
- 돌리는 법: `bun run heavy test --clean-env --limit 60 -- bun .omo/evidence/parked-disconnect-964/run.ts <기록 폴더>`
- 기록 폴더에는 홈 경로가 들어갈 수 있습니다. 커밋하지 마십시오.
- 확인한 것: 서버가 코드 1013으로 연결을 끊는 작은 시험에서 코드와 까닭을 적고, 그때의 프로세스 목록과 기록 파일을 떠 두었습니다. 시험이 스스로 닫은 연결은 `TRACE_ASKED`로 따로 적었습니다.
- 확인하지 않은 것: 이 도구로 41개 파일 전체를 돌려 보지는 않았습니다.

## 볼 것

- `TRACE_UNASKED`의 `code`가 1006이면 상대가 인사 없이 끊은 것이고, 다른 값이면 엔진이 `reason`에 까닭을 적었을 수 있습니다.
- 끊기기 바로 앞의 `TRACE_STALL`과 `TRACE_MEMORY`를 함께 봅니다.
- 엔진 묶음에서 연결을 끊는 코드를 글자로 찾아보았지만 바로 설명되는 곳은 없었습니다.
