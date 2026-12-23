# Gate review F2 part B: improvement 514 (dynamic heavy slots), everything around the slot engine

Reviewer: Opus 5.5 (claude-opus-5-5), task st_01a29d89. Read only: no test run, no gateway, no file changed in any worktree.
Tree: ~/Developer/zigmini-gateway-wt/hs514-qa1-e41deb71 at f8d18b2fd. Base given: 9bcd4e1b0 (origin/dev).

## recommendation

APPROVE. No blocker and no major finding. Six minor findings are listed below.

## originalIntent

The operator wants the shared heavy-slot total to follow the Mac's real CPU, memory, swap and disk. The total should grow
slowly, shrink at once, and never stop a running command. Every install gets an off-by-default switch. The operator alone can
reorder waiting commands, and only by asking main in chat. Cards on web and Android show the queue position, expected
times, the input-changed mark and the capacity. Mutation verdicts must stay trustworthy under load. All of this comes from
the plan's Scope (IS-1..IS-20, Must have, Must NOT have) and todos 2, 3, 5, 6, 9, 11, 13, 14, 15, 17, 20 and 22.

## desiredOutcome

The operator sees a total that matches the Mac's load and waits that come with a reason and a time. Agents run
`zigmini heavy` on every install. Nothing outside the operator's own chat turn can change the order. No running command is
ever killed by the total or by an input change.

## userOutcomeReview

From the code, the parts around the engine deliver this outcome.

- **Capacity:** `src/heavy-capacity.ts` is a pure policy built on real CPU busy share, memory pressure and available
  memory, swap growth over 4 samples, and disk. The publisher (`src/heavy-capacity-publisher.ts`) samples only while the
  switch is on. It gives up a hung sample after STALE_MS, resumes from a fresh file after a restart, and removes its files
  when the switch is turned off.
- **Order tool:** `zgw_heavy_order` is registered only for `isMain && conv === "main"`. The gateway checks
  `owner.role === "main"`, `owner.conv === "main"` and a live `origin: "user"` input in main's current turn
  (`src/work.ts:658-668`, `liveMainInputs`).
- **Feed:** cards, the order tool's answer and the CLI wait line all read one view (`heavyQueue`).
- **Mutation runner:** `scripts/mutation-run.ts` takes a real mutation slot instead of the old /tmp lock. The calibration
  in `test/fixtures/mutation.ts` is bounded at 4x the base limit.

## blockers

None.

## Findings (all MINOR)

1. **No error isolation around the new input-notice call.** `src/main.ts:344-349` and `src/heavy-slots.ts:432-439`:
   `HeavySlotWatch.poll` sets `this.key` before it calls `onChange`. The new `work.notifyHeavyInputs` writes to the DB
   (`addWorkCommand`) with no try/catch, and main.ts has no `uncaughtException` handler.
   - Sequence, suspected and not proven: the store throws (SQLITE_BUSY, or `request_key_conflict`) in the timer
     callback. That notice is then never retried for this snapshot, and the exception escapes the timer.
   - `publishOrder`, which sits beside it, is guarded.
   - Smallest fix: wrap the `notifyHeavyInputs` call in try/catch with one log line.
2. **A hung probe process can be left running.** `src/runtime/resource-sample.ts:73-78`: `runResourceCommand` has no
   time limit. The publisher gives up a hung sample after 60 s and starts a new one, but the hung `sysctl`/`vm_stat`
   child keeps running.
   - Suspected: under a persistent hang, one more hung child is added per minute.
   - Smallest fix: kill the child when the sample is given up, or give the spawn a timeout.
3. **Passed expected ends can stay on screen with the switch off.** `src/heavy-capacity-publisher.ts:118-121` with
   `src/work-status.ts:350-360`: while the switch is off, nothing refreshes the feed on a timer (the publisher calls
   `published()` only once, when the switch goes off). Repo `bun run heavy` holders still get `expectedEndAt` (readQueue
   builds a queue whenever something is held). A passed end stays on the card until some other event refreshes the feed.
   It only affects the gateway repo on a Mac with the switch turned off.
   - Smallest fix: leave out the queue fields while the switch is off, or keep the 15 s `published()` tick.
