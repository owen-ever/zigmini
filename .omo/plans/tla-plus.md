# tla-plus - Work Plan

## TL;DR (For humans)

**Who this is for and what changes for them:** 운영자는 main과 대화합니다. 세션 교체와 요약 실패 복구 때문에 메시지가 사라지거나 두 번 가거나 대화가 멈추면 안 됩니다. 이 계획을 실행하면 컴퓨터가 정해진 범위 안의 모든 실행 순서에서 그 규칙을 검사합니다. 이 영역의 코드를 고치는 에이전트는 모델도 함께 확인해야 전체 테스트를 통과합니다.

**What you'll get:**
- 세션 교체와 요약 실패 복구의 수학적 모델 하나
- 그 모델을 맥에서 검사하는 명령 하나
- 코드와 모델이 어긋나면 전체 테스트를 실패시키는 검사 하나
- 반례를 실패 테스트와 버그 기록으로 바꾸는 절차 문서
- 나머지 세 후보(페르소나 잠금, 작업 명령 전달, 무거운 명령 슬롯)의 적용 순서

**Why this approach:** 이 영역은 버그 이력이 가장 많습니다(152, 153, 156, 223, 224). 예시 테스트는 사람이 떠올린 순서만 검사합니다. 모델 검사는 가능한 모든 순서를 검사합니다. 모델 검사는 이 맥에서만 실행합니다. 그래서 GitHub 사용 요금이 들지 않습니다.

**What it will NOT do:**
- 이 계획은 제품 동작을 바꾸지 않습니다. 반례로 찾은 버그는 별도 작업에서 고칩니다.
- 이 계획은 CI 설정을 바꾸지 않습니다. 시스템의 java 명령도 바꾸지 않습니다.
- 나머지 세 후보는 이번에 모델로 만들지 않습니다. 이번에는 적용 순서만 정합니다.

**Effort:** Large
**Risk:** Medium - 모델 상태 수가 너무 많아질 수 있고, 모델이 실제 코드를 잘못 단순화할 수 있습니다.
**Decisions to sanity-check:**
- 모델 검사 실행은 무거운 명령 슬롯의 `test` 종류를 씁니다.
- 코드 연결 해시는 파일 전체가 아니라 연결된 함수만 계산합니다. 주석, 공백, 타입 표기만 바뀌면 해시가 바뀌지 않습니다. 새 패키지는 추가하지 않습니다(Bun 내장 변환기 사용).
- 모델이 실제 버그를 찾으면 그 성질을 "알려진 위반(버그 번호)"으로 따로 기록합니다. 기본 검사는 나머지 성질로 통과시킵니다.

Your next move: 고정밀 검토 결과를 확인한 뒤 실행 작업을 시작하세요. 실행은 이 계획서로 별도 작업에서 합니다.

---

> TL;DR (machine): Large, Medium risk. Deliver TLC toolchain script, specs/tla/MainRotation spec with mutant cfgs, function-hash manifest gate in test:all, docs + roadmap; no product behavior change, no CI change, no new npm dependency.

## Scope
### Affected user and ideal state
**Affected user:**
- (a) 운영자: 운영자는 main 대화를 씁니다. 지금은 세션 교체(`rotateSession`), 요약 2회 실패 뒤 새 세션 열기(`openFreshSession`), 닫기 불확실 복구(`reconcileClose`)를 예시 테스트로만 지킵니다. 계획을 실행한 뒤에는 모델 검사가 이 동작의 성질을 모든 실행 순서에서 확인합니다.
- (b) 이 저장소를 고치는 에이전트와 개발자: 지금은 `src/hub.ts`의 교체 코드를 바꿔도 설계 갱신을 요구하는 장치가 없습니다. 계획을 실행한 뒤에는 연결된 함수를 바꾸면 `bun run test:all`이 실패합니다. 실패 메시지가 할 일을 알려 줍니다.
- (c) `test:all`과 CI(dev→main PR과 수동 실행에서만 돎): CI는 이 계획 뒤에도 Java나 TLC를 실행하지 않습니다. CI는 해시와 증거 파일만 확인합니다.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | TLC가 세션 교체·요약 실패 복구의 안전성 성질과 진행성 성질을 정해진 범위의 모든 상태에서 검사합니다. 기본 검사는 통과로 끝나고, 실제 버그는 알려진 위반으로 따로 기록됩니다. | 버그 152·153·156·223·224가 사람이 놓친 실행 순서에서 나왔습니다. |
| GAP-1 | 모델이 없습니다. 예시 테스트만 있습니다(`test/unit/rotation-*.test.ts`, `test/unit/forced-rotation.test.ts`, `test/contract/main-rotation.contract.test.ts`). | 다음 순서 버그를 미리 찾지 못합니다. |
| IS-2 | 모델의 각 안전성·진행성 성질이 실제로 무언가를 검사합니다. 방어 조건을 일부러 지운 모델 변형은 반드시 해당 성질의 반례를 냅니다. 변형이 없는 성질은 이유를 기록합니다. | 항상 참인 성질은 거짓 안심을 줍니다. |
| GAP-2 | 그런 확인 수단이 없습니다. | 성질이 비어 있어도 모릅니다. |
| IS-3 | 연결된 함수의 동작 코드가 바뀌었는데 검사 증거가 그 코드와 맞지 않으면 `test:all`이 실패합니다. 주석, 공백, 타입 표기만 바뀌면 실패하지 않습니다. 이 확인은 Java 없이 돕니다. | 모델이 코드와 조용히 어긋나면 가치가 사라집니다(사용자 결정 2026-10-30 "test:all 실패"). |
| GAP-3 | 연결 수단이 없습니다. | 드리프트를 막지 못합니다. |
| IS-4 | 개발자는 명령 하나(`bun run tla:check`)로 이 맥에서 검사합니다. GitHub Actions 요금이 들지 않습니다. 무거운 명령 슬롯 규칙을 지키고, 실행 시간에 상한이 있습니다. | 지출 한도 0, dev push CI 없음(AGENTS.md 브랜치 규칙), 설치 규칙 10. |
| GAP-4 | Java와 TLC가 이 맥에 없습니다(확인: `/usr/bin/java`는 Java 없음 안내만 출력). 실행 스크립트도 없습니다. | 검사할 수 없습니다. |
| IS-5 | 반례가 나오면 정해진 절차로 실패 테스트, 버그 기록, 운영자 알림, 별도 수정 작업으로 이어집니다. | 반례가 기록 없이 사라지면 안 됩니다. |
| GAP-5 | 절차 문서가 없습니다. | 담당자마다 처리가 달라집니다. |
| IS-6 | 나머지 세 후보의 적용 순서와 시작 조건이 문서에 있습니다. | 사용자 결정 2026-10-30 "1순위 상세+나머지 순서". |
| GAP-6 | 순서 문서가 없습니다. | 다음 적용 때 다시 처음부터 조사해야 합니다. |

