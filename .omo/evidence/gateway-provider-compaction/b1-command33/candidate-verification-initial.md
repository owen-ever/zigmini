# Command33 revision7 후보 검증 (읽기 전용)

Work 784504a7, command33. 기준 커밋 `f85e76382b8f0a5b77582cb0d51f6af7a1282416`.
이 문서는 최종 원 reviewer 후속 판정이 아닙니다. 원본 `final-review-01.md`의 REJECT는 그대로입니다.
부모가 최신 dev `test:all`, 새 전체 mutation, 고정 보안/history 검사, 원 reviewer 후속을 따로 실행해야 합니다.

## 판정

| 대상 | 판정 |
| --- | --- |
| 패키지 단계 (actual `.7`, manifest, 설치 smoke) | **confirmed** |
| 게이트웨이 단계 (actual native `.7` 이벤트 증명) | **needs-fix** |

## 패키지 단계: confirmed

근거는 `-package/.omo/evidence/gateway-provider-compaction/b1-command33/`의 `package-DoneClaim.md`, `candidate7.json`, `package-source-packet.json`, `package-commands.json`입니다.

1. 실제 후보 `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.7`이 존재합니다. `.6`도 존재합니다.
2. `candidate7.json`: 열 패치(`fullChain` 10개), manifest 61개 파일, `previousNinePatchesByteIdentical: true`. idle 패치 SHA256은 `26ffafea...e1afa8`입니다. 이전 아홉 패치는 byte 동일합니다.
3. 준비 완료 트리 `1fd985e3...eba`와 launcher graph `b238c2d4...d75f`(1745 노드, 5915 edge)가 기록되어 있습니다. 빌드 직후 해시와 준비 파일 두 개의 전후 해시를 분리했습니다.
4. `.6`/`.5`/pristine의 전후 트리 해시가 같습니다. `.6` 보존이 확인됩니다.
5. `.6`→`.7` 차이는 소스 여섯 파일(compaction `index.js`, `speculative.js`/`.d.ts`, `agent-session.js`/`.d.ts`, `extensions/types.d.ts`)의 입출력 해시로 한정됩니다. 그 밖의 prepared 내용 차이는 0입니다.
6. 설치 smoke: `smokeEngine`이 exit0이고 handshake, session open, probe, close가 통과합니다. current link는 만들지 않았고 provider 호출은 0회입니다.
7. 검사 receipt: package/revision/install 37개 통과, `bun run typecheck` exit0, `git --no-pager diff --check` exit0.
8. 직접 확인: 패키지 worktree와 runtime worktree 모두 `git --no-pager diff --check` exit0입니다(이번 검증에서 실행). 두 worktree HEAD는 모두 기준 커밋입니다.
9. source packet 다섯 파일의 SHA256을 packet, 패키지 worktree, runtime worktree에서 각각 다시 계산했습니다. 세 값이 모두 같습니다.
   - manifest `03d28eec...3c76`, README `85b989b1...8359`, fixture `.ts` `2a3e8f0a...8110`, `.hashes.json` `917574e0...abb1`, guards `56a92cd3...adf6`.
10. 승인되지 않은 소스/버전 변경은 없습니다. 패키지 worktree 변경은 위 다섯 파일뿐입니다. 공개 버전과 설치 engine, current link, 서비스는 건드리지 않았습니다.
11. 정리: `/tmp/zgw-c33-package-784504a7`와 stock clone이 제거되었고 `-package`의 node_modules link도 제거되었습니다.

참고(차단 아님): 패키지 쪽에 빈 디렉터리 `/tmp/zgw-c33-package-security-xtxJCM`가 남아 있습니다. 소유자가 불분명하여 삭제하지 않았습니다.

## 게이트웨이 단계: needs-fix

핵심 문제는 actual `.7` native 성공 증명이 없다는 것입니다.

