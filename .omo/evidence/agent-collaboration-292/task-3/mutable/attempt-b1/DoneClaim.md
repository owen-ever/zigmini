# COMMAND21 B1 수리 DoneClaim

상태: **B1 수리와 지정 검증 완료, 기존 독립 검토자의 재검토용 고정본.**
전체 T3/T4 acceptance는 **OPEN**이다. 2026-11-08.
기존 `../DoneClaim.md`와 `../inputs.json`은 거절된 당시 snapshot 그대로 보존했다.
이 문서가 B1 수리 시도의 새 DoneClaim이며, 독립 승인까지 받았다는 주장이 아니다.

## 결과와 근거

CONFIRMED: `src/agent/file-core.ts:114-118,160-161`의 획득 직후 fstat 실패에서
fd 소유권을 잃던 두 경계를 고쳤다. 생성자 실패는 생성자가 root를 닫고,
chain 등록 전 실패는 현재 획득자가 해당 ancestor를 닫는다.
이미 chain에 들어간 조상은 기존 finally가 닫는다. 원 오류는 그대로 다시 던진다.
제품 변경은 이 두 try/catch뿐이다.

기준 HEAD는 `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`,
소유 작업트리는 `~/Developer/zigmini-gateway-wt/collaboration292-mutable-core-5b22e7fc`,
브랜치는 `feat/collaboration292-mutable-core-5b22e7fc`다.
실제 첫 eval의 `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`를 확인한 뒤
작업했다. 모델/API 호출·계정·pin·설정 변경·재위임·커밋·merge·push는 없었다.

| 검사 | 이번 시도 결과 | 정확한 근거 |
| --- | --- | --- |
| 원본 RED | root/첫 조상/둘째 조상 각 fd1 누수, 3 fail | execution.md RED, 12:42:39 |
| 수정 후 macOS | 최종 직접35 pass, 누수0 | execution.md direct-final, 12:44:30 |
| 영향 기존 회귀 | 기존76 pass, 직접35와 합계111 pass | execution.md unit, 12:43:35~36 |
| 최종 타입 | `bun run typecheck`, exit0 | execution.md type-final, 12:44:31 |
| 기존 Ubuntu 하네스 | B1 신규4 pass, 동일 fd 정산 | execution.md linux, 12:45:53~54 |
| 최종 실제 소스 변이 | seed318590292, assertion kill11, survivors0 | mutation.json, 12:45:54~56 |
| 소유 자원 정리 | root8개와 임시 의존성 링크 Trash exit0 | execution.md cleanup, 12:47:03 |

fd 획득/닫힘 계수는 root1/1, 첫 조상2/2, 둘째 조상3/3, admission 거절11/11이다.
오류 전에 fstat 경계의 fd를 기록하므로 close 관측 집합만 검사한 기존 시험과 다르다.
각 실패의 원 오류 객체와 bytes/metadata/경로 불변을 함께 검사한다.
root와 조상 실패에서는 admission0, 거절 callback에서는 admission1/변경0이다.
모든 기록 fd는 dispose 뒤 실제 EBADF다. RED와 변이의 probe 누수도 finally로 닫았다.
계수 범위는 execution.md에 명시했다. openRoot의 이미 닫힌 prefix fd 수를 세었다고
주장하지 않으며, 주입 실패 시 보유 중인 root/ancestor 전부를 계수한다.

새 B1 4개 직접 사례 중 2개(50%)가 실제 close 삭제 변이를 잡았다.
전체 mutable 감시 비율은 11/36=30.56%다. compiler/crash/timeout kill은 0이다.
새 무작위 seed, 각 소스 before/after, killedBy, control 시간, survivors는 mutation.json에 있다.
새 runner/패키지/별도 queue는 만들지 않았다.

## 정확한 소비자 API와 오류 의미

공개 API는 B1 이전과 같다. T4는 identity 전체를 보존한다.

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

`ancestry`는 root/ancestor identity의 불투명 증거다.
stale edit는 `file_changed`409, expectedIdentity 없는 unsafe path는
`unsafe_path`400/errno, linked/special은 `not_single_regular_file`400,
상한은 `too_large`413이다. fstat/native I/O 오류와 callback 오류는 원 객체로 전파한다.
`beforeMutation`은 동기 첫 mutation 이전 admission이며, 거절하면 bytes/dirs 변경0이다.
동일 이름 create/overwrite, 기존 read/publish/trash, no-follow·크기 제한·byte 보존과
Darwin/Linux/glibc mapping을 바꾸지 않았다.

## 모든 변경 입력과 접점표

SHA256 전체 값은 inputs.json에 고정했다.
이번 수리에서 바뀐 제품/시험 입력은 다음 3개뿐이다.

