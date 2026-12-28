# Main's turns on a day like 2026-12-28, before and after (work 0f5a41be)

**Not run yet.** `day.ts` is written and has never run in either tree. There are no numbers. Heavy commands stopped until the release is out.

`day.ts` uses a real gateway, a real bridge and the pinned engine (0.0.3-beta). Only the model is scripted, and its script is the same in both trees.
Before: the unchanged code of dev, 1671b0636. After: the same commit with the change of this work.

## The script

1. The owner sets a goal. Main starts two works and sets a monitor on both session files. The monitor should find three quiet periods.
2. Main watches a sign-in, which is no work. The owner asks for one more look a minute later. Both monitors end by themselves.
3. The provider refuses a request of the first work, and the gateway tells main. Main sends the work on, stops its monitor and sets a new one.
4. The second work ends and hands over to a third, whose scope changes. The first work ends and hands over to a fourth. Each time main stops its monitor and sets a new one.
5. At the end main wants to look at two works at a set time: with `zgw_work_check` if it is offered, else with a timer in a monitor.

## Main's turns by what started them

`day.ts` prints them as one JSON line.

| Started by | Before | After |
|---|---|---|
| The goal alone | not run | not run |
| A line of main's own monitor | not run | not run |
| The end of a monitor that main stopped itself | not run | not run |
| A monitor that ended by itself | not run | not run |
| A report of a work | not run | not run |
| An alert of the gateway about a work | not run | not run |
| A check main booked | not run | not run |
| The owner | not run | not run |
| All turns of main | not run | not run |

The third row is counted apart because section E of the design (an engine patch) is about it. Both runs use the same pinned engine without that patch, so its effect will not be in the table.

## What is shortened

- One minute of the day takes 0.8 seconds, so 270 minutes take 216 seconds. The thresholds of the monitors were chosen so that each one should fire about as often as on that day.
- The engine's own times are not shortened: the goal's 10 seconds after an owner's turn and 270 seconds while a monitor is live, and the 5 seconds between two notices of a monitor.
- The usage limit is a plain refusal of the provider. With a real limit text the engine holds the account for every session, so main would stop as well.

## What the numbers will not show

- The goal's turns before the change will be too low. On the real day it woke main 32 times, and with a monitor live its interval is 270 seconds. The run is shorter than one such interval.
- One run per tree. The number of turns can differ by a few between runs, because two wakes that come together share a turn.
- Whether a real model would use `zgw_work_check`, or stop asking for monitors after a refusal. The script decides that here.
- Tokens and cost. The effect of collecting progress reports: the setting stays at its default, 0 minutes, so main gets every report at once.
