# 운영자의 윈도우 화면 확인에서 찾은 것 (2026-12-25, 작업 435c5826)

윈도우 10 x64, 시험용 표준 계정, Edge 159, Chrome, GTX 1070, 2560x1440 165Hz. 시각은 KST입니다.

## 외부 접속을 "집 Wi-Fi만"으로 바꾸기

| 시각 | 일 | 근거 |
| --- | --- | --- |
| 21:56:37.403 | 고른 값이 저장됨. 허가 창이 뜸 | `access.json`과 `config.env`의 시각, `src/cli/access.ts`의 순서 |
| 21:59:07.5 | 게이트웨이가 허가를 포기하고 앱 포트를 켠 채 다시 시작(150초 뒤) | `supervisor.log`, `PROMPT_MS` |
| 22:00:09 | 허가 창이 아직 떠 있음 | `consent` 프로세스 |
| 22:02:43 | 허가 창이 없음. 규칙도 없음 | 프로세스 목록, `netsh advfirewall firewall show rule` |
| 22:08 | 방화벽은 세 프로필 모두 꺼짐. 지금 프로필은 공용. 같은 공유기의 맥에서 앱 포트에 401 | `HNetCfg.FwPolicy2`, `netsh`, `curl` |

`access.json`은 21:56:37 뒤로 바뀌지 않았습니다. 그래서 22:00:09의 창은 같은 요청의 창입니다.

## 고친 뒤 (같은 컴퓨터, 새로 설치한 상태)

방화벽 상태 읽기와 허가 창만 가짜로 바꾸고, 나머지는 설치한 제품으로 돌렸습니다. `windows`는 뜬 허가 창의 수입니다. 마지막 줄은 아무것도 바꾸지 않은 제품이고, 방화벽은 실제로 꺼져 있습니다.

```
PASS before a choice the page explains (0.3 s) windows=0 port8701=0
PASS after the choice it says that Windows asks (0.5 s) windows=1 port8701=0
restart while the window is open: exit 0
PASS after a restart of the gateway it still says so (0.0 s) windows=1 port8701=0
PASS a page opened anew says so too (0.3 s) windows=1 port8701=0
PASS choosing again opens no second window (0.0 s) windows=1 port8701=0
PASS a no: the phone connection is off, and the page can ask again (0.8 s) windows=1 port8701=0
PASS ask again opens a second window (0.5 s) windows=2 port8701=0
the yes comes at once, between two looks of the gateway
PASS a yes: the gateway turns the app port on by itself (4.6 s) windows=2 port8701=1
PASS a public network is named (0.3 s) windows=2 port8701=1
restart without the rule: exit 0
PASS a start without the rule keeps the port off and says so (0.3 s) windows=2 port8701=0
the firewall is turned off: within a minute the gateway opens the port by itself
PASS the page asks nothing while the firewall is off (0.3 s) windows=2 port8701=0
PASS the port opened by itself after the firewall was turned off
PASS the first choice with the firewall off (4.0 s) port8701=1 {"now":"지금: 집 Wi-Fi만 · http://<PC>:8701","words":"바꿨습니다. 새 주소의 QR이 필요하면 생성을 누르세요.","red":false,"askAgain":f
```

- 방화벽을 읽는 데 0.2초 걸렸습니다. 허가를 기다리는 프로그램은 자기를 띄운 프로그램이 끝나도 살아 있고, 나중에 켜진 프로그램이 기록만으로 알아봅니다(진짜 프로세스로 확인).
- PowerShell을 콘솔 없이 직접 띄우면 바로 꺼집니다. 그래서 `src/cli/firewall.ts`가 스스로 그 프로그램이 됩니다.
- 확인하지 못한 것: 방화벽이 켜진 윈도우에서 진짜 허가 창을 거쳐 규칙이 생기는 것.

## 공용 네트워크 안내가 접속 방식을 보지 않음 (명령 52)

방화벽이 켜져 있고 네트워크가 공용이며 규칙이 있는 상태를 가짜로 만들어 재현했습니다. 고치기 전 `firewall.ts`, `access.ts`, `pair.ts`, `doctor-windows.ts`에서 시험 5개가 실패했습니다.

| 접속 방식 | 앱 포트 | 규칙 | 고치기 전 | 고친 뒤 |
| --- | --- | --- | --- | --- |
| Tailscale, 자기 도메인 | 켜짐·꺼짐 | 있음(공용 제외) | 웹 화면, `zigmini doctor`, `zigmini pair`가 "공용에서는 폰이 연결하지 못합니다"라고 함 | 이 글이 없음 |
| Tailscale, 자기 도메인 | 켜짐 | 없음 | "아직 폰이 연결하지 못합니다" | "앱 포트는 지금 켜져 있습니다. 게이트웨이가 다시 시작하면 꺼집니다" |
| 집 Wi-Fi만 | 켜짐·꺼짐 | 있음·없음 | 맞음 | 그대로 |

