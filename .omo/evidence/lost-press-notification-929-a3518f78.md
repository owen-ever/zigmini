# 버그 929의 근거: 사라진 누르기를 받은 창과 시각

작업 469c844d가 2026-12-30 KST에 안드로이드 15 가상 폰에서 남긴 기록에서 필요한 줄만 옮겼습니다. 원본은 임시 폴더 `/private/tmp/zgw-469c844d.zJhqWs`에 있고, 곧 지워질 수 있습니다. 작업 a3518f78은 원본을 읽기만 했습니다. 줄이 길어서 가운데를 `...`로 줄였습니다.

확인한 순서: 폰을 새로 등록합니다. 하단 메뉴가 나오면 "딸깍"(170, 2164)을 누르고, 약 2초 뒤 "작업"(665, 2164)을 누릅니다. 이것을 일곱 번 했습니다.

## 누르기를 받은 창

`menu7/merged-slow-7-dispatch.txt`에는 일곱 번의 전달 기록이 모두 있습니다. `OUTSIDE`는 화면에 있는 창이 자기 자리 밖의 누르기를 알게 되는 신호입니다.

| 회 | "딸깍"을 받은 창 | 그때 NotificationShade | "작업"을 누른 때 | "작업"을 받은 창 | 화면이 바뀜 |
| --- | --- | --- | --- | --- | --- |
| 1 | 앱 | OUTSIDE | 14:10:49.929 | 앱 | 예 |
| 2 | 앱 | OUTSIDE | 14:11:10.151 | 앱 | 예 |
| 3 | 앱 | OUTSIDE | 14:11:29.994 | **NotificationShade** | **아니요** |
| 4 | 앱 | OUTSIDE | 14:11:54.873 | 앱 | 예 |
| 5 | 앱 | OUTSIDE | 14:12:14.702 | 앱 | 예 |
| 6 | 앱 | OUTSIDE | 14:12:34.668 | 앱 | 예 |
| 7 | 앱 | OUTSIDE | 14:12:54.747 | **NotificationShade** | **아니요** |

- 된 다섯 번에는 "작업"을 누를 때 NotificationShade의 `OUTSIDE`가 없습니다. 알림 창이 이미 화면에 없었습니다.
- 3회는 약 5초 뒤 14:11:35.106에 같은 자리를 다시 눌렀습니다. 앱이 받았고 화면이 바뀌었습니다. 7회도 다시 누르자 바뀌었습니다(`menu7.log`). 7회의 다시 누르기는 전달 기록에 없습니다.

## 3회

`menu7/merged-slow-3-dispatch.txt` 7359, 7361, 7373, 7379행과 `menu7/merged-slow-7-dispatch.txt` 7385행:

```text
12-30 14:11:27.962 I/InputDispatcher: MotionEvent(... action=OUTSIDE ... pointers=[0: (0.0, 0.0)]) ... to 46e6d54 NotificationShade (server)
12-30 14:11:27.962 I/InputDispatcher: MotionEvent(... action=DOWN ... pointers=[0: (170.0, 2164.0)]) ... to 77fecd1 dev.zigmini.app/dev.zigmini.app.MainActivity (server)
12-30 14:11:29.994 I/InputDispatcher: MotionEvent(... action=DOWN ... pointers=[0: (665.0, 2164.0)]) ... to 46e6d54 NotificationShade (server)
12-30 14:11:29.996 I/InputDispatcher: MotionEvent(... action=UP ... pointers=[0: (665.0, 2164.0)]) ... to 46e6d54 NotificationShade (server)
12-30 14:11:35.106 I/InputDispatcher: MotionEvent(... action=DOWN ... pointers=[0: (665.0, 2164.0)]) ... to 77fecd1 dev.zigmini.app/dev.zigmini.app.MainActivity (server)
```

`menu7/merged-slow-3.txt` 2614, 2731, 2787행(알림이 뜨고 접힌 때):

```text
12-30 14:11:26.025 W/FrameTracker: Missed SF frame:... CUJ=J<NOTIFICATION_HEADS_UP_APPEAR>
12-30 14:11:29.553 W/TouchableRegionManager: onHeadsUpPinnedModeChanged
12-30 14:11:30.081 W/FrameTracker: Missing SF jank callback ... CUJ=J<NOTIFICATION_HEADS_UP_DISAPPEAR>
```

