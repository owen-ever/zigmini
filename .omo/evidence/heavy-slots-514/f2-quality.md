# F2 code quality, improvement 514

Reviewers: two sessions of omo-native-gate-reviewer, Claude Opus 5.5, read only.

- Engine, f8d18b2fd: REJECT with 1 blocker, 3 major and 5 minor findings (f2-engine-review.md). d0631456e: APPROVE, all solved, two new minor ones: "2/1" at a total of 1 and a comment on the git limit; both fixed in the commit of this file.
- Gateway, web, Android and mutation runner, f8d18b2fd: APPROVE with 6 minor findings (f2-gateway-review.md); four fixed, two kept with a reason (f2-gateway-fixes.txt).
- Suspected and kept: a git that leaves a child with its output open could hold the input check after the kill.

The last fix, red then green: (fail) heavy slots: 514 F4: slots in use count every total slot: an exclusive run of four is 4, an older one 2, a holder between its claims 1 [3.77ms] | 16 pass | 1 fail | SHORT_TEST exit=1 left=0 / 133 pass | 0 fail | SHORT_TEST exit=0 left=0 / 306 pass | 0 fail | SHORT_TEST exit=0 left=0
