# Bugs 646 to 655 (and 663), work 05b9b046

- Base: origin/dev `0f5ed47ce`. The verdict table is `docs/work-watcher-design.md` section 5.2.
- `verdict-before-fix.txt`: `bun test test/unit/work-watch-verdict.test.ts` on the base code. 15 fail (bugs 646 to 652 and 654), 5 pass (cases that were already right).
- `heavy-start-before-fix.txt` (653): 3 fail, 3 pass. `work-recovery-before-fix.txt` (655): 11 fail, 2 pass, with a map of every wait of the recovery.
- `recovery-events-before-fix.txt` (654 with 663): the guard that a real reconnect made necessary, before its fix.
- `real-gateway-before-fix.txt`, `real-gateway-after-fix.txt`: one run each of a real gateway, bridge and engine (`5.1.79-zgw.21`) in an isolated home with a scripted model. The gateway ran through an entry that can leave one engine command unanswered or refuse it. Work A fails on a model error, B and D stop without a report, C is the work whose `get_state` gets no answer. The first "after" run had closed B's card as recovered after the engine was killed; that led to the fix of bug 663, and the file is the run after it.
- Comparison of the hunt's own cases (work 06eaa8a4, not in the repository) on the base and the fixed code: only the lines of these bugs changed. 656 to 662, 664 and 665 are not worse; 662 item 4 and 664 item 1 are smaller.
