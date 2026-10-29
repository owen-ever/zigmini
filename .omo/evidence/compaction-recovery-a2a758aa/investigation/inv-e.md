# OMO 5.1.48 패치 리비전과 격리 시험 실행 안내

조사 기준: 2026-10-29, `fix/compaction-recovery-a2a758aa`, 기준 커밋 `73d32b9f`.
상대 경로의 루트는 `~/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa`입니다.
`CONFIRMED`는 파일 또는 Git 이력을 직접 읽었다는 뜻입니다.
`GUESS`는 제안한 확장이나 실행하지 않은 명령의 예상 결과입니다.
아래 빌드·테스트 명령은 이번 조사에서 실행하지 않았습니다.
명령이 입력으로 사용하는 저장소 파일의 존재는 확인했습니다. 임시 출력 경로는 명령이 만듭니다.

## 1) 패치 파이프라인, 리비전 1→2, 리비전 3 변경 대상

### 현재 파이프라인

- **CONFIRMED**: README의 5.1.48 절은 OMO `5.1.48`, Senpi `2026.10.25-2`, thread schema `10`, 불변 후보 `5.1.48-zgw.2`를 지정합니다. 앞선 `5.1.48-zgw`는 보존합니다. 현재 매니페스트 SHA-256은 `4b52529f0598e9445d50678a09c5f36bbaa7071cfdb1b3d162f3317e070d6797`입니다. 근거: `host/omo-check/patches/README.md:3-15`.
- **CONFIRMED**: 매니페스트의 `schema: 1`은 파일 형식입니다. `revision: 2`는 빌드 리비전입니다. `upstream`은 OMO/Senpi 버전입니다. `candidate`와 `pristine`은 설명용 위치입니다. 실제 빌드 위치는 호출자가 전달한 `omoDir`와 `engineBuildId()`가 결정합니다. `entrypoint`는 Senpi CLI, `patchRoot`는 `node_modules`, `patches`는 순서 있는 네 패치입니다. `files`는 순정 전체 파일의 `originalSha256`와 최종 패치 전체 파일의 `patchedSha256`를 연결합니다. 근거: `host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json:1-27`; `src/engine/install.ts:56-82,101-106`.
- **CONFIRMED**: 리비전 생략 또는 1은 `<version>-zgw`입니다. 2 이상은 `<version>-zgw.<revision>`입니다. 따라서 리비전 3은 `5.1.48-zgw.3`입니다. 근거: `src/engine/build-id.ts:1-10`.
- **CONFIRMED**: `installStock(version, omoDir)`는 임시 디렉터리에 `omo-ai@<version>`을 정확한 버전과 `--ignore-scripts`로 설치합니다. 설치가 끝나면 순정 디렉터리로 rename하고 CLI 버전을 확인합니다. `buildPatched()`는 순정 해시를 확인하고 복사본에 패치를 순서대로 적용합니다. 최종 해시, 실행 파일의 디렉터리 포함 여부, 라이선스 고지를 확인한 뒤 후보 이름으로 rename합니다. 등록하지 않은 파일의 패치는 거절합니다. 근거: `src/engine/install.ts:92-171`.
- **CONFIRMED**: 후보 디렉터리가 이미 있으면 패치를 덮어쓰지 않고 최종 해시를 확인합니다. 다만 심볼릭 링크 재배치와 수정 고지 재작성은 합니다. 여기서 “불변”은 리비전별 패치 코드 바이트를 재사용한다는 뜻이지 파일시스템 read-only 속성이 아닙니다. 근거: `src/engine/install.ts:100-140`.
- **CONFIRMED**: `applyPatch()`는 정확한 기존 파일 unified diff만 받습니다. `--- a/`, `+++ b/`, 정확한 hunk 위치·문맥·개수, 마지막 줄바꿈이 필요합니다. 새 파일을 `/dev/null`에서 추가하는 패치는 이 파서에 맞지 않습니다. 근거: `src/engine/apply-patch.ts:9-64`.
- **CONFIRMED**: `host/omo-check/check.ts`의 `buildPatched()`는 installer 함수의 wrapper입니다. checker의 suite는 `ZGW_OMO_BIN`을 전달합니다. 그러나 checker 전체는 로그 기록, 승인 경로의 `current` 교체 및 compat 변경 같은 운영 기능도 갖습니다. 후보만 만들 때 checker CLI 전체를 쓰지 말고 installer의 두 함수를 직접 호출하십시오. 근거: `host/omo-check/check.ts:176-195,233-237,280-288`.
- **CONFIRMED**: `installEngine()`은 smoke 뒤 `omo/current`를 교체합니다. 후보 준비 명령에서는 사용하지 않습니다. 근거: `src/engine/install.ts:332-347`.

