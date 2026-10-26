# Web overflow mutation check

- Date: 2026-10-26
- Checkout: `~/Developer/zigmini-ui-184-185-4848f076`
- HEAD: `36737ad9`
- MERGE_HEAD: `df09d999ba964479b83688186ac9b78154dc9587`
- Staged tree: `50272f08ffed5f967a2e7a363150ab6ebabe439a`
- Command: `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_SEED=1815595379 ZGW_MUTATION_COUNT=24 ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/ui-185-199-dev/mutation/web" ZGW_HEAVY_LOCK="$PWD/.omo/tmp/ui185199-command5/web-mutation.lock" bun run heavy mutation -- bun run test:mutation chat-overflow-web`
- OMO binary: `~/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo`
- Result: exit 0; 24 mutants selected, 24 killed, zero survivors; one test passed.
- Receipt: `.omo/evidence/ui-185-199-dev/mutation/web/2026-10-26T031132.533Z-chat-overflow-web-seed1815595379.json`
- Raw log: `.omo/tmp/ui185199-command5/web-mutation.log` (ignored)
