모델: PI_PROVIDER=anthropic-subscription, PI_MODEL=claude-opus-5-6

# 버그 784 재현 (엔진 5.1.188-zgw.1, 작업트리의 패치는 고치기 전)

## 명령

작업트리 안에서 실행했습니다. 전문은 `logs-784/04-repro.cmd.txt`에 있습니다.

```sh
bun run heavy test --clean-env -- sh -c '<새 TMPDIR와 격리 홈>; for i in 1 2 3; do bun test ./test/contract/init-deep-work.contract.test.ts -t "answered during the turn of the explicit run"; done; bun test ./test/contract/init-deep-work.contract.test.ts -t "after the explicit run is refused|never ran it"'
```

## 결과: 턴 도중에 답하면 3번 모두 막지 못함

시험은 스킬을 읽은 첫 실행이 끝나고, 모델의 답이 멈춰 있는 동안 Run now로 답합니다. 카드 전달과 `omo-init-deep-advisor:proposed` 기록을 확인한 뒤 모델을 풀어 줍니다. 둘째 읽기 전에 `agent_settled`가 없었으므로 같은 턴에 합류한 것이 맞습니다.

```
Expected to contain: "ZGW_INIT_DEEP_WORK_DONE blocked accepted"
Received: ... "ZGW_INIT_DEEP_WORK_DONE ran accepted"
(fail) real gateway: Run now answered during the turn of the explicit run joins that turn and is refused [7792.43ms]   RUN during 1 exit=1
(fail) ... [7481.86ms]   RUN during 2 exit=1
(fail) ... [8421.82ms]   RUN during 3 exit=1
```

막으면 안 되는 두 사례와, 턴이 끝난 뒤 답하는 기존 사례는 같은 엔진에서 통과했습니다.

```
(pass) a work's Init-deep card is delivered, a child shows none, and Run now after the explicit run is refused [8135.05ms]
(pass) Run now runs init-deep in a work that never ran it, answered during its turn [6399.52ms]
(pass) Run now runs init-deep in a work that never ran it, answered after its turn [5682.39ms]
```

## 걸린 시간

도중 사례는 한 번에 7.5~8.5초, 전체는 44초입니다.

## 참고

앞선 두 실행(02, 03)도 실패했지만 재현으로 세지 않았습니다. 시험이 엔진이 보내지 않는 신호를 기다렸기 때문입니다. 시험을 고친 뒤 다시 돌린 결과가 위의 3회입니다.
