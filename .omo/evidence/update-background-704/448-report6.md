# Bug 448 / 704, part 6: prepared tests, ready to run

**State: code only.** Both test files type-check. No contract test, build or other heavy command ran. Expected results and minutes marked ESTIMATED have never been measured.

## 1. Read this first: two findings

**1. A Stop on a stuck child does not outlive the next update.**
- CONFIRMED by code: `releaseInherited` (`core/run-holds.js`) releases the parent's hold **and every user Stop that the parent's pause had already seen** (`localSeq <= childSeqCutoff`).
- So a Stop pressed **after** the pause holds. A Stop pressed on a stuck child, **before** the next update pauses it again, is released by the parent's automatic Resume.
- `448-r5-healed-24.log` shows it in 6 of 6 tries: my extension had pressed a Stop by mistake, and the ledger says `release ["inherited_hold","session_hold:2"]`. The children then went on to `completed`.
- This is the engine's own rule, not part of our fix, and our fix does not change it. It conflicts with the orchestrator's condition that a Stop made since the pause must never be reported as released. I changed nothing: **someone has to decide whether this rule stays.**

**2. Your cleanup question works only while the engine accepts unauthenticated clients.**
- `hostActivity` opens the public socket without the engine's authentication. Today the engine answers that, but its own message says such clients are "refused from the next release", and `SENPI_RPC_REQUIRE_TOKEN=1` refuses them now (`rpc-public-auth.js`).
- After that change every old host would read as "no answer" and be kept. That is safe for working children, but idle old hosts would no longer be cleaned up by this script.
- `connectEngineSocket` in `src/engine/rpc-socket.ts` already does the authentication. Worth a follow-up; not needed for this release.

## 2. Files (all in `~/Developer/zigmini-gateway-wt/bug448-repro-704112bc`)

| File | What changed | Lines |
| --- | --- | --- |
| `test/contract/handoff-paused-child.contract.test.ts` | your strict file plus the cleanup test; three shared steps moved out of `run` | 256 (was 173) |
| `test/contract/resume-release-barrier.contract.test.ts` | one new case: a person's Stop on the paused child | 227 (was 171) |
| `host/omo-bridge/rpc-host-gc.ts` | your version, copied | - |

- **I used two existing files instead of one new one.** The Stop case needs the interactive client that `resume-release-barrier` already has. A new file would have copied about 100 lines.
- **No new fixture.** `test/fixtures/handoff-paused-child-model.ts` is identical to yours.
- **To take them over,** copy the two test files. Your tree is untouched.
- **Evidence only, not for commit:** all `zz-*` files.

## 3. What the tests check

**Cleanup with a real engine** (`the cleanup after an update spares a task host whose child works`)
1. The engine is copied with `cp -cR` to `<temp home>/omo/old`; `omo/current` names `new`.
2. The parent runs on that engine and starts a category child: three reads, then a tool call that blocks, then the answer. The old engine drains while the tool runs, and the parent is not opened again.
3. `list --json` must show exactly one unit: version `old`, parent pid 1, no client. This keeps the test from passing because the script found nothing.
4. After `stop`, every process of the unit must be alive, and the verdict must be `working`, not `work-unknown`.
5. The tool is released. All four tool results must be in the child's transcript once each, and its last answer must have ended normally.
6. The test prints `HANDOFF448 the host lived N ms after the child's last answer`. By code I expect about 2 to 7 s plus the shutdown time (ESTIMATED). It must end within 30 s.
7. The parent opens on the new engine. The result must reach it exactly once, and `task_send` must be accepted.

**Limit:** the cleanup happens inside the fourth step, so only the final answer comes after it.

**A person's Stop** (`448 a person's Stop on the paused child outlives the parent's Resume`)
- The parent is stopped, which pauses the child. A person then presses Stop on the child itself, and the parent is resumed.
- The parent's hold must be released, the person's Stop must not be, the child's entry must read `held_by_user`, and the child must make no further model request.

**The same Stop on a truly stuck child** is evidence only (`H448_STOP=1` in `zz-healed-generations`). Because of finding 1, **I expect it to fail** on every engine.

## 4. Commands, in order

`E24` is the new official engine you will name. One run at a time.

