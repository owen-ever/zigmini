# Final render inspection

Source inputs are bound by `final-validation.json`. The final `./android/build.sh screens` run regenerated 51 PNGs under `android/app/build/screenshots/`; every generated PNG was opened after the final run.

## Decisive affected configurations

| Configuration | Artifact | SHA-256 | Verdict |
| --- | --- | --- | --- |
| 390x844 canonical card | `android/app/build/screenshots/terminal.png` | `503d1f9d207ef3d4c1c209f21f3f62ae36c36439c86542d3b2f4d8484ba2dadb` | PASS: `바꿀까요?` stays intact; no orphan ending, clipping, hidden character, copy change, or font/token change. |
| 390x844 failed detail | `android/app/build/screenshots/card-detail-failed.png` | `5924ceb92aa40147367ba82f7a6c0f7b238b35047cdfbeda6c016cee425805ef` | PASS: `주세요.` stays intact and the complete question remains readable. |
| Real MainActivity failed detail | `android/app/build/screenshots/main-activity-detail-retry.png` | `e9cd6e15c559af1776dbf0d596ea561f090244a29537e4610d0ca8c04d7066ff` | PASS: production entry state independently shows natural question/error wrapping and the retry control. |
| 720x900 unfolded | `android/app/build/screenshots/card-720x900.png` | `fd088733b9b71512cb8dc6a815fe9226f495b0a886c83aaf7d3186997d72019a` | PASS: question, status, answer controls, and descriptions remain readable. |
| 390x460 reduced height | `android/app/build/screenshots/card-keyboard.png` | `2bdeba67ed47d596e825a543f9b5c3a84a752ae756e3706ecebf1df6f18bb518` | PASS: affected text and controls remain reachable without new clipping or overlap. |
| Conflict/reference | `android/app/build/screenshots/conflict.png` | `d53aa65b1d8e285ed6185877460b6d353b17be0f291d07f77e99d56ca378d39a` | PASS: the complete reference explanation is balanced and readable. |

## Complete generated set opened

`busy-worker-720x900-checking.png`, `busy-worker-720x900.png`, `busy-worker-keyboard-checking.png`, `busy-worker-keyboard.png`, `busy-worker.png`, `card-720x900.png`, `card-detail-failed.png`, `card-keyboard.png`, `card-loading.png`, `card.png`, `chat-answer.png`, `chat-header-activity-unknown.png`, `chat-header-inbox.png`, `chat-image.png`, `chat-inbox-badge.png`, `chat-user-image.png`, `chat.png`, `composer-attachments.png`, `conflict.png`, `delivered.png`, `idle.png`, `inbox-720x900.png`, `inbox-conflict.png`, `inbox-error.png`, `inbox-expired.png`, `inbox-keyboard.png`, `inbox-live-descriptions.png`, `inbox-long-scrolled.png`, `inbox-long.png`, `inbox-offline.png`, `inbox-pending.png`, `inbox-reconnect.png`, `inbox-replacement.png`, `inbox-stale-choices.png`, `inbox-stale-free-text.png`, `inbox.png`, `main-activity-detail-retry.png`, `memo-photos-full-fold-inner.png`, `memo-photos-full.png`, `memo-photos-uploading-fold-inner.png`, `memo-photos-uploading.png`, `memo.png`, `pairing-locked.png`, `pairing-pending.png`, `permission.png`, `recording.png`, `replacement.png`, `slash-menu-fold-inner.png`, `slash-menu.png`, `submitted.png`, `terminal.png`.

No image was treated as passing merely because it existed. No browser, device, physical IME, or physical timing claim is made.
