# Excursion log
| id | parent | ENTER trigger | depth | workers | EXIT rule | changed top-level answer | ledger id |
|---|---|---|---|---|---|---|---|
| X1 | A4 voice / TTS choice | ENTER trigger 4 (user steering: "로컬 mlx-serve로 tts 켜둔거 있는데 그거 쓸수 있나") | 1 | lead only, <=6 probes | | | |
| X1 | A4 voice / TTS choice | EXIT: ENTER trigger resolved (usable, measured) | 1 | lead, 4 probes | trigger resolved | TTS primary switched to user's mlx-serve Qwen3-TTS; Supertonic becomes fallback; cloud reduced to references | steer annotate_ledger |
| X2 | A4 voice | ENTER trigger 4 (user: "로컬에 셋팅되어있는 hermes agent 에서 사용하는 방식을 참고") | 1 | lead, <=6 probes | | | |
| X2 | A4 voice | EXIT: trigger resolved (Hermes pattern read + mlx-serve compatibility probed) | 1 | lead, 4 probes | trigger resolved | adds provider-registry/lease/transcode pattern (C40) and flags Hermes config gaps (C41); recommendation unchanged (local mlx-serve TTS + MLX whisper) | steer annotate_ledger |
| X3 | C10 gateway shape | ENTER trigger 2 (skeptic: if OpenClaw can drive omo, 'build gateway' reason disappears -> would change recommendation) | 1 | lead, <=4 probes | | | |
| X3 | C10 gateway shape | EXIT: trigger resolved (OpenClaw reaches coding agents via ACP/A2A; omo has no ACP server -> bridge required) | 1 | lead, 2 probes | trigger resolved | reuse option stays open but costs an ACP<->app-server bridge; recommendation: contract-first gateway now, OpenClaw bake as settle test | steer annotate_ledger |
