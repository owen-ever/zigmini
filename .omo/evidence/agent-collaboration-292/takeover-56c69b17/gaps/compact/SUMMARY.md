# gap/compact-56c69b17: agent (f) closed-database regression

- Introducing commit: f2eaea26 (feat(agent): schedule authored collaboration inputs). agent (f) passes on its parent 13603689 and fails on f2eaea26 with `RangeError: Cannot use a closed database` (bisect-13603689.log, bisect-f2eaea26.log).
- Cause: after the restart, the old Hub's in-flight prompt() finishes; its catch treats it as stale (generation changed), but its finally calls dispatchCollaboration(), which read Store.nextAgentInput before the available() liveness check (omoStatus ready), so it read the old Store the restart had closed. 7588b1f9 added wakeCollaborationReplies() to that finally, which read Store.queuedAgentReplyConvs with no liveness check at all.
- Fix: src/hub.ts wakeCollaborationReplies returns when omoStatus is not ready; dispatchCollaboration checks lifecycle and available() before any Store read.
- Watcher: test/unit/hub-collaboration-closed.guards.ts (2 guards), test/mutation/hub-collaboration-closed.test.ts. Seed 3217351522: 4 mutants sampled, 4 killed, 0 survivors (mutation-hub-closed.log).
- Verification: agent (f) 3/3 pass (target-f-run1..3.log); agent-compaction file 9/9 (compaction-file.log); typecheck exit 0 (typecheck.log); related suites 510 pass 0 fail across 40 files (related-suites.log).
