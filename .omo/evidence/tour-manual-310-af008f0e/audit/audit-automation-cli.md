# 매뉴얼 감사: 예약 실행·헤비슬롯·음성·설명서·규칙·단축키·공통·CLI (3.1.0-beta)

판정 수: 빠짐 16, 틀림 4, 한영 다름 1 (계 21). 매뉴얼은 docs/manual.ko.md / docs/manual.md, 처음 쓰는 사람에게 중요한 순서입니다.

| 매뉴얼 위치 (ko 줄 / en 줄) | 매뉴얼이 말하는 것 | 실제 (파일:줄 근거) | 판정 | 고칠 문장 제안 (한국어 / English) |
|---|---|---|---|---|
| 835, 837, 843 / 839, 841, 847 | stop은 멈추기만, update는 버전만 안내. setup 옵션 없음 | `stop --uninstall`(제거), `setup --access`(폰 접속), `update --force`가 있음. src/cli/messages.ts:11 | 빠짐 | `zigmini stop --uninstall`: 멈추고 자동 시작 등록까지 지웁니다. `zigmini setup --access <방식>`: 폰 접속 방식을 정합니다. `zigmini update --force`: 답변 중이어도 업데이트합니다. / `stop --uninstall` also removes auto start. `setup --access <mode>` sets how the phone connects. `update --force` updates even during a reply. |
| 539 / 543 | 박수 감지: 켜면 박수 두 번으로… | 처음부터 **켜짐**(마이크가 있고 끈 적 없으면). 브라우저에 저장. web/voice.js:58; web/app.js:3559-3569 | 빠짐 | 박수 감지는 처음부터 켜져 있고 마이크 허용을 물을 수 있습니다. 원치 않으면 "박수 감지 켜짐"을 눌러 끕니다. / Clap detection is on by default and may ask for the microphone. Click "Clap detection on" to turn it off. |
| 538 / 542 | "귀 닫아": 호출어 대기를 끕니다 | 그냥 말하면 무시됨. "헤이 지그" 뒤에 말하거나 입력해야 함. web/app.js:3437-3449, 2510-2526; web/commands.js:27 | 틀림 | "헤이 지그, 귀 닫아"라고 말하거나 "귀 닫아"를 입력해 보내면 호출어 대기를 끕니다. / Say "Hey Zig, 귀 닫아", or type 귀 닫아 (or /closeears) and send it. |
| 536 / 540 | 취소는 Esc나 입력창 수정 | 말로도 취소: 취소·그만·아니야·아니·멈춰(cancel·stop). "헤이 지그"만 부르면 "말씀하세요"로 바뀌고 다음 말을 받음. web/app.js:3433-3449; web/i18n/wake.js:8,14 | 빠짐 | "헤이 지그"만 부르면 "말씀하세요"가 보이고 다음 말을 받습니다. 남은 초 동안 "취소"나 "그만"이라고 말해도 취소됩니다. / Say just "Hey Zig" and it shows "Speak now". During the countdown you can also say "cancel" or "stop". |
| 469 / 473 | 폰 알림은 놓침만 | 실패, 중단, 앞 작업 때문에 건너뜀(막는 작업마다 처음 한 번), 작업 시간 초과도 알림. src/schedule/runs.ts:256-258, 307, 368; src/server-text.ts:56-66 | 빠짐 | 실행이 실패하거나 중단되거나, 앞 작업 때문에 처음 건너뛰거나, 작업이 시간 상한을 넘겨도 폰에 알립니다. / The phone is also told when a run fails or is interrupted, is first skipped because of unfinished work, or its work runs too long. |
| 482 / 486 | 시간 상한의 범위만 안내 | 작업 상한이 지나면 작업에 멈춤 요청. 기본값은 스크립트 60초, 작업 120분. src/schedule/runs.ts:357-368; src/schedule/api.ts:24-25 | 빠짐 | 처음 값은 스크립트 60초, 작업 120분입니다. 작업 시간 상한이 지나면 작업에 멈추라고 요청합니다. / Defaults are 60 seconds and 120 minutes. Past the work limit, the work is asked to stop. |
| 459 / 463 | 주기: 한 번만 | 한 번만 예약은 실행하거나 놓치면 스스로 꺼짐. src/schedule/runs.ts:216, 263 | 빠짐 | "한 번만" 예약은 한 번 실행하거나 놓치면 꺼집니다. / A "Once" schedule turns off after it runs or is missed. |
| 502 / 506 | 대화로는 만들기 카드만 안내 | 바꾸기·지우기·켜기·끄기도 확인 카드로 함. src/schedule/proposals.ts:18-19; src/server-text.ts:71-76 | 빠짐 | 예약을 바꾸거나 지우거나 켜고 끄는 일도 main에게 부탁할 수 있고, 확인함 카드에서 허가해야 합니다. / You can also ask main to change, delete, turn on or off a schedule. Each needs your approval on a card. |
| 516 / 520 | 전체 수를 1~8로 맞춤 | 최대치는 코어 3개당, 메모리 4GiB당 1개로 제한. build·android·omo-check는 한 번에 1개. src/heavy-capacity.ts:68-72, 142-146 | 빠짐 | 최대 수는 맥의 코어와 메모리에 따라 작아질 수 있습니다. 빌드, Android, OMO 검사는 종류마다 한 번에 하나만 돕니다. / The maximum depends on the Mac's cores and memory. Build, Android and OMO checks run one at a time per kind. |
| 512-514 / 516-518 | 헤비슬롯의 시간 상한 설명 없음 | 슬롯 실행은 상한이 있음: test 150, android 30, mutation 90, omo-check 30, build 60분. `--limit <분>`으로 변경. src/heavy-slots.ts:26-28 | 빠짐 | 헤비슬롯 명령은 시간 상한(시험 150분, 빌드 60분, 뮤테이션 90분, Android·OMO 검사 30분)이 지나면 멈춥니다. `--limit <분>`으로 바꿉니다. / A slot run stops at its time limit (test 150, build 60, mutation 90, Android and OMO check 30 minutes). Change it with `--limit <minutes>`. |
| 835-848 / 839-852 | CLI 목록에 heavy, rules 없음 | 둘 다 있는 명령(2.8, 2.12에서만 설명). src/cli/main.ts:110, 117; src/cli/messages.ts:11, 123 | 빠짐 | `zigmini heavy <종류> -- <명령>`: 무거운 명령을 차례대로 실행합니다. `zigmini rules [check]`: 에이전트 규칙을 봅니다. / `zigmini heavy <kind> -- <command>` runs a heavy command in turn. `zigmini rules [check]` shows agent rules. |
| 850 / 854 | 전체 목록은 설치 안내서 '명령' 절 | 그 표에 `heavy`가 없음. docs/setup.ko.md:273-293; src/cli/messages.ts:123 | 틀림 | 더 많은 명령과 옵션은 `zigmini --help`로 봅니다. / Run `zigmini --help` for more commands and options. |
| 845 / 849 | merge-check 종료 코드 0~3 | 4(문서 시험만 돌림)가 있음. src/merge/classify.ts:87, 94-95 | 틀림 | …3 충돌, 4 문서 시험만 다시 돌립니다. / …3 conflict, 4 run only the documentation tests. |
| 844 / 848 | scan 종료 코드 0~3 | 4(결과물 검사 꺼짐)가 있음. src/repo-security-setting.ts:11; src/cli/main.ts:83-86 | 빠짐 | …4 결과물 검사가 꺼져 있음. / …4 repository check is turned off. |
| 660-662 / 664-666 | `@` 파일 메뉴 키 없음 | ↑/↓ 이동, Enter·Tab 선택, Esc 닫기. web/attachments.js:416-423 | 빠짐 | \| 위/아래, Enter, Tab, Esc \| @ 파일 메뉴 \| 옮기고, 고르고, 닫습니다. \| / \| Up/Down, Enter, Tab, Esc \| @ file menu \| Move, choose, close. \| |
| 667-673 / 671-677 | 에이전트 창 키 없음 | Esc 닫기, Tab 초점 순환. web/app.js:8545-8563 | 빠짐 | \| Esc, Tab \| 에이전트 창 \| 닫습니다. 초점이 창 안에서 돕니다. \| / \| Esc, Tab \| Agents window \| Closes; focus stays inside. \| |
| 648-675 / 652-679 | 전송 버튼·투어·도표 키 없음 | 전송 버튼에서 ↑/↓로 모드 버튼 이동; 투어 Esc 종료; 도표 Enter·Space 선택, Esc 해제. web/sendmode.js:124-131; web/tour.js:141; web/diagram.js:636-646 | 빠짐 | 세 행을 추가합니다. 전송 버튼 ↑/↓: 전송 방식 고르기. 투어 Esc: 끝내기. 도식 Enter/Space/Esc: 선택·해제. / Add rows: Up/Down on Send picks a send mode; Esc ends the tour; Enter/Space/Esc selects or clears in a diagram. |
| 613 / 617 | 규칙을 붙인다고만 안내 | `rules.md`를 고쳐도 열린 세션은 이전 내용. src/agent-rules.ts:9-10 | 빠짐 | `rules.md`를 고치면 새 세션부터 적용됩니다. 바로 적용하려면 "새 세션"을 누릅니다. / Changes to `rules.md` apply from a new session. Use New session to apply them now. |
| 543-544 / 547-548 | "English" 버튼이 영어 판으로 바꿈 | 버튼은 **다른** 언어 이름. 영어 화면에서는 "한국어". web/app.js:6041; android/app/src/main/kotlin/dev/zigmini/app/ui/Manual.kt:31-35 | 틀림 | 언어 버튼("English" 또는 "한국어")을 누르면 다른 언어 판이 보입니다. / The language button ("English" or "한국어") switches to the other version. |
| 798 / 802 | 완료된 칸을 눌러 비움 | 취소된 칸도 비움. web/workstatus.js:48 | 빠짐 | 작업이 완료되거나 취소되면 칸을 눌러 비웁니다. / Tap a completed or cancelled slot to clear it. |
| 520 / 524 | ko: 처음 도는 명령끼리는 3분 안에 함께 시작 안 함 | en은 "while the first one still runs" 조건이 있고 코드가 그렇게 동작. src/heavy-use.ts:114-116 | 한영 다름 | 첫 명령이 도는 동안에는 처음 도는 다른 명령이 3분 안에 시작하지 않습니다. / (영어 유지) |

