# Bug 513: a rollback tangles Bun's global install list, and an install failure restarts the services

Work 66571c6a, branch `fix/update-handoff-retry-rollback`. "before" is origin/dev `dd803307`; "after" is the fix.

`repro-install-list.ts` runs the real update helper (`runHelper`) with the real `bun add -g` in an isolated `BUN_INSTALL`
and `HOME` against the public npm registry. It starts from `zigmini@2.0.0-beta` installed from the registry. Only the
restart and the health probe are fakes. Attempt 1 fails the way the new-generation check did (an untouched failure);
attempt 2 is the same update again.

| File | Helper | Target | Result |
|---|---|---|---|
| before-origin-dev-dd803307.txt | before, before | 2.1.0-beta | attempt 2 fails "The installed version is 2.0.0-beta (expected 2.1.0-beta)", stops and starts the services, restores the DB backup; bun.lock keeps two zigmini lines |
| after-fix-same-conditions.txt | after, after | 2.1.0-beta | the rollback reinstalls `zigmini@2.0.0-beta` from the registry; attempt 2 installs 2.1.0-beta; one line |
| tangled-by-old-helper-then-new-helper.txt | before, after | 2.1.0-beta | the old helper tangles the list; the new helper repairs it before the install (`bun add -g zigmini@2.0.0-beta`) and installs 2.1.0-beta |
| install-step-failure-before.txt | before, before | 0.0.1-missing | both attempts stop and start the services and restore the DB; the list is tangled |
| install-step-failure-after.txt | after, after | 0.0.1-missing | no service call, DB untouched, one line |

Also checked by hand in a tangled isolated install: `bun add -g` of a version the registry lacks, and of the same
version with an unreachable `--registry`, both fail and leave `package.json` and `bun.lock` unchanged; the same version
from the registry rewrites both to one line.
