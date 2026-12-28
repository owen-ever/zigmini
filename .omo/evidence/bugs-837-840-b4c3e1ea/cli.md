# 버그 838, 840: 명령과 restart가 config.env를 따르게 함

- 작업 폴더: `~/Developer/zigmini-gateway-wt/lane-cli-b4c3e1ea`, 브랜치 `fix/lane-cli-b4c3e1ea`, 기준 `2cf61d5c9`.
- 커밋, push, 머지, 업로드는 하지 않았습니다. 바꾼 파일은 작업 폴더에 그대로 있습니다.
- 원문 기록은 [`cli/`](cli/)에 있습니다. 홈은 `~`로 적었습니다.

## 1. 결과

| 버그 | 전 (`2cf61d5c9`) | 후 |
| --- | --- | --- |
| 838: 포트를 `config.env`에만 적으면 명령이 기본 포트나 터미널의 포트를 봄 | 웹 포트를 묻는 명령 13개가 모두 다른 포트에 물음 | 13개가 모두 `config.env`의 포트에 물음. 다른 포트에는 요청이 없음 |
| 838: 브리지 포트(`ZGW_OMO_PORT`)도 같음 | 첫 슬롯 기록이 터미널의 포트로 만들어짐 | `config.env`의 포트로 만들어짐 |
| 838: `setup`이 앱 포트를 8701로 덮어씀 | 덮어씀 | 사용자가 적은 값을 남김 |
| 840: `config.env`를 고친 뒤 `restart`해도 옛 값 | 등록 파일이 그대로 | 바뀐 서비스만 새 값으로 다시 등록 |

## 2. 무엇을 왜 바꿨나

### 버그 838

- `src/cli/launchd.ts`: `systemContext()` 한 곳에서 `<홈>/config.env`를 읽어 환경에 합칩니다. `config.env`가 이깁니다. 서비스의 환경을 만드는 `serviceEnvironment()`와 같은 순서입니다.
  - 홈은 받은 환경에서 먼저 찾습니다. 파일의 `ZIGMINI_HOME`이나 `ZGW_HOME`은 명령을 다른 홈으로 옮기지 못합니다.
  - `userHome`은 부른 쪽의 값입니다. launchd가 보는 `LaunchAgents` 폴더는 서비스가 받는 `HOME`과 관계없기 때문입니다.
  - `PATH`는 `config.env`의 값입니다. 명령이 여기서 찾거나 띄우는 것은 서비스가 쓸 것이기 때문입니다.
  - 윈도우에서는 `Path`와 `PATH`가 함께 남지 않게 이미 있던 `childEnv()`로 합칩니다.
- 같은 파일: 줄을 읽는 부분을 `readConfigEnv()`로 나눴습니다. 틀린 줄은 빼고 읽습니다. 그래서 `stop`, `status`, `doctor`는 계속 돕니다. `start`와 `restart`는 `parseConfigEnv()`로 전처럼 거절하고 줄 번호를 말합니다. 값은 출력하지 않습니다.
- 포트 검사(`badPort`)는 합친 값을 봅니다. `ZGW_PORT=abc`를 `config.env`에 적으면 `start`와 `restart`가 그 이름을 말합니다.
- `src/cli/main.ts`: 명령 목록 `COMMANDS`를 만들었습니다. 내부 명령도 들어 있고, 실행도 이 목록으로만 합니다. 목록에 없는 명령은 돌 수 없습니다. 명령마다 웹 포트를 묻는지를 반드시 적어야 합니다.
- 따로 합치던 세 곳을 지웠습니다: `access.ts`의 `configuredAppPort()`와 `serviceTlsPort()`, `doctor-windows.ts`의 `phonePortsOf()`. `rotate-main.ts`에 있던 네 번째 것도 지웠습니다.
- `src/security/revision-probe.ts`: 환경 대신 포트를 받습니다. 포트를 빼먹으면 형식 검사에서 걸립니다.
- `src/cli/setup.ts`: 사용자가 적은 `ZGW_LAN_PORT`와 `ZGW_LAN_TLS_PORT`를 남깁니다. 포트가 아닌 값이면 엔진을 받기 전에 이름을 말하고 끝냅니다. 그래서 `NaN`을 적지 않습니다.
- `src/main.ts`(네 줄): 앱 포트를 켤 때 게이트웨이가 시작할 때의 환경이 아니라 지금의 `config.env`를 봅니다. 앱 포트가 틀린 값이면 전처럼 기본값 8701을 씁니다.
- `src/supervisor/commands.ts`: 윈도우의 로그인 시작에는 `config.env`의 값을 적지 않습니다. 로그인 때마다 파일을 다시 읽기 때문입니다. 적어 두면 파일에서 지운 줄이 다음 로그인 때 되살아납니다.

