# Improvement 253 verification receipts (work c9d7a5e6, 2026-11-01)

Tree: `feat/server-i18n-c9d7a5e6` at the merge of origin/dev 4b2fa910 (improvement 254 agent rename), commit dba9843d.

- test:all: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i ... ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo bun run test:all` -> tsc pass, unit 3384 pass / 0 fail, contract 198 pass / 1 skip / 0 fail. The security check used the default lookup (no baseline override).
- Mutation, fresh random seeds, 22 files touched by this work before the merge: `MUTATION_RUN files=22 passed=22 failed=0` (evidence files in `.omo/evidence/mutation/`, 2026-11-01 11:5x-12:0x UTC). After the merge: hub-text 920936268 8/8, misc-text 919184684 8/8, profile-text 1282883127 16/16, settings-text 990191739 8/8, agent-files pass.
- Earlier survivors and their fixes: formal-verification (pre-existing weak guards; a full run of all 165 candidates now kills 165/165, one unreachable throw recorded as equivalent with its reason), update-handoff (seconds of the start timeout), update-text (`ok: false`), usage-command (the mutant tree's own server-text module). Failing seeds 1053458637, 725935148, 285369477, 1514678598, 1009726340, 1274617325, 667524950 were replayed and pass.
- Android: `bun run heavy android -- ./android/build.sh test` -> BUILD SUCCESSFUL (no Android source change).
- Web: isolated gateway (test/fixtures/inbox-server.ts) and an owned headless Chrome (`--headless=new --mute-audio`, fake media devices, temp profile removed). `/version` reply and profile default names in English and Korean at 1280 and 390 px: `web-qa/qa.json`, screenshots `web-qa/*.png`.
