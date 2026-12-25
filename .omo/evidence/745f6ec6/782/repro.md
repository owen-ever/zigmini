모델: PI_PROVIDER=anthropic-subscription, PI_MODEL=claude-opus-5-6

# 버그 782 재현 (고치기 전, a17183783 + 새 검사만 추가)

## 명령

작업트리 안에서 실행했습니다. 새 검사는 `test/engine-source/source-clone.test.ts`입니다.

```sh
bun run heavy test --clean-env -- sh -c 'export TMPDIR=<새 임시 폴더>; bun test/fixtures/engine-source-checkout.ts && time bun test ./test/engine-source/source-clone.test.ts'
```

## 결과: 시험 5개 중 5개 실패, 종료 코드 1

omo-senpi가 찾는 senpi-task는 복제본이 아니라 캐시의 고치지 않은 체크아웃에 있습니다.

```
+   'packages/omo-senpi: @oh-my-opencode/senpi-task is <user cache>/zgw-engine-source/7f6a33912829-c51872786ef6/omo/packages/senpi-task/src/index.ts, upstream packages/senpi-task/src/index.ts',
(fail) engine source clone: every workspace package that a package of a senpi clone can import is the one of the clone [464.40ms]
(fail) engine source clone: every installed package of a senpi clone is a link to the one of the checkout [123.01ms]
(fail) engine source clone: every workspace package that a package of a omo clone can import is the one of the clone [2894.58ms]
(fail) engine source clone: every installed package of a omo clone is a link to the one of the checkout [235.59ms]
(fail) engine source clone: omo-senpi of a clone runs the senpi-task of the clone [343.63ms]
```

- 마지막 시험은 omo-senpi의 실제 파일(`components/task/engine-runners.ts`)을 불러옵니다. 이 파일이 내보내는 `resolveTaskAgents`가 복제본 senpi-task의 것과 다른 함수였습니다. 그래서 실제 실행에서도 버그가 확인됐습니다.
- senpi 복제본도 새고 있었습니다. 뿌리 `node_modules`를 통째로 링크해서, 복제하지 않은 예제 패키지가 원래 체크아웃에서 불렸습니다.

```
+   'packages/realm-registry: pi-extension-sandbox is <user cache>/zgw-engine-source/7f6a33912829-c51872786ef6/senpi/packages/coding-agent/examples/extensions/sandbox, upstream packages/coding-agent/examples/extensions/sandbox',
```

## 걸린 시간

시험 실행은 4.08초(real)입니다. 헤비슬롯 대기 시간은 뺐습니다.
