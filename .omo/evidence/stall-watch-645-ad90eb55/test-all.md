# Bug 645 final test (2026-12-21, work ad90eb55)

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all` at e1092b905 (it holds origin/dev d16b84f18). Exit 0.
- Unit: `TEST_SPLIT result shared=439 alone=5 failed=none`. Contract: `TEST_SPLIT result shared=155 alone=3 failed=none`. `TREE_CHECK result clean`. 8085 pass, 0 fail, 2 skip.
- dev moved to 4fb828f18 during the run (CHANGELOG.md, docs/patch-notes-next.md). `zigmini merge-check --tested e1092b905 --target origin/dev`: exit 4, verdict `doc_tests`; the listed documentation tests ran on the merged tree.
- Android tests did not run: no file under `android/` changed.
