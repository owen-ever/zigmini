# test:all on fix/mutation-bugs-d2fdacd8 81d5a836 (origin/dev 9f26ec4a merged)

- Command (clean env): `env -i HOME USER LOGNAME TMPDIR LANG PATH=<bun dir + system dirs> ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo bun run heavy test -- bun run test:all` (time limit 2400 s).
- Result: exit 0. tsc pass; 3261 pass; 0 fail; Ran 3261 tests across 195 files. [238.76s]; 198 pass; 1 skip; 0 fail; Ran 199 tests across 64 files. [456.69s].
- Security checks inside test:all passed: "every file git tracks has no private string ..." and "every commit, tag and file reachable from the refs has no private string ...".
- Earlier run on b1d40ca6 failed only the Git object check: device-serial in the first bug-239.md blob (wording "serial:"). The unpushed work branches were rebuilt without that blob (same final tree), then this run passed.