4. **"used" is counted two ways.** The publisher's `used()` (`src/heavy-capacity-publisher.ts:18-20`) counts an older
   copy's exclusive mutation holder as 2. The feed (`src/work-status.ts:358`) and doctor (`src/cli/doctor.ts:150`) count
   holders. With an old exclusive holder, the card can show "Heavy slots 1/2" while a waiter waits. This matches the feed
   contract ("used = commands that hold a slot"), so it is not a defect; it is noted only for consistency.
5. **Turning the switch off creates the folder.** `src/heavy-switch.ts:28` → `writeVoiceSetting` runs `mkdir -p`, so
   `PUT {enabled:false}` on an install without the folder creates it. The state still reads off, and the test pins this
   ("also when the folder did not exist"). The publisher's "no folder creation while off" rule holds. Noted only.
6. **Tests that pin values.**
   - `test/unit/heavy-capacity.guards.ts` "the policy constants keep their values" and `heavy-switch.guards.ts` "the
     route path and the switch file name are fixed" only mirror the implementation. They are acceptable as
     mutation-kill guards on constants, but they add maintenance cost and say nothing about behavior.
   - `src/cli/heavy.ts:22` (`if ("cancel" in parsed)`) cannot be reached for any argument list, because `cancel` is
     dispatched on line 16. It only narrows a type.

## Checked and found right, by point

1. **Capacity.**
   - Limits come from the CPU busy share between samples (`busyShare`), pressure level, available bytes (vm_stat, never
     `freemem`), swap growth against 4 samples ago, and disk `bavail` of the runtime-home volume.
   - The first sample and missing counters give `busy` null, which holds the total: never "good", never "cpu_busy".
   - The total grows by one only after 4 good samples and only with demand, up to the ceiling. It shrinks one at a time,
     except `single` (1) and `blocked` (0), which the plan sets.
   - After a sleep or a hang, the in-flight sample is given up after STALE_MS. Readers fall back to 2 when the file is
     stale (`readCapacity` uses `|now-at| <= 60 s`).
   - A restart resumes from a fresh file. Non-darwin logs one line and never starts.
   - There is one writer per home. Test and QA gateways get their own `heavySlotsDir(runtimeHome)`.
   - No machine value is in the code, only policy constants with stated reasons.
2. **Switch.** An absent folder means off; a folder with no `.switch` means on.
   - Off: the publisher removes `.capacity.json` and `.work-order.json` once, takes no sample and creates no folder.
     `zigmini heavy` runs at once through `runUnslotted`.
   - PUT is trusted-port only (403), and a body that is not a boolean gets 400.
   - The web switch starts off until the gateway answers, and a stale answer is dropped (`seen`).
3. **Order tool.**
   - The extension registers it only for the gateway's own main conversation.
   - The router requires role main and conv `main`, so a registered agent's conversation gets `role_forbidden` and a
     work session gets `role_forbidden`.
   - It requires a live `origin:"user"` input: a work_update turn or a carried, unconsumed input is refused with
     `operator_message_required`. Schedules start works (admitWorkRequest), not main user inputs.
   - Entries are stored in the settings DB, so they survive a restart. Entries of ended works are dropped on read, and
     adjusting an ended work gives 404.
   - Searched web/, android/ and src/cli: no button and no terminal command for it.
   - Known limit, documented: an agent could write `.work-order.json` by hand, and the gateway rewrites it only when the
     order changes (plan design).
4. **Feed.**
   - One view: `heavyQueue` is used by the feed, the order tool and the engine's wait line.
   - Times are absolute and kept until an input or an expected end changes. A passed end becomes null, so it does not
     trigger a frame every tick.
   - `heavyCapacity` is present only while the switch is on. An old-copy holder (no claim time) gets none of the new
     fields.
   - Changes reach the cards through the slot watch, the publisher's `published()` after every tick and order write,
     and the switch event.
   - Owner matching is `heavyOwned`, as before. The display command is written with `~` for the home; the capacity and
     order files hold no paths.
