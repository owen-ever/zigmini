# 시험 꾸러미를 확인하다 찾은 버그의 근거

- 작업 a7ec2427, 2026-12-28 KST. 코드는 고치지 않았습니다. 코드의 줄 번호는 dev `4e9b8fd46` 기준입니다.
- 처음 본 것은 작업 621f88fe입니다. 시험 꾸러미 `3.2.0-beta.dev.177.gc4bb050`(dev `c4bb050b0`, 엔진 `0.0.2-beta`)의 설치 안내를 격리된 맥 홈과 실제 윈도우 10의 시험용 계정에서 그대로 돌렸습니다. 원본 기록은 저장소 밖 `~/.zigmini-release/dev-kit/evidence/2026-12-28-install`과 `~/Documents/zigmini-output/records-621f88fe`에 있습니다. 아래에는 필요한 줄만 옮겼습니다.
- 이 작업은 코드를 따라가 원인을 확인했고, 5절의 재현을 이 맥의 임시 폴더에서 새로 했습니다. 운영 설치, 운영 홈, 윈도우 컴퓨터는 건드리지 않았습니다.
- 같은 확인에서 찾은 "맥에서 한 번 켠 엔진을 다시 설치하지 못함"은 작업 322b775f가 버그 850으로 적고 고쳤습니다. 여기에는 적지 않습니다.

## 1. 시험판에서 낮은 발행판으로 내려감

작업 621f88fe의 재현입니다. 그때 npm의 `latest`는 3.2.0-beta였습니다.

```
$ zigmini update
업데이트 시작: 3.2.0-beta.dev.177.gc4bb050 → 3.2.0-beta
...
3.2.0-beta으로 업데이트했습니다
결과: ok=true rolledBack=false 3.2.0-beta.dev.177.gc4bb050 → 3.2.0-beta
$ zigmini --version
3.2.0-beta
```

시험 스크립트는 질문이 나오면 `y`를 보내게 되어 있었지만, 질문은 나오지 않았습니다. SemVer 순서로는 `3.2.0-beta.dev.177.gc4bb050`이 `3.2.0-beta`보다 높습니다.

## 2. 덮어 설치한 뒤 옛 브리지와 옛 엔진이 돎

작업 621f88fe의 재현입니다. 3.1.0-beta를 설치하고 `zigmini update`로 3.2.0-beta에 올린 맥 홈입니다.

```
$ zigmini stop
$ bun add -g <시험 꾸러미>
$ zigmini setup
= exit 0
도는 브리지: ~/.zigmini/generations/3.2.0-beta-ac634faf016d
도는 엔진: 5.1.188-zgw
omo/current: 0.0.2-beta
runtime-slots.json: {"slot":"b","state":"active","version":"3.2.0-beta","engine":"5.1.188-zgw"}
```

`zigmini stop` 대신 `zigmini stop --uninstall`을 한 실행에서는 브리지가 설치된 꾸러미에서, 엔진이 `0.0.2-beta`로 돌았고 `runtime-slots.json`이 없었습니다.

윈도우는 `src/supervisor/services.ts`의 `activeBridge()`가 첫 시작 때 이 파일과 브리지 사본을 만듭니다. 파일이 있으면 그대로 씁니다. 윈도우에서 `--uninstall` 없이 덮어 설치하는 것은 돌려 보지 않았습니다.

## 3. 윈도우에서 다시 켠 뒤 대화를 열지 못함

작업 621f88fe의 첫 윈도우 실행입니다. SSH로 들어간 시험용 계정이고, 한 번 났습니다. 시각은 UTC입니다.

