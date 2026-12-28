# Audit: can the work watcher miss a stall, or tell main too late?

Date: 2026-12-28 KST. Code: worktree branch at `1671b0636` (same as origin/dev). `ww` = `src/work-watch.ts`.

Marks: CONFIRMED = a code path at the cited line, or a record. ASSUMED = not proven. "Probe" = the real `judge()`
was called with made-up input at 11, 31, 81, 151, 1441 and 10080 minutes of quiet. No gateway, store or test suite ran.

## Short answer

Yes. Several verdicts have no deadline (`next: Infinity`), and some of them cover real stalls. A standing `waiting`
report and an open question are the two that matter most. Both are deliberate rules with tests. The 24-hour housekeeping
check is no safety net: it closes a work without waking main (hole 2).

## 1. Every verdict of `judgeRun` for an unfinished work

How main is woken (CONFIRMED):
- `wake_main` records one update per quiet period, keyed by the last record (ww:1427-1438).
- `broken` records one update per command, for good (ww:1484-1493).
- Housekeeping has its own route: one alert per command, for example `reconcile_confirm_no_report` for an idle work with a known child count
  and no report (`src/housekeeping/reconcile/work.ts:85`, `:126-127`; `src/work.ts:2158-2168`). It does not cover holes 1 to 5.
- None of these repeats. An update waits for main's own turn state (`src/hub.ts:2346-2359`), so delivery can be later than the alert.

"Silent for good" = the work can stay there and the watcher never wakes main. All rows are CONFIRMED by code.

| Reason | Line | What ends it | Main woken | Silent for good? |
|---|---|---|---|---|
| `omo_not_ready` | ww:711 | engine connection and recovery | no | yes, while the engine is away (hole 9) |
| `decision_pending` | ww:712-714 | a person answers; `Infinity` | no | **yes** (hole 1) |
| `human_request_without_card` | ww:717-720 | signal; `Infinity` | once per command | no |
| `no_command` | ww:722 | a command; `Infinity` | no | not reachable: every work has a start command |
| `compaction_running` | ww:740-745 | end of summary, or 10 min | once per quiet period | no |
| `command_admission_failed` | ww:748-759 | resend, or 10 min from first failure | once per command | no |
| `runtime_unknown` | ww:761 | a state read; `Infinity` | no | **yes** (hole 6) |
| `children_running` (short wake) | ww:765-767 | 30 s | no | no |
| `active` (running) | ww:791 | 10 min without an engine event, 60 min in a tool or an unobserved run; heavy run deadline + 1 min | no | **yes**, if events go on (hole 5) or a slot wait has no holder (hole 8) |
| `no_activity`, unresponsive | ww:787-790 | 20 min more | no, card only | no |
| `no_activity`, broken | ww:784-786 | activity; `Infinity` | once per command | second time on the same command: **yes** (hole 3) |
| `children_running` (stopped) | ww:796-800 | 150 min from the last record | once per quiet period | no, but late |
| `children_unknown` (cancel) | ww:805 | child list or lifecycle read; `Infinity` | no | **yes** (hole 4) |
| `cancel_receipt_pending` | ww:811 | engine Stop receipt; `Infinity` | no | **yes** (hole 4) |
| `cancel_stop_failed` | ww:812-815 | signal; `Infinity` | once per command | no |
| `cancel_unconfirmed` | ww:817 | later lifecycle read; `Infinity` | no | **yes** (hole 4) |
| `cancel_owned_running` | ww:818 | owned runs end; `Infinity` | no | **yes** (hole 4) |
| `provider_retry_scheduled` | ww:822-827 | the retry starts; `Infinity` | no | **yes** (hole 7) |
| `provider_retry_settling` | ww:829-831 | idle state read; `Infinity` | no | **yes**, if that read gets no answer (hole 7) |
| `model_error`, `retry_exhausted` | ww:832-835 | new run or report; `Infinity` | once per command | repeat on the same command: **yes** (hole 3) |
| `compaction_failed` | ww:842-849 | report or applied summary; `Infinity` | once per command | repeat: hole 3 |
| `command_sending`, behind an `unknown` command | ww:854-857 | 10 min | once (`stall_unconfirmed`) | no |
| `command_sending`, any other | ww:855-857 | the send; `Infinity` | no | **yes** (hole 6) |
| `command_delivery_unknown` | ww:859-864 | 10 min, then `command_undelivered` (broken) | once per command | no |
| `command_rejected` | ww:866 | new command; `Infinity` | not here; the router tells main (`src/work.ts:1178`, `:1286-1290`) | no |
| `reported_waiting`, engine idle | ww:878 with ww:613 | new command or run; `Infinity` | no | **yes** (hole 2) |
| `reported_waiting`, engine active | ww:601-604, ww:876 | 150 min | once, card stays "waiting" | no, but late |
| `reported_progress`, engine idle | ww:609-612 | 10 min, then `stall_stopped` or `merge_wait` | once per quiet period | no |
| `reported_progress`, lifecycle never read | ww:872 with ww:613 | lifecycle read; `Infinity` | no | **yes** (hole 6) |
| `merge_wait` | ww:686-690 | merge queue asked every 10 min; 150 min | once per quiet period | no, but late |
| `heavy_running`, `heavy_waiting` | ww:599, ww:879 | deadline + 1 min of the run or of the slot holders | then `stall_slot_overdue`/`_blocked`, once | no holder: **yes** (hole 8) |
| `heavy_ended` | ww:605-608 | 10 min, then `stall_slot_ended` | once per quiet period | no |
| `session_active` | ww:880 | 150 min, then `stall_outside_slot` | once per quiet period | no, but late |
| `stopped` | ww:898-910 | 10 min (at once after a disconnect cut) | asks the work, not main | no |
| `stopped_without_report` | ww:907-909 | the status request; `Infinity` | no, one request to the work | no |
| `status_requested` | ww:881-892 | 10 min, then `status_request_unanswered` (broken) | once per command | no |
| all `stall_*` after their one wake | ww:647 | judged every 60 s, same key | never again in that quiet period | main was told once; if main does nothing, nobody is told again |

