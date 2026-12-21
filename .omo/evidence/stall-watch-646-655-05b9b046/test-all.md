# Final test (2026-12-21, work 05b9b046)

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env --limit 150 -- bun run test:all` at `fac2a77f1` (it holds origin/dev `0f5ed47ce`). Exit 0.
- Unit: `TEST_SPLIT result shared=442 alone=5 failed=none`. Contract: `TEST_SPLIT result shared=155 alone=3 failed=none`. `TREE_CHECK result clean`. 8058 pass, 0 fail, 1 skip.
- Android tests did not run: no file under `android/` or `web/` changed.
