# Attempt 2 render inspection

The final correction-42 build regenerated 51 PNGs. Required correction-41 surfaces were opened from this immutable `attempt-2/screenshots/` archive, not from volatile `android/app/build`.

| Configuration/state | Artifact | SHA-256 | Verdict |
| --- | --- | --- | --- |
| 390x844 canonical card | `terminal.png` | `503d1f9d207ef3d4c1c209f21f3f62ae36c36439c86542d3b2f4d8484ba2dadb` | PASS: complete Korean question, no orphan ending or clipping. |
| 390x844 failed detail | `card-detail-failed.png` | `5924ceb92aa40147367ba82f7a6c0f7b238b35047cdfbeda6c016cee425805ef` | PASS: complete failure/status/question text and retry control. |
| Production MainActivity failure | `main-activity-detail-retry.png` | `e9cd6e15c559af1776dbf0d596ea561f090244a29537e4610d0ca8c04d7066ff` | PASS: real-entry retry state remains readable. |
| 720x900 unfolded | `card-720x900.png` | `fd088733b9b71512cb8dc6a815fe9226f495b0a886c83aaf7d3186997d72019a` | PASS: full question/status/form remains readable. |
| 390x460 reduced height | `card-keyboard.png` | `2bdeba67ed47d596e825a543f9b5c3a84a752ae756e3706ecebf1df6f18bb518` | PASS: affected controls remain reachable with no new overlap. |
| Conflict/reference | `conflict.png` | `d53aa65b1d8e285ed6185877460b6d353b17be0f291d07f77e99d56ca378d39a` | PASS: reference explanation remains balanced and complete. |
| Expired permission | `permission.png` | `8b49ad9a1d678805a2226c8f7bc76ac54c5166269401788b2a278b8f445c0f42` | PASS: state, read-only choices, request/recheck controls remain visible. |
| Replacement | `replacement.png` | `c2992624daeb83b8dadef0361737aa7c7744c3caf51796617d383682f7f99df4` | PASS: old decision is read-only and points to the fresh replacement. |

Every attempt-2 PNG hash equals its attempt-1 counterpart. Therefore the four assertion-only changes did not alter correction-41 pixels, fonts, tokens, layout, controls, or motion.

No physical device, physical IME, APK install, or physical timing claim is made.