### 리비전 2를 만든 이력

- **CONFIRMED**: `10e569bf`는 매니페스트와 네 개의 5.1.48 패치를 저장소에 처음 추가했습니다. 매니페스트가 처음부터 revision 2인 상태로 들어왔습니다. 즉 Git 이력에는 같은 매니페스트의 revision 1→2 수정 diff가 없습니다. README는 앞선 리비전 1 후보가 존재했다고 기록합니다. 근거: `host/omo-check/patches/README.md:5-15`; `host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json:3-16`; 아래 `git log -p --stat`에서 확인한 new-file diff.
- **CONFIRMED**: 네 번째 `runtime-compat.patch`는 요약 보조 요청에 `cwd: options.context.cwd`를 전달합니다. handoff 소켓은 flush 뒤 `finish()`를 기다리며 `socket.end(resolve)`로 끝냅니다. 치명적 종료용 `close()`는 `destroy()`를 유지합니다. 이것이 README가 설명하는 리비전 2의 추가 수정입니다. 근거: `host/omo-check/patches/omo-5.1.48-runtime-compat.patch:1-31`; `host/omo-check/patches/README.md:12-15`.
- **CONFIRMED**: `10e569bf..HEAD`에서 아래 다섯 5.1.48 패치·매니페스트 경로를 바꾼 후속 커밋은 없습니다. 이후 bridge 수정 커밋과 배포 기록이 있어도 엔진 패치 바이트 변경으로 해석하지 않습니다. 근거: 아래 경로별 Git 이력 조회; 현재 바이트의 정의는 `host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json:1-355`.
- **GUESS**: 커밋 전에 작업 디렉터리에서 어떤 명령으로 리비전 1 후보를 만든 뒤 리비전 2 후보로 전환했는지는 커밋만으로 완전히 재구성할 수 없습니다. 이를 Git에서 본 절차처럼 단정하지 않습니다.

읽기 전용 재확인 명령:

```sh
cd "$HOME/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa"
GIT_MASTER=1 git log -p --stat -- \
  host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json \
  host/omo-check/patches/omo-5.1.48-rpc-port.patch \
  host/omo-check/patches/omo-5.1.48-compaction-port.patch \
  host/omo-check/patches/omo-5.1.48-provider-port.patch \
  host/omo-check/patches/omo-5.1.48-runtime-compat.patch
GIT_MASTER=1 git log -p --stat 10e569bf..HEAD -- host/omo-check/patches/
shasum -a 256 host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json
```

### 리비전 3에서 함께 확인할 항목