### Must have
- 도구: Homebrew `openjdk@21`(keg-only, `brew link` 금지)과 tla2tools.jar v1.7.4. jar는 SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`, 크기 2274532바이트로 고정하고 저장소 밖 캐시에 둡니다. (planner verified 2026-10-30: downloaded once to a temp dir, hashed, deleted.)
- 모델: `specs/tla/MainRotation.tla`, 기본 설정 `specs/tla/MainRotation.cfg`, 변형 설정 `specs/tla/MainRotation_<mutant>.cfg`, 알려진 위반 설정 `specs/tla/MainRotation_known_<Property>.cfg`(위반이 있을 때만).
- 매니페스트 `specs/tla/manifest.json`(스키마는 아래). 증거 파일은 모델마다 하나(`.omo/evidence/tla/MainRotation.md`)이고 실행마다 덮어씁니다.
- 명령: `bun run tla:check`(검사와 기록), `bun run tla:hash`(해시 출력만). 무거운 실행은 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run tla:check`로 합니다.
- `test:all`에 포함되는 단위 테스트 `test/unit/tla-manifest.test.ts`. 이 테스트는 Java와 네트워크 없이 돕니다.
- 문서: `docs/tla-models.md`와 `docs/tla-models.ko.md`(같은 커밋), `CHANGELOG.md` `## Unreleased` 항목, `docs/patch-notes-next.md` '개선 예정' 항목, `AGENTS.md` 한 줄.
- 새 테스트 케이스의 20% 이상은 `scripts/mutation-run.ts`가 실행마다 새 무작위 시드로 돌리는 guard입니다. 단위는 테스트 케이스 수입니다(guard 케이스 수 / 새 테스트 케이스 전체 수 >= 0.2).

### Must NOT have (guardrails, anti-slop, scope boundaries)
- `src/`와 `host/`의 제품 동작을 바꾸지 않습니다. 이 계획에서 `src/`·`host/` 파일은 읽기만 합니다.
- `.github/workflows/`를 바꾸지 않습니다. CI에서 Java나 TLC를 실행하지 않습니다.
- 새 npm 의존성을 추가하지 않습니다(`package.json`의 `dependencies`/`devDependencies`, `bun.lock` 변경 금지). `package.json`에는 `scripts` 두 줄만 추가합니다.
- tla2tools.jar, JDK, TLC 상태 폴더(`states/`)를 커밋하지 않습니다.
- `brew link openjdk@21`, `sudo`, 시스템 `java` 교체, `/Library/Java` 변경을 하지 않습니다.
- Apalache, PlusCal, TLA+ Toolbox를 도입하지 않습니다.
- `host/heavy-slot.ts`에 새 종류를 추가하지 않습니다.
- 운영 게이트웨이 API(읽기 전용 `GET /api/health` 외), 운영 서비스, `~/.zigmini/data`를 건드리지 않습니다.
- 커밋하는 파일, 증거, 커밋 메시지, 보고에 홈 절대경로를 쓰지 않고 `~`로 씁니다.
- 나머지 세 후보의 모델을 이번에 만들지 않습니다.
- 반례로 찾은 버그의 수정 코드를 이 작업 브랜치에 넣지 않습니다.
- `test.skip`, `.only`, 실패 상태의 커밋을 만들지 않습니다. 성질을 약화하거나 지워서 검사를 통과시키지 않습니다.
- dev→main PR, 버전 변경, npm 발행, 운영 업데이트를 하지 않습니다.

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: tests-after with `bun test`. The model itself is verified by TLC: base cfg = pass; each mutant cfg = its one expected violation; each known-violation cfg = its one expected violation.
- Test layout follows the repo guard convention (`docs/security-check.md:14`; example `test/unit/heavy-slot.test.ts` + `test/unit/heavy-slot.guards.ts` + `test/mutation/heavy-slot.test.ts`): guard cases live in `test/unit/tla-check.guards.ts` and `test/unit/tla-manifest.guards.ts`; the unit files run them; the mutation files `test/mutation/tla-check.test.ts`, `test/mutation/tla-manifest.test.ts` run the same guards against random-seed mutants with `enumerateMutants`/`sampleMutants`/`runGuardsInChild` from `test/fixtures/mutation.ts`. Each mutation run prints its seed and mutants (`ZGW_MUTATION_SEED` replays). A surviving mutant fails unless it is listed as equivalent with a reason.
- Mutation run command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation tla-`.
- Heavy commands follow AGENTS.md and installation rule 10: kinds `test` (TLC run, test:all) and `mutation`. One command per slot; the holding shell stays alive until its command ends; long runs start in a background session with completion monitoring.
- Every todo starts with `bun install --frozen-lockfile` in its worktree (a new worktree has no `node_modules`).
- Evidence: `.omo/evidence/tla-rotation/task-<N>-<name>.md` for task QA; `.omo/evidence/tla/MainRotation.md` for the TLC record. Every evidence file writes the home folder as `~`.
- Security check: `bun run test:all` already runs the repo-wide security check over every tracked file and Git objects (`docs/security-check.md:7`). All new files, including evidence, must pass it.

## Execution strategy
Execute with the mass-ulw skill (installation rule 16). Use one unit branch `feat/tla-rotation` created from the latest `origin/dev` in a new worktree under `~/Developer/zigmini-gateway-wt/`. Subtasks that run in the same wave edit different files. Each subtask that runs in parallel uses its own worktree branched from `feat/tla-rotation` and merges back in todo order.

### Parallel execution waves
- Wave 1 (parallel): 3 hash module and guard tests (no real manifest yet); 6 docs draft; 2 model drafting (its parse check waits for todo 1's jar).
- Wave 2: 1 toolchain and runner (imports todo 3's module, already merged; its unit tests use fixture manifests under a temp root). Todo 2 finishes its parse check after todo 1 merges.
- Wave 3: 4 creates `specs/tla/manifest.json`, adds the real-manifest gate cases, runs the first full model check.
- Todo 5 runs inside wave 3 when todo 4's base cfg reports a violation, before todo 4's commit.
- Wave 4: 7 integration gates (6 final text merged first).
- Merge order into `feat/tla-rotation`: 3, 1, 2, 4 (+5 in the same commit when needed), 6, 7. Every commit in this order passes `bun test test/unit/tla-*.test.ts`, because the real-manifest cases and the manifest file arrive together in todo 4.
- Final wave: F1-F4 in parallel, then todo 8 after the operator's explicit okay.

### Dependency matrix
| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | 3 | 2 (parse check), 4 | 2 (drafting), 6 |
| 2 | 1 (jar, for the parse check only) | 4 | 1, 3, 6 |
| 3 | - | 1, 4, 7 | 2, 6 |
| 4 | 1, 2, 3 | 5, 7 | 6 |
| 5 | 4's check run | 4's commit, 7 | 6 |
| 6 | - (final text needs 4, 5 results) | 7 | 1, 2, 3, 4, 5 |
| 7 | 3, 4, 5, 6 | F1-F4 | - |
| 8 | F1-F4 + user okay | - | - |

### Manifest schema (fixed; todos 1, 3, 4, 5 share it; todo 4 creates the real file)
```json
{
  "version": 1,
  "tool": { "tla2tools": "1.7.4", "url": "https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar", "sha256": "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88", "bytes": 2274532, "javaMajorMin": 11 },
  "specs": [
    {
      "name": "MainRotation",
      "tla": "specs/tla/MainRotation.tla",
      "configs": [
        { "cfg": "specs/tla/MainRotation.cfg", "expect": "pass" },
        { "cfg": "specs/tla/MainRotation_noCloseGuard.cfg", "expect": "violation:NoSendWhileCloseUncertain" }
      ],
      "knownViolations": [],
      "links": [ { "file": "src/hub.ts", "symbol": "Hub.rotateSession" } ],
      "linkHash": "<sha256 hex>",
      "specHash": "<sha256 hex>",
      "evidence": ".omo/evidence/tla/MainRotation.md"
    }
  ]
}
```
- `expect` is `"pass"` or `"violation:<PropertyName>"`. Every cfg whose expect is a violation lists exactly one INVARIANT or one PROPERTY, so the violated name is known even for temporal properties (TLC does not name temporal properties).
- `knownViolations` holds `{ "property": "<Name>", "bug": <number>, "cfg": "specs/tla/MainRotation_known_<Name>.cfg" }`. The base cfg omits each known property; the listed cfg checks only that property with expect `"violation:<Name>"`.
- `specHash` = sha256 over the bytes of the `.tla` file, then every cfg file in `configs` order.
- `linkHash` = sha256 over, in `links` order, `file + "\n" + symbol + "\n" + normalized + "\n"`.
- `normalized` for a symbol: (1) transpile the WHOLE file with `new Bun.Transpiler({ loader: "ts", minifyWhitespace: true }).transformSync(source)`; the output has no comments, no types, no TS modifiers and canonical whitespace (planner checked on `src/hub.ts` 2026-10-30: output contains `class Hub{...}` and `async rotateSession(convId,reason){...}`). (2) Scan that output with a small lexer that skips string literals (`'`, `"`), template literals (including nested `${ }`), and regex literals (a `/` that starts an expression: after `(`, `,`, `=`, `:`, `[`, `!`, `&`, `|`, `?`, `{`, `}`, `;`, or the keywords `return`, `typeof`, `case`), and tracks brace depth. (3) `Class.method`: find `class <Class>{` or `class <Class> extends ...{`; inside its body, at body depth 1 only, find a member that starts with `<method>(`, `async <method>(`, `static <method>(`, `get <method>(` or `set <method>(` at a member boundary (right after `{`, `;` or `}` of the previous member); take text up to its matching `}`. Calls such as `this.closeUncertain(` are never at a member boundary at depth 1. (4) `function <name>` or `default`: at depth 0, find `function <name>(` / `async function <name>(` / `export default function` and take text to its matching `}`. (5) Not found throws `tla_link_missing:<file>:<symbol>`; found more than once throws `tla_link_ambiguous:<file>:<symbol>`. Because extraction runs on transpiled output, indentation, line breaks, comments, type annotations and TS modifiers never affect the result.
- Contract of `scripts/tla-manifest.ts` exports: `readManifest(root?: string): Manifest`, `normalizedSymbol(file: string, symbol: string, root?: string): string`, `linkHash(links: Link[], root?: string): string`, `specHash(spec: Spec, root?: string): string`, `writeSpecRecord(root: string, name: string, record: { linkHash: string; specHash: string; evidence: string }): void`.

