# F4 ideal-state fidelity, improvement 514

Reviewer: omo-native-gate-reviewer, Claude Opus 5.5, read only.

- First look, f8d18b2fd: REJECT with three shortfalls: a default time limit with the switch off, bare cancel past the own session, "used" counted commands (f4-review.md).
- Second look, d0631456e: APPROVE WITH OPEN ITEMS. All three solved; two sentences and "2/1" at a total of 1 were still inexact and are fixed in the commit of this file.
- Open then: the live checks, the overlap check, the merge of origin/dev.
- Last look, 5d7f52b98: APPROVE WITH OPEN ITEMS (2026-12-23, Claude Opus 5.5, read only). Every IS row is met; the later source changes cost none its support; the reason for exit 1 of the gate script holds. Two sentences in the operator guide and the manual were not exact and are fixed in the commit of this line. The slot folder was looked at every 5 s, so an overlap shorter than that is excluded by the recount and the race guards, not by the live look.
