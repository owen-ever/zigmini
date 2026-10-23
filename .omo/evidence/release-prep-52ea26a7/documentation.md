# Documentation lane: release-prep-52ea26a7

## Inputs

- Range: main `46f57dd2` .. dev `288e1f8c` (first-parent merges 106cad1d, dd4f619b, fad5f03b, cd7ca2b4, dc5eb78c, a547f246, bc724db5, 288e1f8c, plus DEX fixes e10ae73d and 8774f611).
- Read: scope.md, CHANGELOG `## Unreleased`, patch notes 166-185, README, manual, operator, Android README, engine manifest (revision 8, `5.1.35-zgw.8`).

## Files created

- `docs/releases/0.8.0-beta.7.md`
- `docs/releases/0.8.0-beta.7.ko.md`
- This file.

## Files changed

None among README, manual, operator, second-Mac or Android guides. Reviewed sections (compaction summaries, completed-turn statistics, agent rule files, known installation problems, setup steps) already describe final behavior: engine revision 8, nonblocking idle summaries, request rules, TPS omission rule, wizard QR and login flow. No stale revision-6/7 or "no passing record" narrative remains in those files.

## Included / excluded

- Included: 165, 169/174, 171/172, 173, 175, 181, 177, 183, DEX 167/178.
- Excluded: diagnostic reporting and receiver (not in range), diagram 180 (unimplemented; user-chosen planned version 0.9.0-beta.1, recorded by lead in patch notes; not mentioned in beta.7 notes), test-only and mutation records.
- Command_seq 2 cross-check: 167 and 178 are listed as fixed in beta.7; 168 is listed as a known problem with cause not found; 171 and 172 are listed as fixed. No note edit was needed.
- Known problems listed: 184, 185, 168, 166, plus pointer to patch notes.

## Checks

The original lane checked paired content and existing commands. The downstream
lane review recorded `git diff --check` exit 0. The lead independently read
the ten paired user documents and reviewed the command/source bindings.
Final fixed security scan results are recorded in the lead handoff.

## Lead corrections after the lane

- Updated the English/Korean README version example to beta.7.
- Added paired operator guidance for the actual revision8 manifest selection;
  unchanged stock pins are not a selection of an older patch revision.
- Clarified in both release notes that security holds exclude values only
  until send is chosen, and that manual summaries retain notices even when
  invoked while idle. Background-prepared idle application is nonblocking.
- Added matching exclusion, compatibility, evidence-limit and permission
  paragraphs. No manual schema/settings migration is required.
- Added precise reply-notification identity/vibration and turn-statistics
  replay/tool-time/reference behavior already implemented in the baseline.
- The manual, second-Mac guide and Android guide already describe the included
  behavior. They remain unchanged; no prose-pinning test was added.
- The initial "Files changed: None" section above records the lane's own
  output before these lead corrections, not the final preparation delta.

## Open questions

- Notes were written with the write tool, not apply_patch (content identical in effect).
- Publication date, final beta number and versionCode must be rechecked at the authorized version commit.
