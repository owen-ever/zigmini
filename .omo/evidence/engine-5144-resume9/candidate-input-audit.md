# OMO 5.1.44 후보 입력 감사

## 범위와 결론

읽기 전용으로 `~/Developer/zigmini-engine-5144-readiness`의 후보와
`~/Developer/zigmini-engine-5144-lab/latest-dev-command9`의 최신 dev를 비교했습니다.
최신 dev 기준 SHA는 `d2342c19053e191ff817da22e30bb4e34bbe28c7`입니다.
후보 입력 파일은 수정하지 않았습니다.

후보는 `5.1.44-zgw` revision 1이며, manifest 해시는 계획의 고정값과 같습니다.
세 패치는 11개 동작과 62개 파일 바인딩을 보존합니다.
후보 식별값과 기존 설치·패키지 API 및 기록된 명령을 아래에 적었습니다.
지원 문의는 계속 보류 상태입니다.

## 고정 입력 해시

SHA-256은 소유 후보 트리에서 바이트를 읽어 계산했습니다.

| 파일 | SHA-256 |
| --- | --- |
| `host/omo-check/patches/omo-5.1.44-gateway-port.manifest.json` | `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8` |
| `host/omo-check/patches/omo-5.1.44-rpc-port.patch` | `88f6c92ab1120d5aef3e4bf5b873faa05f6249f1f7ef446f2f3d2f8e315d200b` |
| `host/omo-check/patches/omo-5.1.44-compaction-port.patch` | `60e70101b7b7688ed53aa39c4269ae4efa5e00cc89d942a951452dc2018669c2` |
| `host/omo-check/patches/omo-5.1.44-provider-port.patch` | `9fea7e07cfacfba84353d09627f25258b5d040123d473d90a9f7bc64ec1aaf6d` |

`host/omo-check/patches/README.md:5-10` records engine `5.1.44`,
Senpi `2026.10.21-3`, schema 7, revision 1, 11 behaviors and 62 target files.
`src/engine/compat.json:2-5` pins those versions and records verification date
`2026-10-23`. The manifest at
`host/omo-check/patches/omo-5.1.44-gateway-port.manifest.json:3-17`
binds revision 1, candidate `5.1.44-zgw`, pristine `5.1.44`, the `node_modules`
patch root and the three patch names.

## Latest dev comparison

Compared candidate files with latest dev at the SHA above. Current input changes:

| Input | Candidate | Latest dev | Effect |
| --- | --- | --- | --- |
| `src/engine/compat.json:2-5` | OMO `5.1.44`, Senpi `2026.10.21-3`, schema 7, date `2026-10-23` | OMO `5.1.35`, Senpi `2026.10.16`, schema 7, date `2026-10-19` | Pin and Senpi metadata must change when integrating the candidate; retain schema 7. |
| `host/omo-check/patches/README.md:3-20` | Starts with preserved 5.1.44 candidate details and its fixed hashes | Starts with completed 5.1.35 revision 8 | Carry the candidate section into the latest document without replacing prior-version guidance. |
| `README.md:98-122` | Setup instructions name pinned stock `5.1.44` | Setup instructions name pinned stock `5.1.35` | Update these user-facing install instructions with the candidate pin. |

The candidate's 5.1.44 manifest and patch files are absent from latest dev.
The candidate README calls the label allocated to exact bytes and says not to
rebuild different bytes under it (`host/omo-check/patches/README.md:13-20`).
Keep all four hashed files byte-identical. No candidate input hash change is
identified by this comparison. The remaining source pin/document changes are
the three rows above; this report does not apply them.

## Reusable installer and package verification

These are existing APIs and entrypoints, not commands executed for this audit:

| Purpose | Existing API or command | Evidence |
| --- | --- | --- |
| Install exact stock package and verify reported version | `installStock(version, omoDir)` | `src/engine/install.ts:148-168`; previous `verification.md:25`; `local-runtime-results.md:8-13` |
| Build candidate from pristine copy; verify original and patched hashes | `buildPatched(version, omoDir, patchDir)`, `verifyHashes(root, manifest, side)` | `src/engine/install.ts:89-129`; previous `verification.md:25` |
| Check candidate executable remains inside candidate root | `candidateExecutable(candidate)` | `src/engine/install.ts:46-50`; called after build at lines 107 and 125 |
| Exercise RPC handshake, session and extension probe | `smokeEngine(home, candidate)` | `src/engine/install.ts:197-215`; previous `verification.md:26` |
| Adapter selects explicit candidate binary | `ZGW_OMO_BIN=<candidate executable>` | `src/engine/omo-ai.ts:37-52`; `host/omo-check/check.ts:286-288` |
| Test built candidate compaction modules | `ZGW_COMPACTION_SOURCE_ROOT=<candidate source root>` and `ZGW_COMPACTION_IDLE_BASELINE=1` for already-patched candidate | `host/omo-check/patches/README.md:22-25`; previous verification records the actual-dist command at `verification.md:27` |
| Test package contents without publishing | `packDryRun` and `findPackViolations` | Previous `verification.md:31`; current `test/unit/private-strings.test.ts:52-56` uses `packDryRun` |

Previously recorded install reproduction used a copied pristine 5.1.44 tree:
62 original hashes and 62 patched hashes matched; RPC smoke passed; exit 0
(`installer-candidate.log:2-5`). The exact command was wrapped by
`bun host/heavy-slot.ts run omo-check -- env -i ...`; its private environment
values are intentionally omitted here. The prior package dry-run command was
`bun host/heavy-slot.ts run test -- env -i ...` with `npm pack --dry-run`;
it included 213 files, including the manifest, three patches and compat, and
exited 0 (`candidate-package.log:2-4`). The package was not published.

Other recorded commands:

- `bun test test/contract` with explicit owned candidate executable:
  132 passed, exit 0 (`candidate-contract-suite.log:2-4, 298-300`).
- `bun run test:all` (expanded in the captured output to
  `tsc --noEmit && bun test test/unit && bun test test/contract`):
  typecheck passed, but the complete command exited 1 on the remote-history
  security test (`verification.md:28-36`; `local-runtime-results.md:50-61`).
  This failure remains a failure and is not replaced by the separate contract pass.
- `bun test test/unit/engine-compaction-preservation.test.ts` with candidate
  source root and idle baseline setting: 87 passed, exit 0, as recorded in
  `verification.md:27` and `local-runtime-results.md:43-48`.

The requested `verification.md` and `local-runtime-results.md` do not exist in
the `engine-5144-resume9` directory. The latest counterparts are
`~/Developer/zigmini-engine-5144-readiness/.omo/evidence/engine-5144-readiness/verification.md`
and `local-runtime-results.md`; the findings above use those existing records.
No installer, package command, test, provider, network write or production
action was run in this audit.

## Audit commands

Read-only inputs used:

- `sha256sum` equivalent: Python `hashlib.sha256(path.read_bytes())` over the
  manifest and three named patch files.
- `git -C <candidate> status --short --branch`,
  `git -C <candidate> rev-parse HEAD`, and
  `git -C <latest-dev> rev-parse HEAD` to identify the two comparison trees.
- `git diff --no-index -- src/engine/compat.json <latest-dev>/src/engine/compat.json`
  to expose the pin difference.
- Read-only line extraction of candidate and latest-dev README, patch README,
  compat, installer, adapter, version, package guards and existing evidence.

No candidate bytes were changed. Only this report was written.
