# Improvement 514 (dynamic heavy slots): F4 ideal-state fidelity gate review

Reviewer: omo-native-gate-reviewer (task st_01a29d8b), model Claude Opus 5.5. Read-only review: no test, gateway, engine or browser was run.
Frozen tree: ~/Developer/zigmini-gateway-wt/hs514-qa1-e41deb71 (detached f8d18b2fd, clean `git status`). Base 9bcd4e1b0 (origin/dev).
Plan: ~/Developer/zigmini-gateway-wt/heavy-slots-514-a094f6da/.omo/plans/improvement-514-dynamic-heavy-slots.md.
No ulw attempt dir was available (`agentToolkit.status()` returned no currentAttemptDir), so this file uses the fallback path.

## recommendation

REJECT. Three small code-and-text shortfalls go against stated rows (IS-10, IS-11 with its docs, IS-8). Each one needs a fix of a few lines.
Everything else matches the plan in code. Most live checks are still open, as the brief already listed.

## originalIntent

The operator wants the Mac used as fully as possible. The heavy-slot total should follow CPU, memory and disk, and be shared by every branch.
Mutation should run beside other work once that is proven safe. A work can cancel its own heavy command and is told when its input changes.
Waiting commands should go in a fair order (with improvement 596 merged in), and the operator can move a work to the front through main.
Cards, the wait line, doctor, the settings switch, the tour and the docs should say all of this the same way in Korean and English.
Installs without a slot folder should see no change until the switch is turned on.

## desiredOutcome

After the update the operator's Mac runs as many heavy commands as it can safely hold, with visible reasons, positions and expected times.
Other installs keep their old behavior until the switch is turned on. Agents everywhere use `zigmini heavy` and get the wrapped exit status.

## blockers

1. violatedCriterion: IS-10 ("Switch off = pre-514 behavior: `zigmini heavy` runs at once").
   Observation: with the switch off, the command still gets the kind's time limit. `src/cli/heavy.ts:25` passes
   `limitMs: parsed.limitMs`, which `parseArgs` sets to `HEAVY_LIMIT_MS[kind]` (src/heavy-slot.ts, `let limitMs = HEAVY_LIMIT_MS[kind]`).
   `runUnslotted` (src/heavy-slot.ts:935) then supervises the command with that limit. So on a normal install with the switch off, a
   `zigmini heavy build` that runs longer than 60 minutes (or a `test` longer than 150) is stopped with exit 124. Common rule 22 tells
   every agent to wrap heavy commands, so this changes behavior on installs that never turned the switch on. No doc says that an
   unslotted run has a limit: docs/operator.md:624 and docs/manual.md say only "runs the command at once, without a slot".
   evidencePointer: src/cli/heavy.ts:25; src/heavy-slot.ts:935; docs/operator.md:624; .omo/evidence/heavy-slots-514/task-12-cli.txt
   (its "Adversarial classes" line says "switch off runs with no limit by design", which the code no longer does).
   Smallest fix: in heavyCommand, pass `limitMs` to runUnslotted only when `--limit` was given. If the operator wants the limit,
   say it instead in rule 22, docs/operator(.ko).md and docs/manual(.ko).md.

2. violatedCriterion: IS-11 together with its texts (todo 8: "Without a pid: every holding or waiting command of the caller's session";
   docs/operator.md:626 "Without a pid it stops every heavy command of your own session"; AGENTS.md:16 "자기 세션의 명령만").
   Observation: `cancelHeavy` with no pid picks its targets with `owns()` (src/heavy-cancel.ts:61, :91). `owns()` also matches
   `target.root === caller.root` and `target.root === caller.id`. So a bare `zigmini heavy cancel` from a sub-task also stops a sibling
   sub-task's commands, and the same call from the root work session stops the commands of all its sub-tasks. Rule 22 tells agents to use
   the bare form (`zigmini heavy cancel`), so one sub-task can end another sub-task's `test:all`. The guard "without a pid a session
   cancels all its own holding and waiting commands only" (test/unit/heavy-cancel.guards.ts:147) has no same-root sibling, so it cannot see this.
   evidencePointer: src/heavy-cancel.ts:61-64, :91; test/unit/heavy-cancel.guards.ts:147-160; docs/operator.md:626; assets/agent/gateway-rules.md rule 22.
   Smallest fix: when the pid is null, filter on `command.session === caller.file` and keep the root rule only for an explicit pid. Add one
   sibling case to that guard. Also fix docs/operator(.ko).md:626 "or another session of the same work": a sub-task cannot cancel a command
   of its root session, because that command's `root` is null.