- **CONFIRMED**: `test/unit/engine-5148-provenance.test.ts`는 `GUARDS`를 실행합니다. loader는 `engine-5148-pristine.json`의 순정 소스를 매니페스트 패치로 재생합니다. integrity guard는 upstream, 패치 목록, 파일 수 67, 순정 및 최종 전체 파일 해시를 검사합니다. 최종 출력이 바뀌면 해당 `patchedSha256`를 바꿔야 합니다. 새 대상 파일이면 순정 fixture도 추가해야 합니다. 패치 추가 시 `PATCHES`, 파일 추가 시 67 상수도 바꿔야 합니다. 단순 revision 숫자 변경만으로 이 상수를 바꾸면 안 됩니다. 근거: `test/unit/engine-5148-provenance.test.ts:1-6`; `test/unit/engine-5148-provenance.guards.ts:11-17,288-330`.
- **CONFIRMED**: `engine-5148-compaction.guards.ts`는 같은 패치 재생 결과를 기존 compaction preservation loader에 overrides로 전달합니다. 따라서 리비전 3 동작이 기존 보존 계약과 맞는지도 확인해야 합니다. 근거: `test/unit/engine-5148-compaction.guards.ts:17-24`.
- **CONFIRMED**: 두 5148 mutation 테스트는 매니페스트, 순정 fixture, 패치 목록, 파서를 mutant tree로 복사합니다. 새 패치를 쓰면 `PATCHES`와 복사 목록이 이를 포함해야 합니다. 근거: `test/mutation/engine-5148-provenance.test.ts:4-11`; `test/mutation/engine-5148-compaction.test.ts:4-11`.
- **CONFIRMED**: `4b52529f` 검색의 현재 일치 항목은 README와 과거 증거입니다. 과거 증거는 `.omo/evidence/schema10-hotfix-b7a3c601/verification.md:12`, `qa-packaged-handoff-revision2.json:39`, `qa-packaged-handoff-wire.json:39`입니다. 리비전 3을 출하할 때 README는 새 SHA로 갱신하되 리비전 2 증거는 고치지 않습니다. provenance test는 이 매니페스트 SHA를 직접 고정하지 않고 위의 파일 해시를 검사합니다. 근거: 해당 파일·행; `test/unit/engine-5148-provenance.guards.ts:313-328`.
- **CONFIRMED**: 일반 revision guard는 생략/1/2/12와 invalid 값을 검사합니다. 리비전 2를 최신 엔진으로 고정하는 테스트가 아닙니다. 근거: `test/unit/engine-revision.guards.ts:12-28`.
- **CONFIRMED**: `src/engine/compat.json`에는 `omo`, `senpi`, `threadSchema`, `verifiedAt`가 있고 revision은 없습니다. 같은 upstream/Senpi/schema의 패치 리비전 3에는 compat 변경이 필요하지 않습니다. 리비전은 매니페스트에서 읽습니다. 근거: `src/engine/compat.json:1-6`; `src/engine/install.ts:68-72,101-106,326-334`.

## 2) 운영 경로를 건드리지 않는 리비전 3 후보 빌드

**GUESS — 실행 절차 제안, 미실행**: 아래는 기존 함수 계약에 맞춘 runnable shell입니다. 첫 블록은 작업 소유 임시 루트를 만들고 순정 패키지만 설치합니다. 두 번째 블록은 임시 패치 사본을 편집할 기회를 줍니다. 편집하지 않으면 revision 2와 같은 코드의 별도 revision 3 검증 후보만 만듭니다. 그것을 복구 수정 완료로 보고하면 안 됩니다. 근거: `src/engine/install.ts:101-171`; `src/engine/apply-patch.ts:9-64`.

```sh
cd "$HOME/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa"
export REPO="$PWD"
export INV_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/zgw-compaction-recovery-a2a758aa.XXXXXX")"
export INV_ENGINE="$INV_ROOT/omo"
export INV_PATCHES="$INV_ROOT/patches"
mkdir -p "$INV_ENGINE" "$INV_PATCHES" "$INV_ROOT/home" "$INV_ROOT/cache"
cp host/omo-check/patches/omo-5.1.48-*.patch "$INV_PATCHES/"
cp host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json "$INV_PATCHES/"

env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy omo-check -- \
  env HOME="$INV_ROOT/home" BUN_INSTALL_CACHE_DIR="$INV_ROOT/cache" \
  bun -e '
    const { installStock } = await import(process.env.REPO + "/src/engine/install.ts");
    await installStock("5.1.48", process.env.INV_ENGINE);
  '

# 의도한 수정은 임시 패치 사본에만 작성합니다. EDITOR를 설정한 경우에만 엽니다.
if [ -n "${EDITOR:-}" ]; then
  "$EDITOR" "$INV_PATCHES/omo-5.1.48-compaction-port.patch"
fi
```

