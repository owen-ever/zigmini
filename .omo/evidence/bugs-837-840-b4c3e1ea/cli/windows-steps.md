# 윈도우에서 다시 확인할 명령 (버그 838, 840)

이 작업에서는 윈도우를 실행하지 않았습니다. 아래는 부모 작업이 실제 PC에서 돌릴 순서와 기대 결과입니다.

- 준비: 시험용 홈과 접두사를 따로 씁니다. `HOME`과 엔진 계정 폴더도 시험 폴더로 돌립니다.
- 터미널의 `ZGW_PORT`는 18890으로 둡니다. 이 포트에는 요청을 적기만 하는 가짜 서버를 띄웁니다. 그러면 옛 코드가 실제 게이트웨이에 묻지 않습니다.
- `<package>`는 시험할 꾸러미의 폴더입니다.

```powershell
$t = Join-Path $env:TEMP "zgwt-b4c3e1ea-cli"
New-Item -ItemType Directory -Force "$t\z","$t\u","$t\agent" | Out-Null
$env:ZIGMINI_HOME = "$t\z"
$env:ZIGMINI_LAUNCHD_PREFIX = "dev.zgwtest.b4c3e1ea.cli"
$env:ZGW_PORT = "18890"
$common = "HOME=$t\u","ZGW_OMO_AGENT_DIR=$t\agent","ZGW_OMO_PORT=18801"
function Config { ($common + $args) -join "`n" | Set-Content -Encoding ascii "$t\z\config.env" }
function Z { bun <package>\src\cli\main.ts @args; "exit $LASTEXITCODE" }
function Saved { (Get-Content -Raw "$t\z\run\supervisor-services.json" | ConvertFrom-Json) }
```

`Saved`가 읽는 파일은 감독 프로그램이 저장한 서비스 설정입니다(`src/supervisor/main.ts:28`).
시작 메뉴 항목과 `PATH`, 로그인 시작은 사용자 계정에 하나뿐입니다. 이미 지그미니를 설치한 PC면 시험 전에 `Zigmini.url`을 복사해 두고 끝에 되돌립니다.

| 순서 | 명령 | 기대 결과 |
| --- | --- | --- |
| 1 | `Config "ZGW_PORT=18800"`, `Z start` | 안내가 `http://127.0.0.1:18800`입니다. 18890에는 요청이 없습니다. `run\runtime-slots.json`의 첫 포트는 18801입니다 |
| 2 | `Z status`, `Z doctor` | 18800을 묻습니다. 18890에는 요청이 없습니다 |
| 3 | `Z restart` | 두 서비스의 PID가 바뀝니다. 저장한 설정은 그대로입니다 |
| 4 | `Config "ZGW_PORT=18810"`, `Z restart` | 18810에서 대답합니다. 저장한 `ZGW_PORT`가 18810입니다. `Zigmini.url`도 18810을 엽니다 |
| 5 | `Config "ZGW_PORT=18810" "ZGW_APPROVAL_TIMEOUT_MS=123456"`, `Z restart gateway` | 게이트웨이의 PID만 바뀝니다. 브리지의 PID와 저장한 설정은 그대로입니다 |
| 6 | 5에서 `ZGW_APPROVAL_TIMEOUT_MS` 줄을 빼고 `Z restart` | 두 서비스의 저장한 설정에 그 값이 없습니다 |
| 7 | `Config "ZGW_PORT=18810" "broken line"`, `Z restart` | 종료 코드 1입니다. 틀린 줄 번호를 말합니다. PID는 그대로입니다. `Z status`는 18810을 묻습니다 |
| 8 | `Config "ZGW_PORT=abc"`, `Z restart` | 종료 코드 2입니다. `ZGW_PORT`를 말합니다. PID는 그대로입니다 |
| 9 | `Z stop` | 8의 파일 그대로 종료 코드 0입니다. 두 서비스가 꺼집니다 |
| 10 | `Config "ZGW_PORT=18810"`, `Z stop --uninstall` | 계정 설정과 `runtime-slots.json`이 지워집니다 |

버그 838의 브리지 포트 사례는 1에서 터미널에 `$env:ZGW_OMO_PORT = "18990"`을 넣고 다시 봅니다. 기대하는 첫 슬롯 포트는 18801입니다.