일부러 바꾸지 않은 곳:

- `migrate`, `migrate-run`: 옛 설치가 터미널의 포트에서 돌고, 이 명령이 그 포트를 `config.env`에 적습니다. 새 홈의 파일을 먼저 읽으면 옛 설치를 다른 포트에서 기다립니다. 까닭을 코드에 적었습니다.
- `heavy`: 홈만 쓰고 포트를 쓰지 않습니다.
- `src/update/handoff-system.ts`: 이미 `config.env`를 이기게 합칩니다. 교체 중에 파일을 새로 읽으려는 것이고, 틀린 줄을 일부러 뒤 단계에 맡깁니다. 그래서 남겼습니다.

### 버그 840

- 맥(`src/cli/launchd.ts`): 새 함수 `applyAgent()`를 `start`와 `restart`가 함께 씁니다. 등록 파일의 글이 달라졌으면 다시 쓰고 등록합니다. 같으면 전처럼 `kickstart -k`만 합니다. 올라 있지 않으면 등록합니다.
- `restart gateway`는 브리지를 멈추거나 신호를 보내지 않습니다. 앱 포트만 다르면 브리지의 등록 파일만 맞춥니다. 그래서 다음 `start`가 브리지의 일을 끊지 않습니다.
- 윈도우(`src/supervisor/commands.ts`): `sameService()`가 다르다고 하면 새 설정을 보내고, 같으면 저장한 대로 다시 띄웁니다. 웹 포트가 바뀌면 시작 메뉴 항목도 새 포트로 바꿉니다.
- 다시 띄운 뒤에는 서비스가 실제로 쓰는 포트에서 상태를 기다립니다.

## 3. 검증

모두 맥에서 헤비슬롯으로 돌렸습니다. 명령마다 앞뒤의 디스크 여유와 fseventsd 메모리를 기록 파일에 적었습니다. 디스크 여유는 132GiB보다 많았고, fseventsd는 17MB보다 적었습니다.

### 고치기 전과 후의 시험

| 무엇 | 결과 | 기록 |
| --- | --- | --- |
| 새 시험, 고치기 전 코드 | **23개 실패**(125개 통과) | [`red-838-840.txt`](cli/red-838-840.txt) |
| 뒤에 고치거나 더한 새 시험, 손대지 않은 `2cf61d5c9` 사본 | **17개 실패**(68개 통과) | [`red-on-base.txt`](cli/red-on-base.txt) |
| 관련 시험 98개 파일, 고친 뒤 | 1,940개 통과, 12개 건너뜀(윈도우에서만 도는 시험), 1개 실패 | [`green-related.txt`](cli/green-related.txt) |
| 관련 시험 32개 파일 다시 | 758개 통과, 실패 없음 | [`green.txt`](cli/green.txt) |
| 형식 검사 `bun run typecheck` | 통과 | [`typecheck.txt`](cli/typecheck.txt) |
| 마지막에 고친 시험을 포함한 10개 파일과 형식 검사 | 267개 통과, 실패 없음. 형식 검사 통과 | [`final.txt`](cli/final.txt) |

98개 파일에서 실패한 하나는 새로 쓴 시험의 정규식이 틀린 것이었습니다. `8701`을 찾는 식이 올바른 값 `18701`에도 맞았습니다. 식을 고친 뒤 통과했습니다. 코드는 바꾸지 않았습니다.

첫 번째 실패 기록에서 `_rotate-main-run`은 시험의 인자가 틀려서 실패했습니다. 인자를 고친 뒤 두 번째 기록에서 바른 까닭으로 실패하는 것을 확인했습니다.

### 실제 launchd (맥)

도구: [`real-mac.ts`](cli/real-mac.ts). 임시 홈, 접두사 `dev.zgwtest.b4c3e1ea.cli`, 계약 시험용 엔진을 썼습니다. 로그인은 하지 않았습니다. 터미널의 `ZGW_PORT`는 18890이고, 그 포트에서 가짜 서버가 대답합니다.

