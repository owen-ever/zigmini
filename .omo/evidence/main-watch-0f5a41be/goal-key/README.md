# While an ultra work waits, who is woken? (2026-12-28)

Real engine 0.0.3-beta, real gateway process and bridge, scripted model. `before` is origin/dev c0f4b0a71 (3.3.0-beta), `after` the same with this work.
`cases.ts` holds the cases, `results.jsonl` one line per case and tree. The engine's 270 seconds are 20 here (`backstop_s`); case 2 also ran with 270.
Tokens are characters / 4 of the requests.

| run | what it is | read it with care |
|---|---|---|
| first | all cases, and case 2 with 270 seconds | it counted no phone notification (the script's phone did not say hello) |
| phone | all cases and case 9, with the phone setting "all replies" | its lines of case 8 are not used: the wait for a new session was too short, and main had no goal in the new one |
| restart | case 8 (restart) and case 10 (new session in which main sets its goal again, then a restart) | |
| stops | case 6 again, with a trace of the work whose model never answers | the engine redraws its status line every minute, and the watcher took that for activity: never told, on both trees |
| merged | cases 2, 5 and 6 with the status line left out of the activity | told after 30 minutes |
| final | every case on the finished code with engine 0.0.4-beta, and `day`: 45 minutes of a real day (day.json) | the numbers to quote |

The goal of a work ends its looks after three equal answers in a row (engine, GOAL_REPETITION_HASH_STREAK); the scripted model always answers the same.
