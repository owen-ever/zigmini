# T3 mutable descriptor core DoneClaim

상태: **이 좁은 코어 제공 작업 완료. 전체 T3/T4 수락은 열려 있다.**
기준일: 2026-11-08. 새 커밋, merge, push 없음.

## 결과

CONFIRMED: `AgentContentFiles`에 `ContentVersion`, `readWithIdentity`, `write`를 추가했다.
실제 동일 이름 생성/덮어쓰기와 read-version edit를 제공한다.
새 generic filesystem layer, SDK queue, native edit 알고리즘 복제는 없다.
제품 변경은 `src/agent/file-core.ts` 하나이며 auth/Store/API/소비자/설정/공유 문서는 바꾸지 않았다.

작업트리: `~/Developer/zigmini-gateway-wt/collaboration292-mutable-core-5b22e7fc`.
브랜치: `feat/collaboration292-mutable-core-5b22e7fc`.
기준 HEAD: `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`.
core SHA256: `f3277202b04d1a088f1c2beedc1a6ef912688f97a17437c9809b082e84235f5a`.
core Git blob: `22f49cc89e69237d70971621985e04dc5ca9ee36`.

실제 eval은 `2026-11-08T12:12:57.243Z`에
`PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`를 반환했다.
task host 표기에서 추정하지 않았다. 원본 영수증은 `plan.md`와 `inputs.json`이다.

## 정확한 소비 포트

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

T4는 반환 identity 전체를 보존한다. `ancestry`는 root/ancestor dev/ino와 상대 이름의
불투명 증거이며 host 절대 경로를 포함하지 않는다. stale edit는 `file_changed`409이다.
expectedIdentity 없는 unsafe path는 기존 `unsafe_path`400/errno, linked·special은
`not_single_regular_file`400, 상한 초과는 `too_large`413이다.
callback 오류는 같은 객체로 전파한다. 상세 매핑과 실제 구현 위치는 `interfaces.md`다.

root는 caller-trusted 기존 private directory다. 누락된 **하위** directory는 같은 코어가 만든다.
모든 경로 component와 입력 상한은 첫 변경 전에 검사한다.
`beforeMutation`은 이 동기 호출의 실제 첫 filesystem mutation 직전 한 번 호출한다.
그 첫 변경은 mkdir, exclusive create 또는 기존 fd truncate다.
callback 직후에도 root/ancestor/leaf 연결을 확인한다.
callback 거절 시 코어의 directory 생성·파일 생성·truncate·bytes 변경은 없다.

기존 read/publish/trash 포트와 Darwin/Linux/glibc 매핑은 유지했다.
O_TRUNC로 먼저 열지 않는다. 새 파일의 모드는 기존 publish처럼 fd에서 0600으로 확정한다.
읽기/쓰기의 byte 순서, BOM, CRLF/LF, binary 내용을 변환하지 않는다.
file/ancestor/root fd는 성공과 오류 모두 finally로 닫는다.

## 실제 검증

| 검증 | 결과 | 근거 |
| --- | --- | --- |
| 원본 API RED | 0 pass / 3 fail, 실제 missing method | execution.md 12:16:56 |
| 최종 macOS 직접 파일 동작 | 31 pass / 0 fail | mon_4TF6EQP6NWN4RBY4, 12:24:56 |
| 기존 artifact/API/files | 76 pass / 0 fail; 직접30과 합계106 | mon_PW4QFRNM12N93X3S, 12:21:24 |
| 최종 Ubuntu 직접 파일 동작 | 31 pass / 0 fail | mon_CBPY48SFGNSNKX5M, 12:25:20 |
| 최종 `bun run typecheck` | exit0 | mon_SYXQ97DPJGDYHRYM, 12:24:56 |
| 새 mutable 소스 변이 | seed386352014, killed9, survivors0 | mutation.json, mon_VVKSN5VQRN177EGD |
| 영향받은 기존 publication 변이 | seed1113394986, killed9, survivors0 | execution.md, 같은 최종 변이 monitor |
| 소유 자원 정리 | Trash exit0, 완료된 실행만 존재 | cleanup.md, 12:29:50 |

새 감시 사례는 9/32=28.125%다(직접31+새 변이시험1).
실제 소스의 비교·문장·open flag를 변경했고 control은 모두 통과했다.
새 변이의 killedBy는 모두 직접 assertion이다. compiler/load/crash/timeout kill을 세지 않았다.
seed/before/after/killedBy/control/survivors는 `mutation.json`에 고정했다.
처음 통과한 seed623040689도 보존했고 최종 입력의 새 seed 실행과 혼동하지 않았다.

