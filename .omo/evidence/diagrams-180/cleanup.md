# Owned runtime cleanup

- Aside owned tab closed and REPL exited 0.
- BrowserSkill owned agent session stopped. Its failed target prevented clearing
  emulation first; stopping the session closed that target and discarded its
  per-tab settings. User tabs were never borrowed.
- Owned headless Chrome was explicitly tree-terminated after closing its page and
  CDP connection. Port 5587 had no listener before the later emulator used it.
- Both successful isolated QA gateways printed `DIAGRAM_QA_CLEANED` and exited 0.
  The final `/shutdown` request lost its HTTP connection during control-server
  shutdown; the process cleanup/exit evidence, not an HTTP 200 claim, proves exit.
- Both failed early fixture starts also cleaned their temporary resources.
- Each owned emulator run ended through its own console and exited 0.
  ADB server 15084 was stopped. No command targeted a physical phone.
- Final UI runtime probe found no listeners at 15084, 5586, 5587, 54735, 54736
  or 54750. The command completed before final review.
- Removed only `.omo/tmp/diagrams-180`: owned AVD/home, consumed test enrollment
  data, ADB keys, UI dumps and the owned Chrome profile.
- Kept source, APK/build outputs, screenshots, prior failures, mutation receipts
  and the new actual-origin Git verification mirror.
- All implementation and review children completed. The final reviewer stall
  watch was explicitly stopped after its APPROVE result; its killed status is
  expected cleanup, not a review failure. UI processes and file watches ended.
- Last measured fseventsd RSS was 11,264 KiB at 1.5% CPU; disk free was 45 GiB.
  No resource exhaustion was observed. Existing SDK, production home/DB/engine,
  original preparation records, user tabs and other tasks' processes were not changed.
