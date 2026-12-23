# OMO 5.1.174 - 5.1.188 changelog 분류 (cl-omo-c)

- 범위: `omo-188:CHANGELOG.md` 8-239행(`[5.1.188]`부터 `[5.1.174]`까지)
- 항목 수: CHANGELOG 최상위 bullet 48건 + 릴리스 글의 Pin 줄 9건 = 57건
- 표 행 수: 57행
- 빈 버전: 5.1.185, 5.1.186은 절이 없습니다. 5.1.180은 bullet 없이 Pin 줄만 있습니다.
- 출처: 릴리스 글 `SCRATCH/dl/omo-releases-5.1.165-188.md`의 `###` 아래 bullet 가운데 CHANGELOG에 없는 제품 항목은 없었습니다. 나머지는 commit 목록이었습니다.
- 표시: 패치 파일 겹침은 PR 파일 목록과 `SCRATCH/maps/filemap.json`으로 봤습니다. hunk 수준 충돌은 확인하지 않았습니다.

## 요약

주 분류별 개수: A 13, B 2, C 0, D 9, E 33 (합 57). C는 주 분류로는 없고 보조 분류 [C]로만 있습니다.

주요 위험입니다.

1. 5.1.188은 npm에 없습니다. 게이트웨이는 npm에서 `omo-ai@버전`을 설치합니다(`src/engine/install.ts:162`). #17767은 `install.sh` 채널만 고칩니다. 확인됨(코드 줄), npm 중단은 공통 컨텍스트의 사실입니다.
2. Pin된 senpi 변경이 `core/agent-session.ts`를 여러 번 바꿉니다(#9467, #9477, #9491, #9427, #9508, #9518). 이 파일은 압축, `settle-order`, `fallback-restore`, 격리 패치가 함께 고칩니다. 파일 겹침은 확인됨, hunk 충돌은 추정입니다.
3. Opus 5.6은 상류에 들어왔습니다(`opus-5-6`, `category-models`의 Opus 부분). Sonnet 5.6은 `senpi-188` catalog에는 있지만 OMO 5.1.188의 `claudeSonnet`은 `claude-sonnet-5-5`입니다(`omo-188:packages/model-core/src/latest-models.ts`). `category-models`의 Sonnet 부분은 남습니다. 확인됨.
4. 압축 동작이 바뀝니다. 그림 크기 제한(#9491), 압축 모델 제한(#6175), six-slot 압축(#9268)입니다. `compaction-port`, `compaction-long-context`, `provider-failover`와 맞춰 봐야 합니다. #9491 파일 겹침은 확인됨, 나머지는 추정입니다.
5. task host 취소와 복구가 여러 번 바뀝니다(#17477, #17617, #17639, #17643, #17699). `detached-child-answer`, `run-resume-repeat`가 고치는 `omo-task.js`입니다. 같은 파일 변경은 확인됨, hunk 충돌은 추정입니다.
6. 운영자가 보는 기본값이 바뀝니다. 새 세션의 Daily · Normal이 Opus 5.6을 먼저 쓰고, 같은 모델 대기가 5분으로 제한됩니다(`retry.maxSameModelWaitMs`). 항목 근거는 확인됨, 게이트웨이 main 세션에 적용되는지는 추정입니다.

## 항목 표

| 버전 | PR·이슈 번호 | 항목(한 줄 요약) | 분류 | 근거(겹치는 패치 이름, 게이트웨이 파일:줄, 또는 무관 이유) |
|---|---|---|---|---|
| 5.1.188 | #17770 | Pin senpi 2026.12.23-4: 거절 뒤 재열기 오류, 사진 세션 오류, 큐 메시지 상태·재큐, `retry.maxSameModelWaitMs`(기본 5분), Windows bash, Opus 5.6 prompt (릴리스 글) | A [C, D] | #9427(`opus-5-6`, `table-model-missing`, `thinking-scope`), #9508(`compaction-original`), #9518, #9493, #9487(`command-keeper`, `agent-isolation-t13`)가 패치 파일 `agent-session.ts` 등을 바꿉니다. 큐 상태 계약: `src/engine/session-activity.ts:18` |
| 5.1.188 | #17767 #17766 | npm 중단 중에도 `install.sh` 설치 채널이 새 릴리스를 받도록 승격합니다 | E [D] | 릴리스 워크플로만 바뀝니다. 게이트웨이는 npm에서 `omo-ai@버전`을 받습니다(`src/engine/install.ts:162`). 그 경로는 이 수정의 도움을 받지 않습니다 |
| 5.1.188 | #17765 | recall 저장소의 비정상 항목을 Windows에서도 알립니다 | E | Windows 전용 보고입니다 |
| 5.1.187 | #17734 | Pin senpi 2026.12.22-10: 그림 많은 압축, turn 끝 직후 메시지, 멈춘 extension handler(60초), 압축 모델 제한(#6175) (릴리스 글) | A [C, D] | #9491(`compaction-port`, `compaction-recovery`, `compaction-original`, `compaction-original-payload`), #9467(`settle-order`), #9477(`agent-isolation-t09`, `t17`), #9459(`extra-usage-release`), #9484(`provider-port`, `rpc-login`, `rpc-port`). `get_auth_providers`: `src/accounts/service.ts:700`, `src/engine/install.ts:257`. `compaction_end`: `src/hub.ts:4105` |
| 5.1.187 | #17713 | Pin senpi 2026.12.22-8: Windows 내장 bash, 터미널 크기 조정, Windows 프로세스 정리 (릴리스 글) | E | Windows와 터미널 UI입니다 |
| 5.1.187 | #17748 #17746 | 큰 memory의 note 본문을 RAM 대신 디스크에 두어 메모리를 줄입니다 | D | recall 코드(`memory-core/src/recall`) 변경입니다. `memory-receipts`의 추정 계산과는 다른 기능입니다(추정). `omo.js`와 `omo-memory-palace.js`는 다시 빌드됩니다 |
| 5.1.187 | #17718 | standalone `omo`의 stable 채널은 stable로 승격된 릴리스만 받습니다 | E [D] | 게이트웨이는 `omo update`를 쓰지 않고 버전을 지정해 설치합니다(`src/engine/install.ts:162`) |
| 5.1.187 | #17699 | task host가 닫힌 세션의 취소가 30초까지 기다리던 문제를 고칩니다 | A [D] | `detached-child-answer`, `run-resume-repeat`와 같은 `omo-task.js`의 task host 자식 생명주기입니다. 원본은 `session-close-proof.ts`입니다. hunk 충돌 여부는 추정입니다 |
| 5.1.187 | #17538 #17537 | github 스킬의 `pr.merge`가 `MERGE_FREEZE`와 `merge-guard`를 지킵니다 | E | 상류 저장소 운영용 스킬 기능입니다. 게이트웨이 사용처를 확인하지 않았습니다 |
| 5.1.184 | #17261 | Senpi, omowright, TypeScript, Bun 도구 의존성을 새로 고칩니다 | A [E] | `agent-isolation-t10`: #17261이 `packages/lsp-daemon/src`(`ipc-protocol.ts`, `lock.ts`, `proxy.ts`, `version-reap.ts`)를 바꿉니다. 패치 대상은 `lsp-daemon/dist/cli.js`입니다. hunk 충돌은 추정입니다 |
| 5.1.184 | #17263 #17261 | 개발 설치에서 js-yaml 5의 타입 선언을 씁니다 | E | 개발 의존성입니다 |
| 5.1.183 | #17689 | Pin senpi 2026.12.22-7: Windows timeout, shell 선택, 종료 오류, 긴 `eval` 호출이 turn을 잡지 않음 (릴리스 글) | A [D] | #9413이 `run-eval-cell.ts`를 바꿉니다(`agent-isolation-t07`, `t19`) |
| 5.1.183 | #17691 | 취약점 공지가 있는 의존성을 올립니다 | E | 의존성 버전만 바뀝니다. 엔진 동작 계약은 확인하지 않았습니다 |
| 5.1.183 | #17649 | macOS computer-use backend가 창의 Space 위치를 알립니다 | E | 아직 등록하지 않은 backend입니다 |
| 5.1.183 | #17643 | 취소 확인 중에도 `closeGraceMs` 동안 확인을 보존합니다 | A [D] | `detached-child-answer`, `run-resume-repeat`와 같은 `omo-task.js`의 task host 생명주기입니다. `host-session-cancel-driver.ts`, `handle*.ts` 등 20여 개가 바뀝니다. hunk 충돌은 추정입니다 |
| 5.1.183 | #17641 | memory의 `pre-commit`, `commit-msg` hook이 검사할 수 없으면 거부합니다 | D | 운영자가 memory 저장이 거부되는 것을 볼 수 있습니다 |
| 5.1.183 | #17639 | daemon이 세션 부재를 증명하면 취소를 확정합니다 | A [D] | `run-resume-repeat`, `detached-child-answer`와 같은 task host 자식 처리입니다(`omo-task.js` 재빌드, #17639). hunk 충돌은 추정입니다 |
| 5.1.182 | #17646 | Pin senpi 2026.12.22-5: Claude Opus 5.6 prompt, fallback 체인, 기본·추천 Anthropic 모델 (릴리스 글) | B [A, C, D] | `opus-5-6` 흡수 후보입니다. #9396이 `anthropic.json`, `prompt-cache-ttl.ts`, `matchers.ts`, `retry-fallback/settings.ts`를 바꿉니다(`sonnet-5-6`, `table-model-missing`도 겹침). 모델 id 시험: `test/contract/category-models.contract.test.ts:20` |
| 5.1.182 | #17635 | `ast-grep-mcp` 시험용 자식의 pid 표시를 원자적으로 씁니다 | E | 시험 지원 파일만 바뀝니다. `agent-isolation-t10`의 `ast-grep-mcp/cli.js`는 영향이 없다고 봅니다(추정) |
| 5.1.182 | #17628 | 압축과 재열기 뒤에도 `plan-consultant`, `plan-reviewer` gate 상태를 유지합니다 | D | `omo-task.js`가 바뀌지만 패치한 기능이 아닙니다. 게이트웨이 계약 시험이 `plan-reviewer`를 부릅니다(`test/contract/agent-skill-workspace.contract.test.ts:125`) |
| 5.1.182 | #17621 | release 상태 조정기를 상태 기계로 통합합니다 | E | 릴리스 도구입니다 |
| 5.1.182 | #12252 | TUI 옆 패널이 claude CLI 계정의 Claude 사용량을 다시 보여 줍니다 | E | 터미널 옆 패널(`omo-side-panel.js`)만 바뀝니다 |
| 5.1.182 | #17626 | `unspecified-high`, `visual-engineering`, agent 체인, Daily · Normal이 Opus 5.6을 먼저 씁니다 | B [A, C, D] | `category-models`의 Opus 5.6 부분과 같은 일입니다. 5.5가 바로 뒤에 남습니다. `table-model-missing`, `opus-5-6`도 겹칩니다. Sonnet 5.6은 상류 표에 없습니다. 게이트웨이 시험 `test/contract/category-models.contract.test.ts:20` |
| 5.1.182 | #17626 | Daily · Heavy가 Opus 5.6 xhigh로 시작하고 Fable 5.2, 5.1이 뒤를 잇습니다 | D | model profile 기본값이 바뀝니다. 게이트웨이 `src`에서 profile 이름 사용처는 찾지 못했습니다 |
| 5.1.181 | #17617 | 전송 복구 중 취소한 task의 host 점유를 해제한 뒤 취소로 끝냅니다 | A [D] | `run-resume-repeat`, `detached-child-answer`와 같은 `handle-recovery.ts`, `handle-reattach.ts` 흐름입니다(`omo-task.js`). hunk 충돌은 추정입니다 |
| 5.1.180 | #17612 | Pin senpi 2026.12.22-2: thinking 복구와 fallback, 강제 tool_choice 오류 재시도, 모델 catalog 갱신 (릴리스 글) | A [D] | #9387이 `agent-session.ts`를 바꿉니다(`compaction-port`, `fallback-restore` 등). #9299는 `anthropic-messages.ts`이며 패치와 겹치지 않습니다 |
| 5.1.179 | #17608 | OpenCode 플러그인의 자동 업데이트 검사를 고칩니다 | E | OpenCode 전용입니다 |
| 5.1.178 | #17593 | team QA 격리와 member liveness 시험 경로를 고칩니다 | E | QA 도구입니다. `member-liveness` 확인 문구의 제품 영향은 확인하지 않았습니다 |
| 5.1.177 | #17592 | Pin senpi 2026.12.21-13: 압축 readonly 오류 수정, `~/.omo` 아래 `ls`·`find`·`grep` 허용 (릴리스 글) | A [D] | #9385가 `session-manager.ts`를 바꿉니다(`compaction-original`) |
| 5.1.177 | #17594 | release 착지를 auto-revert에서 보호합니다 | E | 릴리스 도구입니다 |
| 5.1.177 | #17590 | CI의 macOS 작업 직렬화와 오래된 run 취소입니다 | E | CI 설정입니다 |
| 5.1.176 | #17490 | Windows custody-log 정리 경합을 고칩니다 | E | Windows 전용입니다 |
| 5.1.175 | #17585 | Pin senpi 2026.12.21-11: six-slot 압축, `todo` 도구 축소, 빈 `--system-prompt` 처리(21-8에서 21-11까지) (릴리스 글) | A [D] | senpi changelog의 six-slot 압축(#9268)과 압축 추정 변경은 `compaction-port` 등 압축 패치 영역입니다. 파일 단위 겹침은 추정입니다 |
| 5.1.175 | #17580 | reflection, dream 자식은 자기 worktree에만 씁니다 | D | `write`, `edit`, `apply_patch`가 제한되고 API가 없으면 거부합니다. `child-engine`으로 이 자식이 패치 엔진을 쓰므로 새 엔진에서 확인이 필요합니다(추정) |
| 5.1.175 | #17575 | 중간에 죽은 memory worktree 교체를 복구해 이후 쓰기를 막지 않습니다 | D | memory 저장 동작이 바뀝니다 |
| 5.1.174 | #17541 | Pin senpi 2026.12.21-5(PR 제목은 21-7): compaction 실패 뒤 해제, `set_model` 지연, 요약 fallback (릴리스 글) | A [C, D] | #9316, #9320이 `agent-session.ts`를 바꿉니다(`compaction-recovery`, `provider-failover`, `fallback-restore` 관련). `compaction_end`: `src/hub.ts:4105`, `src/work-watch.ts:991` |
| 5.1.174 | #17543 | formatter 실패가 새 편집을 덮어쓰지 않습니다 | D | `omo.js`의 formatter component입니다. 패치한 기능이 아닙니다 |
| 5.1.174 | #17485 | foreground 세션이 자기 큐를 한 번의 turn으로 받습니다 | D | thread wake component(`omo.js`, `omo-wake.js`)입니다. `agent-isolation-t16`의 thread 도구와 다른 부분이라고 봅니다(추정) |
| 5.1.174 | #17477 | 취소 이벤트가 오면 전송 복구를 바로 멈추고 늦게 열린 세션을 닫습니다 | A [D] | `run-resume-repeat`, `detached-child-answer`와 같은 `omo-task.js` 복구 흐름입니다. hunk 충돌은 추정입니다 |
| 5.1.174 | #17554 #17548 #16635 | macOS q3 probe의 전달 판정을 고칩니다 | E | computer-use QA입니다 |
| 5.1.174 | #17553 | computer benchmark가 lease 복원을 채점합니다 | E | benchmark 도구입니다 |
| 5.1.174 | #17552 | Windows lease 채점을 분리합니다 | E | Windows QA입니다 |
| 5.1.174 | #17551 | Python computer-use helper가 불확실한 전달에서 멈춥니다 | E | computer-use입니다. 게이트웨이 사용처를 찾지 못했습니다 |
| 5.1.174 | #17549 | observation 안정화가 마감 초과를 pending으로 알립니다 | E | computer-use입니다 |
| 5.1.174 | #17391 #17547 | team 확인 대기 검색을 증분 방식으로 바꿉니다 | E | 성능 변경입니다. `omo-member.js`는 패치 대상이 아닙니다 |
| 5.1.174 | #17546 | memory 대기 polling을 watcher 방식으로 바꿉니다 | E | 성능 변경입니다 |
| 5.1.174 | #17512 #17540 | 사용자 입력 뒤에 오래된 ulw-loop 자동 계속이 되살아나지 않습니다 | D | ulw-loop를 쓰면 보이는 동작입니다. `omo.js`의 `ulw-loop` component입니다 |
| 5.1.174 | #17375 | macOS doctor가 화면 잠금을 정확히 알립니다 | E | computer-use 진단입니다 |
| 5.1.174 | #17357 | 창 캡처에서 lease 밖 포인터를 숨깁니다 | E | computer-use입니다 |
| 5.1.174 | #17496 | eval 셀에서 동의 확인을 거친 `computer` helper를 쓸 수 있습니다(기본 꺼짐) | E [D] | 기본 비활성입니다. `agent-isolation-t07`, `t19`의 eval 제한과의 관계는 main 확인 항목입니다 |
| 5.1.174 | #17488 | Windows 가상 데스크톱 판정 seam입니다 | E | Windows 전용이며 아직 호출하지 않습니다 |
| 5.1.174 | #17364 | macOS 화면 기록 권한 변화를 알립니다 | E | computer-use입니다 |
| 5.1.174 | #17370 | macOS 입력 probe에 대조 클릭을 요구합니다 | E | QA probe입니다 |
| 5.1.174 | #17362 | probe가 원래 Space로 돌아왔는지 확인합니다 | E | QA probe입니다 |
| 5.1.174 | #17362 | `spaces-live` workflow 선택지를 분리합니다 | E | CI 설정입니다 |
| 5.1.174 | #17355 | computer use가 소유할 때만 원래 창과 Space를 복원합니다 | E | computer-use입니다 |
| 5.1.174 | #17354 | 실패한 동작 뒤 다시 관찰하기 전에는 입력을 막습니다 | E | computer-use입니다 |

### 표 밖: bullet이 아닌 단락

항목 정의(최상위 bullet)에 들지 않아 행으로 세지 않았습니다. 운영에 관련된 것만 적습니다.

- 5.1.183 memory reflection의 macOS `EPERM`(`~/.omo/engine-trust`) 수정(#17684): D입니다. 일시 중지된 자동 reflection이 6시간 뒤 다시 시도합니다. 바로 시도하려면 `/reflect`를 씁니다.
- 5.1.174의 import 지연 로딩(#17557, #17565, #17542): 성능 변경이며 E입니다. #17542는 launcher `bin/lib`을 바꿉니다. `child-engine`, `provider-port`가 고치는 `engine-environment.js`, `package-paths.js`는 그 PR 파일 목록에 없습니다.
- 5.1.174의 나머지 단락(#17550, #17556, #17558, #17560, #17561, #17562, #17567, #17568, #17571)과 5.1.181 도입 단락(#17619): computer-use, CI, 시험 변경이며 E입니다.

## B 흡수 후보

- `opus-5-6`: senpi 2026.12.22-5(#9396)가 Opus 5.6 catalog, prompt, fallback 체인, 기본 모델을 넣었습니다(`senpi-188:packages/coding-agent/src/core/model-resolver.ts:47`). 시험 전까지는 후보입니다.
- `category-models`(Opus 부분만): #17626이 Opus 5.6을 표 앞에 넣고 5.5를 뒤에 둡니다(`omo-188:packages/model-core/src/category-model-requirements.ts`). category 기본 model 값과 `omo-memory-palace.js`, `category-coverage`까지 같은지는 확인하지 않았습니다.
- `sonnet-5-6`(참고): `senpi-188`의 `anthropic.json`에 `claude-sonnet-5-6`이 있습니다. 어느 버전이 넣었는지는 이 범위에서 확인하지 않았습니다.

## D 운영 동작 변화

- #17626 모델: 이전에는 Opus 5.5가 먼저였습니다. 이후에는 Opus 5.6이 먼저이고 5.5가 다음입니다. Daily · Heavy는 Opus 5.6 xhigh로 시작합니다.
- senpi #9396: 이전 Anthropic 기본·추천 모델은 Opus 5.5였습니다. 이후에는 Opus 5.6입니다.
- senpi #9420: 이전에는 응답 없는 provider에 재시도 시간이 모두 쌓였습니다. 이후에는 모델마다 5분(`retry.maxSameModelWaitMs`)에서 fallback으로 갑니다.
- senpi #6175: 이전에는 자체 fallback profile 세션이 체인 밖 모델로 압축할 수 있었습니다. 이후에는 세션 모델이나 지정한 체인 모델만 쓰고, 없으면 실패합니다.
- senpi #9491: 이전에는 그림이 많으면 압축이 실패했습니다. 이후에는 크기를 제한하고, 거절되면 그림 없이 다시 보냅니다.
- senpi #9467, #9477: 이전에는 turn 끝의 메시지가 다음 입력을 기다리거나 세션이 막혔습니다. 이후에는 자기 turn을 시작하고, 멈춘 handler는 60초 뒤 알립니다.
- senpi #3549: 이전에는 닫힌 세션의 큐 문구가 남지 않았습니다. 이후에는 다시 열 때 큐에 넣습니다. TUI 설명이며 RPC 적용 범위는 추정입니다.
- #17580: 이전에는 reflection, dream 자식이 부모 memory 저장소에 쓸 수 있었습니다. 이후에는 자기 worktree만 씁니다.
- #17641: 이전에는 검사할 수 없으면 memory hook이 조용히 통과했습니다. 이후에는 거부합니다.
- #17748: 이전에는 세션마다 note 본문을 RAM에 두었습니다. 이후에는 디스크에 두고 세션이 함께 씁니다.
- #17512 (#17540): 이전에는 오래된 ulw-loop 계속이 되살아날 수 있었습니다. 이후에는 사용자 입력이 그것을 막습니다.
- #17628: 이전에는 압축 뒤 plan gate 상태를 잃었습니다. 이후에는 유지합니다.
- senpi #9376: 이전에는 `~/.omo` 아래 검색이 거부되었습니다. 이후에는 허용하고 identity 파일은 계속 거부합니다. 격리 패치와의 관계는 확인하지 않았습니다.
- 12-19 감시 목록: 이 범위 항목에서 `.omo/evidence` 자동 삭제, GPT 한도의 Claude fallback, `typed_message`, 신뢰 기본값, 자동 재개, `settings.json` 파싱 차단의 변경은 찾지 못했습니다. changelog 문구 기준이며 senpi 전체 diff는 보지 않았습니다.

## main이 다시 확인할 것

- 5.1.174 Pin 줄은 `2026.12.21-5`라고 하지만 #17541 PR 제목은 `2026.12.21-7`입니다. 실제 pin은 `package.json`으로 확인해야 합니다. 21-7까지의 변경을 표에 넣었습니다.
- `artistry`, `writing`, `ultrabrain` category 제거(#17343, #17350)는 이 범위 밖(5.1.173 이하 릴리스 글)입니다. 5.1.188 표에는 `visual-engineering`, `deep`, `quick`, `unspecified-low`, `unspecified-high`만 있습니다. 앞 범위 담당 보고서에 들어 있는지 확인해 주십시오.
- senpi 2026.12.22-3의 claude CLI Keychain 사용량 polling(22-5 Pin에 포함)이 게이트웨이 bug 433과 같은 문제인지, `provider-port`와 겹치는지 확인해 주십시오.
- #17496의 eval `computer` helper가 등록 agent의 eval 제한(`agent-isolation-t07`, `t19`)을 우회할 수 있는지 확인해 주십시오. 기본은 꺼져 있습니다.
- task host 취소 PR 5건의 `omo-task.js` hunk 충돌은 원본 TypeScript diff로 다시 봐야 합니다.
- 6-slot 압축(#9268)은 `gh pr view`의 파일 목록이 비어 있었습니다. 파일 겹침을 확인하지 못했습니다.
