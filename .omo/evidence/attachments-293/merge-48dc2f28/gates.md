# 293 merge gates (work 48dc2f28, 2026-11-11 KST)

Branch: feat/attachments293-wave1-441e6fd3. origin/dev had no commits missing from the branch.
Provider of this session and its reviewer: anthropic-subscription / claude-opus-5-5.

## Duplicate table (98016156 = A, 4ce1922f = B)

| Item | Result |
|---|---|
| T1-T12, F2 | A kept |
| F4 | A verdict kept (79e8e7ad); B showed the plan delta is two checkbox lines |
| F1 | Re-reviewed on b2429ba7..90e6d71d: confirmed |
| Q17 install check | B evidence reused; only web/style.css changed in shipped files |
| Q03 configured mode | B workspace ported as 90e6d71d; stale test expectations fixed |
| web/style.css | A menu fix and B chip style are separate rules; both kept |

## Q03 live run

- Command: `bun run heavy test -- bun scripts/check-attachments.ts --scenario Q03 --provider configured --transport sdk-isolated`
- Exit 0, `ATTACHMENT_SCENARIO Q03 passed`, 2026-11-11 11:56-11:58 KST.
- Proof: requests 3, reads 3, documents 3, pages 6, provider anthropic-subscription, observed models claude-opus-5-5 x3.
- Relay counts: used 3, budget denials 0. Gateway, corpus and Q03 root moved to the Trash; no Q03 process left.
- Isolation mode chosen by the operator: SDK child sandbox only. Host network sandbox plus SDK broker still fails at SDK control-init (offline test, 0 model requests).

## Gates

- `bun run test:all` with `ZGW_OMO_BIN=<candidate cf4295a0>`: exit 0. unit shared 251, alone 4, failed none; contract shared 66, alone 3, failed none.
- Q03 native tests with `ATTACHMENT_Q03_ENGINE_ROOT=<candidate cf4295a0>`: 14 of 14 pass after rebuilding the stale candidate and fixing the probe temp path.
- `bun run test:mutation`: 191 files, 183 passed, 8 failed.
  - attachment-live-q03-cli: anchor moved by this work; fixed, then seeds 395817427, 1619375874, 1664079814 killed 6 of 6 each.
  - mutation-runner (seed 1767369458) and private-strings (seed 1626150032): pass when rerun alone with the same seed; failed only under the parallel load.
  - security-check (seed 594708529): survivor `src/security-allow.ts:78` `at < 0` -> `at < 1`; file not changed by this branch; bug 303.
  - agent-rules, release-publish, security-web, test-split: failed on 79e8e7ad too (bug 299 or origin/dev).
- New tests in this work: 5 (4 unit, 1 mutation watcher), so 20 percent are mutation watchers. Mutation seed of the new watcher: 1951881135, 2 of 2 killed.
- `zigmini scan . --scope all`: exit 0, 0 findings.
- No new files under ~/.zigmini outside heavy-slots, logs, data, run and sessions during the gate runs.
