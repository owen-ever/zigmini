# test:all on the merged tree (work 779e5b0e, improvement 165)

Command: `bun run heavy test -- bun run test:all` in an environment without the gateway session's ZGW_*, ZIGMINI_* and OMO_* variables, with ZGW_OMO_BIN set to a temporary 5.1.35-zgw.4 build (host/omo-check buildPatched). Raw logs stay outside the repository.

| Run | Base | Result | Failures |
| --- | --- | --- | --- |
| 1 | origin/dev 80a4a9e + this branch | 1869 pass, 1 fail | app-download: the copied-package gateway lacked scripts/secret-rules.ts (fixed: the package and the test copy the shared rule files) |
| 2 | same + fix | 1881 pass, 2 fail | security check of tracked files and history: run 1's raw log (home folder paths) was committed as evidence (fixed: raw log removed, branch rebuilt as one commit on dev) |
| 3 | one commit on 80a4a9e | 1883 unit pass; contract 117 pass, 1 fail | decision-routing: its cold-main message holds a home folder path, which the security check now holds (fixed: the test sends the held message through its card; the same test passes on dev without this change) |
