# Main sleeps while its works run (work 0f5a41be)

Goal: after an update alone, main of every installation uses the gateway's watch over its works. Nobody has to teach a user or an agent.
Target: the release after 3.3.0-beta.

## Why main wakes for nothing (read in the engine source, senpi 2026.12.23-4)

1. The goal feature knows only the engine's own wake sources. A gateway work runs outside the engine, so for the goal nothing is going on.
2. After a turn the owner started, it arms a 10 second timer (`GOAL_USER_GRACE_DELAY_MS`). With a live wake source the timer is 270 seconds.
3. After any other turn with no wake source it goes on **at once** (`afterAgentEnd`, path `immediate`). The gateway delivers a work report with
   `send_custom_message`, which is not an owner's turn, so every report also costs a goal turn.
4. `continuation_hold_state` holds an armed timer only. It does not stop the `immediate` path, so a hold alone is not enough.
5. The switch "Automatic continuation (goal)" blocks `create_goal` and `update_goal`. It does not stop a goal that is already open, and main cannot end that goal.
6. `kill_bash` on a monitor sends the same exit summary as a monitor that ended by itself, and that summary always starts a turn (`triggerTurn: true`).

## A. The goal waits for the works (no engine patch)

**Gateway.** A work counts when the gateway will wake main for it by itself. The verdict of the work watcher decides:

| Verdict | Counts |
|---|---|
| `running` | yes |
| `waiting_input`, or `broken` with an operator card nobody answered | yes, the answer comes back to main |
| anything with a finite `next` and no `wake_main` action | yes |
| a check that main booked (B) | yes |
| `waiting` for the next instruction, already told (`wake_main`), `broken` without an open card, ended | no: nothing more would come |
| the state of the work was never read | yes, until the watch tells main about it (150 minutes), then no |

The number per conversation goes to its open session with the extension request `zgw.main_waits { works }`: when it changes, and after a session opened.
A change to 0 is sent after the report that caused it was handed over, so main gets one turn, not two.

A start, an instruction and a booked check are answered only after the session heard the new number, for 1 second at most (`onHandedOver`, `Hub.mainWaitsHeard`).
Without that, main's turn could end before the number arrived, and the goal went on at once. The first contract test missed this: it began to count a moment after the end of
the owner's turn. The test now counts from that end.

**Bridge** (`host/omo-bridge/main-waits.ts`). Main rests when `works > 0` and it has nothing of its own to do, or when the switch is off.
Main has something of its own while its todo list has open tasks. A turn the goal started that changed nothing in that list proves that there is nothing to do now, so main rests after it.

- Start of a run while resting: `wake_source_state { source: "zigmini-works", activeCount: 1 }`. The goal then arms its timer instead of going on at once.
- `goal_continuation_timer_state { armed: true, kind }`: the event is synchronous and comes before the engine looks at the holds. While resting, the bridge sets
  `continuation_hold_state { source: "zigmini-works", active: true }` for every kind except `providerRetry`. A retry after a provider limit is never held.
- `agent_settled`: the source goes back to 0. Between turns the session looks as it does today, so session rotation, updates and unloading do not change.
- No longer resting: the hold is released and the goal goes on.

**Switch.** Off also makes main rest, and `update_goal` stays allowed (it can only end a goal). `create_goal` stays blocked.

## B. One way to watch a work

- Tool `zgw_work_check` (main only): `work_id`, `in_minutes` or `at`, `reason`, or `cancel: true`. One booking per work; a new one replaces the old one.
  At its time the gateway reads the state by rules and wakes main once. A work that ended closes its booking silently.
  Bookings are kept in the gateway's settings table, so they outlive a new main session, a restart and an update.
- The wake is an update of the work with `kind: "progress"` and `details { source: "watcher", verdict: "check" }`. It never changes the state of the work.
- Main's own monitors on works are not refused (operator decision, 2026-12-28). Old rules and memories that ask for them are what the cleanup notice after an
  update (work 3733c3bb) removes. That notice names the tool, so `zgw_work_check` keeps its name.

## C. Main can see what the watch sees

`zgw_work_list` rows get `watch { last_record_at, verdict, reason, note, next_judgement_at, check }`. One sentence in main's instructions and in the tool descriptions says that the gateway watches the works and that
`monitor` is for everything else. No new sentence in the rule files.

## D. The wake carries the whole reports

Every report wakes main at once, as before: collecting progress reports was dropped (operator decision, 2026-12-28: time comes before tokens). The message of that
wake now holds title, command, time, summary and details of each report, 40,000 characters of details at most, so main acts on it without the model call that read
them first. A report whose details do not fit is named, and only that one is read with `zgw_work_list`.

## E. A monitor that main stopped itself (engine patch)

The exit summary of a monitor that `kill_bash` ended goes with the next turn (`triggerTurn: false`). `kill_bash` already told main that it stopped. A monitor that ends by itself wakes main as before.
No extension can reach that message, so this is a patch of the engine (`monitor-own-stop`, engine 0.0.4-beta).

## F. The cache of a resting main is kept once

A main that rests can pass the end of its prompt cache, and its next answer then pays for the whole conversation again. While a work runs and main has not used its model until
just before that end (50 minutes of an hour, 4 minutes 30 seconds of five minutes), the gateway starts one hidden turn (`src/cache-warm.ts`, `host/omo-bridge/cache-warm.ts`).

- Every answer of main counts, also one to a progress report. The time is stored, so a restart does not lose it.
- A work that waits for an instruction or an answer does not count as running. Nothing is done when the engine does not know the lifetime.
- The turn shows nowhere, sends no notification and runs no tool. The goal keeps resting after it.
- The engine's own `warmPromptCache` opens no turn, but it does not support the Claude subscription.
- The bridge looks up the lifetime beside the end of the turn and never waits for it there. The first version waited, and a message that came meanwhile lost its
  collaboration binding (`turn-end-wait.txt`). The locked agent tests found it.
- It reads the engine's table when the session opens, and only that one file. Until the full test found it, the end of main's first turn loaded the whole model
  library, and the engine with all its sessions stood still for 0.2 seconds (`engine-standstill.md`).

## G. A parked conversation keeps its cache (engine patch)

`parked-cache.md` has the two causes and the reproduction. The patch is `parked-transcript`, engine 0.0.4-beta.

## Stalls the watch missed

`stall-audit.md` lists nine ways in which a work could stand still and main was never told. They are closed in the same change, because main's goal, which looked at the works
by time, was one of the things that caught them. The rules are in `docs/work-watcher-design.md`, section 5.2, rows 1, 5, 9-1, 9-2 and 14 to 18. Bugs 660, 664 (the row about a wait without a holder)
and 666 are three of the nine.

