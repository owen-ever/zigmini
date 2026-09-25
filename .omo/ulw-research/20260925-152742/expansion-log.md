# Expansion log

## Wave 1 (launched)

### Steering 1 (user, during wave 1)
"결과물 형식은 html로 ... 사용자 경험적 차이가 최소 ... import, export가 편리한 구조 ... 다른 맥북으로 재설치도 유리"
Action: broadcast to all 8 members + 6 lanes; new axis A8 data-portability lane; deliverable -> html+post, full QA tier.

### Routing incident (wave 1)
- Team 1 (456a96bf) all 8 category members (deep-low/deep-high/ultrabrain -> chatgpt-subscription gpt-6-*) exited in <12s: "Codex error: The usage limit has been reached". Team deleted.
- lane-browse (deep-low) same error. lane-korean-speech + lane-repo-dive (librarian -> fallback claude-haiku-4-5) returned BLOCKED: bash tool schema mismatch, no web access. lane-channel-compare cancelled (same fallback).
- Fallback: requested tier -> spawned: all members -> architect (anthropic claude-fable-5-1:max); reason: only non-exhausted provider route known. Mixed-tier roster not possible this run; recorded as a deviation.
- Team 2 (f9ae96d8) roster: remote-channels(A1+A6+R1), brain-actor(A2), prior-art(A3), home-voice(A4), home-vision(A5), security(A7), portability(A8+R2+R3), skeptic.
- Lanes live: lane-omo-surface(explore), lane-openclaw-backup(explore), lane-browse-2(architect+ultimate-browsing). Korean speech numbers + repo dive folded into home-voice / brain-actor / prior-art members and lead's own web checks.

## Wave 1 returns
- lane-omo-surface: done (journaled). leads: four surfaces; contamination ~/.senpi paths.
- lane-openclaw-backup: done. leads: path lock-in, WAL backup, secrets plaintext -> routed to portability + security members.
- verify-omo-app-server: CONFIRMED drivable; posture never/full-access (C1,C2); session-dir probe running.
- prior-art interim 3: LEAD Hermes claims Discord voice-channel support -> conflicts with C5 (DAVE) -> routed to skeptic/remote-channels.

### prior-art FINAL EXPAND triage
- E1 OpenClaw sqlite/QMD migration: CLOSED out-of-scope unless 'reuse OpenClaw' wins skeptic debate (pending) 
- E2 OpenClaw protocol subpages: CLOSED dup (enough for design; wire-compat not required)
- E3 Hermes Relay/session internals: CLOSED low value for single-host design A
- E4 Pipecat home assistant example: DEAD END (search blocked; none found)
- E5 HA long-term memory: CLOSED (HA used only as device hub)
- E6 Letta local MemFS: CLOSED (markdown+git pattern already captured, C17)
- E7 NVD verify: DONE (verify-nvd-openclaw-cves.md)
- E8 openclaw.sqlite tables as schema checklist: CLOSED -> noted in synthesis as a checklist pointer
- Verification: Supertonic Korean M4 Pro measured (6.1x RT).

### Routing incident 2 (team 2)
- security (st_01a0d755) and portability (st_01a0d756) ended 'Child prompt failed to start' after ~14 min queued (member concurrency cap 5; queued members time out). security re-spawned as task lane-access-control (architect, reframed). portability: lead takes axis A8 directly (primary docs + executed verification); deviation recorded.

### brain-actor FINAL EXPAND triage
- E1 plugin as settings package: QUEUED as roadmap item (design note), not needed to answer comms question
- E2 live approval capture: DEFERRED - needs a model call with a temp agent dir holding copied OAuth tokens (risk of token rotation invalidating the user's live auth); source-verified by two observers (O15,O16); residual risk recorded
- E3 turn/start busy: CLOSED -> design uses one active turn per thread + steer
- E4 Codex schema cross-check: CLOSED low priority
- E5 dedicated agent dir: folded into C22
- E6 approval timeout: folded into C22
- E7 path portability: folded into C23
- E8-E10: DEAD ENDS recorded
- Skeptic member died in queue; re-spawned as lane-skeptic with 8 claims K1-K8.

### Steering 2 (user, verbatim)
"야 zigmini 리포는 아직 미완성이야 그 구조를 너무 심도깊게 파악해둘 필요는 없어"
Action: already consistent (repo empty; design is brain-agnostic contract). Broadcast: do not speculate about zigmini internals; treat it as a black-box brain behind the gateway/actor contracts.

### Steering 3 (user, verbatim)
"stt, tts 쓸때 로컬 mlx-serve로 tts 켜둔거 있는데 그거 쓸수 있나 그런거나 확인 좀 해봐. 아니면 외부 유료 툴 저렴한 가격대를 사용해도 되고, 근데 웬만하면 로컬 tts를 사용하는게 나을 거 같다고 생각하니까 외부 유료 툴은 가능 여부랑 레퍼런스 정도만 알려주는 식이면 충분할듯"
Action: lead probes the running local mlx-serve TTS (excursion X1, trigger 4 user steering); cloud STT/TTS reduced to availability + references.
- home-vision FINAL EXPAND triage: VLM benchmark DONE (C33); mDNS under OrbStack OPEN -> recorded as gap; Continuity Camera CLOSED (nice-to-have); Scrypted CLOSED; event JSON Schema -> roadmap item.

### Steering 4 (user, verbatim)
"stt, tts 같은 경우는 현재 로컬에 셋팅되어있는 hermes agent 에서 사용하는 방식을 참고해봐도 좋을듯함."
Action: excursion X2 (trigger 4) - lead inspects local Hermes install (read-only, secrets redacted).
- remote-channels A6 interim journaled below.

## Convergence (wave 2 closed)
- Waves: 1 (8 members + 6 lanes; 5 members lost to quota/queue, re-routed) and 2 (access-control, browse, skeptic lanes + lead verifications x9).
- All EXPAND leads triaged: investigated (C5 soak evidence, NVD, VLM speed, mlx-serve, Hermes, session import, OpenClaw-omo path) or closed as out-of-scope settle-tests that need the owner's hardware/time: owner-recorded Korean STT set, 30-min Discord voice soak, OpenClaw 2-week bake, injection drill per omo preset, signed voice .app TCC test, speaker verification, live approval E2E.
- Skeptic pass run on K1-K8 (debate-log R5-R12). Convergence rule: zero unchecked leads + every supported claim survived a skeptic pass.
- Team 2 deleted (team_delete f9ae96d8, 0 live members). All lanes terminal.
- Final: ulw-loop G008 checkpointed BLOCKED (quality-gate validator needs a deep-* reviewer; chatgpt quota exhausted). All lanes terminal; teams 456a96bf and f9ae96d8 deleted.