직접 사례는 unchanged overwrite, nested create, same-name edit, stale size/time/inode/ancestor,
root/leaf/ancestor 교체 handoff, leaf/ancestor symlink, hardlink/FIFO/directory,
callback 거절의 bytes/dirs 불변, exact10MiB/초과 입력/초과 기존 파일,
queued cancellation handoff와 성공·거절·I/O오류 fd release를 포함한다.
고정 sleep, 시간 경과 polling, timestamp 운에 기대는 대기는 없다.

Ubuntu는 기존 로컬 Ubuntu24.04 arm64/glibc2.39/Bun1.4.3 하네스다.
불변 플랫폼 매핑의 역사적 전체 suite나 x86_64 CI는 재실행하지 않았다.
LSP는 TypeScript7의 tsserver.js 부재로 사용할 수 없었다.
새 의존성을 설치하지 않고 기존 의존성을 연결하여 실제 tsc를 통과시킨 뒤 링크도 Trash했다.

## 모든 변경 입력

다음 5개 제품·시험 입력의 정확한 SHA256/Git blob은 `inputs.json`에 있다.

1. `src/agent/file-core.ts`: 공개 버전과 descriptor-bound mutable 포트.
2. `test/unit/agent-collaboration-mutable-core.test.ts`: 직접 guard 등록.
3. `test/unit/agent-collaboration-mutable-core.guards.ts`: 실제 파일 31개 사례.
4. `test/mutation/agent-collaboration-mutable-core.test.ts`: 기존 runner를 쓰는 실제 소스 변이.
5. `test/mutation/agent-collaboration-artifacts.test.ts`: 새 write limit 때문에 stale해진
   기존 publication limit 앵커만 `publish+1`로 고친 2줄. 동작/검출 강도 완화 없음.

자체 증거는 이 `task-3/mutable/` 아래 plan, inputs, interfaces, execution, resources,
mutation, cleanup와 이 DoneClaim이다. 부모·소비자 파일은 읽기 전용으로 다뤘다.
CHANGELOG/패치 노트는 명시된 소유권 제한에 따라 변경하지 않았다.

## 검토와 한계

구조 검토: 코어 책임은 descriptor 파일 접근 하나다. 새 tagged union과 type assertion/
any/non-null escape가 없다. typed callback 입력은 요청된 4필드 계약이며 추가 매개변수
포장은 없다. admit/verify는 여러 실제 경계에서 재사용한다. 외부 filesystem의 변경을
검사하는 guard이며 타입이 보장하는 값을 중복 검사하지 않는다. 로그 변경도 없다.

크기: core292, unit entry5, guards211, 새 mutation53, 기존 mutation59 순수 LOC다.
core의 250 초과는 단일 제품 파일만 허용된 범위와 공통 descriptor 수명 때문에
`SIZE_OK`에 명시했다. 별도 filesystem 계층이나 범위 밖 파일 분리로 해결하지 않았다.
guards211은 경고 구간이며 다음 코드 증가 시 책임 분리를 고려할 대상이다.

등록 SDK writer의 직렬화는 T4의 기존 queue가 소유한다.
마지막 검사와 syscall 사이의 비협조 외부 프로세스 경쟁을 막는 OS sandbox/CAS는 아니다.
외부 변경을 후속 검사에서 발견할 수 있지만 이미 수행한 syscall은 rollback하지 않는다.
쓰기 중 I/O 실패는 부분 bytes/생성된 directory를 남길 수 있으며 성공으로 반환하지 않는다.
callback은 동기 로컬 fence이며 네트워크/async gate로 쓰지 않는다.
syscall 이후 도착한 취소를 이미 쓴 bytes의 취소로 주장하지 않는다.

## 남은 수락과 접점

참조한 상대 버전은 `inputs.json`의 P/B/C 해시와 위 base다.
접점표는 `interfaces.md`이며 해결한 충돌은 누락 mutable API와 기존 변이 앵커 이동이다.
T4의 실제 SDK read/edit/write 소비, writer/snapshot 경합, freeze/drain과 전체 postcancel-write0,
부모의 snapshot/Store/Hub/API 통합 및 독립 수락은 이 DoneClaim에 포함하지 않는다.
부모가 병행 정리 중인 snapshot 증거를 이 작업의 직접 검증으로 대체하지 않았다.

소유 root11개와 임시 node_modules 링크는 폴더/링크 단위로 Trash했다.
비소유 com.apple PID88481의 추출 Bun handle 관측은 남겼으며 그 프로세스는 종료하지 않았다.
원시 출력과 실패 증거는 보존했다. 운영 DB/서비스, 유료 API/모델, 계정/설정/기본 경로를
변경하지 않았다. 전체 T3/T4 acceptance는 계속 OPEN이다.
