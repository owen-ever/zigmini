# Parent web QA

Source: baseline `55fd077a` plus this local tree. No dev integration or publication.
The parent used synthetic fixture content through the actual `.8` native adapter,
bridge, gateway, stored events and web chat. Answers were not inserted into the DOM
or seeded as successful messages.

## Actual observations

- A real input-box send of `DIAGRAM flow` produced an unfinished fence in
  `message.delta`. The browser displayed source until the explicit fixture release.
  `message.final` exactly matched the fixture source and displayed Request → Reply.
- Branching/merge/disconnected-root content rendered as an actual graph.
- Malformed JSON, unfinished input, version 2 and cyclic input remained code/source.
  The final text of each matched the native fixture output.
- Hostile-looking labels remained literal text. All four initial rendered figures
  contained zero `script`, `img`, `iframe`, `object`, `embed` or linked `a` elements.
  The URL-shaped and HTML-shaped labels did not become resources or markup.
- The mixed message retained ordinary text, one TypeScript code block, one table,
  a loaded local PNG (`complete=true`, `naturalWidth=1`), the diagram and trailing text.
  The PNG is deliberately a one-pixel synthetic fixture, not a visual image-quality test.
- Source expansion exposed the complete fence unchanged. A real mouse-up invoked
  the app's auto-copy handler. The toast reported success. The headless browser's
  clipboard content exactly equalled the selected complete source.
- The real reference button produced a reference chip. The subsequent real input
  send stored the original source with role `assistant`. The controlled provider's
  text part contained the exact JSON-encoded original source.
- A gateway restart followed by client reconnect/reload restored five diagrams.
  Every source string equalled the pre-restart source array, without duplicates.
- Native keyboard/accessibility output named the diagram region, source control,
  labels and directed relationships. This is accessibility-tree inspection, not
  a claim of a human screen-reader session.
- A real BrowserSkill horizontal wheel moved the narrow branch viewport from
  scrollLeft 0 to its maximum 245 CSS pixels at 320px/24px text.

## Viewports and captures

The application has a fixed dark palette; neither existing client has a separate
light theme. Headless CDP set the actual `prefers-color-scheme` media feature to
light and dark. In light preference the existing background stayed `rgb(49,51,56)`.
No fake light stylesheet or new setting was introduced.

| Artifact | Actual surface |
| --- | --- |
| `web-1440-structure.png` | 1440×900 CSS pixels, normal text, readable flow/structure and adjacent malformed source |
| `web-1440-light-preference.png` | Same desktop with light system preference; existing dark application palette |
| `web-390-structure.png` | 390×844 CSS pixels, BrowserSkill, corrected navigation clearance |
| `web-390-light-preference.png` | 390×844 CSS pixels, actual mobile emulation, light preference |
| `web-390-dark-right.png` | Same mobile viewport, dark preference, horizontal end position; right labels fully readable |
| `web-320-large.png` | 320×844 CSS pixels, root/message text 24px instead of 16px; no shrinking or source-control overlap |
| `web-source-copy.png` | Expanded original fence and exact source selection |
| `web-mixed.png` | Ordinary text/code/table/local image/diagram/trailing text and sent reference |
| `web-history-restart.png` | Same stored structure after actual gateway restart and client reload |

The parent opened and inspected these captures. Some captures show neighboring
messages clipped at the transcript viewport boundary; that is normal transcript
scrolling. Off-screen graph nodes remain accessible through the graph's own scroll
area. Its controls stay inside the message.

## Concrete correction and existing limits

- Initial 390px QA exposed existing chat navigation over the new figure's source
  and scrollbar region. This directly intersected the requested diagram behavior.
  Only `.chat-diagram` now reserves 48px at widths through 640px. Measured figure
  right edge was 326px and navigation left edge 336px at 390px: a 10px separation.
  The existing navigation and unrelated bug 185 content were not redesigned.
- Repeated near-identical synthetic invalid replies triggered the existing
  engine's cross-turn repetition guard once. The native capture contains its
  `repetitive-turns` interruption. All requested fixture finals still arrived and
  kept their exact source. The extra idle response/notice is not counted as a
  diagram result or diagnosed as a new production bug.
- First QA startup inherited a runtime slot; the bridge correctly refused it.
  The next attempt inherited the token-file setting and failed to find the
  expected isolated token. Both cleaned their temporary resources. The successful
  run used an allowlisted environment (`PATH`, `HOME`, `TMPDIR`, explicit `.8`
  executable), then the existing heavy runner and fixture. No production
  configuration, DB or engine candidate was changed.

## Browser order and cleanup

1. Aside official CLI first. Read `aside guide repl`; used only the task's new tab.
   The real partial/final diagram rendered there. `setViewportSize` was unavailable.
2. BrowserSkill next, with `focused:false` and an owned agent tab. It supplied
   mobile sizing and scrolling. Later it failed with
   `Cannot access a chrome-extension:// URL of different extension`.
   Clearing emulation encountered the same target error. Stopping the owned
   session succeeded; closing its target also discards its per-tab emulation.
3. Owned headless Chrome completed the matrix, clipboard and reference checks.
   It used a new task-only profile, fake microphone/camera flags and a shared test
   slot. The parent closed its target/connection and explicitly terminated the
   owned browser process when connection shutdown did not finish promptly.

Aside's owned tab and REPL exited successfully. BrowserSkill's owned session
stopped. No user tab, cookie, profile, browser setting or focus was modified.
Final process/port cleanup is recorded separately with the Android/gateway teardown.
