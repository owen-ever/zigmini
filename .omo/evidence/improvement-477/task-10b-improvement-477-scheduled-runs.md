# Task 10b: Scheduled runs in the user manual (improvement 477)

Sections: docs/manual.md "#### Scheduled runs" and docs/manual.ko.md "#### 예약 실행", both under 2.8 Settings, before the voice settings subsection.

## UI labels vs web/i18n/schedules.js

| lang | label | in manual section | in schedules.js `lang` values |
| --- | --- | --- | --- |
| en | Scheduled runs | true | true |
| en | Add schedule | true | true |
| en | Name | true | true |
| en | Content type | true | true |
| en | Fixed text | true | true |
| en | Script | true | true |
| en | Instruction text | true | true |
| en | Repeat | true | true |
| en | Once | true | true |
| en | Every day | true | true |
| en | Chosen weekdays | true | true |
| en | Date | true | true |
| en | Weekdays | true | true |
| en | Time | true | true |
| en | Save | true | true |
| en | off | true | true |
| en | Edit | true | true |
| en | Delete | true | true |
| en | Confirm deletion | true | true |
| en | Test run | true | true |
| en | Output | true | true |
| en | No output | true | true |
| en | Run now | true | true |
| en | Recent runs | true | true |
| en | Copy work ID | true | true |
| en | Work started | true | true |
| en | Script running | true | true |
| en | Skipped (no output) | true | true |
| en | Skipped (previous run still going) | true | true |
| en | Missed | true | true |
| en | Previous work not finished | true | true |
| ko | 예약 실행 | true | true |
| ko | 예약 추가 | true | true |
| ko | 이름 | true | true |
| ko | 내용 종류 | true | true |
| ko | 고정 지시문 | true | true |
| ko | 스크립트 | true | true |
| ko | 지시문 | true | true |
| ko | 주기 | true | true |
| ko | 한 번만 | true | true |
| ko | 매일 | true | true |
| ko | 요일 지정 | true | true |
| ko | 날짜 | true | true |
| ko | 요일 | true | true |
| ko | 시각 | true | true |
| ko | 저장 | true | true |
| ko | 꺼짐 | true | true |
| ko | 편집 | true | true |
| ko | 삭제 | true | true |
| ko | 삭제 확인 | true | true |
| ko | 시험 실행 | true | true |
| ko | 출력 | true | true |
| ko | 출력 없음 | true | true |
| ko | 지금 실행 | true | true |
| ko | 최근 기록 | true | true |
| ko | 작업 ID 복사 | true | true |
| ko | 작업 시작 | true | true |
| ko | 스크립트 실행 중 | true | true |
| ko | 건너뜀(출력 없음) | true | true |
| ko | 건너뜀(앞 실행 진행 중) | true | true |
| ko | 놓침 | true | true |
| ko | 앞 작업이 안 끝남 | true | true |

Mismatches: 0

## Limits and status words in both languages

| number | English section | Korean section |
| --- | --- | --- |
| 50 | true | true |
| 80 | true | true |
| 8000 | true | true |
| 16 | true | true |
| 5 | true | true |
| 600 | true | true |
| 10 | true | true |
| 1440 | true | true |
| 4 | true | true |
| 30 | true | true |

Sources: src/schedule/api.ts SCHEDULE_INPUT_LIMITS (80, 8000, 16 KiB, 5 to 600 s, 10 to 1440 min), RECENT_OCCURRENCES 5; src/schedule/runs.ts LATE_GRACE_MS 30 min, MAX_RUNNING_SCRIPTS 4; 50 from the schedule limit. Status words: six rows in each table, mapped to schedules.state.* (started, running, skipped_empty, skipped_overlap, missed, failed).

## Hangul in the English section

`[가-힣]` lines outside the zigmini-diagram block and inside it: 0 lines.

## Dash check

U+2013 / U+2014 count: English 0, Korean 0.

## Tests

`env -i HOME PATH USER LOGNAME SHELL TMPDIR=<mktemp -d> LANG=en_US.UTF-8 bun test test/unit/manual.test.ts`

```
(pass) the manual opens in the UI language, its texts come from web/i18n/manual.js, and a language change reloads an open manual [0.33ms]

 12 pass
 0 fail
 59 expect() calls
Ran 12 tests across 1 file. [22.00ms]
```

## Round 2 (verifier needs-fix on 9f87716f)

Changes: 5.1 link in both manuals (M1); Failed / 실패 row says "for example" / "예를 들어" and names the other causes (M2); 16 KiB output limit, the four ZGW_SCHEDULE_* names and a generic POSIX sh example that prints only when a file under /tmp exists (M3); Test run on a fixed text shows the text; several missed runs give one record and one notice (src/schedule/runs.ts:187-188, only the last late due time goes to recordMissed).

### 5.1 links and target slugs

