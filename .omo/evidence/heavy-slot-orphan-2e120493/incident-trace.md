# 사건 추적: heavy-slots/total-1 에 info.json만 남은 경위 (2026-12-04)

조사 방식: 읽기 전용. 시각은 KST(UTC+9). 근거 표기는 CONFIRMED(파일과 줄/시각) 또는 ASSUMED(추정)입니다.
세션 파일 약칭: WORK-DDI = `~/.zigmini-gateway/omo-agent/sessions/zgw-work-b7dab514...944b99.jsonl` (ddicode 작업 세션),
MAIN = `~/.zigmini-gateway/omo-agent/sessions/zgw-main-20261203T191209Z-f8666f04.jsonl`.

## 1. 타임라인

| 시각(KST) | 사실 | 상태 | 근거 |
|---|---|---|---|
| 09:09:24 | ddicode 작업이 백그라운드(`run_in_background`)로 `bun ~/Documents/zigmini-output/tmp/ddicode-heavy/host/heavy-slot.ts run mutation -- bun mutate.ts --count 999 --out mutation-run17.json > mutation-run17.log 2>&1; echo exit=$? >> mutation-run17.log; grep ...` 실행. 환경은 `env -u ZIGMINI_HOME -u ZGW_HOME`. 종류는 mutation(배타 종류). perl alarm, timeout, nohup 감싸기는 없음. tool.bash 백그라운드 세션 이름은 bash_28 | CONFIRMED | WORK-DDI L8746, L8750 (00:09:24Z) |
| 09:14 | total-1/info.json의 수정 시각. 실행 시작(09:09)보다 5분 늦음. 슬롯 대기 뒤 09:14에 claim 했다고 보는 것이 맞음 | CONFIRMED(파일 시각), 대기 원인은 ASSUMED | WORK-DDI L8984 (01:03:16Z 목록 출력) |
| 09:15:33 | ddicode 작업이 `kill_bash({bash_id:"bash_28"})`와 `bash_29`를 호출. 결과는 "Killed bash_28." / "Killed bash_29." 변이 17회차는 이때 259개 중 110개까지 진행 | CONFIRMED | WORK-DDI L8799, L8812, L8813 (00:15:33Z) |
| 09:15 | total-1 디렉터리 수정 시각. 안의 파일이 하나 지워진 시각과 맞음(pid로 추정) | CONFIRMED(시각), "pid가 지워짐"은 ASSUMED | WORK-DDI L8984 |
| 09:22 | 변이 18회차(bash_37, 시작 09:22:57)가 `exclusive-wait`(pid 77115)를 잡고 "슬롯 대기"만 반복. 다른 작업의 시험(pid 13029)과 `.wait-77131.json`도 대기 | CONFIRMED | WORK-DDI L8929, L8972, L8984 |
| 10:03 | ddicode 작업이 슬롯 폴더 확인. `total-1`에 info.json(220바이트, 09:14)만 있고 pid 없음. `exclusive-wait/pid`는 77115 | CONFIRMED | WORK-DDI L8984 (01:03:16Z) |
| 10:03:33 | 같은 작업이 mutation-run17 프로세스가 없음을 확인하고 `grep -q mutation-run17 total-1/info.json && [ ! -f total-1/pid ] && rm -rf total-1` 로 직접 삭제 | CONFIRMED | WORK-DDI L8996 (01:03:33Z) |
| 10:04 | main이 슬롯 폴더 목록을 확인. mutation-1, total-1, total-2는 10:03 시각이며 변이 18회차가 새로 잡은 것으로 보임 | CONFIRMED(목록), 소유자는 ASSUMED | MAIN L616 (01:04:45Z) |

막힌 시간: 09:22(대기 시작)부터 10:03(삭제)까지 약 41분. 단, total-1 자체는 09:15부터 pid 없이 남았음.

## 2. 질문별 답

