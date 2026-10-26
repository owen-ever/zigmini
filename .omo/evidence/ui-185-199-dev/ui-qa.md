# Combined UI verification

Date: 2026-10-26. Source tree: `50272f08ffed5f967a2e7a363150ab6ebabe439a`.

## Web 185

- Ran the shipped merged web client against the existing isolated scroll-navigation fixture.
- No real provider or production gateway was used.
- Aside's installed REPL exposes no background-tab option. The second-priority BrowserSkill attached engine was available.
- Used only a task-owned session with `focused: false`. All viewport/touch overrides were cleared before stopping that session.
- Captured and directly inspected all six new PNGs in `web/`: notice/message at 320x844, 390x844 and 1440x900.
- Every capture has zero message/navigation overlaps, no document horizontal overflow and a 10px boundary clearance.
- The original no-gutter CSS fails the boundary assertion.
- Previous/next navigation, the unread marker, double-click-to-bottom and keyboard focus passed.
- Existing helpers implement the interaction assertions. The local capture adapter is ignored under `.omo/tmp/ui185199-command5`.
- Raw run: `.omo/tmp/ui185199-command5/web-qa.log`; monitor completion recorded `UI185199_WEB_QA_EXIT=0` and `UI185199_WEB_QA_CLEANED`.
- New measured values and capture names are in `web/report.json`.
- The shipped theme remains fixed dark (`rgb(49, 51, 56)`). Earlier paired OS-preference captures are retained; this run did not introduce or claim a new light theme.

## Android 199

The merge did not change HeaderLayout, headerLeadMaxWidth, ModelPicker,
HeaderIconButton, VoiceToggle, the debug header fixture, HeaderLayoutTest,
or the theme. The only incoming header expression replaces inbox.badge with
confirmationBadge.

For the already verified fixture, inbox entries and security entries are empty,
the inbox counter is 123 and the security badge is zero. The new expression is
therefore `(123 - 0) + 0 = 123`, exactly the former header input. The displayed
badge remains `99+`. The 360dp normal/1.5x layout inputs and callbacks are unchanged.
The native default/large-font captures and actions in
`../ui-184-185/android-184/native-qa.md` are reused for that unchanged surface.
No new SDK installation or phone operation was needed.

The combined tree also passed the complete Android test/build command and
the fresh compiled-source header mutation run. The full command executed
`:app:testDebugUnitTest`, including the unchanged header runtime cases.
Its JUnit directory was later replaced by the mutation command; the report
does not relabel mutation XML as the earlier seven-case header receipt.
The full successful Gradle log and new mutation receipt are preserved.

Bug 184 remains unconfirmed. Bug 202 remains a record-only issue.

## Scope preservation

The incoming diagram margin and renderer, security inbox/consent behavior and
notification behavior were retained. No extra UI redesign was introduced.
All original captures, APKs, native XML and failed-run evidence remain intact.
