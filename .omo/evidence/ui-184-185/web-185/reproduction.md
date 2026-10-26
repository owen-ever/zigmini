# Bug 185 reproduction

- Baseline: `55fd077a29e5084f84123f5c6cd498918d93a984`.
- Actual shipped web client and real isolated gateway; 24 synthetic user/reply pairs followed by compaction notices. No real provider request.
- Original source screenshots were read directly from the compaction task's `attempt-07-ui/failure-timeout/web-mobile-light.png` and `failure-incomplete/web-mobile-dark.png`.
- New capture: `before-390.png`, CSS viewport 390x844, screenshot 780x1688 (device pixel ratio 2).
- Before fix, message viewport right edge = 390px and navigation left edge = 336px. The two final system rows intersected the navigation rectangle. Direct visual inspection confirmed that the up button covered the final error sentence.
- New boundary regression on unchanged CSS: 7 passed, 1 failed, exit 1. Failure: `message viewport gutter 0px overlaps navigation occupying 54px`.
- Browser order: Aside official `aside guide repl` was read. Aside opened the test page, but its exposed page had no `setViewportSize` or `context` method. The one-shot session ended; a follow-up lookup found no remaining matching task tab. BrowserSkill then supplied an owned, unfocused tab and per-tab viewport controls. No user tab was borrowed.
- A first Aside command had a shell-quoting syntax error before opening a tab. Correcting quoting produced the working page read.
- Existing web colors are dark even under a light OS preference. Both preferences will be exercised; a new light theme is outside scope.
