# Task 15 report: documentation and release notes

DoneClaim:
```json
{"task":"persona-sessions todo 15","changed_files":["docs/manual.md","docs/manual.ko.md","docs/operator.md","docs/operator.ko.md","docs/patch-notes-next.md","docs/persona-sessions-design.md",".omo/evidence/persona-sessions/task-15-report.md"],
"tests":["bun test test/unit/manual*.test.ts -> 31 pass, 0 fail","bunx tsc --noEmit -> exit 0","bun test test/unit/doc-links.test.ts -> 4 pass","bun test test/unit/private-strings.test.ts test/unit/secret-scan.test.ts -> 46 pass, 1 fail (history scan, see risks)"],
"manual_qa":[".omo/evidence/persona-sessions/task-15-report.md"],
"cleanup":["no gateway, bridge, OMO child, browser or temp folder started; /tmp/t15tsc.log only holds tsc output"],
"risks":["History security scan reports 20 findings in older reachable blobs (.omo/plans/persona-sessions.md line 5 private-term/private-list, plus email, authorization and credential-assignment rules in other blobs). None are in this commit's files. Todo 16 must resolve them before the dev merge."]}
```

- Commit: subject `docs(persona): manual, operator guide, changelog` on feat/persona-sessions-59305b88-t15.
- CHANGELOG.md not edited: the orchestrator owns it, and it already has the persona lines.
- Mutation: not applicable (docs-only todo, no new tests).
- Out-of-scope bug (CONFIRMED, src/gc.ts:31 vs src/persona/files.ts:150): GC's PERSONA_TRASH_TIMESTAMP expects `T12-34-56` but trash folders are named with ISO `T12:34:56.789Z`. The name never matches, so GC falls back to the folder mtime. Age is still roughly 30 days from the move, but the name timestamp is ignored.
