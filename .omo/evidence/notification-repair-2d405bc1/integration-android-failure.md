# Combined settings regression and correction

- Date: 2026-10-26 KST.
- Input: notification commits `ff7f4dcb` / `5b400a46` combined with
  dev `df09d999`, before the concurrent UI delivery.
- Command: shared Android slot, `./android/build.sh test`.
- Monitor `mon_GKGWAE498XEETSGP`, session `bash_88`, exit 1.
- App task: 450 cases, one failure. Build failed after 4m 21s.
- Fresh XML timestamp: `2026-10-26T03:39:49.417Z`.
- Failing case:
  `dev.zigmini.app.AppVersionTest.connectionScreenShowsAppAndGatewayVersions`.
- Assertion location: `AppVersionTest.kt:112`.
- Failure: `The component with TestTag = 'close-gateways' is not displayed!`

The existing scrollable settings screen now contains notification choices above
Manual and the upstream security-allowed-values button below Manual. The test
assumed Close was visible without scrolling. Its following version assertions
already scroll their targets into view.

The correction scrolls Close into view before retaining its existing
`assertIsDisplayed`. Both version-value and visibility assertions remain.
No product layout, test skip, timing delay or assertion removal was introduced.
This is the existing settings test adapted to the requested control placement,
not an unrelated product repair. The corrected Android run is still required.

The first inspected XML was the old successful 2026-10-23 file while Gradle
was still running. It was not used as a result for this run. This receipt uses
the freshly written failure XML after the failed task finished.
