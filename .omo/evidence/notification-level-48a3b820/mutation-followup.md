# Server mutation follow-up

Initial run: seed `2074835843`, 16 sampled code mutants, 15 killed and 1 survived.
Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation notification-server`.
Exit code: 1.

Survivor: the `mode === "inbox-only"` condition in `Store.setNotificationMode`
was changed to `mode !== "inbox-only"`. The guard checked delivery only after
re-enabling. Cancellation at re-enable therefore hid the wrong cancellation timing.
This was missing coverage in the newly written guard, not an equivalent mutant.

Correction: the existing cancellation guard now checks persisted pending
notifications immediately after disabling, before re-enabling.
No production code, expected behavior, test exclusions or mutation candidates changed.

Same-seed reproduction and a fresh bounded sample are required after this edit.
Final outcomes will be recorded in the verification ledger.

## Web selector guard

Initial web run: seed `2122835142`, 24 code mutants, 23 killed and 1 survived.
The surviving mutant changed the selector's offline-or-unconfirmed condition
from OR to AND. The existing rendered-control guard checked initial offline
and fully loaded states, but not online-yet-unconfirmed state.
The guard now checks that the selector stays disabled immediately after
connecting, before the GET response. Production code and candidates are unchanged.
The initial failed run exited 1; same-seed and fresh-seed outcomes belong in the ledger.
