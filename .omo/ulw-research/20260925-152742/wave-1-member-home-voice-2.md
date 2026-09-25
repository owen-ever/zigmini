# home-voice batch 2 (Fable) - Korean STT
- HiKE arXiv 2509.24613 Table 2 (FLEURS Korean CER | code-switch MER): GPT-4o-transcribe 2.5|21.8; Whisper-Large 3.2|26.1; Whisper-Medium 3.4|31.3; Whisper-Small 4.5|43.5; SenseVoice-Small 6.4|32.5; Seamless-M4T-v2 6.4; Whisper-Base 7.8; Gemma-3n 10.7; Tiny 11.9. MER 3-13x worse on Korean/English mixing for every model. Accept Hangul+Latin loanwords.
- Qwen3-ASR 1.7B/0.6B Apache-2.0, 30 langs incl ko, streaming; vendor multi-lang avg only.
- SenseVoice-Small: 70ms/10s on A800 (vendor).
- whisper.cpp Metal/CoreML; WhisperKit large-v3 turbo compressed 626MB; Korean fine-tunes unverified.
- Apple SpeechAnalyzer macOS 26: on-device, Korean supported via Live Captions stack; numeral orthography issue.
- ElevenLabs Scribe v2: Korean in 'Good (>10-20% WER)' tier; realtime ~150ms (vendor).
- Deepgram Nova-3 ko yes; 'multi' code-switch excludes Korean; Flux turn-taking no Korean.
- RTZR self-reported 4.66% on conversational Korean (vendor, dataset unpublished).