Tailscale의 동작은 공식 소스에서 읽었습니다(2026-12-25, `tailscale/tailscale`의 main, `wgengine/router/osrouter`). `ifconfig_windows.go`의 `setPrivateNetwork`는 자기 어댑터의 네트워크를 개인으로 바꿉니다. `router_windows.go`는 자기 주소로 들어오는 접속을 허용하는 규칙 `Tailscale-In`을 만듭니다(`profile=private,domain`). 윈도우에서 Tailscale로 접속하는 것은 시험하지 못했습니다. 시험용 컴퓨터에 Tailscale이 없습니다.

## 웹 화면의 CPU (100%가 코어 하나)

경우마다 3초씩 쟀습니다. 빈 프로필의 브라우저를 실제 창으로 띄웠습니다. 값이 없는 줄(`{}`)은 1% 아래입니다.

Edge, 첫 번째:

```
SCREEN {"screen":[2560,1440],"inner":[2552,1316],"dpr":1,"focus":true}
FPS0 166
CASE page, as it is {"browser":"12%","renderer":"97%","GPU":"103%"}
CASE steps, 16 pictures a second {"renderer":"4%","GPU":"8%"}
CASE own layer {"renderer":"95%","GPU":"104%"}
CASE no send buttons, no drawing, no filters {"renderer":"91%","GPU":"102%"}
CASE timer, 10 pictures a second {"renderer":"2%","GPU":"2%"}
CASE timer, 10 pictures a second, running {"renderer":"9%","GPU":"10%"}
CASE EMPTY PAGE with one moving picture {"renderer":"63%","GPU":"84%"}
CASE EMPTY PAGE, still {}
```

Edge, 두 번째(다른 움직임 포함):

```
SCREEN {"screen":[2560,1440],"inner":[2552,1316],"dpr":1,"focus":true}
FPS0 166
CASE page, as it is {"renderer":"98%","GPU":"100%"}
CASE steps, 16 pictures a second {"renderer":"5%","GPU":"8%"}
CASE own layer {"renderer":"96%","GPU":"101%"}
CASE no send buttons, no drawing, no filters {"renderer":"96%","GPU":"99%"}
CASE timer, 10 pictures a second {"browser":"1%","GPU":"3%"}
CASE timer, 10 pictures a second, running {"renderer":"6%","GPU":"7%"}
CASE avatar still {}
CASE send buttons open {"renderer":"30%","GPU":"45%"}
CASE status hub ring (CSS) {"browser":"10%","network.mojom.NetworkService":"1%"}
CASE a frame request every frame, nothing drawn {"renderer":"20%","GPU":"1%"}
CASE avatar in steps, 10 pictures a second {"renderer":"10%","GPU":"13%"}
CASE avatar in steps, 24 pictures a second {"renderer":"32%","GPU":"44%"}
CASE avatar in steps, 30 pictures a second {"renderer":"17%","GPU":"24%"}
CASE avatar in steps, 60 pictures a second {"renderer":"38%","GPU":"47%"}
CASE EMPTY PAGE with one moving picture {"renderer":"71%","GPU":"76%"}
CASE EMPTY PAGE, still {}
```

Chrome:

```
SCREEN {"screen":[2560,1440],"inner":[2560,1313],"dpr":1,"focus":true}
FPS0 166
CASE page, as it is {"browser":"14%","renderer":"94%","GPU":"107%","network.mojom.NetworkService":"7%"}
CASE steps, 16 pictures a second {"GPU":"6%"}
CASE own layer {"renderer":"97%","GPU":"100%"}
CASE no send buttons, no drawing, no filters {"renderer":"98%","GPU":"101%"}
CASE timer, 10 pictures a second {"renderer":"1%"}
CASE timer, 10 pictures a second, running {"renderer":"4%","GPU":"6%"}
CASE EMPTY PAGE with one moving picture {"renderer":"52%","GPU":"86%"}
CASE EMPTY PAGE, still {}
```

- "send buttons open"은 클래스를 직접 넣어 연 상태입니다. "status hub ring (CSS)"은 움직임이 시작되지 않아 값이 없습니다. 작업 상태 그림이 일하는 동안 쓰는 양은 재지 못했습니다.
- 초당 10·24·30·60장은 한 번씩만 쟀고 값이 고르지 않습니다. 16장은 세 번 쟀습니다.
- 창을 띄우지 않는 Edge(초당 60장)에서는 같은 화면이 2~4%였습니다.

## 맥의 Chrome

비교할 값을 얻지 못했습니다. 보이는 창을 띄우지 않는 방식(headless)으로 두 번 쟀습니다. 전원은 연결되어 있었습니다.

| 언제 | 맥의 모니터 | 창 크기 | 초당 그린 장수 | 아바타가 움직일 때의 CPU |
| --- | --- | --- | --- | --- |
| 2026-12-25 22:31 | 꺼짐 | 1024x681 | 14 | 두 프로세스 합쳐 14% |
| 2026-12-26 00:11 | 켜짐(2560x1440 144Hz, 1920x1080 60Hz) | 2560x1353 | 21 | 두 프로세스 합쳐 10% |

이 방식은 모니터의 속도로 그리지 않습니다. 윈도우에서는 실제 창이 초당 165장을 그릴 때 약 200%였습니다. 맥에서 실제 창이 쓰는 양과 가려진 창이 쓰는 양은 모릅니다. 알려면 맥의 화면에 창을 띄워야 합니다.