## 맞음을 확인한 것
- 예약 상한(50개, 80자, 8000자, 16KiB, 5~600초, 10~1440분, 동시 스크립트 4개, 출력 16KiB), 최근 기록 5건.
- 예약의 30분 늦은 실행·놓침, 작업 제목 "예약: ", 화면 버튼·상태 이름, 변수 네 개.
- 헤비슬롯: 종류 5개, 스위치 이름, 15초 주기, CPU 60%/90%, 디스크 15GiB, 추월 4번·60분, 카드 문구, mutation 절반과 test 대체.
- 음성 켜짐/꺼짐, 호출어 3초 자동 전송, "헤이 헤이 헤이", 박수 두 번.
- 웹 매뉴얼 버튼·Esc·×·바깥 누르기, 앱의 상태 태그 → "매뉴얼" 경로, 없는 매뉴얼 안내.
- `zigmini rules`, `rules check` 출력과 종료 코드 1.
- 단축키 표의 기존 행: Ctrl+E, Ctrl+C, 입력창 Enter 계열·Esc·화살표, 슬래시 메뉴, 확인함·설정·매뉴얼, 참조 태그, 작업 칸.
- CLI의 start, restart, status, doctor [--fix], pair [--apk], consent, security import-baseline, rotate-main.
- 한영 비교: 위 1건 말고는 담당 절의 내용 차이를 찾지 못했습니다.

## 확인하지 못한 것
- 화면을 실제로 띄운 확인: 브라우저·서버·앱 실행이 범위 밖이라 코드만 봤습니다.
- 음성 인식이 "귀 닫아" 같은 말을 어떻게 받아 적는지: 실행이 필요합니다.
- 5.2의 답 재전송 처리, 5.4의 스키마 안내·Mac 접근 권한·잠금 해제 해결 절차의 전체 동작: 라벨 일부만 확인했습니다.
- macOS 권한 창 등 운영체제가 보여 주는 화면.