## 2. The holes, most important first

**Hole 1. An open question hides a hung or stopped work.** CONFIRMED (code and probe: 7 days silent).
- Input: a work asks an optional question and works on, then its run hangs, or it stops. One decision is `pending` or `needs_review`.
- Why: ww:712 returns before every running or stopped rule. `awaitingWorkDecisions` counts optional questions too (`src/store.ts:4093-4095`).
  Housekeeping also keeps such a work (`src/housekeeping/reconcile/work.ts:74`).
- Pinned: yes for a stopped work (`test/unit/work-watch-verdict.guards.ts:439-452`, silent at 24 h). No test found pins a hung run with an optional question.
- Smallest change: apply ww:712 only when the run is stopped, or when an open decision is `required`. A streaming run then keeps `no_activity`.

**Hole 2. A work that reported `waiting` and never wakes.** CONFIRMED (code and probe: 7 days silent).
- Input: last report `waiting`, engine idle, no heavy run that ended after the last record. For example, its watch or background command ended and did not wake it.
- Why: only `progress` gets the 10-minute rule (ww:872), so `stallJudge` ends at `next: Infinity` (ww:613). A wait that ended (`waitEndedAt`) is known but not used.
- Main did hear the `waiting` report itself, so a wait for main is no hole. A wait for the work's own machinery is one.
- 24-hour check: it closes the work as `failed` (`src/housekeeping/reconcile/stall.ts:143`), but as an `observation` (`src/store.ts:4050-4056`),
  and observations never wake main (`src/store.ts:4592-4595`). Main hears only about the unclear cases (`stall.ts:121-124`, `:144`).
- Pinned: yes (`test/unit/work-watch-stall.guards.ts:284`, `test/unit/work-watch-verdict.guards.ts:472-483`).
- Smallest change: when the engine's wait ended after the last record and the report is `waiting` but not `instruction_done`, wake main 10 minutes
  after that end. Also make the housekeeping close an alert. A wait that ended while the gateway was away stays unseen (`waitEndedAt` is null).

**Hole 3. A second breakdown on the same command.** CONFIRMED.
- Input: a work breaks (error or 30 min of quiet), recovers, and breaks again before a new command.
- Why: the alert key is `watch:broken:<work>:<command seq>` (ww:1488), and a known key returns null (`src/store.ts:4116`).
  The operator does get a second card (ww:1500-1506), so a person is asked, but main is not told. Long works on one command are the most exposed.
