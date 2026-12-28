# Bug 791 on the web page (work 9452e8b1, 2026-12-25)

The page is the real web/ code of ca49e4ed9, served by a copy of test/preview/work-status-server.ts. The cards are what the real store,
watcher and server texts make for three works whose session could not be opened (below, "Items"); no text was written by hand.
Two of them have a second command waiting behind the failed one. Browser: Aside CLI (aside repl), only tabs this work opened; the size
was set back and the tab closed after each capture ("back").
The preview has no app.js, so on the phone size the class that its status button sets (app.js:441, status-open) was set by hand.
Labels such as STATUS.TITLE in the preview come from its short dictionary; the real page has their words.
The PNG files are not kept (.gitignore leaves them out).

The app reads the same two fields, state and stopped (android/core WorkStatus.kt:204, "workstate.stopped" in WorkStatusUiStrings.kt:16),
and shows the note as it comes. No android file changed.

## Captures
[
 {
  "name": "ko-desktop",
  "size": [
   1280,
   860
  ],
  "cards": [
   {
    "text": "메모리가 부족해 막힌작업멈춤기록 없음방금",
    "aria": "메모리가 부족해 막힌 작업, 멈춤 (명령을 작업 세션에 전달하지 못했습니다: 컴퓨터의 메모리가 부족합니다), 방금, 맡긴 모델: 기록 없음",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   },
   {
    "text": "세션이 닫히는 중인작업멈춤기록 없음방금",
    "aria": "세션이 닫히는 중인 작업, 멈춤 (명령을 작업 세션에 전달하지 못했습니다: 세션이 닫히는 중입니다), 방금, 맡긴 모델: 기록 없음",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   },
   {
    "text": "다른 오류로 막힌작업멈춤기록 없음방금",
    "aria": "다른 오류로 막힌 작업, 멈춤 (명령을 작업 세션에 전달하지 못했습니다: session_open_failed), 방금, 맡긴 모델: 기록 없음",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   }
  ],
  "tip": {
   "text": "메모리가 부족해 막힌 작업\n명령을 작업 세션에 전달하지 못했습니다: 컴퓨터의 메모리가 부족합니다\n맡긴 모델: 기록 없음",
   "left": 4,
   "right": 332.890625,
   "top": 363.734375,
   "bottom": 421.3125,
   "clipped": false
  },
  "back": [
   [
    1440,
    900
   ],
   [
    1440,
    900
   ]
  ]
 },
 {
  "name": "en-desktop",
  "size": [
   1280,
   860
  ],
  "cards": [
   {
    "text": "메모리가 부족해 막힌작업StoppedNo recordJust now",
    "aria": "메모리가 부족해 막힌 작업, Stopped (The command could not be delivered to the work session: the computer is short of memory), Just now, Assigned model: No record",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   },
   {
    "text": "세션이 닫히는 중인작업StoppedNo recordJust now",
    "aria": "세션이 닫히는 중인 작업, Stopped (The command could not be delivered to the work session: the session is closing), Just now, Assigned model: No record",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   },
   {
    "text": "다른 오류로 막힌작업StoppedNo recordJust now",
    "aria": "다른 오류로 막힌 작업, Stopped (The command could not be delivered to the work session: session_open_failed), Just now, Assigned model: No record",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   }
  ],
  "tip": {
   "text": "메모리가 부족해 막힌 작업\nThe command could not be delivered to the work session: the computer is short of memory\nAssigned model: No record",
   "left": 4,
   "right": 500.09375,
   "top": 363.734375,
   "bottom": 421.3125,
   "clipped": false
  },
  "back": [
   [
    1440,
    900
   ],
   [
    1440,
    900
   ]
  ]
 },
 {
  "name": "ko-phone",
  "size": [
   390,
   844
  ],
  "cards": [
   {
    "text": "메모리가 부족해 막힌작업멈춤기록 없음1분 전",
    "aria": "메모리가 부족해 막힌 작업, 멈춤 (명령을 작업 세션에 전달하지 못했습니다: 컴퓨터의 메모리가 부족합니다), 1분 전, 맡긴 모델: 기록 없음",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   },
   {
    "text": "세션이 닫히는 중인작업멈춤기록 없음1분 전",
    "aria": "세션이 닫히는 중인 작업, 멈춤 (명령을 작업 세션에 전달하지 못했습니다: 세션이 닫히는 중입니다), 1분 전, 맡긴 모델: 기록 없음",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   },
   {
    "text": "다른 오류로 막힌작업멈춤기록 없음1분 전",
    "aria": "다른 오류로 막힌 작업, 멈춤 (명령을 작업 세션에 전달하지 못했습니다: session_open_failed), 1분 전, 맡긴 모델: 기록 없음",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   }
  ],
  "tip": {
   "text": "메모리가 부족해 막힌 작업\n명령을 작업 세션에 전달하지 못했습니다: 컴퓨터의 메모리가 부족합니다\n맡긴 모델: 기록 없음",
   "left": 4,
   "right": 332.890625,
   "top": 32.125,
   "bottom": 89.703125,
   "clipped": false
  },
  "back": [
   [
    1440,
    900
   ],
   [
    1440,
    900
   ]
  ]
 },
 {
  "name": "en-phone",
  "size": [
   390,
   844
  ],
  "cards": [
   {
    "text": "메모리가 부족해 막힌작업StoppedNo record1 min ago",
    "aria": "메모리가 부족해 막힌 작업, Stopped (The command could not be delivered to the work session: the computer is short of memory), 1 min ago, Assigned model: No record",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   },
   {
    "text": "세션이 닫히는 중인작업StoppedNo record1 min ago",
    "aria": "세션이 닫히는 중인 작업, Stopped (The command could not be delivered to the work session: the session is closing), 1 min ago, Assigned model: No record",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   },
   {
    "text": "다른 오류로 막힌작업StoppedNo record1 min ago",
    "aria": "다른 오류로 막힌 작업, Stopped (The command could not be delivered to the work session: session_open_failed), 1 min ago, Assigned model: No record",
    "cls": "ws-node ws-unresponsive",
    "inView": true
   }
  ],
  "tip": {
   "text": "메모리가 부족해 막힌 작업\nThe command could not be delivered to the work session: the computer is short of memory\nAssigned model: No record",
   "left": 4,
   "right": 386,
   "top": 17.125,
   "bottom": 90.09375,
   "clipped": false
  },
  "back": [
   [
    1440,
    900
   ],
   [
    1440,
    900
   ]
  ]
 }
]

