# 후보 5.1.44-zgw 입력 정렬 구현 보고

작업 경로: `~/Developer/zigmini-engine-5144-readiness` (브랜치 `fix/engine-5144-readiness`).
상태: 파일 정렬 완료. 실제 설치·패키지·테스트 확인은 아직 하지 않았습니다. 확인 전까지 `verifiedAt`은 "대기" 상태로 봅니다.

## 1. 후보 파일 4개 (preflight에서 바이트 그대로 복사)

원본은 `~/Developer/zigmini-omo-check-5377caaa/host/omo-check/patches/`이고 읽기만 했습니다. 복사 뒤 `cmp`와 SHA-256으로 대조했습니다.

| 파일 | SHA-256 | 기대값 일치 |
| --- | --- | --- |
| `omo-5.1.44-gateway-port.manifest.json` | `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8` | 예 |
| `omo-5.1.44-rpc-port.patch` | `88f6c92ab1120d5aef3e4bf5b873faa05f6249f1f7ef446f2f3d2f8e315d200b` | 예 |
| `omo-5.1.44-compaction-port.patch` | `60e70101b7b7688ed53aa39c4269ae4efa5e00cc89d942a951452dc2018669c2` | 예 |
| `omo-5.1.44-provider-port.patch` | `9fea7e07cfacfba84353d09627f25258b5d040123d473d90a9f7bc64ec1aaf6d` | 예 |

- 새 라벨을 만들지 않았습니다. 매니페스트의 후보 라벨은 기존 그대로 `<zigmini home>/omo/5.1.44-zgw`입니다.
- 5.1.35 패치 12개와 이전 매니페스트는 롤백용으로 그대로 두었습니다.

## 2. 설정과 핀 기대값

- `src/engine/compat.json`: `omo` 5.1.44, `senpi` 2026.10.21-3, `threadSchema` 7, `verifiedAt` 2026-10-23. 이 날짜는 로컬 검증 목표일입니다. 검증 통과 전까지 미확인으로 취급합니다.
- `test/unit/engine-adapter.guards.ts`: `pinnedVersion()` 기대값을 "5.1.35"에서 "5.1.44"로 바꿨습니다.
- `test/unit/version.guards.ts`: 한글 문구 전체를 고정하던 단언을 바꿨습니다. 후속 리드 검토에서 불필요한 JSON 읽기와 타입 단언을 제거했습니다. 이제 요구한 버전 값 `5.1.44 / senpi 2026.10.21-3`만 확인합니다. 새 테스트 케이스는 없습니다.

## 3. 패키지 포함 규칙 확인 (읽기만)

`package.json`의 `files`에 `host/`가 있고, 제외는 `host/**/*.test.*`, `host/omo-check/*.ts`, `host/omo-check/patches/README.md` 등입니다. 새 `.patch`와 `.json` 4개는 제외 규칙에 걸리지 않아 패키지에 포함됩니다. 실제 포함 여부는 리드가 `npm pack --dry-run`으로 확인해야 합니다.

## 4. 이 작업에서 한 확인

- `git status`/`git diff`: 내 변경은 위 7개 파일(후보 4 + compat + 가드 2)입니다.
- `compat.json` JSON 파싱, 두 가드 파일 구문 파싱(`bun build --no-bundle`)이 통과했습니다.
- LSP는 쓸 수 없었습니다. 작업 영역 TypeScript에 tsserver가 없고 biome이 설치되어 있지 않습니다. 타입 검사는 리드의 typecheck 노드에서 합니다.
- 무거운 검사와 실제 설치, 패키지 검사는 하지 않았습니다.

## 5. 편차와 주의

1. 이 환경에는 `apply_patch`가 없습니다. 가드 2개와 `compat.json`은 `edit`/`write`로 고쳤습니다. 후보 4개 파일은 총 약 228 KB(긴 줄과 한글 포함)라서 손으로 옮기면 바이트가 틀릴 위험이 커 `cp -n`으로 복사하고 해시로 증명했습니다. 지시된 방식과 다르므로 리드가 판단해 주십시오.
2. `git status`에 `docs/patch-notes-next.md`와 `test/unit/private-strings.test.ts` 변경이 보입니다. 제가 한 변경이 아니며 리드 소유 범위로 보고 손대지 않았습니다.

## 6. 리드가 실행할 명령

```
shasum -a 256 host/omo-check/patches/omo-5.1.44-*
bun test test/unit/engine-install.test.ts test/unit/engine-adapter.test.ts test/unit/version.test.ts test/unit/package-shape.test.ts test/unit/ci-workflow.test.ts
```

그 뒤 계획서의 설치기 재현(`installStock`/`buildPatched`/`smokeEngine`, 작업 소유 복사본)과 `npm pack --dry-run` 목록 확인을 이어서 합니다. 변경 소스 식별: 위 해시 4개와 `compat.json` 값입니다.
