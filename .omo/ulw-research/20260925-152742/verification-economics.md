# Verification economics
| claim | risk | error cost | verify cost | path | decision | outcome | residual risk |
|---|---|---|---|---|---|---|---|
| omo app-server drivable + posture | high (actor safety) | wrong actor contract = rewrite | 1 min | live stdio probe | verify | CONFIRMED + posture never/full-access | session-dir override unverified |
| omo session dir relocatable | normal | portability design | 1 min | 3-way probe | verify | OMO_CODING_AGENT_SESSION_DIR honored; flag/SENPI env ignored | version drift |
| C13/C14 approvals + plugin loading | high | wrong = Discord approvals never fire | 2 min source read | lead verbatim read of cited lines | verify (live turn deferred: model quota) | CONFIRMED | live E2E approval turn not executed |
| C19 Korean on-device TTS speed | normal | wrong = voice UX laggy | 3 min + 300MB download | ran archive ONNX example on M4 Pro | verify | 6.1x RT warm; ~1.3s per 8s utterance | quality not judged by ear |
| C11 CVE facts | high | public claim in report | 10 s | NVD API | verify | 25253 + 35634 confirmed; 24763/25157 empty | secondary-only CVEs omitted |
| C20 live sqlite export | normal | wrong = corrupt backups | 1 min | python writer+VACUUM INTO x3 + integrity_check | verify | CONFIRMED | not tested under crash mid-vacuum |
| C26 omo session import | normal | wrong = history lost on new Mac | 1 min | copy real jsonl to fresh dir + list/resume | verify | CONFIRMED | cross-version schema drift untested |
| C28 local Korean STT speed/accuracy | normal | wrong = voice UX laggy | 2 min + model download | mlx-whisper on TTS wav x3 | verify | 0.53 s warm, numerals only diff | real mic/noise/code-switch untested |
| C31 user's mlx-serve TTS | normal | user asked directly | 2 min | /v1/models + 3x /v1/audio/speech + STT round-trip | verify | CONFIRMED 2.4x RT | voice quality by ear not judged |
| C33 local VLM speed + memory | normal | wrong = camera features unusable | 3 min | mlx-serve gemma-4 + mlx-vlm 3B timing | verify | 3 s/frame; 12B OOM with TTS resident | real camera frames untested |
| C49 omo realtime lane | normal | wrong = design voice through actor | 1 min | app-server probe | verify | -32601 (not implemented) | future omo versions may add it |