| 입력 | 수정 전 SHA256 | 수정 후 SHA256 |
| --- | --- | --- |
| src/agent/file-core.ts | f3277202b04d1a088f1c2beedc1a6ef912688f97a17437c9809b082e84235f5a | 080c706386bf13e6ad375bb4c0e8416082a4270300dcecd253512227a789c8ad |
| test/unit/agent-collaboration-mutable-core.guards.ts | c0c328ad52929fde514559fdc7972d02d082b520b4ecc30081f905569505f97d | 8bb3bfb90d68713573d5ebf0585fdba04bcc7c3fd23abd015a1c3ac4f8937ec6 |
| test/mutation/agent-collaboration-mutable-core.test.ts | 9a181344fb9969befe75eec46e8b28502210c6e14a6b32f377c1d3e82587d6c6 | c5f981da0a0d0b3e6cb7204a698a3a8af39ec96f1e4382ea798335af7ff64c56 |

추가 증거 파일은 이 attempt-b1의 plan.md, inputs.json, execution.md, mutation.json과
DoneClaim.md다. 기존 unit entry, publication mutation 앵커, 기존 core/API 시험,
manifest/lockfile, 부모·소비자 계약은 변경하지 않았다.
inputs.json의 보존 해시와 실제 현재 해시를 대조했다.

| 참조 계획/구현 | 제공자 -> 소비자 | 경로/API/데이터 | 호환·충돌·소유자 | 검증 |
| --- | --- | --- | --- | --- |
| P 49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a / base06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7 / core080c706386bf13e6ad375bb4c0e8416082a4270300dcecd253512227a789c8ad | T3 mutable -> T4 SDK operations | AgentContentFiles / ContentVersion / readWithIdentity / write | 공개 계약 호환. B1 소유권 누수만 이 수리 작성자가 해결. T4 쓰기 없음 | RED3, 최종mac35, UbuntuB1 4, 소유권 mutation2 |
| boundary9364bd28e5474ff16a13313695bbbf2f7e01d92421399fd55666eb99abb0ac18 / consumer33df13e4f5f0e90b9696a830df78d269bc37e1716b23ceded29a0187d24cc3c2 / 같은 base·core | T3 core -> 기존 artifacts/API | read/publish/trash / immutable bytes | 서명·동작·플랫폼 매핑 호환. 소비자 수정 없음 | 이번 기존76 회귀 pass, 역사적 unchanged ABI mapping 재사용 |

이 표가 이번 수리 접점표다. 상위 `../interfaces.md`의 원 계약 설명도 보존한다.
공통 파일/계약의 새 차이는 없다. SDK queue/실제 writer-snapshot/freeze-drain 연결은
기존 T4 작성자 소유이며, 이번 수리가 그 전체 수락을 대신하지 않는다.

## 구조 검토와 한계

단일 책임은 코어의 descriptor 수명 관리다. 새 untrusted 입력이나 variant가 없다.
any/assertion/non-null/type suppression이 없고, 새 catch는 원 오류를 다시 던진다.
검증되지 않은 fd를 chain에 넣기 위한 가짜 stat 대신 획득자의 예외 close를 택했다.
별도 파일 계층이나 범위 밖 refactor는 하지 않았다.
시험의 observedStat overload는 원 fs API 반환형을 보존하기 위한 어댑터다.
새 매개변수 포장·불필요한 방어 계층·setter 재조회·부정 이름·제품 로그는 없다.
회귀 증명은 원본 실패와 실제 close 삭제 변이 모두에서 확인했다.

순수 LOC는 core294, guards270, 새 mutation55다.
core의 기존 SIZE_OK와 guards의 한정 SIZE_OK는 허용된 단일 코어/인접 guard 파일에서
이 수리를 끝내기 위한 명시 예외다. 무관한 fixture 분리는 하지 않았다.

첫 타입 실패와 보정은 숨기지 않고 execution.md에 남겼다.
LSP는 기존 TypeScript7의 tsserver.js 부재로 실행 불가였고 JSON LSP도 biome 미설치다.
새 도구 설치 없이 실제 tsc와 JSON 파싱으로 확인한다.
기존 mapping/광역 historical suite는 재실행하지 않았다.
독립 검토는 이 고정본을 기존 검토자에게 넘긴 뒤의 별도 판정이다.

mutable root는 caller-trusted private 출력 root다. 마지막 검사와 syscall 사이의
비협조 외부 프로세스 race를 OS sandbox나 원자적 filesystem CAS로 막는다고 주장하지 않는다.
진행 중 I/O 실패는 이미 한 변경을 rollback하지 않는다. syscall 뒤 취소도 같다.
소유 실행은 전부 끝났고, 소유 임시 root8개와 링크를 Trash했다.
비소유 com.apple PID88481의 추출 바이너리 handle은 종료 대상이 아니며 관측을 보존했다.