- 명령줄과 종류: 위 09:09:24 줄. 종류 mutation, 래퍼 없음, 백그라운드 세션. CONFIRMED (WORK-DDI L8746).
- 멈춘 방법: `kill_bash` 2건(bash_28, bash_29). 결과 문구는 "Killed". CONFIRMED (L8812, L8813). 내부에서 SIGTERM 뒤 SIGKILL인지, 프로세스 트리 전체에 보냈는지는 세션 기록에 신호 정보가 없음. ASSUMED.
- perl alarm / 세션 종료: 해당 없음. 명령에 alarm이 없고 세션은 계속 살아 있었음. CONFIRMED.
- heavy-slot.ts 프로세스의 신호 수신: 기록 없음. kill_bash 결과 문구 외에 PID나 신호 기록이 없음. 확인 못 함.
- total-1 발견과 삭제: 10:03 목록 확인, 10:03:33 삭제. 삭제는 ddicode 작업이 손으로 함. CONFIRMED.
- 남은 것: 10:03 목록에서 total-1만 남았고 total-2와 mutation-1은 없었음(exclusive-wait, .wait-77131.json은 변이 18회차와 다른 작업의 정상 대기 표식). CONFIRMED (WORK-DDI L8984). 삭제 뒤 total-2, mutation-1, total-1은 변이 18회차가 새로 잡은 슬롯으로 보임. ASSUMED.
- 게이트웨이 로그 `~/.zigmini/logs/gateway.log`(101,643줄): 슬롯과 heavy 관련 줄은 OMO 슬롯 b 종료 메시지(100586-100614행 부근)뿐이고, heavy-slots와 무관함. 이 사건과 연결되는 줄은 못 찾음. CONFIRMED(없음).
- 시간 범위: 세션 파일 3개에서 `mutation-run17`을 찾음(MAIN, ddicode 작업, 이 작업의 세션). 사건 기록은 WORK-DDI에만 있음.

## 3. host/heavy-slot.ts 읽은 결과 (`~/Developer/zgw-wt/fix-heavy-slot-orphan-2e120493/host/heavy-slot.ts`)

- `claim`(63-81행 부근): 임시 디렉터리에 pid를 먼저, info.json을 나중에 쓴 뒤 rename. 정상일 때 둘 다 같이 나타남.
- `tryAcquire`의 release(137-146행 부근): 잡은 이름 목록 `[total-1, total-2, mutation-1]` 순서로, 소유자 pid가 자기와 같을 때만 `rmSync(recursive)`. 배타 종류(mutation)는 total을 둘 다 잡음.
- `runHeavy`(260-280행 부근): SIGINT와 SIGTERM에 `release()` 후 `process.exit(130/143)`. SIGKILL은 잡을 수 없음. finally에서도 release.
- `reap`(`slotOwner`가 null이면 건너뜀): pid 파일이 없으면 소유자가 null이라 영영 치우지 않음. 이 때문에 pid 없는 total-1이 계속 막았음. 설명 근거는 `reap`의 `if (owner === null || alive(owner)) continue;`. CONFIRMED(코드). main도 같은 지점을 지목함(MAIN L582, L609).

### pid 없는 폴더가 생기는 종료 순서

1. SIGKILL이 `rmSync(total-1, recursive)` 진행 중에 도착: pid가 지워지고 info.json이 남을 수 있음(지우는 순서에 따라). 단, 이 경우 뒤 순서인 total-2와 mutation-1은 남아 있어야 함. 이 사건은 두 폴더가 없었으므로 이 순서와 맞지 않음.
2. SIGTERM 핸들러와 finally의 release는 동기 코드라 중간에 신호로 끊기지 않음. SIGTERM만으로는 pid 없는 폴더가 생기지 않음(ASSUMED, 코드 읽기 기준).

## 4. 확정하지 못한 것

- 이 사건에서 total-1에 info.json만 남은 직접 원인은 확정하지 못했습니다. 다음 둘은 증거 부족입니다.
  - release 중 SIGKILL: total-2, mutation-1이 사라진 사실과 안 맞음.
  - rmSync가 info.json 삭제만 실패했을 가능성이나, 다른 프로세스(변이 18회차 등)의 claim/rename이 끼어든 가능성: 기록 없음.
- kill_bash가 보낸 신호 종류와 순서, heavy-slot.ts 프로세스의 종료 상태를 확인할 자료가 없습니다. 재현 시 신호 순서를 기록하는 시험이 필요합니다.
- 확정된 것: (a) 변이 17회차는 kill_bash로 멈췄고, (b) 그 뒤 total-1에 info.json만 남았으며, (c) `reap`이 pid 없는 슬롯을 치우지 못해 41분간 막았고, (d) ddicode 작업이 손으로 지웠습니다.
