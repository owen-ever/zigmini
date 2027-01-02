# 버그 1078: 개발자 도구가 없는 맥의 터미널에서 지그미니의 Git 쓰기

- 원인(확인됨, 코드와 재현): `src/cli/main.ts`는 `Bun.which("git") === null`일 때만 지그미니의 Git을 썼습니다. 개발자 도구가 없는 맥에도 `/usr/bin/git`이 있어서 이 조건은 참이 되지 않습니다.
- 고침: 맥에서는 `gitWorks`로 판단합니다. 그 밖의 운영체제(윈도우, CI의 리눅스)의 조건은 그대로입니다.
- 한계: **sandbox로 흉내 낸 결과입니다. 개발자 도구가 정말 없는 맥에서는 보지 않았습니다.** 윈도우 PC에서는 다시 보지 않았습니다. 맥이 아닌 시스템은 모두 같은 조건을 쓰므로, 맥에서 `process.platform`만 `linux`로 바꿔 그 조건을 확인했습니다.

## 재현 명령

저장소 루트에서 실행합니다. sandbox 프로필은 `/usr/bin/git` 실행과 개발자 도구 읽기를 막습니다. 그래서 애플의 창은 열리지 않습니다.

```sh
env -u DEVELOPER_DIR bash .omo/evidence/late-programs-368049e6/git-1078/repro.sh
```

## 수정 전 출력

```text
warning: templates not found in /Applications/Xcode.app/Contents/Developer/usr/share/git-core/templates
xcode-select -p exit=2
Bun.which(git)=/usr/bin/git
== zigmini merge-check --repo <tmp>/repo --tested HEAD --target dev
merge-check: EPERM: operation not permitted, posix_spawn 'git'
exit=2
own Git used: no
== zigmini scan <tmp>/repo --scope tracked
Scan error: scan_input_failed
SECURITY_FINDING_COUNTS null
SECURITY_SCAN_SUMMARY {"type":"summary","status":"not_scanned","didScan":false,"source":null,"revision":null,"freshness":null,"counts":null,"error":"scan_input_failed","probe":null,"allowedRepo":null,"hashes":null}
exit=2
own Git used: no
```

## 수정 후 출력

```text
warning: templates not found in /Applications/Xcode.app/Contents/Developer/usr/share/git-core/templates
xcode-select -p exit=2
Bun.which(git)=/usr/bin/git
== zigmini merge-check --repo <tmp>/repo --tested HEAD --target dev
MERGE_CHECK_SUMMARY {"verdict":"same","files":0,"docs":0,"code":[],"versions":[],"docTests":[],"tests":[]}
다시 시험하지 않아도 됩니다. dev 머지 전 zigmini scan은 그대로 합니다.
exit=0
own Git used: yes
== zigmini scan <tmp>/repo --scope tracked
Warning: using the legacy private list; import it into the security baseline.
SECURITY_FINDING_COUNTS {"total":0,"byRule":{}}
SECURITY_SCAN_SUMMARY {"type":"summary","status":"complete","didScan":true,"source":"legacy-list","revision":null,"freshness":"unchecked_offline","counts":{"total":0,"byRule":{}},"error":null,"probe":{"reason":"connection_error","status":null,"code":"ECONNREFUSED","startMs":63.6,"connectMs":null,"responseMs":null,"elapsedMs":2.9},"allowedRepo":0,"hashes":"absent"}
exit=0
own Git used: yes
```

## 실행 시간

`zigmini --version`을 수정 전 사본과 수정 후 사본에서 번갈아 20회씩 실행한 중앙값입니다. 개발자 도구가 있는 이 맥에서 쟀습니다.

| PATH | 수정 전 | 수정 후 |
| --- | --- | --- |
| `/usr/bin:/bin` (애플의 git, `xcode-select -p`를 부름) | 39.4 ms | 42.8 ms |
| git이 없는 폴더 | 40.6 ms | 40.3 ms |

## 새 가드와 검사 결과

가드는 `test/unit/own-git.guards.ts`의 터미널 가드(1077)를 넓힌 것입니다. 맥에서는 개발자 도구가 없는 맥(sandbox), 있는 맥(애플의 git을 그대로 씀), 맥이 아닌 시스템의 조건(PATH에 git이 없으면 지그미니의 Git, 있으면 그 git)을 더 봅니다. 맥이 아니면 개발자 도구의 두 사례는 실행하지 않고 `NOT RUN` 줄을 출력합니다.

처음에는 이 조건을 `win32`로 흉내 냈고, 뮤테이션 하나(`Bun.which("git") === null`을 뒤집음, 시드 1236813119)가 살아남았습니다. 맥에서는 지그미니의 Git을 윈도우 경로로 찾지 못해 결과가 같았기 때문입니다. 경로 모양이 같은 `linux`로 바꾸고 두 경우를 모두 보게 고쳤습니다. 같은 변이는 이제 `merge-check on PATH <tmp>/empty on another system`에서 잡힙니다.

| 실행 | 명령 | 결과 |
| --- | --- | --- |
| 수정 후 | `bun run heavy test --clean-env -- bun test test/unit/own-git.test.ts` | 7 pass, 0 fail |
| 옛 줄(임시 사본) | `bun run heavy test --clean-env -- sh -c 'bash .omo/evidence/late-programs-368049e6/git-1078/old-line.sh; bun run typecheck; echo typecheck-exit=$?'` | 6 pass, 1 fail, exit 1 |
| 타입 검사 | 위 명령의 `bun run typecheck` | exit 0 |

옛 줄의 실패 줄:

```text
AssertionError: merge-check on PATH /usr/bin:/bin without developer tools: merge-check: EPERM: operation not permitted, posix_spawn 'git'
```

옛 줄 확인은 원본 파일을 되돌리지 않고, 수정 전 커밋의 `main.ts`를 넣은 임시 사본에서 했습니다.

## 확인하지 못한 것

- 개발자 도구가 정말 없는 맥에서의 실행과, 애플의 창이 뜨는지 여부.
- 윈도우 PC에서의 실행. 그 조건은 1077에서 진짜 윈도우로 확인한 것과 같습니다.