## Todos
> Implementation + Test = ONE todo. Never separate.

- [ ] 1. Toolchain install and the TLC runner script
  What to do:
  1. Run `brew install openjdk@21`. Do not run `brew link`. Record the first line of `/opt/homebrew/opt/openjdk@21/bin/java -version` (it prints to stderr) in the evidence.
  2. Create `scripts/tla-check.ts` (Bun, same style as `scripts/mutation-run.ts`). Export the pure functions `parseTlcOutput(text: string, exitCode: number)`, `redact(text: string, home: string, tmp: string)`, `matchesExpect(result, expect)` so unit tests import them (`scripts/` is outside `tsconfig.json` `include`; importing from tests typechecks it). Behavior, in order:
     - Read the manifest with `readManifest()` from `scripts/tla-manifest.ts`. Optional arguments filter specs by name.
     - Java: `ZGW_TLA_JAVA` if set, else `/opt/homebrew/opt/openjdk@21/bin/java`. Run `<java> -version`, read stderr, require major >= `tool.javaMajorMin`. On failure exit 2 with `Java 11+ 없음: brew install openjdk@21`.
     - Jar: cache dir = `$XDG_CACHE_HOME/zigmini-tla` if set, else `<os.homedir()>/.cache/zigmini-tla`. URL = `ZGW_TLA_JAR_URL` if set, else `tool.url` (the sha pin makes any URL safe). If `tla2tools-1.7.4.jar` is missing, download to `<cache>/.download-<pid>`, verify size and sha256, then rename. On mismatch delete the temp file and exit 2. Verify sha256 again before every run.
     - For each config: run `<java> -Xmx4g -XX:+UseParallelGC -cp <jar> tlc2.TLC -workers 2 -deadlock -cleanup -metadir <tmp>/states -config <cfg file name> <tla file name>` with cwd = `specs/tla`, in its own process group, with a per-config limit `ZGW_TLA_CONFIG_S` (default 300 s) inside a whole-run limit `ZGW_TLA_TOTAL_S` (default 1800 s). On a limit, kill the group; result = `timeout`; configs not started = `not run`.
     - `parseTlcOutput`: exit 0 and `Model checking completed. No error has been found.` -> `pass`. `Error: Invariant <Name> is violated.` -> `violation:<Name>`. `Error: Temporal properties were violated.` -> `violation:<the single PROPERTY name in that cfg>` (read from the cfg; if the cfg lists more than one PROPERTY, result = `violation:temporal`, which never matches an expect and so fails). `Error: Deadlock reached.` -> `violation:Deadlock`. Cross-check the TLC exit code: 0 for pass, nonzero for any violation; disagreement -> `parse_error`. Also parse `<n> states generated, <m> distinct states found` and `The depth of the complete state graph search is <d>.`
     - Any result that does not match its expect, a timeout, `not run` or `parse_error` -> exit 1.
     - Write the evidence file named by the spec's `evidence` field: KST time, tla2tools version and sha256, java version line, spec name, `specHash`, `linkHash` (from `scripts/tla-manifest.ts`), per config: cfg, expect, result, states, distinct, depth, seconds; for each violation the TLC error trace text. Pass the whole evidence text through `redact` (home folder -> `~`, temp dir -> `<tmp>`). Last line: `RESULT: PASS` or `RESULT: FAIL`.
     - Only when every config matches: call `writeSpecRecord` to store `specHash`, `linkHash`, `evidence`. On failure, leave the manifest unchanged.
     - Remove `<tmp>` on success, failure, timeout, SIGINT, SIGTERM and SIGHUP.
  3. Add `"tla:check": "bun scripts/tla-check.ts"` to `package.json` `scripts`.
  4. Tests: `test/unit/tla-check.test.ts` runs the cases in `test/unit/tla-check.guards.ts` plus non-guard cases. At least 10 cases in total, at least 3 of them guards: parser pass, invariant violation, temporal violation with one PROPERTY, temporal violation with two PROPERTY lines -> `violation:temporal`, deadlock, exit-code disagreement -> `parse_error`; sha mismatch deletes the temp jar and exits 2 (local `Bun.serve` fixture via `ZGW_TLA_JAR_URL`, cache in a temp `XDG_CACHE_HOME`); redaction of a home path and of the temp dir; manifest unchanged after a failing run (fake java via `ZGW_TLA_JAVA` pointing to a test script that prints a canned TLC output). No real network and no real Java in unit tests.
  5. Mutation watcher `test/mutation/tla-check.test.ts`: copies `scripts/tla-check.ts` and `scripts/tla-manifest.ts` to a temp tree like `test/mutation/heavy-slot.test.ts`, applies random-seed mutants (relational flip in `matchesExpect`, deletion of the sha comparison, inversion in `redact`, changed return in `parseTlcOutput`), runs the guards, fails on a survivor.
  Must NOT do: commit the jar; touch the system java; use the network or Java in unit tests; use `/tmp/zgw-heavy.lock` directly.
  Closes: GAP-4
  Parallelization: Wave 2 | Blocked by: 3 | Blocks: 2 (parse check), 4
  References: `scripts/mutation-run.ts:1-60` (process group, limits, temp cleanup), `test/fixtures/mutation.ts`, `test/fixtures/mutation-safe.ts`, `test/mutation/heavy-slot.test.ts:1-40`, `test/unit/heavy-slot.test.ts:1-12`, `host/heavy-slot.ts:1-30`, `package.json:58-63`, `tsconfig.json:16`, `.gitignore:37-56`, `docs/security-check.md:7-14`.
  Acceptance criteria: `bun test test/unit/tla-check.test.ts` exits 0; `/opt/homebrew/opt/openjdk@21/bin/java -version` reports major 21; after one real run `shasum -a 256 ~/.cache/zigmini-tla/tla2tools-1.7.4.jar` equals the manifest value.
  QA scenarios: happy - in a temp copy of the repo, add a throwaway spec (two-state counter, invariant holds) to a temp manifest and run `ZGW_TLA_JAVA=/opt/homebrew/opt/openjdk@21/bin/java bun scripts/tla-check.ts <name>` -> exit 0, `RESULT: PASS`; failure - same spec with a failing invariant -> exit 1, `violation:<Name>`, temp manifest byte-identical. Evidence `.omo/evidence/tla-rotation/task-1-toolchain.md`.
  Commit: Y | feat(tla): pinned TLC runner script with evidence output
  Recommended task executor category: unspecified-high - one script with process control and tests; no open design decisions.

