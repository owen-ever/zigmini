# task5-int failures (plan row 5, work 2db2011d command28)

## 1. settings-i18n-web language redraw pin (unit, 1 fail)

- Test: `test/unit/settings-i18n-web.test.ts:122`, "a language change redraws every text app.js owns, and an open manual reloads in the new language".
- Assertion: `rerenderLanguage` must contain `if (modelInfo) renderModels(modelInfo)`. The feature now has `if (modelInfo && modelReady && modelConv === state.current) renderModels(modelInfo)` (web/app.js rerenderLanguage).
- Classification (confirmed): feature A, pre-existing. Not caused by the merge with dev 88268720.
  - Feature worktree at 6e30fae2 alone: same test fails (15 pass, 1 fail).
  - Merged tree: same failure (17 pass, 1 fail).
  - dev 88268720 and the merge base cec84975 still have `if (modelInfo) renderModels(modelInfo)` in app.js, so dev passes.
  - Cause commit: ac344ab7 "fix(web): show and lock designated agent models" changed the line; the pin in the test was not updated (no feature commit touched this test).
- Effect: test:all exit 1 after the unit stage; the contract stage did not run.
- Not fixed here: this row commits only evidence/merge. Owner: plan todo 3 (designated header). After the owner fixes it, rerun test:all once on the integration tree.
