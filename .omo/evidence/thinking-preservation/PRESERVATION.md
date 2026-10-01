# Post-HOLD preservation audit

Work `0adaf4d0-08e8-400d-a475-b641d68bfd27`, command sequence 1.
Read-only observation: `2026-10-01T16:42:02.605Z`.

## Verdict

PASS for protected history bytes, saved todo entry, and Goal bytes. The latest
todo is not byte-identical because main normally appended a new phase after
activation. No historical entry was overwritten. This does not complete the
original app/UI/admin goal.

## Sources and method

- Saved snapshot: integration worktree
  `.omo/evidence/orchestration-integration/cutover-run-workrouter-a-20261002/protected-before.json`.
- Also read `MANUAL-COMPLETION.md`, `journal.jsonl`, and `HOLD.json` there.
- Snapshot SHA-256:
  `b17168c8c93c3d27d47093244de5ad80753402592b16c59227c4ce810ca1a4fb`.
- Session file: `/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20261001T023850Z.jsonl`.
- Goal file: `/Users/janos/.zigmini-gateway/omo-agent/sessions/extensions/goal/01a0f554-3f54-7e0d-a5b6-6acbad6ce47d.json`.

The entire 319,963,098-character snapshot was read and JSON-parsed, not the
truncated tool preview. Decode its serialized Buffer arrays, compare the saved
session bytes against exactly that many bytes from the current file, compare all
saved parsed entries in order, and compare the Goal bytes in full. Current reads
are bounded observations of an active append-only file, not live runtime queries.
No SQLite connection, RPC, process signal, goal replay, or state mutation was used.

## Evidence

- Header UUID remains `01a0f554-3f54-7e0d-a5b6-6acbad6ce47d`.
- All 2,571 saved entries equal the first 2,571 current entries.
- All 23,642,915 saved session bytes equal the current byte prefix.
- Saved and current-prefix SHA-256:
  `d081d4635e1eb70db8b229ece35d56aaf1d7d51571a2e981f397422d620fc7f2`.
- All 2,263 Goal bytes equal; both SHA-256:
  `6676fcf4af9220691f46085b07062fc264d6800916891667f1ef43b62c64db7a`.
- Goal ID remains `fc6c3926-7064-4980-8b7e-1da7265928f1`, status `blocked`.
- Saved todo entry `5b53a9e6` and its full data are unchanged.
- Current entry count was 2,668: 97 normal appended entries (39 custom,
  2 thinking changes, 2 configuration updates, 2 model changes,
  12 custom messages, 40 messages).
- Thinking changed to explicit `xhigh` at `2026-10-01T16:28:15.275Z`
  (`a34c5c6a`), then explicit `high` at `2026-10-01T16:29:36.242Z`
  (`c3f14828`), matching the documented manual correction.
- New todo entry `aa6280a9` at `2026-10-01T16:36:45.594Z` follows
  assistant entry `20714135`: tool `todo`, operation `append`, phase
  `운영 인수`, seven tasks. It is normal post-activation work, not lost state.
- All prior phases and the todo ask remain equal in the latest todo; only that
  additional phase is new.

This audit closes the file-preservation evidence gap after HOLD. It does not
claim current in-memory settings, operational rollout, or outstanding UI/admin
work have been verified.