- [ ] 2. MainRotation model, base config and mutant configs
  What to do:
  1. Write `specs/tla/MainRotation.tla` in plain TLA+ (no PlusCal). Model one conversation. Every action has a comment line `\* code: <file>:<symbol>`.
     - Constants: `Sessions` (model values), `MaxUserMsgs`, `MaxCrashes`, `MaxEngineRestarts`, `MaxCompactionFails`, `MaxRotations`, `CompactionLimit` (= `FRESH_SESSION_COMPACTION_FAILURES`, `src/hub.ts:177`, value 2), `MaxCloseAttempts` (= `closeRecovery.maxAttempts ?? 3`, `src/hub.ts:1574`), `Mutant` (string; `"none"` in the base cfg).
     - Bounds are in-state counters (`crashes`, `engineRestarts`, `compactionFails`, `rotations`) that disable the disrupting action at its bound. Do not use a TLC `CONSTRAINT` (it truncates liveness checking). Bounds limit disruptions and user actions only, never recovery actions.
     - Durable variables (survive a gateway crash; `src/store.ts` conversations row and events): `thread`, `events` (sequence of `rotated`, `closeUnknown`, `closeResolved`, `compactionFailed`, `compactionCompleted`), `pending` (messages with `main.user.pending` and no `main.user.dispatched`; exactly `Store.pendingMainUsers`, `src/store.ts:1210-1225`), `dispatched` (messages with a `main.user.dispatched` event, written BEFORE the prompt RPC, `src/hub.ts:1858`), `inputRecord` (function message -> `[session, acked]` for the `main.input` event, written at `src/hub.ts:1851-1857`, acked at `src/hub.ts:1861` through `Store.ackMainInput`), `nextMsg`.
     - Volatile variables (lost on gateway crash and cleared on engine disconnect; `src/hub.ts:816-838`): `rotating`, `attempts`, `exhausted`, `routed` (`sessionToConv`), `inflight` (message whose prompt RPC is in flight, with its target session), `generation`, `omoReady`.
     - Engine variables: `engineSessions`, `engineBusy`, `received` (function message -> session that actually received the prompt; ghost variable for properties).
     - Message lifecycle (matches `Hub.prompt`, `src/hub.ts:1811-1882`): `pending` -> (`AdmitDeliver`: write `inputRecord` unacked, add to `dispatched`, remove from `pending`, set `inflight`) -> (`EngineReceive`: the engine takes the prompt into `received`; may not happen if the gateway crashes or the engine disconnects first) -> (`AckDeliver`: if generation and `rt.sessionId` still match, mark `inputRecord` acked). A crash between `AdmitDeliver` and `EngineReceive` leaves the message dispatched, unreceived and unacked; recovery does not resend it (`pendingMainUsers` excludes dispatched messages). This is the code's at-most-once design and the model must keep it.
     - `CloseUncertain == LastIndex(closeUnknown) > Max(LastIndex(rotated), LastIndex(closeResolved))` (`src/hub.ts:1461-1464`).
     - Actions: `UserSend` (accept into `pending`); `AdmitDeliver` (`Hub.sendText` -> `Hub.prompt`: requires not `rotating` (`src/hub.ts:1815`), not `CloseUncertain` (`src/hub.ts:949-958`), `omoReady`; captures the target session into `inflight`; lifecycle above); `EngineReceive`; `AckDeliver`; `BeginRotate` (`src/hub.ts:1262-1279`); `RotateAbortTurnRunning` (admitted user seq or generation changed; `src/hub.ts:1322-1330`); `RotateNativeBusy` (`src/hub.ts:1311-1321`; engine readiness is a nondeterministic engine choice, no link to `continuity-control.ts`); `CloseConfirmed` (`src/hub.ts:1339-1357`, `1475-1500`); `CloseUnknown` (`src/hub.ts:1348-1355`); `ReconcileAbsent`, `ReconcileRetained`, `ReconcileFail` (`src/hub.ts:1525-1586`); `CompactionFail`, `CompactionComplete`, `OpenFreshSession` (at `CompactionLimit` failures in a row: detach old session, new thread, best-effort abort/close; NOT guarded by `CloseUncertain`, as in `src/hub.ts:1395-1420`; its `rotated` event clears `CloseUncertain`); `LateOldSessionEvent` (a retired or detached session emits; must not change `delivered`, `pending`, `thread`); `EngineDisconnect` (generation + 1, clears `attempts`, `exhausted`, `routed`, `inflight`, `rotating` follow-ups as `src/hub.ts:816-838`); `EngineReady` (then `Recover`: reconcile close if uncertain, then re-prompt every pending message; `src/hub.ts:858-875`); `GatewayCrash`, `GatewayRestart` (reset volatile variables; restart runs `Recover`).
     - Fairness: weak fairness on `EngineReceive`, `AckDeliver`, `AdmitDeliver`, `CloseConfirmed`/`CloseUnknown` (as one engine-reply action), `ReconcileAbsent`/`ReconcileRetained`/`ReconcileFail`, `EngineReady`, `GatewayRestart`, `Recover`, `CompactionComplete` after the limit is reached. No fairness on `UserSend`, `BeginRotate`, `CompactionFail`, `EngineDisconnect`, `GatewayCrash`, `LateOldSessionEvent`.
     - Mutant switches (a guard is bypassed only when `Mutant` equals the value): `"noCloseGuard"` (AdmitDeliver ignores `CloseUncertain`); `"noAdmittedRecheck"` (rotation skips the user-seq recheck, so an inflight message can complete to a retired session); `"noDetachOnFresh"` (OpenFreshSession keeps the old session in `routed`); `"noRetryBound"` (ReconcileFail never sets `exhausted` and the engine may keep failing); `"noLatchRelease"` (a rotation failure path leaves `rotating` TRUE); `"noPendingPersist"` (a crash drops `pending`); `"dispatchAfterSend"` (`main.user.dispatched` is written after `EngineReceive` instead of before the RPC, so a crash in between leaves the message pending and recovery resends it).
  2. Properties:
     - Invariants: `TypeOK`; `SingleRoute` (`Cardinality(routed) <= 1`); `NoSendToRetired` (every `EngineReceive` target equals the current `thread` at that step); `NoSendWhileCloseUncertain` (no `AdmitDeliver` while `CloseUncertain`); `NoDoubleDelivery` (the engine receives each message at most once); `NoLostInput` (every accepted message is in `pending`, or in `dispatched` with an `inputRecord`; so a message whose delivery is uncertain is always visible as an unacked input, never silently gone); `ThreadMovesOnlyOnRetirement` (thread changes only in `CloseConfirmed`, `ReconcileAbsent`, `OpenFreshSession`; checked through a history variable).
     - Temporal: `RotationLatchReleased` (`rotating ~> ~rotating`); `CloseUncertainResolves` (`CloseUncertain ~> (~CloseUncertain \/ exhausted)`); `PendingEventuallyDispatched` (`\A m: m \in pending ~> (m \notin pending \/ exhausted)`).
  3. Configs: `MainRotation.cfg`: `Sessions = {s1, s2, s3}`, `MaxUserMsgs = 2`, `MaxCrashes = 1`, `MaxEngineRestarts = 1`, `MaxCompactionFails = 3`, `MaxRotations = 2`, `CompactionLimit = 2`, `MaxCloseAttempts = 3`, `Mutant = "none"`, all invariants and properties. One mutant cfg per switch, each with exactly one property: `noCloseGuard` -> `NoSendWhileCloseUncertain`; `noAdmittedRecheck` -> `NoSendToRetired`; `noDetachOnFresh` -> `SingleRoute`; `noRetryBound` -> `CloseUncertainResolves`; `noLatchRelease` -> `RotationLatchReleased`; `noPendingPersist` -> `NoLostInput`; `dispatchAfterSend` -> `NoDoubleDelivery`.
  4. Size budget: each cfg must finish within 300 s with `-workers 2 -Xmx4g`. If the base cfg does not, lower `MaxUserMsgs` to 1, then `MaxRotations` to 1, then `Sessions` to 2 elements, in that order; record each reduction and its reason in the evidence and in `docs/tla-models.md`. Never drop a property to fit the budget.
  5. Write `.omo/evidence/tla-rotation/task-2-mapping.md`: table action -> code symbol -> path:line; the properties without a mutant (`TypeOK`, `ThreadMovesOnlyOnRetirement`, `PendingEventuallyDispatched`) with the reason; the at-most-once lifecycle and the crash window it leaves (dispatched, unreceived, unacked) as a modeled design choice, not a violation; a note that `OpenFreshSession` clears `CloseUncertain` without reconciliation (`src/hub.ts:1395-1420`, `1461-1464`) and whether the model shows harm from it (material for todo 5).
  Must NOT do: model behavior the code does not have; change `src/`; add a property not listed here without recording why in the mapping file.
  Closes: GAP-1, GAP-2
  Parallelization: Wave 1 drafting; parse check after todo 1 merges | Blocked by: 1 (jar, parse check only) | Blocks: 4
  References: `src/hub.ts:177`, `src/hub.ts:816-875` (onOmoStatus, recover), `src/hub.ts:1811-1882` (prompt: dispatched before RPC, ack after), `src/store.ts:1082` (ackMainInput), `src/store.ts:1203-1225` (mainUserDispatched, pendingMainUsers), `src/hub.ts:907-960` (sendText), `src/hub.ts:1262-1370` (rotateSession), `src/hub.ts:1377-1387` (residualTurn), `src/hub.ts:1395-1431` (openFreshSession, stopAbandonedSession), `src/hub.ts:1450-1464`, `src/hub.ts:1475-1500` (finishRetirement), `src/hub.ts:1511-1586` (scheduleCloseRecovery, reconcileClose), `src/hub.ts:1588-1600` (rotationBlockers), `src/hub.ts:1811` (prompt), `src/store.ts:862-865` (rotateThread), `host/omo-bridge/continuity-control.ts:119-167`, `CHANGELOG.md:37-102`, `CHANGELOG.md:386-422`, `docs/patch-notes-next.md:564-566`.
  Acceptance criteria: `<java> -cp ~/.cache/zigmini-tla/tla2tools-1.7.4.jar tla2sany.SANY specs/tla/MainRotation.tla` exits 0; the mapping file lists every action with a code symbol and every unmutated property with a reason.
  QA scenarios: happy - SANY parse succeeds; failure - a copy with a removed `==` in a temp dir fails SANY with a nonzero exit. Evidence `.omo/evidence/tla-rotation/task-2-mapping.md`.
  Commit: Y | feat(tla): MainRotation model of session rotation and recovery
  Recommended task executor category: ultrabrain - abstraction design and fairness choices need careful reasoning against the code.

