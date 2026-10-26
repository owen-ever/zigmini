# Command 2: distinguish the Android observations

- Main directly inspected `web-185/before-390.png`, `notice-390-dark.png` and both reproduction notes.
- The web notice/navigation overlap improvement was confirmed.
- The original Android regression-test failures concern model-picker visibility and selection. They do not establish reproduction of the originally reported voice-button clipping.
- Native original-APK capture was still pending when those tests were reported. The original-voice reproduction todo is reopened.
- The already planned API36 emulator check must report voice clipping and model width starvation separately, and determine whether they share the same layout cause.
- Preserve the original failures and interruption records. Do not add a new test category or unrelated UI work. Do not repeat successful checks after completion.
- Latest gateway command sequence: 2.
