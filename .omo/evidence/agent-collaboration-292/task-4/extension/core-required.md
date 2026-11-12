# COMMAND21: 실제 코어 소비에 필요한 최소 추가 포트

부모 후속 확인: 현재 세션에서 부모가 누락을 CONFIRMED로 접수했다.
별도 T3 제공자와 독립 검증자를 별도 작업트리에 배정한다.
부모가 새 코어를 제공하기 전 이 작성자는 no-edit/no-test 인계 후 같은 세션의
재개 지시를 기다린다. 아래 인터페이스는 이 트리에서 아직 제공되지 않는다.

CONFIRMED, 2026-11-08. 기준 `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`.
`src/agent/file-core.ts:99-222`의 AgentContentFiles는 read, publish, trash,
Symbol.dispose를 제공한다. read는 bounded bytes만 반환하고 descriptor identity를
호출자에게 반환하지 않는다. publish는 exclusive rename과 충돌 suffix를 사용한다.
따라서 동일 이름의 native overwrite/edit 연산을 이 함수로 대체할 수 없다.

부모/T3 단일 작성자에게 필요한 최소 인터페이스 (제안, 아직 구현 아님):

```ts
type ContentVersion = {
  readonly dev: bigint;
  readonly ino: bigint;
  readonly size: bigint;
  readonly mtimeNs: bigint;
  readonly ctimeNs: bigint;
};
readWithIdentity(segments: readonly string[]):
  { readonly bytes: Buffer; readonly identity: ContentVersion };
write(input: {
  readonly segments: readonly string[];
  readonly bytes: Uint8Array;
  readonly expectedIdentity?: ContentVersion;
  readonly beforeMutation: () => void;
}): void;
```

- trusted root-relative component walk, no-follow, regular/nlink=1, bounded bytes를 유지한다.
- write는 기존 native semantics처럼 정확한 동일 이름을 생성/덮어쓴다.
  suffix publication이나 별도 output 파일로 우회하지 않는다.
- edit는 SDK가 읽은 identity를 저장하고 write 시 같은 파일/수정 버전인지 검사한다.
  조상 또는 leaf 교체/수정이면 file_changed이고 다른 파일을 덮어쓰지 않는다.
- beforeMutation은 실제 첫 filesystem mutation 직전에 binding/cancel/freeze와
  knowledge lock을 다시 검사한다. callback 자체는 I/O나 HTTP를 기다리지 않는다.
- 누락된 하위 directory는 같은 descriptor core에서 생성한다.
  T4는 자체 path-based mkdir/write 또는 복제한 FFI 구현을 만들지 않는다.
- existing read/publish contract와 immutable artifact publication은 보존한다.

T4는 공개 SDK factory의 operations에 이 포트만 연결하고 SDK queue 안에 별도 queue를
중첩하지 않는다. snapshot read는 같은 SDK 인스턴스의 공개 queue 안에서 실행한다.
read/publish 기반 snapshot 봉인·claim/complete는 독립 진행할 수 있다.
실제 writer/snapshot 경쟁과 postcancel-write0 수락은 포트 제공 뒤에만 실행 가능하다.

보고 라우팅: 현재 task host의 `task_send("main")`은 No task found,
thread_list(workspace/all)는 둘 다 빈 목록이었다. 부모 작업을 새로 열거나
다른 세션을 추측해 호출하지 않았다. 이 파일과 진행 보고에 요구사항을 보존한다.