```
Z=/private/tmp/z704; L=$Z/labrun.sh
T="$HOME/Developer/zigmini-gateway-wt/bug448-repro-704112bc"; M="$HOME/Developer/zigmini-gateway-wt/update-background-704112bc"
E24=<new official engine>/node_modules/.bin/omo
GC="$T/host/omo-bridge/rpc-host-gc.ts"; OFF=$Z/engine448off/node_modules/.bin/omo
PAUSED=./test/contract/handoff-paused-child.contract.test.ts; HEALED=./test/contract/zz-healed-generations.contract.test.ts

# 1. cleanup with the script of origin/dev: must fail
cp $Z/gc/dev.ts "$GC"
$L "$T" 448-r6-gc-dev 300 env ZGW_OMO_BIN="$E24" bun test $PAUSED --timeout 300000 -t '^the cleanup'
cp $Z/gc/fixed.ts "$GC"
# 2. cleanup with your script: must pass
$L "$T" 448-r6-gc-fixed 300 env ZGW_OMO_BIN="$E24" bun test $PAUSED --timeout 300000 -t '^the cleanup'
# 3. a person's Stop after the pause: must pass
$L "$T" 448-r6-child-stop 300 env ZGW_OMO_BIN="$E24" bun test ./test/contract/resume-release-barrier.contract.test.ts --timeout 240000 -t '^448 '
# 4. healed, 12 tries in two runs: must pass every time
$L "$T" 448-r6-healed-1 1200 env ZGW_OMO_BIN="$E24" H448_THREE=1 H448_TREE="$M" H448_REV24_WITHOUT_FIX=$OFF bun test $HEALED --timeout 300000 --rerun-each 2
$L "$T" 448-r6-healed-2 1200 env ZGW_OMO_BIN="$E24" H448_THREE=1 H448_TREE="$M" H448_REV24_WITHOUT_FIX=$OFF bun test $HEALED --timeout 300000 --rerun-each 2
# 5. the five sequences: must pass
$L "$T" 448-r6-sequences 900 env ZGW_OMO_BIN="$E24" bun test $PAUSED --timeout 300000 -t '^seq'
# 6. side effect of a reopen on a normally working child: measured
$L "$T" 448-r6-side 900 env ZGW_OMO_BIN="$E24" bun test ./test/contract/zz-moved-child.contract.test.ts --timeout 300000 -t '^side-effect'
# 7. Stop on a stuck child, then an update: expected to fail (finding 1)
$L "$T" 448-r6-stuck-stop 600 env ZGW_OMO_BIN="$E24" H448_STOP=1 H448_TREE="$M" H448_REV24_WITHOUT_FIX=$OFF bun test $HEALED --timeout 300000 -t '^healed detached'
```

## 5. Minutes in the slot

| Run | Minutes | Based on |
| --- | --- | --- |
| 1. cleanup, origin/dev script | 1 | ESTIMATED |
| 2. cleanup, your script | 1.5 | ESTIMATED |
| 3. a person's Stop | 1 | ESTIMATED |
| 4. healed, 12 tries | 30 | two runs of 11.6 and 14.8 measured without the fix |
| 5. five sequences | 2 | 1.9 measured |
| 6. side effect | 3 | ESTIMATED |
| 7. Stop on a stuck child | 2 | 1.8 measured for one healed case |
| **Total** | **about 41** | |

- **Waiting for a slot comes on top:** 0 to 10 minutes per run so far.
- **If time is short,** runs 1, 2, 3 and 5 and the first healed run take about 21 minutes and cover both fixes. Runs 6 and 7 judge neither fix.

## 6. Not verified

- None of the new test code has run. The likeliest places for a test mistake are the engine copy inside the temp home and the direct connection to the child's host.
- Whether the parent gets the result of a child that finished while no parent was open. Run 2 answers it.
- The cleanup test runs on macOS and is written for Linux too, but I can only check it here.

## 7. Safety

- Nothing of mine is running or queued. Nothing was committed, and your tree and the built engines were only read.
- The cleanup script in the test gets the temp home through `ZGW_HOME` and `ZIGMINI_HOME`, so it can only match processes under that home.
- I will take the production processes as they are when I start. The update to 3.0.2-beta changes both pids, and that change alone is not a test effect.
- Kept for the runs: `engine448off`, `gc/dev.ts`, `gc/fixed.ts`. The old version of my test is in `/private/tmp/z704/evidence/`.
