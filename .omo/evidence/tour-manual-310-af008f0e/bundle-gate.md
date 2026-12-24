# Bundle gate, 2026-12-24 (KST)

Branch `feat/bundle-tour-qr-links-af008f0e`, tested commit `63bf50431` = dev `22e6999f7` + `bfd2844fa` (work af008f0e: tour, manual, bug 764)
+ `55194830f` (work 3d3513c2: phone QR codes, setup help) + `494d6f15c` (work bdff6bd7: web addresses in the app).

| Check | Result |
| --- | --- |
| `bun run test:all`, 13:08 to 14:23 | 8,988 passed, 0 failed, 2 skipped (the packaged beta7 update, as before); tree check clean |
| `./android/build.sh test`, same commit in a worktree of its own | core 248 passed and 1 skipped, app 900 passed and 10 skipped, no failure; debug APK built |
| Mutation anchors on the bundle | 3,888 checked, none missing |
| Changed-line mutation | 20 files selected. The works had passed all of them; the three that watch whole files which differ after the merge (`agent-collaboration-f3`, `agent-collaboration-notice`, `chat-overflow-web`) ran again: 40 mutants, none left |
| Screens on the bundle | `tour/tour-qa.txt`, `setup-qr/qa.json`, `manual-walk.txt` |
