# Real client QA

Work 9cecda8d, command 3. Synthetic fixtures only. These observations were made
against the feature checkout, not production. No real phone or live model
provider was used.

## Environment and browser order

`test/fixtures/security-inbox-qa.ts` ran the actual gateway, native host and
existing fake provider in an isolated home. Its optional owned AOSP Android 36
emulator used the audited SDK copy, a dedicated AVD, port 5588 and a separate
ADB server on 15089. The emulator timezone was Asia/Seoul.

The debug APK from the final Android gate was installed with `adb install -r`
on that emulator only. The app and gateway both reported 0.8.0-beta.7; no
version was changed.

The browser order was:

1. Aside CLI. It opened an owned tab and rendered the real page. Its current
   Page API exposed neither `setViewportSize` nor `emulateMedia`. The owned tab
   was closed; its tab count was zero; the REPL exited with code 0.
2. BrowserSkill. Its connected extension opened an unfocused agent window.
   This verified the real desktop/mobile flows and exposed the CSS defect
   below. Per-tab emulation was cleared and the session was stopped.
3. Owned headless Chrome, with a fresh temporary profile and fake media
   devices. BrowserSkill's emulation API does not expose a color-scheme
   override, so this final target supplied the light/dark preference matrix
   and one controlled request failure. No user profile or tab was borrowed.
   All changes were scoped to the owned CDP target. Overrides were cleared,
   `Browser.close` completed and the wrapper removed the temporary profile.

## Observed action/result matrix

The row observations are retained in `manual-qa-results.json`, the named local
captures below, and the live tool transcript. The JSON omits raw synthetic
addresses and credentials. Its state sequences were copied from the actual
WebSocket frames; its synchronous lock array and visual dimensions came from
the rendered DOM.

| Action | Observed result |
| --- | --- |
| Android sends a synthetic URL containing a detected address | One held identity appeared in chat and the existing inbox. The full URL was visible. The provider request count stayed 0. |
| Android opens the inbox | The badge changed from the fixture's 3 questions to 4, not 5. The same held identity and full value appeared. Sending and remembering, cancellation, and Android's actual non-restoring message draft behavior were disclosed before selection. |
| Android selects send and remember | The provider request count became 1. The private list contained exactly the complete URL and recorded the Android client. The terminal inbox card showed delivery and remembering separately, without approve/cancel controls. |
| Android opens connection management | The allowed-values button was beside the existing Manual button, not in work status. |
| Android opens allowed values | The complete URL, readable kind, Korean local approval time and approving client appeared without clipping. |
| Web opens settings | It showed the same complete value and Android approval metadata. |
| Web selects individual removal, then keeps the value | The consequence and explicit confirmation appeared only after selection following the CSS repair. Keeping it hid the confirmation and preserved the value. |
| Android removes the value after confirmation | Android and web both became empty through the actual update event. No extra provider request occurred. |
| Web sends the removed value again | A new security hold appeared. Removal did not silently permit the next transmission. |
| Web starts a newer draft; Android cancels the held transmission | Web displayed cancelled/not remembered and preserved the newer draft exactly. The provider count remained 1; the allowed list remained empty. |
| Web submits two detected values and opens the existing inbox | One security inbox row contained both complete values. Chat and inbox shared the identity. |
| Web approves from the inbox | A real click observer saw all four chat/inbox approve/cancel buttons disabled synchronously. The provider count became 2, not 3. Both exact values were stored with web approval metadata. |
| Android clears both values after confirmation | The list became empty. Already-completed transmissions were not changed. |
| A fresh owned browser encounters one deliberately aborted approval HTTP request | One request was aborted at the network boundary. The real UI showed delivery and remembering as unconfirmed, disabled both choices, offered a status check and applied no success styling. |
| Explicit status check, then approval retry | The gateway's pending snapshot re-enabled the choice. Approval sent exactly once; the provider count became 3 and one complete value was stored. |
| Web clears the list after confirmation | The actual list became empty. The confirmation hid again and the empty-list status was visible. Mobile buttons measured 44 CSS pixels high. |
| A held confirmation answer is created through the real answer API | HTTP 422 returned an answer-source hold linked to the original fixture question. Android displayed the separate answer-cancellation explanation. |
| Android cancels that held answer | The original question's revision and answer remained identical. The provider count stayed 3 and no value was registered. This case seeded the answer through HTTP; it does not claim that the original answer was typed through the app UI. |
| The isolated gateway restarts with an unapproved message | The pending original was lost by design. Web and Android recovered `failed/payload_lost`, displayed a human-readable failure and removed approval controls. Neither claimed delivery or remembering. Web restored the original to an empty composer. The provider count remained 3. |