| 명령 | 전 ([기록](cli/real-mac-before.txt)) | 후 ([기록](cli/real-mac-after.txt)) |
| --- | --- | --- |
| `start` (`ZGW_PORT=18800`) | 18890에 묻고 0.1초 만에 "Ready: 18890" | 18800에 묻고 4.1초 뒤 "Ready: 18800" |
| `status` | 18890에 물음 | 18800에 물음 |
| `doctor` | 18890에 네 번 물음. 브리지는 18990을 보고 "닫힘" | 18800에 물음. 브리지 18801 정상 |
| `restart` (바뀐 것 없음) | 등록 파일 그대로 | 등록 파일 그대로. 게이트웨이 PID 32009→32112, 브리지 32006→32109 |
| `ZGW_PORT=18810`으로 고치고 `restart` | 등록 파일이 18800 그대로 | 등록 파일 18810. 18810이 대답하고 18800은 대답 없음 |
| 다른 값을 넣고 `restart gateway` | 값이 들어가지 않음 | 게이트웨이만 32165→32204, 새 값이 들어감. 브리지는 32155 그대로 |
| 틀린 줄이 있을 때 `restart` | 11번째 줄이라고 말하고 끝남 | 같음. `status`는 계속 돎 |
| `ZGW_PORT=abc`일 때 `restart` | **그대로 다시 띄우고 성공** | `ZGW_PORT`를 말하고 끝남. PID 그대로 |
| 그 상태에서 `stop` | 멈춤 | 멈춤 |

- 운영의 `com.zigmini.*` 작업과 PID는 두 번 모두 앞뒤가 같았습니다. 읽기만 했습니다.
- "전"의 기록에서 18800이 `no answer`인 것은 명령이 게이트웨이를 기다리지 않고 끝나서, 뜨는 중에 쟀기 때문입니다. 게이트웨이의 고장이 아닙니다.
- "후"의 `doctor`에 나온 STT와 TTS 이상은 시험 홈에 음성 서버가 없어서입니다.

### 추가한 시험과 뮤테이션

- 새 시험은 26개입니다. 이 가운데 **11개(42%)가 뮤테이션 감시 시험**입니다.
  - `test/unit/cli-ports.test.ts` 15개: 명령 13개가 실제로 어느 포트에 묻는지 보고, 첫 업데이트의 슬롯 포트와 명령 목록을 봅니다. 웹 포트를 쓴다고 적힌 새 명령이 목록에 들어오면, 시험을 더할 때까지 실패합니다.
  - 감시 시험 11개: `cli-launchd` 4, `windows-services` 2, `access-restart` 2, `cli-setup` 1, `supervisor` 1, `security-scan-cli-probe` 1.
- 지운 시험은 하나입니다. 없앤 `serviceTlsPort()`의 시험이고, 확인하던 내용은 `systemContext()`의 시험으로 옮겼습니다.
- 바뀐 줄을 감시하는 뮤테이션 파일 27개를 새 시드로 돌렸습니다([`mutation.txt`](cli/mutation.txt)에 파일마다 시드가 있음). 변이 471개 가운데 465개를 잡았고 **6개가 살아남았습니다**.

  | 파일 | 시드 | 살아남은 변이 | 한 일 |
  | --- | --- | --- | --- |
  | `access-restart` | 246329664 | 2: 도는 업데이트 도우미의 검사, 앱 포트가 1일 때 | 감시 시험 2개를 더함 |
  | `cli-launchd` | 1942351954 | 1: launchctl 코드 113의 뜻 | 감시 시험 1개를 더함 |
  | `security-scan-cli` | 717795199 | 1: 끝난 확인이 연결을 시작하지 않는지 | 감시 시험 1개를 더함 |
  | `windows-setup` | 1696535377 | 2: `--no-open` | 있던 감시 시험에 더함 |

  여섯 모두 이번에 바꾸지 않은 줄이고, 전부터 있던 시험의 빈 곳입니다. 같은 시드 네 개와 새 시드 네 개(467568214, 1129357922, 369425465, 741789294)로 다시 돌렸고 모두 잡았습니다([`mutation-followup.txt`](cli/mutation-followup.txt)).
- 표본에 빠지는 줄이 없게, 바꾼 함수의 모든 변이도 돌렸습니다([`mutate-changed.ts`](cli/mutate-changed.ts)). 처음에 133개 가운데 127개를 잡았습니다. 두 개는 로그인 시작이 실패를 알리는지 보는 시험이 없어서 남았고, 시험을 더했습니다. 나머지 4개는 어떤 입력으로도 구별되지 않습니다.
  - 정렬의 비교 3개: 정렬은 답의 부호만 보고, 한 객체의 키는 서로 같을 수 없습니다.
  - `getuid`가 없을 때의 501: 윈도우에만 없고, 윈도우는 launchctl 대상을 만들지 않습니다. `test/mutation/cli-launchd.test.ts`의 제외 목록에 까닭과 함께 적었습니다.
  - 마지막 결과: 133개 가운데 129개를 잡았고, 나머지 4개는 위의 구별되지 않는 변이입니다. `cli-launchd`와 `windows-services`는 새 시드 498305399(20/20), 447594354(16/16)로도 모두 잡았습니다
