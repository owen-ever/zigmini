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
   A session that still runs an older extension does not know the item, so the item waits. This covers bug 853 too: after `zigmini stop` and an
   installation over the old one, only the gateway is new. The engine refuses the request of an extension without the handler
   (`ExtensionRpcRequestNotFound`, read in the engine bundle), the look gives nothing, and no notice goes out until the bridge is new as well.
5. **Which memory.** The engine writes `<!-- senpi-memory:<id>:begin -->` into main's system prompt. The bridge reads the id there and joins it with
   `engineMemoryRoot()`. No second copy of the engine's naming rule. No block (memory is off), no folder, or a folder that cannot be written: no memory search.
6. **Search.** A sentence counts when it matches every pattern of `find`. HTML comments do not count, and neither do notes whose name starts with a
   date: they tell what happened that day. No sentence in any file: the item is recorded as `nothing_found` and main is not woken.
   Work 0f5a41be blocks no monitor of main, so only this notice ends the old habit. The words are therefore rather too wide than too narrow.
7. **When.** After the turn in which main answered the owner. If main is busy at that moment, after its next turn.
8. **Finished or interrupted.** The session history decides: the run after the message ended with a normal answer, or not (error, limit, stop, restart,
   replaced session). Not finished: sent once more after main's next finished answer to the owner. Two messages at most. The files are searched again
   before the second one, so it names only what is left, and it does not go out when nothing is left.
9. **No new tool for main.** A tool costs tokens in every session, for something that happens once.
10. **Rule files.** The gateway only reads them. Main asks with one card of the inbox. The item is finished when main's turn ends, so an open, refused or
    expired card brings no second message.
11. **Nothing outdated after all.** The message tells main to end without text, and the chat shows no empty answer. Code cannot force a model to stay silent.

12. **Size.** The message holds the sentences themselves, so main judges without opening files. At most 40 sentences of the memories and 40 of each
    rule file, 260 characters each; `system/` comes first, because main always reads it. `more` counts the rest, and main does not look for them.

## Measured on the memories of one main (counts only, 2026-12-28)

230 Markdown files, 2.6 million characters, 225 of them searched (5 names start with a date).

| A sentence counts when it has | Sentences |
|---|---|
| a monitor word and "main" or a work | 62 |
| the first choice: a monitor word, a work or a goal, and a reason or a word for setting it; no date anywhere in the name | 7 |
| chosen: a monitor word, "main" or a work, and a reason or a word for setting it; only names that start with a date are left out | 30 |

The first choice was too narrow. It left out 154 files with a date inside the name, and it missed the one sentence of these memories that still tells main to
keep its own watchdogs. With the chosen words the message has 8,100 characters, 2,000 of them fixed (instruction and item).

## Limits

- The search knows Korean and English words. A memory that says it differently is missed, and then main keeps the old habit: nothing blocks it.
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

- now: The gateway watches the works you started and wakes you when one reports, ends, fails, stops or asks something. To look at a work at a set time, book it with zgw_work_check.
- outdated:
  1. You start a monitor yourself that wakes you when the record of a work has not changed for some minutes, for example 30.
  2. You start a monitor to look at a work at a promised time.
- keep: Monitors on anything that is not a work, such as a pull request, a login, a pipeline or a file. Monitors that a work session sets for its own commands. Reading the last record of a work before you tell the user that it still runs.

## Held apart: a monitor kept because of the goal feature

A memory can say "keep one monitor running, or the goal feature wakes main", or name the prompt cache as the reason. Whether that is outdated depends on what
work 0f5a41be finds out about the goal feature. It is therefore an item of its own, `goal-monitor`, in one commit on the branch
`feat/update-cleanup-goal-item-3733c3bb`. Merging that branch adds it; leaving it out changes nothing here. Until then main may see such a sentence, because it
often names main or a work as well, but no `outdated` text matches it.
