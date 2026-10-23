# Parent web QA

## Scope

The parent inspected the actual gateway page, not a rendered mockup. The gateway
uses the new source and a test-owned database. Its seeded statistics prove
display, binding and replay only. Native/provider transport remains a separate
gate. The display fixture used the existing installed revision 4 engine without
modifying it or the production engine link.

## Browser sequence and cleanup

1. Aside official CLI: read `aside guide repl`, opened one task-owned tab, inspected
   its accessibility snapshot, and captured the actual 1440 by 900 viewport.
2. Aside did not expose `setViewportSize` or usable CDP access in its public REPL
   page API. The task-owned tab was closed and the REPL exited 0.
3. BrowserSkill doctor reported a connected browser. A new background agent
   session captured desktop 1440 by 900, mobile 390 by 844 and narrow 320 by 740.
   No user tab was borrowed. Emulation was cleared and the session stopped in
   `finally`. No third-priority owned Chrome was needed.

The parent read all three final PNG captures. They are local evidence under
`browser/`, excluded from Git by the existing screenshot policy.

## Findings and result

- Initial 320px capture exposed overlap between the new metadata and the existing
  floating message-navigation buttons. The parent reserved 48px at the right of
  the metadata and added an actual rectangle-intersection assertion.
- After that change, the same three viewports passed. `browser/report.json`
  records `overlappingNavigation: false` and `overflow: false` for each.
- No-data answer: no metadata element. Partial data: model time and a measured
  cache zero only. Full data: one TPS/time/cache note. Narrow metadata wraps
  without clipping or overlapping the navigation controls.
- Native browser selection of the answer body excludes the statistics.
  `.msg-text`, reference payloads and the original answer stay separate.
- Reload restores exactly two notes, not duplicates. Each note has `role=note`
  and an accessible name. Its ordinary text content is empty.
- Typography reuses the existing 12px metadata contract. The measured foreground
  `#949ba4` against chat background `#313338` has contrast 4.50497:1.
- The application has its existing fixed dark theme; this task did not add a
  light theme or unrelated animation. No new control requires a keyboard action.
- The browser denied the fixture's existing microphone/clap initialization on
  the second run. Its ordinary error notice is visible in the captures. It is
  separate from TPS and does not change the layout/selection verdict. No
  microphone permission or user browser setting was changed.

Command: the shared test-slot wrapper around
`bun test/fixtures/turn-stats-browser.mjs <owned-loopback-fixture>`.
Final output: three `TPS_BROWSER_CAPTURE` lines and `TPS_BROWSER_PASS`, exit 0.

## Remaining

Final integrated native engine transport, bounded authenticated provider
evidence, Android emulator display and final gate review remain open.