- `bun scripts/mutation-run.ts --list`: 기준 줄 4,829개를 모두 찾았습니다([`mutation-list.txt`](cli/mutation-list.txt)).

## 4. 부모가 물은 것

### 업데이트 도우미: config.env를 고치고 다시 시작하지 않은 채 업데이트하면

**확인됨**([`update-after-edit.txt`](cli/update-after-edit.txt), 가짜 `launchctl`): 게이트웨이는 옛 포트에서 다시 뜹니다. 도우미는 고친 포트에 묻습니다. 고치기 전과 후가 같습니다. 이번 변경으로 나빠지지 않았고, 따로 있는 버그입니다.

- 원인: 도우미의 환경은 새 `config.env`로 만듭니다(`updaterSpec()`). 그런데 도우미는 게이트웨이를 저장된 등록 파일로 다시 띄웁니다(`src/update/cli.ts`의 `restart`).
- **추정:** 도우미가 대답을 받지 못해 업데이트를 되돌릴 것입니다. 끝까지 돌려 보지는 않았습니다.
- 고칠 방향: 도우미도 게이트웨이를 다시 띄우기 전에 등록 파일을 새로 만듭니다.
- 터미널의 `zigmini update`는 이 상태에서 시작하지 못합니다. 고친 포트에 물어서 "응답하지 않습니다"로 끝납니다. 웹의 업데이트 버튼은 시작합니다.

### 슬롯 기록의 포트가 config.env와 다른 설치

**확인됨**([`slot-port.txt`](cli/slot-port.txt), 코드 `src/supervisor/services.ts`의 `activeBridge()`, `src/omo/generations.ts`의 `startupGenerations()`, `src/update/handoff.ts:188`): 슬롯 기록이 이깁니다.

- 브리지는 기록의 포트에서 뜹니다. 게이트웨이도 기록으로 브리지를 찾습니다. 그래서 연결은 정상입니다.
- `ZGW_OMO_PORT`를 고치고 `zigmini restart`를 해도 브리지의 포트는 바뀌지 않습니다. 명령은 성공으로 끝나고, 값이 쓰이지 않았다는 말이 없습니다.
- 다음 업데이트의 새 슬롯은 기록의 포트에 1을 더하거나 뺀 포트를 씁니다. `config.env`의 값을 쓰지 않습니다.
- 그러므로 이번 수정은 **새 설치**의 충돌을 막습니다. 이미 18990으로 기록된 설치는 다음 업데이트에서 다시 18991을 씁니다. 그 포트를 다른 지그미니가 쓰면 또 실패합니다.
- 지금 할 수 있는 일: `zigmini stop --uninstall` 뒤 `zigmini start`를 하면 기록이 새 포트로 만들어집니다. 진행 중인 일은 끊깁니다.
- 고칠 방향: 도는 슬롯이 하나일 때 `start`와 `restart`가 기록의 포트도 맞춥니다. 브리지와 게이트웨이를 함께 다시 띄워야 하므로 이번에 넣지 않았습니다.

## 5. 알려 둘 것

- **슬롯 기록이 없는 맥**(업데이트를 한 번도 하지 않은 설치)에서 `ZGW_OMO_PORT`를 고치고 `restart bridge`나 `restart gateway` 하나만 하면 둘의 포트가 달라집니다. 코드로만 확인했습니다. 인자 없는 `zigmini restart`는 둘을 함께 바꿉니다.
- **윈도우에서 지운 줄**: `ZGW_`나 `ZIGMINI_`로 시작하는 줄은 지우면 `restart`에서 빠집니다. `PATH`나 `HTTPS_PROXY` 같은 다른 줄만 지우면 `restart`가 알아채지 못합니다. 저장한 환경에서 파일의 값과 셸의 값을 구별할 수 없기 때문입니다. `zigmini stop` 뒤 `zigmini start`를 하면 빠집니다. 맥에는 이 제한이 없습니다.
- `restart`는 이제 `start`처럼 터미널의 `ZGW_` 변수도 반영합니다. 포트를 `config.env`에 적지 않고 처음 `start` 때 터미널로만 준 설치는, 그 변수가 없는 터미널에서 `restart`하면 기본 포트로 돌아갑니다. 포트를 `config.env`에 적으면 됩니다.
- `zigmini doctor --fix`는 저장한 설정으로 다시 띄웁니다. 고친 `config.env`를 적용하려면 `zigmini restart`를 써야 합니다.
- 파일을 고치고 아직 다시 시작하지 않았으면 `status`와 `doctor`는 새 포트에 물어 "응답 없음"이라고 합니다. `restart`하면 맞습니다.

