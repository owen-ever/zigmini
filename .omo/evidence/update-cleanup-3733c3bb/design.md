# One cleanup notice after an update (work 3733c3bb)

Why: a new version can replace something that main's memories or this computer's rule files still tell main to do. An update does not touch
those files, so main keeps doing the old thing. The gateway tells main once, and main tidies up.

Base: `origin/dev` 1671b0636. Lands after work 0f5a41be, because the first item describes what that work builds.

## Parts

| Part | File | What it does |
|---|---|---|
| Items | `src/update/cleanup-items.ts` | One entry per replaced habit: `id`, `now`, `outdated`, `keep`, `find`. A later feature adds one entry |
| Search and records | `src/update/cleanup.ts` | Decides which items wait, searches files, builds the message, keeps one record per item |
| Delivery | `src/hub.ts` | Sends the hidden message like `zgw.session_takeover` does, and tells the module when a main turn ended |
| Memory folder | `src/update/cleanup-look.ts`, asked in `host/omo-bridge/task-control.ts` | Answers `zgw.cleanup_look { items, memory }` from inside main's session |

## Decisions

1. **What counts as an update.** An item without a record waits. Versions are not compared, so a web update, `zigmini update` and `bun add -g`
   behave the same, and skipped versions add up to one message.
2. **New installation.** At the start of the gateway, main never had a message of the owner: every item is recorded as `new_install`.
3. **Failed or rolled back update.** Nothing is searched or sent while `updateUnfinished()` holds (the update has no result, or its helper still runs).
   After a rollback the old version runs, and it has no items of the new one. The database copy that comes back has no records either.
4. **New gateway and new engine are fine.** Main finished an answer to the owner, and main's own session answers `zgw.cleanup_look` with the item's id.
   A session that still runs an older extension does not know the item, so the item waits.
5. **Which memory.** The engine writes `<!-- senpi-memory:<id>:begin -->` into main's system prompt. The bridge reads the id there and joins it with
   `engineMemoryRoot()`. No second copy of the engine's naming rule. No block (memory is off), no folder, or a folder that cannot be written: no memory search.
6. **Search.** A sentence counts when it matches every pattern of `find`. HTML comments do not count, and neither do notes with a date in their name:
   they tell what happened that day. No sentence in any file: the item is recorded as `nothing_found` and main is not woken.
7. **When.** After the turn in which main answered the owner. If main is busy at that moment, after its next turn.
8. **Finished or interrupted.** The session history decides: the run after the message ended with a normal answer, or not (error, limit, stop, restart,
   replaced session). Not finished: sent once more after main's next finished answer to the owner. Two messages at most. The files are searched again
   before the second one, so it names only what is left, and it does not go out when nothing is left.
9. **No new tool for main.** A tool costs tokens in every session, for something that happens once.
10. **Rule files.** The gateway only reads them. Main asks with one card of the inbox. The item is finished when main's turn ends, so an open, refused or
    expired card brings no second message.
11. **Nothing outdated after all.** The message tells main to end without text, and the chat shows no empty answer. Code cannot force a model to stay silent.

12. **Size.** The message holds the sentences themselves, so main judges without opening files. At most 30 sentences of the memories and 30 of each
    rule file, 260 characters each; `system/` comes first, because main always reads it. `more` counts the rest, and main does not look for them.

## Measured on the memories of one main (counts only, 2026-12-28)

229 Markdown files, 2.6 million characters.

| A sentence or line counts when it has | Hits |
|---|---|
| a monitor word (line) | 271 |
| a monitor word and a work or goal word (line) | 179 |
| both in one sentence, without dated notes | 45 |
| and a reason or a word for setting it (chosen) | 21 |

The 21 sentences take about 5,000 characters in the message. Its fixed part (instruction and item) has about 2,100.

## Limits

- The search knows Korean and English words. A memory that says it differently is missed. The gateway's own block on such monitors still works.
- That main edits no rule file without permission is an instruction, not a lock: main has full access to files.

## Message to main (customType `zgw.update_cleanup`, hidden)

`{ notification_id, items: [{ id, now, outdated, keep }], found: { memory: { folder, sentences: [{ item, at, text }], more }, rules: [{ file, sentences, more }] }, instruction }`

### instruction

> zigmini was updated, and a feature in items replaced something that your memories or the rule files of this computer may still tell you to do. The gateway sends this once; the user did not write it.
> 1. found holds the sentences that keywords matched, so many of them can be fine. Judge them as they are shown, and open a file only to change it. more counts sentences that were left out: do not look for them.
> 2. Memories: with your memory tools, correct or delete only what matches outdated. Leave everything that keep names, and leave notes that only record what happened. When a sentence says both, change only its outdated part.
> 3. Rule files: never edit them on your own. When a sentence there is outdated, ask with one ask_user_question card (required: true) for all files together. For each sentence the card shows the file, the sentence now, the sentence after the change, and why. Edit only after the user allows it, and only what the card showed. When the user refuses or does not answer, leave the files and never ask again.
> 4. When you changed or asked something, tell the user in one or two short sentences, in the user's language, what you changed. When nothing was outdated, end your turn without writing any text.
> Do nothing else in this turn.

### item `work-watch`

- now: The gateway watches the works you started and wakes you when one stops or ends. To look at a work at a set time, book it with zgw_work_check. An open goal waits for running works by itself.
- outdated:
  1. You start a monitor yourself that wakes you when the record of a work has not changed for some minutes, for example 30.
  2. You start a monitor to look at a work at a promised time.
  3. You keep a monitor running so that the goal feature wakes you less often.
- keep: Monitors on anything that is not a work, such as a pull request, a login, a pipeline or a file. Monitors that a work session sets for its own commands. Reading the last record of a work before you tell the user that it still runs.
