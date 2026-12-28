# Why main loses its prompt cache after it was parked

Status: CONFIRMED by a reproduction on the engine with the whole current patch series (real session file, context hooks, subscription
lane and saved binding; only the Claude Code process is a stand-in). The Claude transcript is not missing. The engine misjudges it.
There are two causes.

Folder: `core/extensions/builtin/anthropic-subscription/` of senpi. Lines are of the unmodified release.

## Why only parked sessions

While the engine process keeps the session, its binding is in memory and `session-restored-admission.ts` answers
`transcriptAvailable: true` without a look (no `sentPrefixHash`). That is the `idle_ttl` case. Parking ends the session, the binding is
read from the file beside the session file at the next opening, and only then `verifyRestoredTranscript` (`session-reattach.ts:161-203`) runs.

## Cause A: the turn ended with a tool

main ends most turns with `zgw_work_publish`, which ends the turn. The lane denies every tool in Claude Code (`tools.ts`,
`continue: false`), and Claude Code writes that denial as a `user` row with one `tool_result` block behind the answer.
`session-reattach.ts:195-201` counts every `user` row behind the answer as a message that was never answered, logs the orphan-tail line
and refuses the transcript.

Reproduced: rows `user`, `assistant: tool_use`, `user: tool_result`, anchor right, result `flatten/transcript_missing`.
Records since 12-21: 14 of the 20 losses ended with that tool. All time: 152 of 167.

## Cause B: the saved position does not match what was sent

`session-registry-wiring.ts:177-178` rebuilds the list of sent messages from the session file and looks up the id of the answer at that
length. The request can be longer: the compaction hook converts the context (`compaction/context-pipeline.ts:93`), the transport converts
the result again (`sdk.ts:490`), and in the second pass reports are user messages, so `insertReplyLanguageNotes` (`user-language.ts:183`)
adds notes on the reply language that the rebuilt list lacks. The lookup then finds nothing (`lastAssistantUuid: null`, refused without a
log line) or an older answer (refused with the orphan-tail line).

Reproduced: 5 messages sent, 3 saved, result `flatten/transcript_missing`. This explains the silent losses and the losses after a plain text
answer. Main sidecars with exactly this damage exist on this Mac (12-24 to 12-28).

## Files

Read with the reader of the SDK itself: the transcripts of all main sessions since 11-10 still exist, so no clean-up is involved.

## Recorded cases against the causes

| Recorded case | Explained by |
|---|---|
| 14 of 20 losses since 12-21, 152 of 167 of all time: last turn ended with `zgw_work_publish` | A, or A and B together |
| 6 of 20 losses since 12-21: last turn ended with a text; 5 of them are in the log window, all without a log line | B |
| 3 losses after `zgw_work_publish` without a log line | B: no id was saved, and that check comes first and logs nothing |
| kept, `idle_ttl`, also after `zgw_work_publish` (8 since 12-21) | the engine kept the binding in memory and never checked the transcript |
| kept after a restore (4 of all time, all after a text) | neither cause applied |

Real sessions, counts only, on copies that were deleted again (18 of the last 24 main sessions, the 6 larger than 6 MB left out): in all 4
sessions without a saved id the request list is longer than the saved one (239/212, 177/174, 44/41, 360/359). In 5 more it is longer and the
saved id belongs to an older answer. Where both are equal since 12-25 (4 sessions), the saved id is right.
The other 5, from 12-23 and 12-24, cannot be compared: their file does not end at the saved turn.

## What the fix changes (engine patch `parked-transcript`, last in series.json)

- `session-reattach.ts`: a row behind the answer that holds tool results only is no message. An answer behind the last one the session has
  now refuses the transcript too; before, only a user row did.
- `session-turn-attempt.ts`, `session-registry-wiring.ts`: the lane keeps the list of each request when it sends it, and the saved binding
  uses that list instead of one rebuilt from the session file. The list is dropped when the session ends.
- `session-binding.ts`: comment only.

## Why a wrong history is still excluded

1. The lane sends a real tool result as text (`buildDeltaPromptBlocks`), never as a `tool_result` block. So a row of only such blocks can never
   be a message that got lost. A row with any other block, an empty row and a plain text row still count. Tested.
2. The hash of the saved list must equal the hash of the same number of messages of the current history (`session-continuity.ts:238-254`).
   This check is unchanged. Tested with a changed session file after a text, after a tool and after a note.
3. The saved id must be an answer of this very request, or nothing is taken up. Tested with a missing answer and with an answer that went on.
4. An answer that the operator's message cut off before the lane booked the turn: the saved list is already the one of the new request. This is
   from the code path only, no guard cuts an answer at that moment.

## Checks (all in the heavy slot with --clean-env)

| Command | Result |
|---|---|
| `bun test ./test/engine-source/parked-transcript.test.ts` | 30 pass, 0 fail. 5 guards fail without the patch, 10 hold on both engines. First run 29/1: one assertion of my guard was too narrow, the engine was right |
| `bun test` of `engine-build`, `engine-artifact`, `mutation-emitted` in test/unit | 39 pass, 0 fail |
| mutation test of the patch, all candidates, new seed 1525983379 | 19 of 19 killed, no exemption. Result file in `.omo/evidence/mw2-cache-0f5a41be/mutation/` |
| upstream's own `anthropic-subscription*` tests | 699 pass, 11 fail. The same 11 fail without the patch (images and compaction owner, 3 files) |
| type check of the engine source | 129 lines of messages, identical without the patch |
| `bun run typecheck` of the gateway, after the last edit | exit 0 |

1 of the 3 new test files is a mutation test. fseventsd stayed at 267 to 270 MB, free disk space above 112 GiB.

## Not verified

- No run against real Claude Code. The guards use a stand-in process. That going on behind the row of a denied tool keeps the cache is shown by
  recorded requests of the `idle_ttl` path, which resumes the same kind of transcript.
- Not every pause will keep the cache. Of the 15 `idle_ttl` continuations since 12-21, 10 read it and 5 read 0 tokens (pauses of 33, 37, 56, 57
  and 62 minutes, same account). That is another cause, not found here. Parked sessions may meet it too: about two thirds of the pauses saved
  is my estimate.
- A session whose last binding was saved by the old engine with a missing or older id still sends its history once after the update.