3. violatedCriterion: IS-8 ("Cards (web + Android), the CLI wait line and `zigmini doctor` show the cap, the used count and the reason";
   reason column: "waiting without a reason looks like a hang").
   Observation: "used" counts commands, not slots. The wait line (src/heavy-slot.ts:672), the feed's `heavyCapacity.used`
   (src/work-status.ts:360) and doctor (src/cli/doctor.ts:150) all use `holders.length`. Mutation is still exclusive in the frozen tree
   (`EXCLUSIVE_KINDS` holds mutation, src/heavy-slots.ts), and an exclusive run holds every `total-*` name. So while one mutation
   runs at total 4, the card says `헤비슬롯 1/4 · 정상` and the wait line says `사용 중 1/4, 정상` for a command that cannot start. That
   looks like a hang. The publisher counts slots (`used()` in src/heavy-capacity-publisher.ts), so the feature has two meanings for "used".
   The docs also say "the slots in use" (docs/operator.md:622).
   evidencePointer: src/heavy-slot.ts:672; src/work-status.ts:360; src/cli/doctor.ts:150; src/heavy-capacity-publisher.ts `used()`; docs/operator.md:622.
   Smallest fix: compute used as the number of live `total-*` slot names, as the publisher's `used()` does, in one shared function. Use it
   in all three places.

## Other surprises (notes, not blockers)

- a. Switch turned off while 514 runners wait: the waiters stay in their acquire loop under total 2, but a new `zigmini heavy` call runs
  at once, so the earlier command waits behind later ones. The switch is checked only once, in src/cli/heavy.ts:17; the acquire loop
  never checks it again. Fix: for entry "cli", check `heavySlotsEnabled` at each poll and leave the wait for runUnslotted when it is off.
- a. Turning the switch on does not count commands that are already running unslotted (no folder entry), so new commands may start
  beside them. This follows from the design. It is not documented.
- a/b. With the switch off, `zigmini heavy cancel` finds nothing ("취소할 명령이 없습니다", exit 2): an unslotted run has no folder entry.
  Rule 22 puts "runs at once when off" right next to "stop with zigmini heavy cancel". Say that cancel works only while the switch is on.
- a. On an install without the folder, any repository-entry run (`bun run heavy`, android/build.sh, scripts/mutation-run.ts) creates
  the folder (`mkdirSync` in acquire). That makes the switch read as ON (folder present, no `.switch`). Only gateway checkouts can do this.
- c. When the disk is blocked (total 0) and the last holder ends, every waiter ends at once with exit 5. The docs say only that "a command
  with no other heavy command running ends at once". This is consistent, but waiters that already waited are not mentioned.
- c. AGENTS.md:16 says the total is set "1~8", while disk-blocked gives 0. docs/operator.md:622 explains the 0.
- e. A new waiter of a prioritized work ranks without priority for up to about 2 s, until the next slot-watch poll publishes
  `.work-order.json`. It is fixed by the next poll.
- f. The input watcher counts untracked files. Any test that writes temporary files inside the work tree during a run can trigger an
  "input changed" notice. This is not measured: the live run of task-18-heavy.ts is open.
- h. Pre-514 branches running mutation beside new holders on `total-3+` lose bug 461 protection (old exclusivity looks only at
  total-1..2). docs/operator.md:634 documents this as a bug 505 residual, so it is a note.
- Doctor stays Korean-only on English installs (plan accepted).
- The frozen tree does not contain 7b474e478 and 9bcd4e1b0 (origin/dev, docs-only record of bug 685); todo 19 merges dev.

## userOutcomeReview

The capacity policy, the publisher, the switch, the admission recount, the ranking, cancel, the input notice, the order tool,
the cards (web and Android), the wait line and doctor are built, and they match the plan in code. Fallbacks are safe: stale or missing
file gives 2, newer rules exit 3, and non-darwin runs no publisher. Old copies are protected by dot-file names and the unchanged marker
format. The three blockers are what a person would hit first: a long build killed on an install that never opted in, a sub-task's
cancel stopping a sibling, and "1/4 normal" while a mutation run blocks the whole Mac.

## IS rows

