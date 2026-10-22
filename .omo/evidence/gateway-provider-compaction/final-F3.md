# F3 - Actual manual QA and provenance

Verdict: **PASS for reviewed revision 6**, source `99223953a7ff45f715957b6aebe82225cebdb2a9`. This is not approval of a future candidate or of the whole feature.

The parent and independent reviewer checked `final-qa-matrix.md` rows 9-13 and 17. Final app-mode Claude and GPT receipts both pass the original strict whole-first-answer question, actual next payload, original-prefix and persisted-record checks. Claude preserves 18 records; GPT preserves 15 and forwards the native envelope with same-account provenance. Both confirm observer/native disposal, process reaping and temporary-root removal.

Both receipts bind manifest `0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949`, prepared candidate tree `4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792`, launcher graph `5f968bc0cae2824f4fcdbbfb0bcb43c9d6f403ff6b25122dcd6920d380c432eb` and 61 manifest files. `attempt-07-preparation/proof.json` explains the first-launch transformation.

All 80 retained PNGs remain available: 68 actual web captures and 12 Compose captures. The parent previously inspected every image; the reviewer inspected representative originals and their observations. Android HTTP/WS live verification covers all eight existing scenarios with no skipped scenario (`attempt-09-bug182/verification.json`). No phone installation is claimed.

Limits remain explicit: manual semantic/provenance proof is not automatic/large semantic proof or a compression-ratio claim; raw active estimates increased. Synthetic production-window RPC evidence is separate. Existing bug185 mobile overlap remains the approved record-only exception. B1 is an event-production gap, not a reason to erase the completed rendering observations.

No provider call, browser capture or Android build was repeated for this audit.