The restarted failed hold's generic decision was `needs_review` and
`required: false`; it did not become an engine-blocking required question.
The terminal display is a local view, not a native answer or work cancellation.

Artifact mapping follows the action rows above. All rows passed after the two
CSS findings were repaired; pre-repair captures remain as historical evidence.

| Row | Artifact |
| --- | --- |
| 1 | `android-security-pending.xml`; `manual-qa-results.json` provider observations |
| 2 | `android-inbox-pending.png` |
| 3 | `android-inbox-sent.xml`; `manual-qa-results.json` androidApproval |
| 4 | `android-manual-settings-bottom.xml` |
| 5 | `android-allowed-values.png` |
| 6 | `web-desktop-settings.png` proves value/metadata, not the later CSS repair |
| 7 | `manual-qa-results.json` settingsConfirmation |
| 8 | `android-allowed-empty.xml`; `manual-qa-results.json` listOperations |
| 9 | `web-desktop-pending.png` |
| 10 | `manual-qa-results.json` crossClientCancel and provider observations |
| 11 | `web-mobile-inbox.png` |
| 12 | `manual-qa-results.json` webApproval |
| 13 | `android-clear-empty.xml`; `manual-qa-results.json` listOperations |
| 14 | `web-unconfirmed-final.png`; `manual-qa-results.json` requestFailure |
| 15 | `manual-qa-results.json` requestFailure and provider observations |
| 16 | `web-mobile-settings-final.png`; `manual-qa-results.json` listOperations |
| 17 | `android-answer-pending-final.png`; `manual-qa-results.json` answerCancel |
| 18 | `manual-qa-results.json` answerCancel and provider observations |
| 19 | `android-reconnect-failed-final.png`; `web-reconnect-failed-visible-final.png`; `manual-qa-results.json` restart |

## Visual matrix

The existing product uses a fixed dark palette. Both system color
preferences were exercised without adding a light theme.

| Capture | CSS viewport | Dark media query | Horizontal overflow | New security action height |
| --- | --- | --- | --- | --- |
| `web-desktop-light-final.png` | 1360 x 900 | false | none | 25 px, desktop pointer layout |
| `web-desktop-dark-final.png` | 1360 x 900 | true | none | 25 px, desktop pointer layout |
| `web-mobile-light-final.png` | 390 x 844, mobile/touch | false | none | 44 px |
| `web-mobile-dark-final.png` | 390 x 844, mobile/touch | true | none | 44 px |

The parent inspected each rendered image. Full values wrapped rather than
truncating. The inbox and settings remained scrollable. Labels, state text and
controls did not overlap. Additional local captures:

- `android-inbox-pending.png`
- `android-allowed-values.png`
- `android-answer-pending-final.png`
- `android-reconnect-failed-final.png`
- `web-unconfirmed-final.png`
- `web-mobile-settings-final.png`
- `web-reconnect-failed-visible-final.png`

Images and raw accessibility XML remain local QA artifacts. They contain
synthetic runtime values and are not staged for Git.

## Findings repaired before final verification

The web settings confirmation used `hidden`, but the inherited
`.inbox-dismiss` flex rule overrode the browser's hidden-element display rule.
The real page initially showed confirmation controls before a removal choice.
`#security-allowed-confirm[hidden] { display: none; }` fixes that specific
element. Actual computed style and the accessibility tree now hide it before
selection and after keeping or completing removal.

The mobile capture showed new security buttons at desktop height. A scoped
640-pixel media rule gives the new security and allowed-value controls a
44-pixel minimum height. The final phone captures measured 44 pixels with no
horizontal overflow.

## Cleanup

The QA fixture printed `SECURITY_QA_CLEANED` and exited 0. Its gateway, bridge,
native host, fake provider, emulator and dedicated ADB server stopped. The
owned Chrome wrapper also exited 0. A process scan found no remaining command
using the QA home, owned SDK/AVD or temporary Chrome profile.

After QA, free disk was 41 GiB, system-wide free memory was 56%, and fseventsd
RSS was 10,384 KiB. No production process was restarted or replaced.
