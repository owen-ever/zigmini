# T8 independent source review before producer freeze

This is not an acceptance receipt. Findings must be checked against the completed
producer receipt and its final source hashes.

## Confirmed observations

- The ten client contract files match every SHA-256 value in command12's
  `expectedSourceHashes`. Historical Wave0 status schemas were not restored.
- `android/core/src/main/kotlin/dev/zigmini/core/HostDocuments.kt:38-46` permits
  null initial digest/read mode but requires positive preparation revision,
  digest, supported read mode and ready state before client send admission.
- `HostDocuments.kt:12-16` checks exact numeric capability 1 and rejects a
  notify-only consumer. `Gateway.kt:475` passes the socket's notify-only flag
  into hello. `AppModel.kt:716-724,773-780` disables support on disconnect or a
  snapshot without capability.
- `Chat.kt:144-149` hides a fallback only when the server marker is the boolean
  true and validated document chips exist. `HostDocumentContractTest.kt:65-75`
  checks owner text without that marker and invalid-chip behavior.
- `Gateway.kt:208-256` uses existing authenticated requests for picker, status,
  preparation, discard and download. The local HTTP tests demonstrate client
  headers and payload formation only; they do not prove real server enrollment
  checks, host file I/O or document preparation.
- Six new guard test methods exercise actual bytecode mutation targets
  `hostDocumentsSupported` and `hostUpdateMatches`.
  `HostDocumentGuardTest.kt:66-82` uses the existing ASM `CodeMutator`, not an
  input-only fuzz test. The initial six files contain 27 test methods including
  the mutation driver, or 26 behavioral methods. Six guard methods are 22.22
  percent of 27 and 23.08 percent of 26. This is static inventory only:
  compilation, a fresh seed, killed mutants and zero survivors remain unproved
  until execution evidence is available.
- `HostDocumentScreenTest.kt:40-44` explicitly uses Robolectric. Its four test
  methods do not constitute an installed-emulator run.

## Reproduction candidate, not yet dynamically confirmed

`AppModel.kt:1396-1398,1440-1472`:
Start a file selection whose reply is paused, close the picker, explicitly
reopen it, then release the first selection reply. Closing increments
`HostDraft.request`, but the discard condition also requires `!current.open`.
Reopening can therefore bypass that condition and append the cancelled
selection to the current draft. The existing model tests do not run this
ordering. A decisive independent test must use the real AppModel, a deferred
response barrier and a discard/empty-draft observable; no sleeps or copied
implementation oracle. This remains a source-derived concern until reproduced.

## Unmet evidence at this checkpoint

- Producer `task-8/done-claim.json` and its complete source-hash ledger.
- Final targeted Gradle exits and matching full Android integration build.
- Fresh real-code mutation seed, selected candidates and survivor results.
- Actual isolated emulator, Korean IME, malicious-name, accessibility,
  cancellation/reopen, cross-draft, retry, old-server and regression UI flows.
- Real enrolled-device host selection/authentication, native parser, exact
  original download, accepted-message/grant flow and engine/provider channels.

No producer files were edited and no active producer command was duplicated.
