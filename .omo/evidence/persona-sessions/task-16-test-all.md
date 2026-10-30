# Todo 16: test:all on the final tree (f99eb325, latest dev e6261c74 merged)

Command: `.omo/ulw-execute/cleanrun.sh test <worktree> bun run test:all` (env -i clean env, OMO 5.1.48-zgw.3, ZGW_PRIVATE_SCAN_GIT_DIR = bare copy with this branch, dev and tags).

```
 2996 pass
 0 fail
Ran 2996 tests across 181 files. [213.22s]
 196 pass
 1 skip
 0 fail
Ran 197 tests across 62 files. [448.75s]
EXIT=0
```

Android: `./android/build.sh test` via the heavy android slot on 65fc8d7c-equivalent tree: BUILD SUCCESSFUL (no Android change after that).
