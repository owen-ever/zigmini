# check-omo 5.1.51 (work 3ca0f87f)

- Command: `bun run heavy omo-check -- env ZIGMINI_HOME=<lab> ZGW_HOME=<lab> ./check-omo.sh 5.1.51` (no --accept, --nightly or
  --install-nightly). Lab home `~/Developer/zigmini-omo-check-3ca0f87f`. Production `omo/current` was not read or changed.
- Run 1 (13:57 KST, inherited work-session environment): FAIL. Contract 0/7: the harness found no
  `gateway/secrets/omo-ws-token` in its temp home, because inherited gateway variables redirect the bridge (same cause as
  bug 97). Unit 3003/1: "bridge without a pinned omo stops with the cause and never runs the omo on PATH" (inherited
  engine variables). Not a candidate defect; the log is kept in the lab as `check-omo-5.1.51.run1-inherited-env.log`.
- Run 2 (14:12 KST, clean environment `env -i` with HOME, USER, LOGNAME, TMPDIR, PATH): PASS. Contract 29 pass 0 fail,
  unit 3004 pass 0 fail, host store compatibility "compatible" (store schema 10, candidate supports 10). Exit 0.
- Result JSON: `check-omo-5.1.51-zgw.json` (copied from the lab `omo/checks/`).
- Run 3 (14:38 KST, clean environment, seven-patch candidate after bug 237): PASS. Contract 29 pass 0 fail, unit 3010 pass
  0 fail, host store compatibility "compatible". Result JSON: `check-omo-5.1.51-zgw-final.json`.