**GUESS — 실행 절차 제안, 미실행**: 아래 명령은 패치를 순정 소스에서 메모리로 재생합니다. `files`를 실제 변경 대상 합집합으로 다시 만들고 revision/candidate를 갱신합니다. 순정 해시를 패치 결과 해시로 대체하지 않습니다. 새 패치 파일을 만들었다면 실행 전에 임시 매니페스트의 `patches` 배열에 이름을 추가해야 합니다. 정확한 hunk가 아니면 파서가 실패합니다. 근거: `src/engine/apply-patch.ts:9-64`; `src/engine/install.ts:75-81,114-130`.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy omo-check -- \
  env HOME="$INV_ROOT/home" BUN_INSTALL_CACHE_DIR="$INV_ROOT/cache" \
  bun -e '
    const { readFileSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { applyPatch } = await import(process.env.REPO + "/src/engine/apply-patch.ts");
    const { buildPatched, candidateExecutable } = await import(process.env.REPO + "/src/engine/install.ts");
    const dir = process.env.INV_PATCHES, omoDir = process.env.INV_ENGINE;
    const file = join(dir, "omo-5.1.48-gateway-port.manifest.json");
    const m = JSON.parse(readFileSync(file, "utf8"));
    const stock = join(omoDir, "5.1.48");
    const originals = new Map(), patched = new Map();
    const original = p => {
      if (!originals.has(p)) originals.set(p, readFileSync(join(stock, m.patchRoot, p), "utf8"));
      return originals.get(p);
    };
    for (const name of m.patches) {
      for (const [p, text] of applyPatch(readFileSync(join(dir, name), "utf8"),
        p => patched.get(p) ?? original(p))) {
        original(p);
        patched.set(p, text);
      }
    }
    const sha = text => new Bun.CryptoHasher("sha256").update(text).digest("hex");
    m.revision = 3;
    m.candidate = "<work-owned temp>/omo/5.1.48-zgw.3";
    m.pristine = "<work-owned temp>/omo/5.1.48";
    m.files = [...patched].sort(([a], [b]) => a.localeCompare(b)).map(([p, text]) => ({
      path: m.patchRoot + "/" + p,
      originalSha256: sha(originals.get(p)), patchedSha256: sha(text)
    }));
    writeFileSync(file, JSON.stringify(m, null, 2) + "\n");
    if (buildPatched("5.1.48", omoDir, dir) !== "5.1.48-zgw.3") throw Error("wrong_revision");
    candidateExecutable(join(omoDir, "5.1.48-zgw.3"));
  '
export ZGW_OMO_BIN="$INV_ENGINE/5.1.48-zgw.3/node_modules/.bin/omo"
test -x "$ZGW_OMO_BIN"
```

- **CONFIRMED**: 이 API 호출에는 운영 `~/.zigmini/omo`, 운영 `current`, `installEngine()`, checker 승인 경로가 없습니다. `omoDir`는 `INV_ENGINE`입니다. 테스트는 환경변수 `ZGW_OMO_BIN` 또는 `startHarness({ omoBin })`로 후보를 선택합니다. 근거: `src/engine/install.ts:101-106`; `test/contract/harness.ts:298-306,419-422`.
- **CONFIRMED**: 저장소 provenance 단위 테스트는 설치된 후보가 아니라 저장소 매니페스트/패치를 읽습니다. 임시 패치만 바꾼 상태에서 이 테스트를 실행해도 새 패치의 provenance를 검증한 것이 아닙니다. 코드 수정 단계에서 승인된 패치와 해시를 저장소에 반영한 뒤 실행해야 합니다. 근거: `test/unit/engine-5148-provenance.guards.ts:288-328`.
- **GUESS**: 임시 후보 실행 결과와 배포용 매니페스트 SHA를 연결하려면 배포용 `candidate`/`pristine` 설명 값으로 정규화한 최종 매니페스트의 SHA를 별도로 기록해야 합니다. 위 임시 매니페스트 SHA를 출하 매니페스트 SHA라고 부르면 안 됩니다. 근거: 매니페스트 위치 필드 `host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json:8-9`.

## 3) 실제 engine + bridge + gateway와 fake provider

### 사용할 하니스와 현재 커버리지

- **CONFIRMED**: `startHarness()`는 실제 bridge와 엔진, fake HTTP provider, `OmoClient`를 시작합니다. 그 자체는 gateway `src/main.ts`를 시작하지 않습니다. 임시 HOME, agent, session, memory 디렉터리를 쓰고 MCP를 비활성화합니다. provider는 loopback OpenAI-compatible `openai-completions`이며 모델은 `fake-1`, `fake-2`입니다. 근거: `test/contract/harness.ts:138-191,279-347`.
- **CONFIRMED**: 전체 스택은 `startInboxServer()`입니다. `startHarness()`를 시작하고 실제 owning RPC 연결을 관찰하는 proxy를 둔 뒤 별도 프로세스로 `src/main.ts`를 실행합니다. gateway 데이터와 HTTP/앱 포트는 임시 경로·loopback 포트입니다. `prepare(harness, dataDir)`는 gateway 실행 전 fixture를 준비합니다. `pair()`, `connect()`, `waitRpc()`, `cleanupInbox()`가 기존 시험 표면입니다. 근거: `test/fixtures/inbox-server.ts:130-151,232-241,312-340`; `test/runtime/compaction-gateway.test.ts:129-155,226`.
- **CONFIRMED**: 가장 가까운 확장 위치는 `test/runtime/compaction-gateway.test.ts`입니다. 이미 `compaction-runtime-model.ts`, `compaction-runtime-probe.ts`, `seedCompaction()`, `snapshot()`, `workingProjection()`으로 정상/거절/timeout/partial/empty 요약을 시험합니다. 실패 때 원본 기록과 활성 문맥이 보존되는지 확인하고 gateway 재시작 후 다음 입력이 성공하는지도 확인합니다. 하지만 “prompt 확정 거절→게이트웨이 턴 닫힘→수동 회전”을 확인하지는 않습니다. 현재 끝부분은 오히려 기존 native identity 유지와 session close/replaced 부재를 확인합니다. 근거: `test/runtime/compaction-gateway.test.ts:129-227`.
- **CONFIRMED**: `test/contract/compaction-policy.contract.test.ts`는 실제 production 모델 geometry를 복사하고 threshold ±1 및 overflow를 시험합니다. 작은 context window 시험이 아닙니다. `test/contract/main-rotation.contract.test.ts`는 실제 Hub/Store/bridge/engine으로 회전 후 다음 채팅을 시험하지만 gateway HTTP 프로세스는 없습니다. `test/e2e/work-inbox.test.ts`는 `startInboxServer()`로 실제 전체 스택과 수동 회전·다음 메시지의 패턴을 제공합니다. 근거: `test/contract/compaction-policy.contract.test.ts:5-38`; `test/contract/main-rotation.contract.test.ts:12-58,72-88,172-180`; `test/e2e/work-inbox.test.ts:43-52,74-93`.

### 실패와 대기 상태를 만드는 제어

- **CONFIRMED**: `compaction-runtime-model.ts`는 `/__mode/refusal?hold`, `/__entered`, `/__release`, `/__requests`를 제공합니다. summary는 실제 wire의 auxiliary stream 또는 `tool_choice: none`으로 구분합니다. 현재 refusal은 HTTP 400 `invalid_request_error`이고 usage-limit 응답 모드는 없습니다. `__main/hold`, `__main/entered`, `__main/release`, `__main/usage?tokens=...`도 있습니다. 근거: `test/fixtures/compaction-runtime-model.ts:26-83`.
- **GUESS — 확장 제안**: summary switch에 `usage-limit` 모드를 추가하고, summary 분기에서만 합성 사용 한도 오류를 반환하십시오. 실제 실패가 구조화되지 않았던 사건을 재현하려면 메시지만 있는 error와 구조화된 error를 별도 경우로 두십시오. 이 fixture는 현재 그 모드를 구현하지 않았으므로 `/__mode/usage-limit`은 지금 성공하는 재현 명령이 아닙니다. 근거: `test/fixtures/compaction-runtime-model.ts:69-79`.
- **GUESS — 확장 제안**: `startInboxServer()`와 위 fixture를 결합해 다음 관측을 순서대로 검증하십시오. (1) summary entered를 기다립니다. (2) 요약을 거절하고 `compaction_end.accepted === false`를 봅니다. (3) 앱 websocket의 `input.text`를 보내 실제 prompt 거절을 관찰합니다. (4) 게이트웨이 `turn.completed`와 미완료 턴 해소를 확인합니다. (5) 같은 websocket으로 `{type:"conversation.rotate",conv:"main",data:{}}`를 보내 `session.rotated`를 봅니다. (6) 다음 `input.text`의 `message.final`과 `turn.completed`를 봅니다. 지금 구현에서 전부 통과한다는 주장이 아니라 버그 224 회귀 시험 목표입니다. 근거: `src/main.ts:514-518`; `test/e2e/work-inbox.test.ts:43-52`; `src/hub.ts:1182-1189`; `docs/patch-notes-next.md:95-117`.
- **GUESS — 확장 제안**: 이 시나리오에서는 `injectRpc()`로 실패/idle/turn 완료를 만들어 통과시키지 마십시오. 기존 파일의 실제 프레임 재생은 안내 중복 검사용입니다. 복구 시험은 native 실패부터 gateway 상태 종료까지 실제 owning 연결에서 관찰해야 합니다. 근거: `test/runtime/compaction-gateway.test.ts:154-179`; `test/fixtures/inbox-server.ts:238-240`.

### 작은 context window와 pending model switch

- **CONFIRMED**: `startInboxServer({modelGeometry:{contextWindow,maxTokens}})`는 `startHarness`로 전달되고 두 fake 모델의 registry geometry를 바꿉니다. 작은 window에 대한 별도 환경변수는 필요하지 않습니다. `compaction-runtime-probe.ts`의 `zgw.compaction.geometry` RPC로 실제 window/settings/usage를 읽습니다. 근거: `test/fixtures/inbox-server.ts:130-136,232-233`; `test/contract/harness.ts:151-162`; `test/fixtures/compaction-runtime-probe.ts:16-30`.
- **GUESS — 확장 제안**: 빠른 시험의 시작값으로 `{contextWindow:131072,maxTokens:4096}`를 사용하십시오. `prepare()`에서 임시 `h.agentDir/settings.json`에 `compaction:{model:"auto",speculativeEnabled:false,idleCompactionEnabled:false}`를 병합하면 보조 요약을 fake 모델로 제한하고 경쟁하는 speculative/idle 작업을 제거할 수 있습니다. 기본 reserve 16384와 keepRecent 20000보다 지나치게 작은 window를 쓰지 마십시오. 실제 trigger 값은 `zgw.compaction.geometry`와 후보 `resolveCompactionGeometry()`로 확인하십시오. 이 수치 조합은 이번에 실행하지 않았습니다. 근거: `test/fixtures/inbox-server.ts:237`; `test/contract/harness.ts:167-188`; `~/.zigmini/omo/5.1.48-zgw.2/node_modules/@code-yeongyu/senpi/dist/core/compaction/compaction-settings.js:1-14`; 같은 dist의 `core/extensions/builtin/compaction/orchestration.js:8-15`.
- **CONFIRMED**: `seedCompaction(h,name,targetTokens)`는 후보의 실제 `SessionManager`와 `estimateContextTokens()`를 사용합니다. 따라서 production 크기의 장문을 모델에서 생성할 필요가 없습니다. target은 모델 window가 아니라 원하는 측정 토큰 수입니다. overflow 경계 예시는 `window-reserve+1`입니다. `__main/usage`는 실제 main 응답의 usage를 지정해 idle 경로를 유발하는 별도 방법입니다. 근거: `test/fixtures/compaction-policy.ts:19-66`; `test/contract/compaction-policy.contract.test.ts:14-16`; `test/runtime/compaction-gateway.test.ts:45-67`.
- **CONFIRMED**: gateway `PUT /api/model`의 JSON은 `{provider,modelId}`입니다. Hub는 `zgw.set_model`을 호출하고 `get_state.pendingModelSwitch`를 읽습니다. 엔진 `_applyPendingModelSwitch()`는 기존 모델로 pre-prompt compaction을 먼저 기다립니다. 근거: `src/main.ts:798-805`; `src/hub.ts:664-705`; `~/.zigmini/omo/5.1.48-zgw.2/node_modules/@code-yeongyu/senpi/dist/core/agent-session.js:6807-6819,6874-6905`.
- **GUESS — 확장 제안**: 단순히 fake-1→fake-2만 선택하면 두 모델 geometry가 같아서 pending을 만들지 못할 수 있습니다. `prepare()`에서 임시 models.json의 fake-1은 큰 window, fake-2는 작은 window로 지정하십시오. 큰 모델에는 맞지만 작은 모델에는 압축 후에만 맞는 기록을 seed하고, isolated `server.webUrl + "/api/model"`에 fake-2를 선택하십시오. summary를 hold한 상태에서 `model_change_pending`, GET 모델의 `pending`, `get_state.pendingModelSwitch`를 확인하십시오. 요약 한도 오류 뒤 현재 모델과 pending을 다시 확인하십시오. 근거: `test/contract/harness.ts:157-161`; 위 엔진의 `core/agent-session.js:6791-6805,6807-6819,6874-6905`.

### 기존 테스트 실행 명령

**GUESS — 명령은 미실행**: 2절의 후보 선택을 유지한 같은 shell에서 실행합니다. 첫 명령은 기존 전체 스택 압축 시험입니다. 나머지는 geometry·회전·모델 변경의 기존 비교 시험입니다. 아직 작성하지 않은 복구 시험이 포함됐다는 뜻은 아닙니다. test:all에는 `test/runtime`와 `test/e2e`가 포함되지 않으므로 필요한 파일은 명시해야 합니다. 근거: `package.json:61-63`; 위 테스트 파일의 import와 setup.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- \
  env ZGW_OMO_BIN="$ZGW_OMO_BIN" bun test test/runtime/compaction-gateway.test.ts
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- \
  env ZGW_OMO_BIN="$ZGW_OMO_BIN" bun test \
    test/contract/compaction-policy.contract.test.ts \
    test/contract/main-rotation.contract.test.ts \
    test/contract/model-thinking.contract.test.ts
```

**CONFIRMED**: fixture는 종료 시 소유 프로세스를 기다리고 임시 디렉터리를 정리합니다. 실패한 프로세스가 남으면 디렉터리를 보존하고 오류를 냅니다. 위 `INV_ROOT` 후보는 fixture 소유 경로가 아니므로 자동 삭제되지 않습니다. 증거로 인용했다면 보존하십시오. 근거: `test/fixtures/inbox-server.ts:225-227`; `test/runtime/compaction-gateway.test.ts:226`.

## 4) bug 222 dev-merge gate와 mutation 명령·sentinel

### gate의 실제 기록과 재사용 방법

- **CONFIRMED**: bug 222의 첫 inherited-env run은 unit 2778 pass/2 fail로 gate가 아니었습니다. 실제 gate는 `env -i`, 실제 사용자 환경 최소 집합, private string 목록, 명시적 엔진 후보, origin mirror + 해당 branch의 Git 보안검사 범위로 실행했습니다. 결과는 exit 0, typecheck 통과, unit 2780 pass, contract 161 pass, 두 보안검사 0 findings입니다. 과거 결과이지 현재 변경의 시험 결과가 아닙니다. 근거: `.omo/evidence/bug222-3857a321/test-all.md:5-30`.
- **CONFIRMED**: 원래 엔진 선택은 `~/.zigmini/omo/5.1.48-zgw.2/node_modules/.bin/omo`였습니다. 아래는 이를 작업 소유 후보로 바꾼 재사용 명령입니다. `test:all` 자체는 `tsc --noEmit && bun test test/unit && bun test test/contract`입니다. 근거: `.omo/evidence/bug222-3857a321/test-all.md:19-25`; `package.json:61`.
- **GUESS — 미실행**: 아래 mirror는 origin과 현재 HEAD를 함께 검사하는 bug 222 방식입니다. 현재 작업 커밋을 검사하려면 그 커밋이 HEAD에 있어야 합니다. uncommitted 파일은 Git history 검사에 들어가지 않으므로 이를 커밋 완료 증거로 오해하지 마십시오. 이 문서는 커밋 실행을 지시하지 않습니다.

```sh
cd "$HOME/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa"
export INV_MIRROR="$INV_ROOT/security.git"
GIT_MASTER=1 git clone --mirror \
  "$(GIT_MASTER=1 git remote get-url origin)" "$INV_MIRROR"
GIT_MASTER=1 git --git-dir="$INV_MIRROR" fetch "$PWD" \
  HEAD:refs/heads/fix/compaction-recovery-a2a758aa
test -f "$HOME/.zigmini-release/private-strings"

env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i \
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" \
  ZIGMINI_PRIVATE_STRINGS="$HOME/.zigmini-release/private-strings" \
  ZGW_OMO_BIN="$ZGW_OMO_BIN" \
  ZGW_PRIVATE_SCAN_GIT_DIR="$INV_MIRROR" \
  bun run test:all
```

### mutation 실행과 실제 엔진 패치 sentinel 작성법

- **CONFIRMED**: `bun run test:mutation <filter>`는 `scripts/mutation-run.ts`입니다. filter는 테스트 이름이 아니라 mutation 파일명의 substring이며 여러 filter는 OR입니다. 파일마다 별도 supervisor 프로세스와 임시 TMPDIR를 씁니다. 기본 상한은 파일당 300초, 전체 1800초입니다. 공유 mutation lock은 성공·실패·signal에서 해제하며 ancestor lock은 재사용합니다. 근거: `package.json:62`; `scripts/mutation-run.ts:2-10,19-24,60-92,102-127,130-151`.
- **GUESS — 명령은 미실행**: 아래 두 filter는 현재 존재하는 두 5148 mutation 테스트만 선택합니다. 새 무작위 seed가 기본이며 재현할 때만 출력된 seed를 `ZGW_MUTATION_SEED`로 지정합니다. 근거: `test/mutation/engine-5148-provenance.test.ts:13-38`; `test/mutation/engine-5148-compaction.test.ts:12-34`.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- \
  env ZGW_OMO_BIN="$ZGW_OMO_BIN" \
  ZGW_MUTATION_EVIDENCE_DIR="$REPO/.omo/evidence/compaction-recovery-a2a758aa/mutation" \
  bun run test:mutation engine-5148-provenance engine-5148-compaction
```

- **CONFIRMED**: provenance sentinel은 `MUTATION_REGIONS`에서 실제 `.patch`의 `+` 코드 줄을 지정합니다. operator는 비교 반전, return 부정, capability 조건 부정입니다. 각 region에서 새 seed로 하나씩 선택해 현재 네 개의 실제 코드 변이를 실행합니다. `BEHAVIOR_GUARDS`만 선택하므로 변경된 해시가 다르다는 이유만으로 mutant를 죽이지 않고 동작 guard가 죽여야 합니다. 먼저 무변이 control을 통과시킵니다. 생존 변이가 있으면 실패합니다. 근거: `test/unit/engine-5148-provenance.guards.ts:276-286`; `test/mutation/engine-5148-provenance.test.ts:7-38`.
- **CONFIRMED**: compaction sentinel은 `failure: aborted ? ...`와 `blocking: request.blocking`을 실제 patch에서 변이합니다. 현재 region당 한 개, 총 두 개를 선택합니다. loader는 변이 패치의 전체 재생 결과를 compaction preservation guard에 전달합니다. 기존 historical fixture는 mutation 대상이 아닙니다. 근거: `test/unit/engine-5148-compaction.guards.ts:7-24`; `test/mutation/engine-5148-compaction.test.ts:12-34`.
- **GUESS — 새 sentinel 작성 제안**: 복구 수정의 실제 patch `+` 줄에 region을 추가하십시오. prompt 거절 확정 후 턴 종료를 누락하는 문장 삭제/조건 반전, usage-limit 분류를 provider로 바꾸는 반환값 변경처럼 동작이 달라지는 operator를 쓰십시오. loader가 변이된 patch를 재생하도록 유지하고, 동작 guard가 실패하도록 연결하십시오. 샘플 개수 상수 4/2는 추가 region 수와 함께 갱신해야 합니다. 입력만 무작위로 바꾸거나 manifest 해시 불일치만 잡는 검사는 이 sentinel의 대체가 아닙니다. 근거: 위 두 mutation 테스트의 `sample.length` 검사와 guard 선택.
- **CONFIRMED**: 테스트 runner는 `ZGW_MUTATION_EVIDENCE_DIR`가 있으면 seed/results/survivors JSON을 기록합니다. 이 기록과 콘솔 `MUTATION_SEED`, `MUTANT`, `MUTATION_RESULT`가 재현 근거입니다. 근거: `test/mutation/engine-5148-provenance.test.ts:22-38`; `test/mutation/engine-5148-compaction.test.ts:20-34`.

완료 범위: 문서 조사와 명령 입력 경로 존재 확인만 수행했습니다. 엔진 빌드, 테스트 실행, 운영 API 변경, 운영 DB 읽기, 설정 변경, 커밋, dev 머지, 배포는 수행하지 않았습니다.