- [ ] 3. Manifest, function hash and the test:all gate
  What to do:
  1. Create `scripts/tla-manifest.ts` with the export contract above. `readManifest(root)` reads `<root>/specs/tla/manifest.json`; todo 3 does NOT create that file. Normalization uses `Bun.Transpiler` only (no new dependency; `node_modules/typescript` is 7.x and exposes no compiler API). CLI: `bun scripts/tla-manifest.ts hash` prints `linkHash` and `specHash` per spec.
  2. Add `"tla:hash": "bun scripts/tla-manifest.ts hash"` to `package.json` `scripts`.
  3. Write the gate function `checkManifest(root): string[]` (returns failure messages; empty = pass) in `scripts/tla-manifest.ts`. It implements the real-manifest rules below. It returns `[]` when `<root>/specs/tla/manifest.json` does not exist, so todo 3's commit passes before todo 4.
  4. Tests: `test/unit/tla-manifest.test.ts` runs `test/unit/tla-manifest.guards.ts` and one case `real manifest gate` that asserts `checkManifest(ROOT)` is empty. At least 10 cases, at least 3 guards. Rules of `checkManifest`, per spec: recomputed `linkHash` equals the stored one; recomputed `specHash` equals the stored one; the `evidence` file exists, contains both hashes and ends with `RESULT: PASS`; every `knownViolations` entry has its cfg in `configs` with expect `violation:<property>`, the base cfg does not list that property, and the bug number appears in `docs/patch-notes-next.md` or `CHANGELOG.md`. Failure message (one line): `TLA+ 모델과 연결된 코드가 바뀌었습니다: <spec>. docs/tla-models.ko.md의 갱신 절차대로 모델을 확인하고 bun run tla:check를 실행하세요.` Guard cases on a temp root with a fixture manifest and fixture source: a comment-only change keeps the hash; an empty `linkHash` or `specHash` fails `checkManifest`; a whitespace-only change keeps it; tabs replaced by spaces in the method indentation keeps it; a declaration split over several lines (`private\n  async  name (\n a: string,\n)`) keeps it; a type-annotation-only change keeps it; braces inside a string, a template literal with `${ }`, and a regex literal inside the method do not change the extracted range; a call `this.<method>(` elsewhere in the class is not taken as the declaration; a statement change alters the hash; a missing symbol throws `tla_link_missing`; a duplicated symbol throws `tla_link_ambiguous`; evidence ending `RESULT: FAIL` fails the gate.
  5. Mutation watcher `test/mutation/tla-manifest.test.ts` (same shape as todo 1's watcher): random-seed mutants on `scripts/tla-manifest.ts` (drop `minifyWhitespace`, skip a link in the loop, invert the equality, ignore the RESULT line, change the extraction end condition); fail on a survivor.
  Must NOT do: hash whole files; call Java or the network; change `src/` or `host/`; add a dependency.
  Closes: GAP-3
  Parallelization: Wave 1 | Blocked by: - | Blocks: 1, 4, 7
  References: `package.json:58-69`, `tsconfig.json:16`, `src/hub.ts:394` (`export class Hub`), `src/store.ts:463` (`export class Store`), symbols listed above, `test/unit/heavy-slot.guards.ts`, `test/mutation/heavy-slot.test.ts`.
  Acceptance criteria: `bun test test/unit/tla-manifest.test.ts` exits 0 (no real manifest yet, so the real case passes with `[]`).
  QA scenarios: happy - on a fixture root, `bun scripts/tla-manifest.ts hash` prints a 64-hex `linkHash`; failure - on the fixture root, add a statement inside a linked fixture method and see `checkManifest` return the gate message. Evidence `.omo/evidence/tla-rotation/task-3-gate.md`.
  Commit: Y | feat(tla): function-hash module and manifest gate
  Recommended task executor category: deep-low - text extraction and hashing with fixed contracts.

- [ ] 4. First full model check and recorded evidence
  What to do:
  0. Create `specs/tla/manifest.json` from the schema with the MainRotation entry: `tla`, all base and mutant `configs` from todo 2, `knownViolations: []`, `evidence: ".omo/evidence/tla/MainRotation.md"` (set now, so the runner writes there), `linkHash: ""`, `specHash: ""`, and these `links` in order: `src/hub.ts`: `Hub.sendText`, `Hub.prompt`, `Hub.rotateSession`, `Hub.residualTurn`, `Hub.openFreshSession`, `Hub.stopAbandonedSession`, `Hub.compactionFailuresInRow`, `Hub.closeUncertain`, `Hub.finishRetirement`, `Hub.scheduleCloseRecovery`, `Hub.reconcileClose`, `Hub.onOmoStatus`, `Hub.recover`; `src/store.ts`: `Store.rotateThread`, `Store.ackMainInput`, `Store.pendingMainUsers`. Run `bun run tla:hash` to prove every symbol resolves.
  1. Record `df -h ~` and the RSS of large java/bun processes. Run `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run tla:check MainRotation` in a background session with completion monitoring. Record the same measurements after the run.
  2. Base cfg passes and every mutant cfg reports its expected violation: the script records hashes and evidence. Hand "no counterexample" to todo 5.
  3. A mutant cfg passes: the property or the mutant is too weak. Fix the spec within todo 2's rules and rerun. Never change a mutant's expected property to make it pass. If after two spec fixes the mutant still passes, record the property as unmutated with the reason in the mapping file, remove that mutant cfg, and report it in the final report.
  4. The base cfg violates a property: keep the trace in the evidence and hand it to todo 5. Do not change the spec to hide the trace.
  5. A cfg times out: apply todo 2 step 4 once, rerun, record both runs.
  Must NOT do: run TLC outside the heavy slot; run two TLC runs at once.
  Closes: GAP-1, GAP-2
  Parallelization: Wave 3 | Blocked by: 1, 2, 3 | Blocks: 5, 7 (the commit of todo 4 waits for todo 5 when a base violation exists)
  References: todo 1 script; `AGENTS.md` heavy command rule; installation rule 10.
  Acceptance criteria: `.omo/evidence/tla/MainRotation.md` lists every cfg with result = expect and ends `RESULT: PASS`, or a base-cfg violation is handed to todo 5.
  QA scenarios: happy - evidence ends `RESULT: PASS` and `bun test test/unit/tla-manifest.test.ts` passes; failure - in a temp copy, change one statement inside `Hub.closeUncertain` and confirm the same test fails with the gate message; delete the temp copy. No-Java proof: `XDG_CACHE_HOME=$(mktemp -d) ZGW_TLA_JAVA=/usr/bin/false bun test test/unit/tla-manifest.test.ts` -> exit 0 (the gate needs no Java or jar, as in CI `ci.yml` job `unit`). Evidence `.omo/evidence/tla-rotation/task-4-run.md`.
  Commit: Y, only after `.omo/evidence/tla/MainRotation.md` ends `RESULT: PASS`. When the base cfg reports a violation, todo 5 runs BEFORE this commit, and todos 4 and 5 land in one commit after the rerun passes. | feat(tla): MainRotation manifest and first check record
  Recommended task executor category: deep-low - running and interpreting a bounded check.

- [ ] 5. Counterexample handling for base-config violations
  What to do: if todo 4 reports no base-cfg violation, write `.omo/evidence/tla-rotation/task-5-cex.md` with `no counterexample` and stop. Otherwise, for each violated property:
  1. Translate the TLC trace into a sequence of `Hub` calls and fake-engine replies with the fixtures used by `test/unit/rotation-recovery.test.ts`, `test/unit/forced-rotation.test.ts`, `test/unit/rotation-ownership.test.ts`.
  2. Write the sequence as a test file `test/unit/tla-cex-<property>.test.ts` in the working tree. Run it against the unchanged code. Then save it as a patch `.omo/evidence/tla-rotation/cex-<property>.patch` (`git diff --no-index /dev/null test/unit/tla-cex-<property>.test.ts`, with home paths written as `~`) and delete the test file from the working tree, so no commit ever contains a failing test.
  3. The test fails (real bug):
     - On `feat/tla-rotation`, add a bug entry to `docs/patch-notes-next.md` '버그' with the next unused number, title, symptom, cause (확인됨), scope, 담당 미배정, 예정 버전 미정, 상태 미착수, evidence (trace section and test name).
     - Add `{ property, bug, cfg }` to `knownViolations`; create `specs/tla/MainRotation_known_<property>.cfg` with only that property and expect `violation:<property>`; remove that property from the base cfg; rerun todo 4.
     - The bug entry names the patch file as the reproduction; the separate fix work applies it with `git apply` as its first failing test.
     - Report the bug to the operator through `zgw_work_report` with project, number, symptom, cause, impact. The fix belongs to a separate new work.
  4. The test passes (the model is wrong): correct the spec to match the code, record why in the mapping file, rerun todo 4.
  Must NOT do: fix product code; commit a failing test to `feat/tla-rotation`; weaken or delete a property.
  Closes: GAP-5
  Parallelization: Wave 3, inside todo 4 before its commit | Blocked by: 4's check run | Blocks: 4's commit, 7
  References: `docs/patch-notes-next.md` bug section format; `AGENTS.md` patch notes rule; the three test files above.
  Acceptance criteria: either `no counterexample` is recorded, or every base-cfg violation has a bug entry, a committed reproduction patch `.omo/evidence/tla-rotation/cex-<property>.patch` that fails when applied and run (`git apply` in a temp worktree, then `bun test test/unit/tla-cex-<property>.test.ts` exits nonzero), a known-violation cfg and a `knownViolations` entry; `bun test test/unit/tla-manifest.test.ts` passes; no `test/unit/tla-cex-*.test.ts` file is tracked.
  QA scenarios: happy - the record or the entries exist and the gate passes; failure - a temp manifest with a `knownViolations` bug number absent from both docs makes the gate fail. Evidence `.omo/evidence/tla-rotation/task-5-cex.md`.
  Commit: shared with todo 4 when a bug was recorded | feat(tla): MainRotation manifest, check record and counterexample bug <n>
  Recommended task executor category: deep-high - mapping an abstract trace to a real reproduction needs judgment about model fidelity.

- [ ] 6. Documentation, roadmap and rule text
  What to do:
  1. Write `docs/tla-models.md` (English) and `docs/tla-models.ko.md` (Korean, ASD-STE100 style) with the same sections: purpose; install (`brew install openjdk@21`, no link; jar cache and sha256); run (`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run tla:check`); what MainRotation models, its bounds and its simplifications; property list with plain-language meaning; update procedure when the gate fails (read the changed function, update the spec or confirm no modeled behavior changed, run `tla:check`, commit spec + manifest + evidence together); counterexample procedure (todo 5 steps); CI policy (CI never runs TLC; the gate needs no Java; GitHub Actions spend 0); roadmap.
  2. Roadmap, in this order, each with a start condition:
     - 2nd: persona knowledge-folder lock and session-replacement lock handover. Start before persona stage 2 merges into dev. Record the suspected issue as GUESS (not verified): on branch `feat/persona-sessions-59305b88-t6`, `host/omo-bridge/persona-control.ts:70-86` returns false from a release when `.lock.claim` exists, and line 165 does not retry; a leftover `.lock.claim` has no reclaim path; old and new sessions in one bridge process share one pid, so the live-pid check cannot reclaim.
     - 3rd: work-command delivery and restart recovery (`src/work.ts`, work tables in `src/store.ts`). Start after MainRotation has passed in one released version.
     - 4th: heavy-command slots (`host/heavy-slot.ts`). Optional; start only when the slot code changes.
  3. `CHANGELOG.md` `## Unreleased`: one line (what changed; developer impact: changes to linked rotation functions need `tla:check`; no user-visible change; no migration).
  4. `docs/patch-notes-next.md` '개선 예정': improvement 231 (형식 검증 도구 도입 검토, added to dev in 78892a11) already lists TLA+ and its candidates. Do not add a new entry. Add one bullet to 231: "TLA+ 1단계(세션 교체·요약 복구 모델과 test:all 해시 검사) 적용 완료, `docs/tla-models.ko.md` 참고", set 231's 담당 to this work, and keep 231's 상태 as 수정 중 because Alloy and the other TLA+ candidates remain.
  5. `AGENTS.md`: one line: "`specs/tla/manifest.json`에 연결된 함수를 바꾸면 `docs/tla-models.ko.md`의 갱신 절차를 따릅니다."
  Must NOT do: write home absolute paths; turn roadmap items into todos of this plan.
  Closes: GAP-5, GAP-6
  Parallelization: Wave 1 draft, final text after 4 and 5 | Blocked by: - | Blocks: 7
  References: `docs/operator.ko.md` (문서 언어), `AGENTS.md`, `CHANGELOG.md` head, `docs/patch-notes-next.md` sections, the persona references above.
  Acceptance criteria: both doc files exist with the same number of `#` headings; `git grep -nE '/(Users|home)/[a-z]' -- docs/tla-models*.md specs scripts/tla-*.ts .omo/evidence/tla .omo/evidence/tla-rotation` returns nothing.
  QA scenarios: happy - heading counts are equal; failure - the grep above finds a planted home path in an uncommitted temp copy (delete the plant). Evidence `.omo/evidence/tla-rotation/task-6-docs.md`.
  Commit: Y | docs(tla): model checking guide, roadmap and changelog
  Recommended task executor category: writing - bilingual documentation.

- [ ] 7. Integration gates
  What to do:
  1. Merge the latest `origin/dev` into `feat/tla-rotation`. If dev moved, inspect the delta; if a linked function changed, rerun todo 4.
  2. Run `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` (includes the security check and the new gate).
  3. Run `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation tla-` with a fresh random seed. Record seed, mutants and survivors in `.omo/evidence/tla-rotation/task-7-mutation.md`. Zero survivors, or each survivor listed as an equivalent mutant with a reason.
  4. Count new test cases and guard cases; confirm guard share >= 0.2; record the counts.
  5. Clean up temp dirs and background sessions this work created; keep the jar cache and all evidence.
  Must NOT do: force-push; continue with a failing gate.
  Closes: GAP-1..GAP-6 (integration proof)
  Parallelization: Wave 4 | Blocked by: 3, 4, 5, 6 | Blocks: F1-F4
  References: `AGENTS.md` branch rules; `docs/operator.ko.md` main 반영 규칙.
  Acceptance criteria: test:all exit 0; mutation evidence with seed and zero unexplained survivors; guard share >= 0.2.
  QA scenarios: happy - all gates exit 0; failure - in a temp copy, a changed manifest `linkHash` makes `bun test test/unit/tla-manifest.test.ts` fail (record, delete the copy). Evidence `.omo/evidence/tla-rotation/task-7-gates.md`.
  Commit: Y (evidence) | test(tla): integration gate evidence
  Recommended task executor category: unspecified-high - integration across gates and branch rules.

- [ ] 8. Dev merge after the final wave and the user's okay
  What to do: after F1-F4 approve, present the results to the operator and wait for an explicit okay through the question tool (`required: true`, `waitForAnswer: true`). Then merge `feat/tla-rotation` into `dev` with a merge commit, author `owen-ever <215776236+owen-ever@users.noreply.github.com>`, and push `dev`. Verify `git log origin/dev -1`.
  Must NOT do: merge before the okay; create a PR to main; bump a version; publish.
  Closes: delivery of GAP-1..GAP-6 to dev
  Parallelization: after the final wave | Blocked by: F1-F4, user okay | Blocks: -
  References: `AGENTS.md` branch rules.
  Acceptance criteria: `origin/dev` contains the merge commit.
  QA scenarios: happy - `git branch -r --contains <merge sha>` lists `origin/dev`; failure - without the okay, no merge happens (the question stays open). Evidence `.omo/evidence/tla-rotation/task-8-merge.md`.
  Commit: Y | merge commit into dev
  Recommended task executor category: quick - a single merge after recorded gates.

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
- [ ] F1. Plan compliance audit
  Check every Must have and Must NOT have against `git diff origin/dev...feat/tla-rotation --stat` (no `src/`, `host/`, `.github/`, dependency or `bun.lock` changes).
- [ ] F2. Code quality review
  Review `scripts/tla-check.ts`, `scripts/tla-manifest.ts`, guards, tests and watchers for error handling, temp cleanup, redaction and limits.
- [ ] F3. Real manual QA
  Run `bun run tla:hash` and `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run tla:check MainRotation` once; compare with the recorded evidence.
- [ ] F4. Ideal-state fidelity
  Check IS-1..IS-6 one to one against the evidence in ## Success criteria; a shortfall becomes a new numbered todo.

## Commit strategy
- One unit branch `feat/tla-rotation` from `origin/dev`. Commits in merge order: todo 3; todo 1; todo 2; todo 4 (manifest + passing evidence, plus todo 5's bug entry, known-violation cfg and patch when a bug was found); todo 6; todo 7 evidence; todo 8 merge. Each commit passes `bun test test/unit/tla-*.test.ts` and contains no home absolute path. Author `owen-ever <215776236+owen-ever@users.noreply.github.com>`.
- Counterexample reproductions (todo 5) are kept only as patch files under `.omo/evidence/tla-rotation/`; no branch or commit contains a failing test.
- This plan lives on `plan/tla-plus` and is not merged into dev.

## Success criteria
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 2, 4, 5 | todo 4 happy: base cfg pass; todo 5 known violations recorded | `.omo/evidence/tla/MainRotation.md`, `.omo/evidence/tla-rotation/task-4-run.md`, `task-5-cex.md` |
| IS-2 | 2, 4 | todo 4: every mutant cfg reports its expected violation; mapping lists unmutated properties with reasons | `.omo/evidence/tla/MainRotation.md`, `.omo/evidence/tla-rotation/task-2-mapping.md` |
| IS-3 | 3, 4 | todo 3 guards (comment/whitespace keep hash, statement changes it), todo 4 no-Java proof and failure scenario | `.omo/evidence/tla-rotation/task-3-gate.md`, `task-4-run.md` |
| IS-4 | 1, 7 | todo 1 happy and failure runs; todo 7 test:all and mutation through heavy slots | `.omo/evidence/tla-rotation/task-1-toolchain.md`, `task-7-gates.md`, `task-7-mutation.md` |
| IS-5 | 5, 6 | todo 5 record; docs counterexample section | `.omo/evidence/tla-rotation/task-5-cex.md`, `task-6-docs.md` |
| IS-6 | 6 | roadmap section in both languages | `.omo/evidence/tla-rotation/task-6-docs.md` |