## 6. 확인하지 못한 것

- 윈도우는 실제로 돌리지 않았습니다. 맥에서 가짜 감독 프로그램으로만 시험했습니다. 돌릴 명령과 기대 결과는 [`cli/windows-steps.md`](cli/windows-steps.md)에 있습니다.
- `test:all` 전체는 돌리지 않았습니다. 부모가 한 번 돌립니다.
- `src/main.ts`의 네 줄은 형식 검사와 부른 함수의 시험으로만 확인했습니다. 앱 포트를 켜는 웹 요청을 실제 게이트웨이로 보내지는 않았습니다.
- 로그인 뒤 자동 시작, 유료 모델, 실제 업데이트는 돌리지 않았습니다.

## 7. 정리

- 시험이 띄운 launchd 작업, 등록 파일, 프로세스는 남지 않았습니다.
- `/tmp`의 임시 폴더와 `2cf61d5c9` 사본을 지웠습니다.
- 대화 기록은 생기지 않았습니다. 시험 홈의 데이터 폴더에 DB가 있어서 지우지 않고 `~/Documents/zigmini-output/records-b4c3e1ea/cli/`로 옮겼습니다. 폴더 2개, 모두 2MB입니다.
- 같은 곳으로 함께 옮겨졌던 엔진 폴더 2개(978MB)는 지웠습니다. 엔진이 스스로 푼 프로그램이고, 대화와 사용량 기록이 없는 것을 먼저 확인했습니다. `real-mac.ts`도 이 폴더를 옮기지 않게 고쳤습니다. 고친 뒤 다시 돌리지는 않았습니다.
- 작업 폴더의 `node_modules`는 부모가 이어서 쓸 수 있게 남겼습니다.

## 8. 제안하는 문장

CHANGELOG (`## Unreleased`):

> - 포트를 `~/.zigmini/config.env`에만 적어도 모든 `zigmini` 명령이 그 포트를 봅니다(버그 838: 명령이 `config.env`의 포트를 읽지 않음). 전에는 명령이 8700을 보아서, 정상인 게이트웨이를 고장으로 말하거나 같은 컴퓨터의 다른 지그미니에 요청을 보냈습니다. 브리지 포트 `ZGW_OMO_PORT`도 첫 설치부터 이 파일을 따릅니다. `zigmini setup`은 직접 적은 앱 포트를 더는 8701로 바꾸지 않습니다. 포트가 아닌 값을 적으면 `start`, `restart`, `setup`이 그 이름을 알려 줍니다. 옮길 것은 없습니다.
> - `config.env`를 고친 뒤 `zigmini restart`를 하면 새 값이 들어갑니다(버그 840: `restart`가 옛 설정으로 다시 띄움). 바뀐 것이 없으면 전처럼 다시 띄우기만 합니다. `zigmini restart gateway`는 브리지를 건드리지 않아서 진행 중인 작업이 이어집니다. 포트를 `config.env`가 아니라 터미널 변수로만 주던 설치는 그 값을 `config.env`에 적어 주세요.

설명서, 한국어 (`docs/operator.ko.md`의 `config.env` 설명):

> `config.env`의 값은 터미널의 환경 변수보다 먼저입니다. 모든 `zigmini` 명령과 서비스가 같은 값을 씁니다. 파일을 고친 뒤 `zigmini restart`로 적용합니다. 게이트웨이에만 필요한 값이면 `zigmini restart gateway`를 쓰세요. 이때 진행 중인 작업은 끊기지 않습니다. 브리지 포트 `ZGW_OMO_PORT`는 설치할 때 정해집니다. 나중에 바꾸려면 `zigmini stop --uninstall` 뒤 `zigmini start`를 하세요. 진행 중인 작업은 끊깁니다.

설명서, 영어 (`docs/operator.md`):

> Values in `config.env` win over the variables of your terminal, and every `zigmini` command uses the same values as the services. After you edit the file, run `zigmini restart` to apply it. If only the gateway needs the change, `zigmini restart gateway` leaves running work alone. The bridge port `ZGW_OMO_PORT` is fixed when you install. To change it later, run `zigmini stop --uninstall` and then `zigmini start`; this ends running work.