## Items
{
 "ko": [
  {
   "kind": "work",
   "id": "299c6b44-c25a-41f7-b19f-b0af2c0063e6",
   "conv": "main",
   "title": "메모리가 부족해 막힌 작업",
   "reported": 0,
   "state": "unresponsive",
   "reason": "command_admission_failed",
   "updatedAt": "2026-12-25T05:37:58.058Z",
   "stopped": true,
   "note": "명령을 작업 세션에 전달하지 못했습니다: 컴퓨터의 메모리가 부족합니다"
  },
  {
   "kind": "work",
   "id": "a7eb42ae-3128-419d-8cb6-f5a6a000c8af",
   "conv": "main",
   "title": "세션이 닫히는 중인 작업",
   "reported": 0,
   "state": "unresponsive",
   "reason": "command_admission_failed",
   "updatedAt": "2026-12-25T05:37:58.058Z",
   "stopped": true,
   "note": "명령을 작업 세션에 전달하지 못했습니다: 세션이 닫히는 중입니다"
  },
  {
   "kind": "work",
   "id": "166b6f47-3375-4ade-affe-0d08ad5b2735",
   "conv": "main",
   "title": "다른 오류로 막힌 작업",
   "reported": 0,
   "state": "unresponsive",
   "reason": "command_admission_failed",
   "updatedAt": "2026-12-25T05:37:58.058Z",
   "stopped": true,
   "note": "명령을 작업 세션에 전달하지 못했습니다: session_open_failed"
  }
 ],
 "en": [
  {
   "kind": "work",
   "id": "299c6b44-c25a-41f7-b19f-b0af2c0063e6",
   "conv": "main",
   "title": "메모리가 부족해 막힌 작업",
   "reported": 0,
   "state": "unresponsive",
   "reason": "command_admission_failed",
   "updatedAt": "2026-12-25T05:37:58.058Z",
   "stopped": true,
   "note": "The command could not be delivered to the work session: the computer is short of memory"
  },
  {
   "kind": "work",
   "id": "a7eb42ae-3128-419d-8cb6-f5a6a000c8af",
   "conv": "main",
   "title": "세션이 닫히는 중인 작업",
   "reported": 0,
   "state": "unresponsive",
   "reason": "command_admission_failed",
   "updatedAt": "2026-12-25T05:37:58.058Z",
   "stopped": true,
   "note": "The command could not be delivered to the work session: the session is closing"
  },
  {
   "kind": "work",
   "id": "166b6f47-3375-4ade-affe-0d08ad5b2735",
   "conv": "main",
   "title": "다른 오류로 막힌 작업",
   "reported": 0,
   "state": "unresponsive",
   "reason": "command_admission_failed",
   "updatedAt": "2026-12-25T05:37:58.058Z",
   "stopped": true,
   "note": "The command could not be delivered to the work session: session_open_failed"
  }
 ]
}
