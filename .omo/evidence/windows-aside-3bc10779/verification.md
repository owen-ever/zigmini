# 윈도우에서 Aside를 쓰게 하기: 확인 기록 (작업 3bc10779, 2027-01-02 KST)

노트 1075입니다. 시작 커밋은 6b8e39644입니다. 이 파일은 진짜 윈도우에서 **브라우저 없이** 확인한 것까지 적습니다. 브라우저의 확인은 그 컴퓨터의 화면에 로그인한 뒤에 합니다.

## 진짜 윈도우에서 본 것

Windows 10 22H2, 관리자가 아닌 계정, 원격 접속(SSH)입니다.

| 볼 것 | 결과 | 근거 |
| --- | --- | --- |
| 받은 파일의 서명 | 유효함. 서명한 회사는 AT YOUR SIDE INC(San Francisco) | 브라우저 설치 파일(2.0.2653.51, sha256 `7ee89e80…`), CLI 설치 스크립트(sha256 `e6be7f2f…`), `aside.exe`(2.26.1231.858, sha256 `8048b173…`) |
| CLI 설치 | 됨. 9초. 관리자 허가를 묻지 않음 | 위치 `%LOCALAPPDATA%\Aside\CLI\current\aside.exe`. 계정의 PATH 끝에 그 폴더가 들어감. 다른 값은 그대로 |
| CLI만으로 되는 것 | `--version`, `--help`, `guide`, `guide repl`, `host status` | 종료 코드 0 |
| 브라우저 없이 안 되는 것 | `repl`, `exec`, `account status`, `session list`, `skills list` | 종료 코드 1, "Aside isn't running on this machine" |
| 브라우저 설치 | 원격 접속에서는 안 됨(설치 프로그램의 코드 75003). 관리자 허가 창은 뜨지 않음 | 설치 기록에 `CoCreateInstance failed … 80070005`. 윈도우의 허락 목록은 관리자, 시스템, 화면에 로그인한 사용자(S-1-5-4)이고, 원격 접속의 자격은 S-1-5-2뿐임 |
| 설치 시도가 남긴 것 | Aside 업데이트 프로그램의 자동 시작 항목과 예약 작업이 하나씩 | 그 프로그램의 `--uninstall`로 지웠고, 두 항목이 없어진 것을 확인 |

## 고친 것

| 원인 | 고치기 전 | 고친 뒤 |
| --- | --- | --- |
| 저장한 PATH에 나중에 설치한 Aside의 폴더가 없음 | main의 셸 도구가 `aside: command not found`, 종료 코드 127. 다시 켜도 같음 | 정식 업데이트 뒤 main과 작업의 셸 도구가 `aside`를 찾고 판 번호를 답함. `config.env`는 그대로 |
| 등록 에이전트의 도구가 `~/.local/bin/aside`만 찾음 | 찾지 못함 | 윈도우의 위치에서 찾음 |

기록은 `real-windows.txt`에 있습니다.

`zigmini restart`가 아니라 저장된 서비스를 그대로 다시 켜는 시험 도구를 써서, 처음 두 번의 "고친 뒤" 확인은 옛 브리지로 돌았습니다. 그 두 번은 무효로 하고, 정식 업데이트로 다시 확인했습니다.

## 테스트

- 고치기 전: 새 가드 둘이 실패했습니다(`asideBin`이 `C:\\h/.local/bin/aside`를 냄, `asideSearchPath`가 없음).
- 고친 뒤: `agent-tool-aside`, `engine-adapter`, `windows-connect` 100개 중 100개가 통과했습니다. `tour-web`, `ui-language`는 64개 중 64개입니다. `tsc --noEmit`는 종료 코드 0입니다.
- 새 테스트는 가드 둘이고, 둘 다 뮤테이션 감시 테스트입니다(100%).

## 뮤테이션 (기준 6b8e39644, 새 시드)

| 시험 | 시드 | 잡은 변이 |
| --- | --- | --- |
| agent-isolation-t18 | 677775240 | 24 / 24 |
| agent-tool-aside | 2143843382 | 40 / 40 |
| tour-web | 979074085 | 16 / 16 |
| 바뀐 줄의 변이 전부(`changed-lines-all.json`) | 없음(모두 돌림) | 12 / 12 |

살아남은 변이는 없습니다. 새로 뺀 변이도 없습니다. `bridge.ts`에서 부르는 한 줄은 뮤테이션이 보지 않습니다. 그 줄은 진짜 윈도우의 앞뒤로 확인했습니다.

`tour-web`이 보는 처음 안내의 변경은 아직 커밋하지 않았습니다. 브라우저를 진짜 윈도우에서 확인한 뒤에 커밋합니다.
