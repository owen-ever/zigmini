# Single independent review: bugs 185 and 199

Latest instruction: work 4848f076, command 3.
Baseline: remote dev `55fd077a29e5084f84123f5c6cd498918d93a984`.
This dedicated clone contains only local edits. No commit, merge or push is authorized or performed.

## Scope

- Fix 185: web scroll-navigation overlap, including last compaction notices and ordinary replies at 320/390/1440.
- Fix 199: Android header model selection disappears at 360dp/font1.5 with a long model label and inbox 123. Keep every control, the single-row header, actions and accessibility.
- Keep 184 unconfirmed. Original voice clipping was not reproduced; original/TPS images show the speaker.
- Do not include settings/notifications/work-status user-box 198 or diagram-specific padding. Other checkouts remain read-only.
- Existing security failures block integration; scoped code review must not be described as merge authorization or a clean whole-repository security verdict.

## Evidence matrix

| Requirement | Evidence and observed result |
| --- | --- |
| 185 original overlap | `web-185/before-390.png`, `reproduction.md`: message right390/nav left336; final notice visibly covered |
| 185 final notices | Six `notice-*` PNGs: 320/390/1440, both OS color preferences; no overlap |
| 185 final ordinary reply | Six `message-*` PNGs and `browser-report.json`: no overlap, no horizontal overflow; gutter10px |
| 185 behavior | Same JSON: actual previous/next clicks, live local synthetic input/unread marker, double-click bottom/unread clear, keyboard focus |
| 185 regression | Original CSS fails new guard; corrected CSS8/8 pass; restoring original CSS in real browser violates measured boundary |
| 185 mutation | Seed48631686,24/24 CSS declaration mutants killed,0 survivors; receipt under `web-185/mutation/` |
| 199 same-input original/fixed | `android-184/original-360-font-1.5.png` vs `fixed-360-font-1.5.png`, plus font1.0 and header crops |
| 199 real actions | `android-184/native-qa.md`, voice-on/model-menu PNGs, corresponding native trees: model selection, voice, inbox, status, connection tap and version long-press |
| 199 focused regression | `fixed-test.xml`:7/7 pass; original2 failures and first fixed harness failure retained |
| 199 mutation | Seed1756047877,14/14 behavioral compiled-source mutants killed,2 equivalent inline-marker stores documented;0 survivors |
| 184 evidence distinction | `android-184/reproduction.md`:411dp original voice inside screen at both fonts; old TPS crops retained |
| Whole checks | Typecheck pass; original test:all2434 pass/1 evidence-security failure; that tracked-file check passed after public projection; contracts132/132 pass; Android full build/tests exit0 |
| Security | `security-evidence.md`:149-ref mirror14,922 findings; full submission CLI74 findings in24 unchanged baseline files; no changed-file findings |
| Cleanup | Android `native-qa.md`; web `qa.md`; parent final process check found no own UI server/browser/emulator; fseventsd9760KiB/0.6%, disk43GiB free |

The parent directly opened all twelve final web captures and all ten Android full captures, plus the relevant header crops.
Do not rerun successful tests or recapture unchanged UI.
The final Android build output and the captured `fixed.apk` both hash to:
`7a31db6e04bb03328e46ea766255fa4feee82b1fe12b16f051c67a1537c3125f`.

## Security/evidence boundaries

The raw native XML boolean-state false positive is recorded as unrelated bug202, not fixed by this bundle.
All18 original native XML files remain unchanged locally. Proposed `native-public.json` preserves all671 nodes'
geometry, text, accessible names and interaction states plus each original file hash. Platform metadata and the non-credential flag are omitted.
Raw logs and raw native XML are not proposed Git payloads. Failed JUnit receipts are preserved in the proposed evidence.
The first parent suite output filter replaced the letter Q in display text; counts/exit codes/JUnit are unaffected. See `test-log-format.md`.
No source, assertion or security policy was changed for a passing result.

## Merge attention

- `Screens.kt`: transfer only ChatHeader status text, HeaderLayout measurement and adjacent allocation helper. Another task owns settings/work-status changes.
- `web/style.css`: the message viewport gutter is separate from diagram180 content padding. Do not overwrite or credit that task's work.
- `docs/patch-notes-next.md`: merge only184 status clarification,185/199 implementation evidence and202 finding. The release-preparation checkout has uncommitted post-publication cleanup.
- `CHANGELOG.md`: merge only the new Unreleased185/199 lines; do not replace the release task's published beta.7 record.
- `android/DESIGN.md` and `web/DESIGN.md`: only the relevant header/message viewport contracts.

## Review requested

Read source/diff and evidence. Return scoped implementation APPROVE or REJECT with file references,
separately state the remaining full-security/integration blockers. Cover requirement completeness, regression tests,
accessibility, actual screenshots, documentation, first-failure preservation and cleanup.
One reviewer only; the same reviewer follows up any correction.