```
bridge.log      02:35:44.307 gen=279871c9 pid=11400 senpi rpc listening ...
bridge.log      PermissionDenied: (root\cimv2:Win32_Process) [Get-CimInstance], HRESULT 0x80041003
supervisor.log  02:36:08.748 every service stopped; supervisor ends
supervisor.log  02:36:11.079 bridge started (pid 11400)
bridge.log      02:36:12.584 gen=dd404a47 pid=12348 senpi rpc listening ...
bridge.log      02:36:18.373 gen=dd404a47 pid=12348 {"event":"legacy_host_identity_unknown","record":"session-path-claim","pid":11400}
gateway.log     02:37:13.031 open_session failed, remote_error (nativeInstanceId dd404a47)
```

앞 엔진의 번호 11400을 새 브리지가 받았습니다. 엔진 코드(`5.1.188-zgw`의 senpi 묶음)의 판정 순서는 이렇습니다.

| 순서 | 함수 | 판정 |
| --- | --- | --- |
| 1 | `processIsRunning(11400)` | 살아 있음. 새 브리지입니다 |
| 2 | `claimOwnerIdentity()` | 주인 기록의 `processStartTime`이 `null`이라 `unproven`. 이때 `legacy_host_identity_unknown`을 적음 |
| 3 | `standingOwner()` | `stands`. 앞 주인이 대화를 쥐고 있다고 보고 열기를 거절 |

시작 시각이 적혀 있으면 2에서 지금 프로세스의 시작 시각과 견줍니다. 다르면 `gone`이 되어 대화가 열립니다. 앞 엔진의 심장 박동 기록이 오래됐으면 풀어 주는 길도 있지만, 이 실행에서는 적어도 55초 동안 풀리지 않았습니다. 그 까닭은 확인하지 않았습니다.

같은 순서를 다시 돌린 실행에서는 앞 대화가 열렸습니다. 화면으로 로그인해서 켠 윈도우에서는 돌려 보지 않았습니다.

## 4. 윈도우의 정리 기능이 ps를 찾지 못함

작업 621f88fe의 같은 실행입니다. 게이트웨이를 켤 때마다 한 줄씩 남았습니다.

```
{"at":"2026-12-28T02:35:36.766Z","trigger":"start","collector":"omo-version","verdict":"error","ok":false,"error":"Executable not found in $PATH: \"ps\""}
{"at":"2026-12-28T02:36:11.947Z","trigger":"start","collector":"omo-version","verdict":"error","ok":false,"error":"Executable not found in $PATH: \"ps\""}
```

크기를 재는 `du`(`src/gc.ts:113-116`)는 이 실행에서 불리지 않았습니다. 지울 후보가 없었기 때문입니다. 후보가 있을 때 같은 오류가 난다는 것은 코드로만 확인했습니다.

## 5. 노트에 적지 않은 것: 파일로 설치한 뒤 bun add -g를 하면 앞 설치가 남음

Bun의 결함입니다. 지그미니와 관계없는 꾸러미 `is-number`로 똑같이 재현했습니다(Bun 1.4.2, 격리된 `BUN_INSTALL`).

| 순서 | 명령 | 설치된 버전 | `bun.lock`의 의존성 줄 |
| --- | --- | --- | --- |
| 1 | `bun add -g is-number@6.0.0` | 6.0.0 | 1 |
| 2 | `bun add -g <파일>/is-number-7.0.0.tgz` | 7.0.0 | **2** |
| 3 | `bun add -g is-number@6.0.0`(종료 코드 0) | **7.0.0** | 1 |
| 4 | `bun add -g is-number@5.0.0` | 5.0.0 | 1 |

- 레지스트리에서 설치하고, 파일로 덮고, **앞과 같은 레지스트리 버전**으로 돌아갈 때만 납니다. 파일을 먼저 설치했거나 다른 버전을 설치하면 나지 않습니다.
- 지그미니가 스스로 설치하는 길은 이미 막았습니다. 업데이트, 되돌리기, `zigmini doctor --fix`가 이 목록을 보고 고칩니다(버그 513, `src/update/install-list.ts`).
- 손으로 할 때는 `bun remove -g zigmini`를 먼저 하면 됩니다. 시험 꾸러미의 안내가 이 순서를 씁니다.
