# T7 client-only implementation brief

Provider observed: chatgpt-subscription / gpt-6.1-sol.
Baseline: command12 copied ten files, every SHA256 matches the preparation receipt.
Shared contracts are immutable. Historical Wave0 is not the current baseline.

Primary action: Send the exact current composition once all selected files are ready.
Priorities: selected files and their state; current-directory results; navigation and recovery.
Required content: Home, Computer, parent, current query, next page, explicit hidden toggle,
disabled reasons, filename, format, bytes, preparation/error/read mode, remove, retry,
encoding choice, unsupported/offline state, existing images and references.
Left out on purpose: path entry, recursive search, inline HTML preview, decorative motion.

Layout: host picker - bounded current-directory results above the composer ->
scroll-body-shell (https://github.com/changeroa/StyleGallery/blob/main/patterns/viewport-shell/scroll-body-shell.md);
scroll owner: #host-file-list; anti-patterns: scrolling the entire composer or trapping the transcript.
Chips use the existing wrapping reference-tray pattern and project tokens.
The composer remains a native multiline textarea. A visibly labelled search
input inside the picker owns the combobox role; both editable query paths use
the real result list's active descendant. The main textarea never gets an
unsupported combobox role. Popup query editing filters only the current folder;
it does not turn text or pasted paths into authority.
Local light-surface aliases are restricted to the new picker and document chips:
card #fff, input #e7e9ef, hover #f0f1f5, text #202124, muted #555b66.
The pre-existing application palette is not redesigned.
The transcript remains #messages; the picker list and textarea own only their bounded content.
The inline picker uses the same structure at phone width, without a pointer-only popover.

Verification fixed before product edits: real index.html/boot.js/app.js from this tree,
1440x1000 and 390x844, light/dark, initial and picker states; keyboard/touch,
composition/229, cancel/switch/late callbacks, filename markup, ready/error/encoding,
capability downgrade and uncertain-send retry. Synthetic APIs are client-only fixtures.
No host I/O, authentication, parser or Q01-Q03 semantic success is inferred.
Related Bun unit command: attachment-compose, slash, reference-upload-web.
Separate seeded real-source mutation command: attachment-compose mutation suite.
All heavy work uses clean environment and shared wrapper; collect process pressure before/after.
Independent verification is owned by the parent: this direct executor does not delegate.
