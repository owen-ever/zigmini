# F1 plan compliance, improvement 514

Reviewer: omo-native-gate-reviewer, Claude Opus 5.5, read only.

- First look, f8d18b2fd: REJECT. Machine paths in two evidence files; no test that the reader of an older gateway reads the new records; half-rule sentences written before the gate.
- Second look, d0631456e: APPROVE WITH OPEN ITEMS. All three solved (0f8f93458, 37aa4f871, mutation-rule-texts). Todos 9 (11 of 11) and 10 (12 of 12) met.
- Open then: live run of todo 18, browser check of the settings switch and the tour, mutation runs, overlap check and the texts that depend on it, test:all, merge of origin/dev, todos 19 and 21, F3.
- Last look, 5d7f52b98: APPROVE WITH OPEN ITEMS (2026-12-23, Claude Opus 5.5, read only). Every item that was open is closed with evidence. Left were records only: the index rows of 514, 446 and 571 in the patch notes (fixed), and the scan, the guard share, the merge check and the merge turn, which no evidence file named (now in candidate-checks.txt).
