# Bug 465 and bug 334 web evidence (work ad9fe476)

- Page: test/preview/work-status-server.ts (real web/workstatus.js and web/style.css, fake work status), `?lang=en|ko`, the demo's "하위 작업 대기" button.
- Browser: an owned headless Chrome 157 with a fresh temp profile, --mute-audio and fake media devices, driven over CDP (viewport emulation per tab).
  Aside CLI (rank 1) opened and measured the page, but its element and clip screenshots captured the top of the page instead of the
  requested region (three tries). BrowserSkill (rank 2) has no viewport size or region capture command for the phone width shots.
- Sizes: 1440x900 1x, 2048x1237 2x, 390x844 2x (phone layout with the work status screen open). The web has a dark theme only.
- before-measure.json / after-measure.json: per card, the state text, getComputedTextLength, font size and how far its right edge is
  past the card's right edge (positive = outside). Before: "Waiting for child tasks" 147.5 at 10px, +19.5px (1440, 2048), +14px (390).
  After: 118 at 8px, -9.2px (1440, 2048), -6.5px (390). Korean "하위 작업 대기" 67.1 at 10px before and after.
- Screenshots (PNG, not committed by .gitignore): before-*.png and after-*.png next to this file.
- unit-before-fix.txt: the new guards fail on the unfixed code (147.2px over 120px; missing fitStateLine, subjectName in i18n, turnStartedLine).
- unit-after-fix.txt: the same guards and the neighbouring web suites pass.
