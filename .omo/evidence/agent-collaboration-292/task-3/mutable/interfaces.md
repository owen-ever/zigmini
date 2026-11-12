# 소비자 공개 계약과 접점표

CONFIRMED. 구현 기준은 `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`이며 새 커밋은 없다.
변경 파일의 불변 입력은 `inputs.json`이다. 아래 `P`, `B`, `C`, `I`는 각 행에 적용한다.

- P: 부모 계획 SHA256 `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a`.
- B: 채택 경계 SHA256 `9364bd28e5474ff16a13313695bbbf2f7e01d92421399fd55666eb99abb0ac18`.
- C: T4 core-required SHA256 `33df13e4f5f0e90b9696a830df78d269bc37e1716b23ceded29a0187d24cc3c2`.
- I: 실제 core SHA256 `f3277202b04d1a088f1c2beedc1a6ef912688f97a17437c9809b082e84235f5a`,
  Git blob `22f49cc89e69237d70971621985e04dc5ca9ee36`.

## 정확한 포트

`src/agent/file-core.ts:85-93,175-207`:

```ts
export interface ContentVersion {
  readonly dev: bigint;
  readonly ino: bigint;
  readonly size: bigint;
  readonly mtimeNs: bigint;
  readonly ctimeNs: bigint;
  readonly ancestry: string;
}

readWithIdentity(parts: readonly string[]): {
  readonly bytes: Buffer;
  readonly identity: ContentVersion;
};

write(input: {
  readonly segments: readonly string[];
  readonly bytes: Uint8Array;
  readonly expectedIdentity?: ContentVersion;
  readonly beforeMutation: () => void;
}): void;
```

`ancestry`는 root부터 부모 directory까지 이름/dev/ino를 담은 불투명 증거다.
소비자는 이를 재구성하거나 버리지 않고 `readWithIdentity`에서 받은 전체 identity를
`expectedIdentity`에 전달한다. identity 객체는 freeze된다. host 절대 경로는 포함하지 않는다.
기존 `read(parts): Buffer`, `publish(input)`, `trash(name)`, `Symbol.dispose`는 유지한다.

constructor의 root는 기존의 caller-trusted 존재하는 directory다.
모델의 임의 host 경로를 root로 받지 않는다. 필요한 하위 directory는 `write`가 같은
no-follow descriptor walk로 만든다. T4에서 path 기반 mkdir를 추가할 필요가 없다.

## Mutation admission

`beforeMutation`은 이 동기 `write` 호출의 **실제 첫 변경 직전 한 번** 실행된다.
첫 변경은 missing ancestor의 mkdir, missing leaf의 exclusive create, 또는 기존 fd의
truncate다. 이는 B 4절과 C의 first-filesystem-mutation 계약이다.
인수/상한/열린 기존 대상 검사는 먼저 끝내며, 콜백 뒤 root/ancestor/leaf를 다시 확인한다.
콜백이 거절하면 그 호출은 mkdir/create/truncate/write에 도달하지 않고 같은 오류를 전파한다.
콜백 안에서 직접 수행한 외부 변경을 core가 되돌린다고 주장하지 않는다.

callback에는 capability/cancel/freeze/knowledge lock의 현재 로컬 검사만 연결한다.
HTTP/모델/await/추가 SDK queue는 없다. JS 취소 event는 이 동기 호출 중간에 끼어들지 못한다.
호출 직전 queued operation의 취소는 callback에서 거절된다.
syscall 후 취소 또는 I/O 실패가 이미 쓴 bytes를 rollback한다는 보장은 없다.
중간 I/O 실패는 일부 bytes나 이미 생성된 directory를 남길 수 있으며 성공으로 반환하지 않는다.

## 오류

| 상황 | core 결과 |
| --- | --- |
| read 이후 leaf dev/ino/size/mtimeNs/ctimeNs 또는 ancestry 불일치 | `AgentContentError("file_changed", 409)` |
| expectedIdentity가 있는 edit에서 path가 사라짐/교체/링크/비정규·초과 파일로 바뀜 | `file_changed`, 409 |
| 입력 bytes가 10 MiB 초과 | `too_large`, 413, filesystem 변경 전 |
| expectedIdentity 없는 기존 초과 파일 | `too_large`, 413 |
| expectedIdentity 없는 hardlink/FIFO 등 열린 비정규 파일 | `not_single_regular_file`, 기본400 |
| no-follow 열기 실패, symlink, missing read | 기존 `unsafe_path`, 기본400, errno 유지 |
| root no-follow 열기 실패 | 기존 `unsafe_root`, 기본400, errno 유지 |
| 빈 경로/빈 component/`.`/`..`/separator/NUL | `invalid_path`, 기본400 |
| mkdir syscall 실패 | `directory_create_failed`, 503, errno 유지 |
| callback 거절 | 같은 오류 객체 전파 |
| 실제 fs 쓰기/sync 오류 | 원 오류 전파, 성공으로 숨기지 않음 |

snapshot의 HTTP/SDK 오류 이름 변환은 소비자가 이미 소유한 경계다.
이 파일에서 기존 read/publication 오류의 public mapping을 변경하지 않는다.

## 보장 범위

같은 이름의 기존 inode는 검증 후 같은 fd에 쓴다. 없는 leaf는 O_EXCL로 생성한다.
O_TRUNC를 open flags에 넣지 않는다. bytes와 newline은 변환하지 않는다.
일반 비공개 outputs의 수정 포트이지 immutable artifact를 다시 쓰는 포트가 아니다.
Darwin/Linux/glibc 매핑과 배타 immutable publication은 그대로다.

마지막 descriptor 검사와 실제 syscall 사이에 비협조 외부 프로세스가 연결을 바꿀 수 있다.
해당 syscall은 이미 연 inode에 적용될 수 있고 후속 검사가 실패해도 rollback하지 않는다.
이 API는 OS sandbox나 악성 외부 writer에 대한 원자적 compare-and-swap이 아니다.
SDK writer의 직렬화는 기존 T4 SDK queue가 소유한다.

## 접점표

| 기준 | 제공자→소비자 | 경로/API/데이터 | 호환·충돌과 수정 소유자 | 검증·남은 의존성 |
| --- | --- | --- | --- | --- |
| P/B/C/I, base06a07df | mutable core→T4 native operations | file-core readWithIdentity/write, bytes+ContentVersion | additive, 본 작업자; ancestry를 보존하여 read/write 연결 | macOS31/Ubuntu31, stale·callback·fd·mutation9. 실제 SDK 연결은 T4 소유 |
| P/B/C/I, base06a07df | mutable core→T4 snapshot reader | 기존 read 반환 Buffer 및 no-follow identity 검사 | signature 유지, 본 작업자; snapshot 파일 수정 없음 | 기존 artifact/API/files76. writer/snapshot gate 전체 수락은 T4·부모 소유 |
| P/B/C/I, base06a07df | core publish→AgentArtifacts/AgentApi | immutable exact/suffix publication | 구현 유지. 새 write limit 때문에 기존 mutation anchor만 본 작업자가 수정 | 기존 회귀76 및 publication 변이9. Store/auth/API 제품 파일 수정 없음 |

해결한 충돌은 누락 mutable API와 publication 변이의 첫 문자열 anchor 이동뿐이다.
부모/T4의 snapshot 독립 증거를 이 작업의 구현 완료나 전체 T3/T4 수락으로 대체하지 않는다.
