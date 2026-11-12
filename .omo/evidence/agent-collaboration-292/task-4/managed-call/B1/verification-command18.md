# B1 command18 검증 범위

- 담당: 원래 GPT process executor. 실제 환경은 `runtime-command18.json`.
- 기준 소스: contract SHA256 `4675f7a9f24998f3bc4d1c1bede28f59724e34ec6f7efedd6e2d9a7c79c8e576`.
- 가설: root를 만든 뒤 `Bun.spawn`이 throw하면 현재 finally에 진입하지 못한다.
- 수정: root 수명과 child 수명을 중첩 try/finally로 분리한다. 기존 native 단언과 fixture는 유지한다.

## 실행과 통과 기준

모든 실행은 깨끗한 `env -i`에서 부모의 공유 `bun run heavy test` 슬롯 하나를 사용한다.
슬롯 획득에는 원래 HOME을 사용하고, 실제 검사에는 새로 만든 소유 root의 HOME/TMPDIR/cache를 전달한다.
표준 candidate는 `~/.zigmini/omo/5.1.51-zgw.4/node_modules/.bin/omo`이다.
전용 SDK dist나 gateway home을 외부에서 주입하지 않는다.
부모 `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/ulw-execute/resource-observed.sh`를 사용한다.
각 명령은 300초 alarm과 360초 monitor deadline으로 제한한다. PRE/POST 자원 관측을 보존한다.

1. `bun B1/early-spawn-proof.ts`를 수정 전 한 번 실행한다.
   별도 test 프로세스의 execPath만 존재하지 않는 파일로 바꾸어 실제 spawn ENOENT를 유발한다.
   child 생성 실패가 전파되고 소유 root 하나가 남는 것이 red 증거이다.
2. 최소 수정 후 `bun run typecheck`를 한 번 실행한다. 종료 0이 기준이다.
3. 같은 early-spawn proof를 한 번 실행한다. 실제 ENOENT, child test 종료 1,
   잔여 root 0, proof 종료 0이 기준이다. SDK나 모델은 이 실패 경로에서 시작하지 않는다.
4. `bun test test/contract/agent-collaboration-managed-call.test.ts`를 최종 입력에서 한 번 실행한다.
   기존 실제 SDK 단언과 1 pass / 0 fail, session dispose, 내부 root 정리가 기준이다.

helper unit32, mutation10, T2는 재실행하지 않는다. 이 문서의 B1 proof는 제한된 실패 주입 실험이며
기존 suite에 새 테스트 case를 추가하지 않는다. 관련 product와 fixture의 이전 해시를 최종 대조한다.

## 소유 자원 장부

- B1의 `early-spawn-preload.ts`, `early-spawn-proof.ts`: 재현 가능한 증거로 보존한다.
- 새로운 `/tmp/zgw-managed-b1-command18-*` root: 실제 생성 경로와 핸들을 실행 결과에 기록한다.
- 실패 proof가 남긴 내부 root: 실행 종료 후 열린 핸들을 확인하고 outer root와 함께 Trash로 이동한다.
- 정상 contract의 내부 root: 기존 finally가 child 종료를 기다린 뒤 Trash로 이동한다.
- outer root: 모든 소유 프로세스 종료와 `lsof +D` 결과를 확인한 뒤 정확한 경로만 Trash로 이동한다.
- 이전 `/tmp/zgw-managed-b1-Qutl9R`: 부모 command16에서 이미 정리했다. 다시 처리하지 않는다.
- 기존 red/green 및 다른 실행자의 증거는 수정하거나 제거하지 않는다.

## 정적 검사 제한

직접 apply_patch는 정상 동작했다. 자동 LSP는 `biome` 실행 파일이 없어 동작하지 않았다.
의존성 설치나 설정 변경 없이 요청된 실제 `bun run typecheck`로 타입 검증한다.
TypeScript LSP도 설치된 TypeScript 7.0.2에 `tsserver.js`가 없어 초기화하지 못했다.
2026-11-06 04:16:22Z~04:16:23Z의 `bun run typecheck`는 종료 0이다.
수정 후 contract SHA256은 `2fd9702837786447e9e1558bdbc64ea42ee3887c0740780c46d1f1d1f5ed6679`이다.
