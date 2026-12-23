# 버그 718 증거 (작업 7371b5cb, 2026-12-23)

이어서 보낸 글의 순서가 바뀌는 문제를 조사한 확인 도구와 결과입니다. 설명은 `docs/patch-notes-next.md`의 718번에 있습니다. 여기 있는 `hub.ts` 사본은 실험용이며 제품에 넣은 코드가 아닙니다.

| 파일 | 내용 |
| --- | --- |
| `bind-delay-compare.ts`, `.json` | 버그 714 수정 앞(`01dfa72ff`)과 뒤(`45d1a700b`)의 보내는 순서. 묶기의 답을 글마다 다르게 늦춤 |
| `session-change-compare.ts`, `.json` | 같은 두 커밋. 묶는 도중에 세션이 바뀌거나 정지 풀기가 걸린 경우 |
| `engine-door.ts`, `.json` | 엔진의 세션 소유 검사 모듈만 불러 명령 세 개를 동시에 넣은 결과 |
| `situations.ts`, `situations-*.json` | 상황 7가지 x 간격. 가짜 엔진의 입구에 엔진의 실제 검사 모듈을 씀 |
| `answer-late-or-never.ts`, `.json` | 첫 글의 답이 늦거나 오지 않을 때 뒤의 글이 전해지는지 |
| `refused-and-stop.ts`, `.json` | 지금 코드에서 압축 중이라 거절된 글과, 중지를 누를 때 준비 중이던 글 |
| `line-waits-for-answer/` | 첫 실험(권장안의 바탕). 접수 답을 받아야 다음 글을 보냄. **상한이 없어서 답이 오지 않으면 뒤의 글이 모두 멈춤. 쓰려면 상한을 넣어야 함** |
| `line-waits-for-sign/` | 둘째 실험. 엔진의 받음 신호, 접수 답, 상한 가운데 먼저 오는 것을 기다림. **진짜 엔진에서는 받음 신호로 순서가 지켜지지 않으므로 이 방식은 쓰면 안 됨.** 상한을 두는 방법만 참고 |
| `real-engine.test.ts`, `.json` | 진짜 게이트웨이, 브리지, 엔진. 상황 7가지의 순서와 받음 신호·접수 답의 시간 |
| `real-engine-compaction.test.ts`, `.json` | 진짜 엔진에서 압축 중에 온 글과 중지 |
| `real-engine-line.test.ts`, `.json` | 진짜 엔진에서 다음 글을 언제 보내야 순서가 맞는지. 한꺼번에, 받음 신호 뒤, 접수 답 뒤를 견줌 |
| `real-engine-resume.test.ts`, `.json` | 진짜 엔진에서 게이트웨이의 `resume_queued_input`을 막은 상태와 막지 않은 상태를 견줌 |

## 다시 만들기

`hub.patch`는 `45d1a700b`의 `src/hub.ts`에 대한 차이입니다. `hub.ts.txt`는 고친 파일 전체입니다.

```sh
mkdir -p <임시>/base && git archive 45d1a700b src assets package.json tsconfig.json host web docs | tar x -C <임시>/base
ln -s <node_modules가 있는 작업 폴더>/node_modules <임시>/base/node_modules
cp -R <임시>/base <임시>/line && patch -d <임시>/line -p1 < line-waits-for-sign/hub.patch
bun situations.ts <임시>/line <엔진 폴더>/node_modules/@code-yeongyu/senpi 25
EXPERIMENT_LINE_LIMIT_MS=1000 bun answer-late-or-never.ts <임시>/line <엔진 폴더>/node_modules/@code-yeongyu/senpi 6
```

진짜 엔진의 도구는 작업 폴더에서 하나씩 돌립니다. 2026-12-23 22:22~22:31 KST에 네 도구가 모두 통과로 끝났습니다. 걸린 시간은 4분 15초, 1분, 2분 20초, 30초쯤이고, 메모리는 최대 약 2.8GB였습니다.

```sh
bun run heavy test --clean-env --limit 10 -- env OUT=<결과.json> TMPDIR=<짧은 임시 폴더> ZGW_OMO_BIN=<계약 시험용 엔진의 실행 파일> \
  bun test ./.omo/evidence/bug718-7371b5cb/real-engine-line.test.ts --timeout 600000
```

계약 시험용 엔진의 실행 파일은 `test/fixtures/contract-engine.ts`의 `buildContractEngine()`이 돌려주는 경로입니다. `--clean-env`가 환경 변수를 지우므로 값은 `--` 뒤의 `env`에 둡니다.

운영 홈을 쓰지 않도록 `ZIGMINI_HOME`, `ZGW_HOME`, `TMPDIR`을 임시 폴더로 정하고 `env -i`의 깨끗한 환경에서 돌렸습니다.

## 둘째 실험에 빠진 것

- `src/omo/client.ts`와 `src/omo/generations.ts`는 고치지 않았습니다. 엔진의 받음 신호(`type: "queued"`, `for_request`)를 요청과 잇는 일은 가짜 엔진이 대신합니다. 제품에서는 이 연결이 필요합니다.
- 글을 쓰기 전에 엔진을 기다리는 단계 가운데 도구 묶기에만 상한이 있습니다. 명령 목록 읽기, 첨부 읽기 알림, 정지 풀기에는 상한이 없습니다. 여기서 답이 없으면 줄이 멈춥니다.
- 첨부가 있는 글, 이미지, 참조, 보내기 방식, 보안검사가 붙잡은 글, 중지, 세션 교체 중의 유실은 다루지 않습니다.
- 화면 표시는 없습니다.