1. **인수 문서 누락.** 요청된 `gateway-DoneClaim.md`와 `gateway-result.json`이 `-runtime` 증거 폴더에 없습니다(`ls` 결과 No such file). 따라서 handoff가 완결되지 않았습니다.
2. **native 실행에 성공 기록이 없습니다.** `gateway-commands.json`에서
   - attempt01: exit1, 11개 실패(후보 디렉터리를 실행 파일로 지정한 오류, `gateway-attempt01-failure.txt`).
   - attempt02(`mon_YZD2Z60K5N1VXEA6`): `exitCode: null`로 종료 증거가 없습니다.
   - `native/task-7-failure/native-idle-success-failure.json`: 오류 `The operation timed out.`. 관찰 frame은 `agent_settled`와 `compaction_start` 뿐이고 terminal(end)이 없습니다. 전송된 notice는 `compaction-started`(대화 내용을 요약하고 있습니다...)입니다. 이는 B1이 막으려는 사용자 대기 notice가 실제 native idle 경로에서 나왔을 가능성을 보여 주지만, 이 파일만으로 원인은 확정할 수 없습니다(추정). 원인 조사 또는 재실행이 필요합니다.
3. **exit0 증거는 in-process입니다.** `genuine-typecheck-and-actual7-source-guards`(`mon_Z0WM4PPFHWXT8DHS`)는 exit0, 109 통과, `tsc --noEmit` exit0입니다. 그러나 이 명령은 합성 경계에서 실제 `.7` 소스 본문을 실행하는 in-process 검사이고 `IDLE_BASELINE=1`로 idle 패치 재적용만 건너뜁니다. native CLI 실행이 아닙니다. 계획서 게이트("actual idle-produced start/end가 실제 Hub/Watcher에 도달, 저장/전송 wait notice 0, manual/blocking/중복 terminal 유지")를 충족하지 않습니다.
4. 저장/전송 건수 기록(finite frame/count)이 성공 receipt로는 없습니다. 있는 것은 위 실패 기록과 `ownership-observed-*.json`(실패 후 terminal 두 개, 게이트웨이 compaction running/failed/running/completed)뿐입니다. 이 파일은 성공 증명이 아닙니다.
5. **정리 미완료.** `-runtime`에 `node_modules` symlink(`~/Developer/zigmini-gateway/node_modules`로 연결)가 남아 있고, `/tmp/zgw-c33-runtime-784504a7`(agent/home/memory/tmp)도 남아 있습니다. attempt02의 종료 상태와 heavy 슬롯 해제도 확인할 수 없습니다.
6. 런타임 소스 변경(`test/fixtures/compaction-runtime-model.ts`, `inbox-server.ts`, `test/runtime/compaction-gateway.test.ts` 등 +229/-28)은 미커밋이며 `git --no-pager diff --check`는 exit0입니다. 그러나 native 성공 증명이 없어 manual/blocking/dedupe/watcher 대조군 유지를 native 수준에서 확인하지 못했습니다. in-process 단위 결과(109개 중 watcher, preservation 항목)만 있습니다.

필요한 수정: attempt02 timeout 원인을 확인하고(native idle 성공에서 `compaction_end`가 오지 않은 이유), 실제 `.7` native 실행을 exit0으로 완료한 뒤 `gateway-DoneClaim.md`, `gateway-result.json`, 저장/전송 건수, 정리 기록을 제출해야 합니다.

## 증거 재사용 경계

`.6` 실제 provider/UI 증거는 provider, summary, model, prompt, transport, acceptance가 byte 동일한 경로의 기존 결과로만 재사용합니다. 이를 `.7` live 실행이라고 부르지 않습니다. 새 idle 메타데이터의 gateway 분류는 `.7` native 증명이 필요하며 현재 없습니다.

## 이번 검증에서 하지 않은 일

소스 수정, 커밋, 재실행(통과한 테스트 포함), native/heavy/full/provider 실행, 정리 삭제를 하지 않았습니다. LSP는 사용할 수 없었습니다(패키지 handoff 기록 기준). 이번 세션에서 새로 typecheck를 실행하지 않았고 handoff의 exit0 기록과 `gateway-checks-output.txt` 말미(`tsc --noEmit`, `C33_CHECKS_EXIT=0`)를 읽었습니다.