The manuals had no in-page links before, so the GitHub heading slug was used, the same convention the repo docs use for cross-file links (for example operator.ko.md#예약-실행-스크립트).

| file | link in 5.1 | heading slug | headings with that slug |
| --- | --- | --- | --- |
| docs/manual.md | true | #scheduled-runs | 1 |
| docs/manual.ko.md | true | #예약-실행 | 1 |

### UI labels after round 2

| lang | label | in manual section | in schedules.js values |
| --- | --- | --- | --- |
| en | Scheduled runs | true | true |
| en | Add schedule | true | true |
| en | Name | true | true |
| en | Content type | true | true |
| en | Fixed text | true | true |
| en | Script | true | true |
| en | Instruction text | true | true |
| en | Repeat | true | true |
| en | Once | true | true |
| en | Every day | true | true |
| en | Chosen weekdays | true | true |
| en | Date | true | true |
| en | Weekdays | true | true |
| en | Time | true | true |
| en | Save | true | true |
| en | off | true | true |
| en | Edit | true | true |
| en | Delete | true | true |
| en | Confirm deletion | true | true |
| en | Test run | true | true |
| en | Output | true | true |
| en | No output | true | true |
| en | Run now | true | true |
| en | Recent runs | true | true |
| en | Copy work ID | true | true |
| en | Work started | true | true |
| en | Script running | true | true |
| en | Skipped (no output) | true | true |
| en | Skipped (previous run still going) | true | true |
| en | Missed | true | true |
| en | Previous work not finished | true | true |
| ko | 예약 실행 | true | true |
| ko | 예약 추가 | true | true |
| ko | 이름 | true | true |
| ko | 내용 종류 | true | true |
| ko | 고정 지시문 | true | true |
| ko | 스크립트 | true | true |
| ko | 지시문 | true | true |
| ko | 주기 | true | true |
| ko | 한 번만 | true | true |
| ko | 매일 | true | true |
| ko | 요일 지정 | true | true |
| ko | 날짜 | true | true |
| ko | 요일 | true | true |
| ko | 시각 | true | true |
| ko | 저장 | true | true |
| ko | 꺼짐 | true | true |
| ko | 편집 | true | true |
| ko | 삭제 | true | true |
| ko | 삭제 확인 | true | true |
| ko | 시험 실행 | true | true |
| ko | 출력 | true | true |
| ko | 출력 없음 | true | true |
| ko | 지금 실행 | true | true |
| ko | 최근 기록 | true | true |
| ko | 작업 ID 복사 | true | true |
| ko | 작업 시작 | true | true |
| ko | 스크립트 실행 중 | true | true |
| ko | 건너뜀(출력 없음) | true | true |
| ko | 건너뜀(앞 실행 진행 중) | true | true |
| ko | 놓침 | true | true |
| ko | 앞 작업이 안 끝남 | true | true |

Mismatches: 0

### New limits and names in both languages

| pattern | English section | Korean section |
| --- | --- | --- |
| 16 KiB (en) / 16KiB (ko) | true | true |
| ZGW_SCHEDULE_ID | true | true |
| ZGW_SCHEDULE_NAME | true | true |
| ZGW_SCHEDULE_DUE_AT | true | true |
| ZGW_SCHEDULE_LAST_STARTED_AT | true | true |
| 30 | true | true |

### Hangul and dash checks

`[가-힣]` lines: English section 0, English 5.1 0.
U+2013 / U+2014: English section 0, Korean section 0, English 5.1 0, Korean 5.1 0.

### Tests

`env -i ... TMPDIR=<mktemp -d> LANG=en_US.UTF-8 bun test test/unit/manual.test.ts test/unit/manual-layout.test.ts`

```
13 pass
 0 fail
 59 expect() calls
Ran 13 tests across 2 files. [24.00ms]
```

## Round 3: 5.1 points to the section by name

The round 2 in-page links did nothing in the in-app viewers, so 5.1 now names the section in plain text. The web manual renders through renderMarkdown in web/app.js (loadManual) and gives headings no id. Its click handler only takes manual.md and manual.ko.md links, and web/manual.js manualLinkLang returns null for "#...". The Android manual (android ui/Manual.kt, AnswerMarkdown) has no link handling at all.

| file | 5.1 line present | in-page "](#" links left | operator link kept |
| --- | --- | --- | --- |
| docs/manual.md | true ("To start a work at set times on its own, see **Scheduled runs** under 2.8 Settings in this manual.") | 0 | true |
| docs/manual.ko.md | true ("정해 둔 시각에 작업을 알아서 시작하려면 이 매뉴얼 2.8 설정의 **예약 실행**을 보세요.") | 0 | true |

Target: "#### Scheduled runs" / "#### 예약 실행" under "### 2.8 Settings" / "### 2.8 설정". Hangul lines in English 5.1: 0. U+2013 / U+2014 in 5.1: English 0, Korean 0.

```
13 pass
 0 fail
 59 expect() calls
Ran 13 tests across 2 files. [27.00ms]
```