`menu7/merged-slow-3-windows.txt` 1387행(누른 바로 뒤의 창 목록, 알림 창이 누르기를 받는 자리는 화면 전체):

```text
1: name=46e6d54 NotificationShade, ... frame=[0,0][1080,2340], ... touchableRegion=[0,0][1080,2340], ...
```

접히기 시작한 뒤 0.441초에 눌렀고, 접힘은 0.528초에 끝났습니다.

## 7회

`menu7/merged-slow-7-dispatch.txt` 17387, 17389, 17401, 17407행:

```text
12-30 14:12:52.676 I/InputDispatcher: MotionEvent(... action=OUTSIDE ... pointers=[0: (0.0, 0.0)]) ... to 46e6d54 NotificationShade (server)
12-30 14:12:52.676 I/InputDispatcher: MotionEvent(... action=DOWN ... pointers=[0: (170.0, 2164.0)]) ... to 3f7e6f8 dev.zigmini.app/dev.zigmini.app.MainActivity (server)
12-30 14:12:54.747 I/InputDispatcher: MotionEvent(... action=DOWN ... pointers=[0: (665.0, 2164.0)]) ... to 46e6d54 NotificationShade (server)
12-30 14:12:54.748 I/InputDispatcher: MotionEvent(... action=UP ... pointers=[0: (665.0, 2164.0)]) ... to 46e6d54 NotificationShade (server)
```

`menu7/merged-slow-7.txt` 2708, 2785행:

```text
12-30 14:12:54.297 W/TouchableRegionManager: onHeadsUpPinnedModeChanged
12-30 14:12:54.830 W/FrameTracker: Missing SF jank callback ... CUJ=J<NOTIFICATION_HEADS_UP_DISAPPEAR>
```

접히기 시작한 뒤 0.450초에 눌렀고, 접힘은 0.533초에 끝났습니다. 이 회의 창 목록은 알림 창이 사라진 뒤에 찍혀서, 알림 창의 자리는 3회에서만 보았습니다.

## 새벽 패키지의 앱(`5eeaf55`)

이 앱도 세 번 가운데 한 번 "작업"이 먹지 않았고, 약 8초 뒤 다시 누르자 됐습니다(`menu3.log`). 그때는 받는 창을 기록하지 않았습니다. `menu3/dawn-slow-3.txt` 2254, 2306행:

```text
12-30 14:00:23.489 W/TouchableRegionManager: onHeadsUpPinnedModeChanged
12-30 14:00:24.026 W/FrameTracker: Missing SF jank callback ... CUJ=J<NOTIFICATION_HEADS_UP_DISAPPEAR>
```

사라진 누르기의 시각은 폰이 켜진 뒤의 시간(134.485초)으로만 남았습니다. 3회와 7회의 기록에 맞춰 계산하면 14:00:23.9~24.0쯤이고, 알림이 접히던 때와 겹칩니다. 이 시각은 계산한 값입니다.

## 어느 알림이었나

이 기록들에는 알림을 보낸 앱의 이름이 없습니다. 3회와 7회의 화면 사진(`menu7/merged-slow-3-moment.png`, `menu7/merged-slow-7-moment.png`)에는 상태 줄에 동그라미 i 아이콘이 있고, 대화에 새 질문 카드가 있습니다. 앱의 질문·답변 알림은 이 아이콘(`ic_dialog_info`)을 씁니다. 그래서 앱의 질문·답변 알림으로 봅니다. 사진은 옮기지 않았습니다.

## 원본의 SHA-256 앞 16자리

| 파일 | SHA-256 |
| --- | --- |
| `menu7.log` | `f7b1db856d8498dc` |
| `menu7/merged-slow-3-dispatch.txt` | `49b77d56f4cc6821` |
| `menu7/merged-slow-7-dispatch.txt` | `d4b5576f7f40eb3e` |
| `menu7/merged-slow-3.txt` | `7c783350891f29bc` |
| `menu7/merged-slow-7.txt` | `ee4138d7314b0f48` |
| `menu7/merged-slow-3-windows.txt` | `149c3019d747d011` |
| `menu3/dawn-slow-3.txt` | `c98c3ce1ffc2f8b9` |
