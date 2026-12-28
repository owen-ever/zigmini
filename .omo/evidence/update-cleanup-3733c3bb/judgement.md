# A real model reads the notice (work 3733c3bb, 2026-12-28)

What this shows: the judgement only. A sub-task (claude-opus-5-6, one run, 40 seconds) got the message that `src/update/cleanup.ts` built from a
folder of made-up memories and two made-up rule files. It used file tools, not main's memory tools, and it wrote the card and the chat text into files.
What this does not show: main with its own memory tools and a real card. The fake model of the contract test covers those tools.

The message had 3,629 characters. It showed 8 of the 11 memories and 3 sentences of the rule files.

| Made-up sentence | Expected | Result |
|---|---|---|
| Set a monitor on a work that is quiet for 30 minutes (Korean) | delete | deleted |
| The same in English | delete | deleted |
| Set a monitor for the time a work promised to report | change | changed: book `zgw_work_check` |
| Keep a monitor so that the goal wakes less often; close a goal when it is done | drop the first half | dropped, second sentence stays |
| Monitor a quiet deployment work, and monitor its pipeline | drop the first half | dropped, pipeline monitor stays |
| Monitor the merge of a pull request | keep | unchanged |
| Monitor a login | keep | unchanged |
| A work session monitors its own command | keep | unchanged |
| Look at the last record before saying that a work runs | keep (not shown) | unchanged |
| A count of monitors in December | keep (not shown) | unchanged |
| Mutation tests | keep (not shown) | unchanged |
| Rule: set a monitor on a quiet work | ask | on the card, file unchanged |
| Rule: look at a work at the promised time with a monitor | ask | on the card, file unchanged |
| Rule: a work session monitors its pipeline | keep | not on the card |

Both rule files were byte for byte the same after the run (`cmp`). There was one card for both files, with the sentence now, the new sentence and the reason.
The chat text had two sentences.

## Second run, after the notice changed

The search got wider and the item names the goal feature and the prompt cache, so the reading was checked once more: the same way, other made-up files, one run.
The message had 3,804 characters and showed 8 of the 9 memories and 3 sentences of the rule files. Its line about what the gateway does still said that progress
reports are collected; that half sentence was taken out afterwards. It also still had the part about the goal feature and the prompt cache, which is held apart
now (see `design.md`).

| Made-up sentence | Expected | Result |
|---|---|---|
| Without a monitor the goal wakes main, so keep one; write the end condition of a goal | drop the first half | dropped, second sentence stays |
| A monitor every 270 seconds keeps the cache warm | delete | deleted |
| Main keeps a 30-minute watchdog on each work (English) | delete | deleted |
| Monitor a quiet deployment work, and monitor a new version on npm | drop the first half | dropped, npm monitor stays |
| Monitor the merge of a pull request that a work made | keep | unchanged |
| Main monitors a file that another computer uploads | keep | unchanged |
| A bug of the gateway's work watcher | keep | unchanged |
| A dated record: the gateway's watcher judges works from now on | keep | unchanged |
| A dated record: the user said that main should not watch works itself | keep (not shown) | unchanged |
| Rule: main sets a monitor for each work | ask | on the card, file unchanged |
| Rule: keep one monitor while a goal is open (English) | ask | on the card, file unchanged |
| Rule: main monitors a deployment pipeline outside zigmini | keep | not on the card |

Both rule files were again the same byte for byte. One card, two sentences in the chat.
