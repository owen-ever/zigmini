# Improvement 71 mutation run (local, before dev merge)

Command: `bun run test:mutation` on the merged tree (af645bb + docs), fresh random seeds; log: test-mutation.log.
New improvement 71 suites (0 survivors each):
- host/voice/lib.sh: seed 1724882147, killed 12/12, excluded 5 equivalents (reasons in test/mutation/voice-host.test.ts)
- web/voice.js: seed 571064587, killed 16/16, excluded 0
- src/voice-setting.ts + src/voice-api.ts: seed 986990429, killed 16/16, excluded 0
- Android VoiceAvailability (./android/build.sh mutation, lane run): seed 1542120524149697, 0 survivors (evidence/mutation/android-voice-availability-*.txt)
Other suites in the same run: all passed except bug 32/69 required-question-resume, which mutates the patched OMO and needs ZGW_OMO_BIN (production OMO is not patched yet: "mutation_region_missing"). Rerun with the bug 32/69 candidate: seed 1357680876, killed 15/15 (test-mutation-bug32-candidate.log). Not caused by this change.
Replay: ZGW_MUTATION_SEED=<seed> bun test test/mutation/<file>.