5. **Mutation runner and fixture.**
   - The calibrated limit is `max(base, min(10 x control, 4 x base))`. A longer limit cannot turn a survivor into a
     kill, and a spin is still killed at most at 4x base. A control over 0.1 x 4 x base still fails.
     `ZGW_MUTATION_MUTANT_MS` stays fixed.
   - A run inside another kind's slot goes to `runHeavy`, which refuses with exit 2 (bug 608).
   - Earlier blocker 1 is covered by `test/unit/mutation-runner.test.ts` "improvement 514 runner guards inside a test
     slot run in a temp slot folder...". Without `runnerEnv` (temp ZIGMINI_HOME/ZGW_HOME, ZGW_HEAVY_SLOT/CI removed), the
     run exits 2, or it leaves no end record in the temp folder. Either way the test fails.
   - On interruption: the slot run writes its outcomes only at completion, the planning process removes the outcomes
     file in `finally`, and the slot run ends itself when its parent goes.
6. **Input-change notice.**
   - The request key is `heavy-input:<pid>:<startedAt>` with a payload of fixed values, and `sendNotice` returns when the
     command already existed. So there is one notice per run, also after a restart.
   - It goes only to an open owning work (a sub-task's command to its root work). Main's commands and commands of no
     work get no notice.
   - `isGatewayNotice` covers every place `isMergeNotice` was used before.
7. **Web and Android.**
   - The strings match the feed contract in both languages, including the one-file basis and the reason words.
   - With an older gateway the absent fields add nothing; an explicit null shows "no estimate".
   - The switch has role=switch with aria-labelledby, and its info tip has an aria-label.
   - The tour step is reachable by Tab: the manual button is last in the focus cycle.
   - Common rule 22 matches the code, apart from the accepted half-rule sentence.
8. **Duplicates, dead code and stale comments.**
   - `liveMainInputs` was extracted instead of copied, and the reason words are in one module (`heavy-words.ts`).
   - Comments match the code.
   - Guard share is about 85%: about 258 new guard entries against 44 new unit/contract test cases, counted by grep on
     `git diff 9bcd4e1b0..HEAD`.

## Checked artifact paths

- Source: src/heavy-capacity.ts, src/heavy-capacity-publisher.ts, src/heavy-switch.ts, src/heavy-order.ts,
  src/heavy-queue.ts, src/heavy-words.ts, src/heavy-input.ts, src/runtime/resource-sample.ts.
- Diffs: src/main.ts, src/work.ts, src/work-status.ts, src/work-watch.ts, src/merge/notice.ts, src/store.ts,
  src/cli/{doctor,heavy,main,messages}.ts, src/engine/omo-ai.ts, host/omo-bridge/{task-control,bridge}.ts.
- Scripts and fixtures: scripts/mutation-run.ts, test/fixtures/mutation.ts, test/unit/mutation-runner.{test,guards}.ts.
- Web: web/{app,workstatus,tour,schedules}.js, web/i18n/{main,tour,workstatus}.js, web/index.html.
- Android: android core/app WorkStatus.kt, WorkStatusUiStrings.kt.
- Rules and docs: assets/agent/gateway-rules.md, AGENTS.md, docs/operator.md, docs/manual.md, README.md, README.ko.md.
- Guard and test names of heavy-input-notice, heavy-capacity-publisher, heavy-switch, heavy-order and heavy-capacity.
- The plan and the feed contract.

## Evidence gaps

- No test, Android build or mutation run was executed (read-only brief). Pass claims rest on the code and the test names.
- The base 9bcd4e1b0 is not an ancestor of HEAD (the merge base is 481993b38). The two-dot diff therefore shows the bug 685
  docs commit 7b474e478 as removed from CHANGELOG.md and docs/patch-notes-next.md. This is not a branch edit; the branch
  needs to merge the current origin/dev before the dev merge.
- No code review report path was given, so I could not confirm the reviewer's remove-ai-slops/programming coverage. The
  overfit and slop check above is my own.
- Already open and outside this review: the live browser check of the switch and tour step, and the half-rule check that
  mutation still runs alone (docs, AGENTS.md and rule 22 state the half rule).