| Row | Verdict | Note |
| --- | --- | --- |
| IS-1 | code fulfilled, live open | sampleHost + step/ceiling; task-9 live script open |
| IS-2 | code fulfilled, live open | readCapacity at every attempt, lowest free name, recount of total-* and kind-*; mixed-version race unit-tested; real-folder run open |
| IS-3 | code fulfilled, live open | lower total only steps back new claims (I2) |
| IS-4 | code fulfilled, live open | readCapacity FALLBACK; gateway-kill step of task-18 open |
| IS-5 | code fulfilled, live open | 4 good samples + demand; shrink 1 per bad sample |
| IS-6 | live check open (gate) | both paths in code; mutation still exclusive (EXCLUSIVE_KINDS) until the todo 6 gate |
| IS-7 | code fulfilled, live open | 28/15 GiB, exit 5 with no holder |
| IS-8 | shortfall | blocker 3 (used = commands) |
| IS-9 | code fulfilled | no home path or user name in the diff (grep) |
| IS-10 | shortfall | blocker 1 (time limit while off); folder-based default and no sampling while off are correct |
| IS-11 | shortfall (scope) | tree stop, bug 571 and the cancel QA in task-8 are fine; blocker 2 |
| IS-12 | code fulfilled, live open | marker once, one notice per pid+start, root routing |
| IS-13 | code fulfilled, live open | rank, R 0.25, N_MAX 4, T_MAX 60 min, ties per second, soft priority, backfill |
| IS-14 | code fulfilled, live open | positions, ETA, basis, 예상 없음 (web, Android, wait line) |
| IS-15 | code fulfilled, browser open | 헤비슬롯 strings, tooltip key shared with the tour |
| IS-16 | code fulfilled, live open | cleanEnv in both paths; root in slotInfo |
| IS-17 | fulfilled, live shown | heavy dispatched before the consent gate; task-12 manual QA exit 7 |
| IS-18 | code fulfilled, live open | needsSlot is false inside any slot; bug 608 refusal kept |
| IS-19 | code fulfilled, live open | resumeState; non-darwin logs one line |
| IS-20 | fulfilled, live shown | task-22 live run 16/16 (operator turn accepted, report turn 403) |

## GAP rows

GAP-1 closed. GAP-2 closed. GAP-3 closed. GAP-4 closed. GAP-5 closed (available bytes, no freemem). GAP-6 partly closed: calibration and
lock removal are done; exclusivity is open until the gate. GAP-7 closed (browser check open). GAP-8 closed. GAP-9 closed. GAP-10 closed.
GAP-11 closed except blocker 2. GAP-12 closed. GAP-13 closed. GAP-14 closed. GAP-15 closed apart from the half-rule sentences and
blockers 1-2 texts. GAP-16 closed earlier. GAP-17 closed. GAP-18 closed. GAP-19 closed.

## Half-rule sentences (depend on the open todo 6 gate; listed once)

assets/agent/gateway-rules.md rule 22; AGENTS.md:16; docs/operator.md:295 and :606; docs/operator.ko.md:318 and :630; docs/manual.md:506;
docs/manual.ko.md:502; web/i18n/tour.js `tour.step.heavySlots.half` (en and ko). The list matches task-17-docs.txt, plus the tour string.

## Slop / programming pass (direct, limited)

There is no duplicate estimate path: the cards, the wait line and the order tool all read heavyQueue. Capacity is read in one place
(readCapacity). The guards I read (heavy-cancel) test behavior, not implementation copies. They miss the sibling case of blocker 2.
I did not read every guard file in full. I found no deletion-only or tautological tests in the parts I read. The code review report
was not among the inputs, so its coverage of the same check could not be confirmed.

## Checked artifacts

The plan (all of it); src/heavy-slot.ts, heavy-capacity.ts, heavy-capacity-publisher.ts, heavy-schedule.ts, heavy-queue.ts,
heavy-turn.ts, heavy-cancel.ts, heavy-input.ts, heavy-order.ts, heavy-switch.ts, heavy-words.ts, cli/heavy.ts; diffs of src/heavy-slots.ts,
main.ts, work.ts, work-status.ts, cli/doctor.ts, cli/main.ts, engine/omo-ai.ts, bridge.ts, task-control.ts, merge/notice.ts, store.ts,
work-watch.ts, resource-sample.ts, web (workstatus, i18n, index, app, tour), Android strings, docs and rule diffs; evidence task-5, 6, 7,
8, 9, 10, 11, 12, 12a, 13, 14b, 15, 16, 17, 18, 22.

## Evidence gaps

The live runs of task-18-heavy.ts, task-9-heavy.ts, task-14b-heavy.ts and the settings/tour browser check have not run. No mutation suite
has run. The todo 6 overlap gate is open. The real `./android/build.sh test` through the new engine (task-7) is open. There is no
end-to-end PATH check through a real bridge (task-12a). No code review report was provided.