- Pinned: yes (`test/unit/work-watch.test.ts:308-311`), and by design section 6 (`docs/work-watcher-design.md:214`).
- Smallest change: add the card's number to the alert key. One card already stands for one breakdown.

**Hole 4. A cancel that never completes.** CONFIRMED (code and probe, all four reasons).
- Input: an accepted cancel with no child count, no Stop receipt, no later lifecycle read, or an owned run that goes on.
- Why: ww:805, 811, 817 and 818 return `Infinity`. The stall check leaves cancels out (`src/housekeeping/reconcile/stall.ts:47-51`). Main believes the work ended.
- Pinned: yes, "never close on time alone" (`test/unit/work-watch.test.ts:454-473`, `test/unit/agent-isolation-t18.guards.ts:100-126`). No test forbids telling main.
- Smallest change: keep the state, but wake main once when it lasts longer than `reportResponseMs`.

**Hole 5. A hung run whose session still sends engine events.** CONFIRMED (code and probe with an event every 5 minutes).
- Input: `streaming`, no new session record, and any event at least every 10 minutes: tool output, retries, sub-task progress, memory status.
- Why: every event sets `lastActivityAt` (ww:1032), and the running rule reads that time, not the last record (ww:776). The 10-minute stall rules need a stopped run.
- Pinned: no test found. How often a real hang keeps sending events is ASSUMED to be rare.
- Smallest change: for a running work, also compare the session record with `outsideSlotMs` (150 min) and wake main once.

**Hole 6. The gateway never learned the state, or never sent the command.** CONFIRMED in code; the records cannot show it.
- Inputs: (a) the engine keeps leaving the state read unanswered or refusing it for now: rechecks go on every 10 minutes at most, with no alert
  (`src/work.ts:1605-1615`), and ww:761 stays silent. (b) A command stays `pending` with no error and no `unknown` command before it, for example
  when `open_session` gets no answer (`src/work.ts:1104`). (c) `progress` was reported, but no readable lifecycle came.
- Pinned: (a) `test/unit/work-watch.test.ts:543-546`; (b) the 60-minute guards at `test/unit/work-watch-retest.guards.ts:314-335`; (c) `test/unit/work-watch-stall.guards.ts:286`.
- Smallest change: one deadline of `outsideSlotMs` from the last record for these three, then wake main once.

**Hole 7. A provider retry that is far away, late or held.** CONFIRMED (known bug 660, `docs/patch-notes-next.md:1868`; probe).
- Input: a scheduled retry. ww:822-827 never compares the retry time with now, so a retry that is held stays "scheduled" (`src/work.ts:1777`).
  A provider limit that lasts for days is not told to main either.
- Pinned: only before the due time (`test/unit/provider-retry.guards.ts:240-257`).
- Smallest change: `next` = retry time + 10 minutes, then wake main. Tell main at once when the retry is more than 150 minutes away.

**Hole 8. A slot wait with no slot holder.** CONFIRMED (known bug 664, row 2, `docs/patch-notes-next.md:1923`; probe).
- Input: a live wait marker while nothing holds a slot. `Math.min()` of no holders is `Infinity` (ww:575), for a stopped work and for one in a tool call.
- A long queue behind healthy holders also moves the deadline again and again, with no upper limit.
- Pinned: no test found. Smallest change: cap `until` at the wait's `startedAt` + `outsideSlotMs`.

**Hole 9. The whole watch stays off.** CONFIRMED in code (known bug 666, `docs/patch-notes-next.md:1953`); never reproduced.
- Input: the engine reconnects while any main session is being replaced. `admitWorkRequest` answers 409 (`src/hub.ts:2321-2322`, `:2329`), so
  `recoverWorks` never runs, and `src/main.ts:454` does not look at the answer. Every work stays `omo_not_ready` until the next reconnect.
- Pinned: no test found. Smallest change: run the recovery again when the replacement ends.

**Told, but late** (CONFIRMED by code):
- 150 min when the engine counts anything as live (ww:601-604). A forgotten watch turns the 10-minute rule into 150 minutes, also for a `progress` report.
- 80 min for a hung tool call, and for any run already going at a reconnect (ww:770-782). 30 min for a hung model call.
- Each reconnect starts the running clocks again (ww:776 uses `observedSince`). The `stall_*` clocks read the session file and do not restart.

