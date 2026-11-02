# test:all for improvement 250 (work a6ada2b3)

- Tree: e73af3ac (feat/settings-switches-a6ada2b3 with origin/dev 07fa498d merged).
- Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG perl -e 'alarm shift; exec @ARGV' 1800 bun run heavy test -- env ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo bun run test:all` (engine reports omo 5.1.51, senpi 2026.10.27-1, equal to src/engine/compat.json).
- Result: exit 0. tsc ok; unit 3276 pass 0 fail (includes the repo-wide security checks); contract 198 pass 1 skip 0 fail.
- Earlier run without ZGW_OMO_BIN used the legacy default engine omo 5.1.30 and failed 31 contract tests; the versions contract named that mismatch. Unit tests were already 3276/0 in that run.
- Mutation (test/mutation/formal-verification.test.ts, fresh random seeds): seeds 166083454 (12/16), 740417588 (14/16), 787327032 (13/16) led to added guards; final seed 994376278 killed 16/16. Files: ../mutation/*formal-verification-seed*.json. Seed 1505736252 stopped at the control (too slow with a shell fake brew) before the in-process fake.
- New test cases: 15 in test/unit/formal-verification.test.ts, 11 of them mutation guards (73 %).
- Web check: Aside background tab against a stub server, desktop 1280 and mobile 390 widths; the three switches, descriptions and a tool failure cause render without overlap; tab closed and stub stopped.
- CLI check: isolated ZIGMINI_HOME with the output check off; `zigmini scan .` exits 4 with the notice.