**For the plan to refuse main's own monitors:** holes 1 to 4 are the ones to close first. Until then a monitor by main is the only thing that catches them.

## 3. Records of this Mac since 2026-12-19

**Coverage** (CONFIRMED). All 665 `zgw-work-*.jsonl` files modified since 2026-12-19 00:00 KST, entries from 12-18T15:10Z to 12-28T06:53Z.
Works ran in 147 of them; the other 518 got only engine bookkeeping lines. W numbers follow the files' modification order.

**Method.** One light `grep` for `"type":"custom"` lines per file; whole session files were not parsed. A quiet period runs from the lifecycle line that says
the run stopped to the next turn start, tool permission or arriving command. Message lines were not read, so times are close to the watcher's "last record", not equal.

**The question asked three things that these records cannot answer** (CONFIRMED by search):
- How many quiet periods main was told about. The gateway log has no line for a watcher alert; alerts are stored only in the database, which was not opened.
- The delay from last record to a stall alert (median, maximum), for the same reason.
- Which works were cancelled: a cancel looks like any other arriving command. "Ended by a command" below covers both cases.

The only logged alerts are three from housekeeping (`~/.zigmini/logs/housekeeping.jsonl`): 12-18T16:33:56Z and 12-19T06:49:02Z (W546, no report) and
12-23T11:37:21Z (W656, refused command). They came 0, 2 and 13 seconds after the last activity (median 2, maximum 13). None falls in a quiet period of 10 minutes.

**The 10-minute stall rules are younger than the period.** They shipped in 2.6.0-beta (`CHANGELOG.md:646`), live from 2026-12-20T22:48Z (`~/.zigmini/logs/updater.log`).

**Quiet periods of 10 minutes or more that ended with new activity** (CONFIRMED counts):

| | Periods | Works | Median | Maximum | 150 min or more |
|---|---|---|---|---|---|
| Stopped, before the rules | 67 | 10 | 30 min | 642 min | 5 |
| Stopped, after the rules | 250 | 57 | 28 min | 1054 min | 20 |
| Inside a running turn, whole period | 43 | 14 | not computed | 60 min | 0 |

The running row is approximate: it sees tool permissions and lifecycle lines, not model output. All 43 are under the 80 minutes at which a hung tool call is told.

**What today's rules do with the 250 later periods.** The counts are CONFIRMED; the outcome is ASSUMED, because heavy runs, open questions and merge waits are not visible here,
and older versions had other rules.

| Last engine state and report | Periods | Ended by a command | Longest | Reached an alert deadline | Most likely reason for no alert |
|---|---|---|---|---|---|
| engine still waits on something | 143 | 64 | 529 min | 2 | under the 150-minute limit |
| idle, `progress` | 35 | 20 | 432 min | 28 | the other 7: the engine's wait ended less than 10 min before |
| idle, `waiting` | 18 | 13 | 916 min | 0 | the report stands (hole 2) |
| idle, no report since the last command | 47 | 30 | 1054 min | 0 | see below |
| idle, `completed` | 7 | 5 | 128 min | 0 | the work, or its instruction, was finished |

- So by today's rules 30 of 250 reach a deadline that tells main, and 220 do not. This is a prediction, not a count of alerts.
- The 47: a work without a report should get a status request after 10 minutes, and that is an arriving command. 42 of them passed 13 minutes with none.
  Likely reasons are an open question (hole 1), a heavy run, or an older report that still stood behind a merge notice. An earlier `waiting` report existed in 18.
- The long silent ones (idle, no deadline, 150 min or more): 14. Ten ended only when a command arrived: W656 (1054, 916 and 447 min), W627 (733 and 153),
  W505 (500 and 180), W626 (255), W655 (210), W582 (161). Four went on by themselves: W630 (421), W652 (302), W602 (231), W656 (151).
- Whether these were stalls or intended waits (for a person, a merge or main) is not visible without message text.
- The machinery case of hole 2 (a `waiting` report, then the engine's wait ends and the work does not wake) was not seen in the 250.

**Still open at the end of the scan:** seven works had no finished report. Six had stopped less than 2 hours before. W640 has been `paused` after a `progress` report
since 12-25T22:56Z; the records do not say whether it was stopped on purpose or whether main was told.

**What would close the gap in the records:** one gateway log line per watcher alert, with the reason, the last record time and the alert time.
