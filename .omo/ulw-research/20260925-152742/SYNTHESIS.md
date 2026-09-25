# ULW-Research Synthesis: 자비스 통신 계층 (zigmini 두뇌 + omo 액터)
Members + lanes: 16 spawned (8 team-1 members lost to quota, 8 team-2 members of which 3 re-routed; 10 task lanes) · Waves: 2 · Excursions: 3 · Sources: 165 (62+ domains) · Verifications: 11 executed · Debate rounds: 13 · Elapsed: see closing briefing

## Executive summary
1. 통신은 상주 게이트웨이 한 개가 모든 채널(Discord, 추후 앱, 집 음성·카메라·HUD)을 받아 한 사람의 기억과 대화 기록으로 모으는 구조가 맞다 [S26][S35][S50][S53]. 권한과 스레드는 채널마다 나눈다 [S150]. 봉투 계약(출처 채널, 신뢰 등급, 스레드 ID, 기능 협상)은 zigmini 구현과 무관하게 먼저 확정한다 (C47).
2. 게이트웨이를 직접 만들지(A), OpenClaw 2026.9를 게이트웨이로 쓰고 zigmini를 그 뒤에 둘지(B)는 2주 시험 운영으로 정한다. B는 omo에 ACP 서버가 없어 브리지가 필요하다 (C10, C48) [S149][S163].
3. 외부는 Discord DM 봇(텍스트, 승인 버튼, 음성 메시지)으로 시작한다. 음성 채널 수신은 JS 0.19.2에서 복구됐지만 비공식이고 키 갱신 때 먹통이 되는 위험이 있어 soak 테스트 후 켠다 (C5) [S6][S147][S148]. 전용 앱은 네이티브 iOS + WebRTC + Tailscale, 잠금화면 Live Activity로 승인을 받는다 (C42).
4. 집에서도 같은 앱을 마이크·스피커로 쓰면 집과 외부의 차이는 네트워크 경로와 호출 방식만 남는다 (C25). 음성은 로컬 우선: MLX Whisper STT 15x RT, 사용자의 mlx-serve Qwen3-TTS 2.4x RT (MEASURED; C28, C31). omo는 실시간 음성 메서드를 구현하지 않으므로 음성은 게이트웨이가 처리한다 (C49).
5. omo는 app-server JSON-RPC로 제어 가능하지만 기본값이 승인 없음·샌드박스 없음이다. 등급 판단은 게이트웨이가 하고, omo는 read-only 프리셋 + 별도 macOS 사용자 + 외부 통신 허용목록으로 격리한다 (C1, C2, C13, C45) [S2][S128][S129].
6. 데이터는 JARVIS_HOME 한 폴더(config/memory는 git, events JSONL, state SQLite, actor 세션, cache 제외)로 둔다. 실행 중 백업(VACUUM INTO)과 omo 세션 이식은 실행으로 확인했다 (C20, C26). 재설치 함정은 macOS TCC 권한과 launchd이므로 음성·카메라 프로세스는 서명된 .app으로 만든다 (C21 revised) [S153][S154].

## Findings by theme
- Remote channels: C5, C27, C36, C37, C42, C43, C44 — verified yes (docs + rendered screenshots + counter-search)
- Brain-actor: C1, C2, C3b, C13, C14, C22, C23, C26, C49 — verified yes (executed probes + source read by two observers + upstream docs)
- Prior art: C4, C7, C10, C12, C16, C17, C48 — verified via primary docs; C10 decision deferred
- Home voice: C9, C15, C18, C19, C24, C28, C31, C32, C38, C39, C40, C41 — speed MEASURED on this Mac; Korean accuracy numbers read-speech/vendor (caveat)
- Home vision: C29 (DERIVED), C30, C33 (MEASURED), C34, C35 (partial)
- Security: C11, C43, C44, C45, C46
- Portability: C8, C20, C21, C23, C26, C46

## Codebase findings
- /Users/janos/.local/lib/node_modules/omo-ai/bin/lib/launcher.js:17,243-253 — app-server/host spawned without omo plugin
- .../senpi/dist/core/extensions/builtin/permission-system/config.js:4-26 — presets (default full-access)
- .../senpi/dist/modes/app-server/server/approval-bridge.js:81-128 — approval request/response
- .../senpi/docs/app-server.md, docs/security.md — posture and approvals
- ~/.hermes/config.yaml — STT en/base, TTS default edge; local-mlx LLM on :23244
- /Users/janos/openclaw-backup-20260728 — prior OpenClaw layout, error counts [S165]

## Verified claims (code)
verify-omo-app-server.md (C1, C2, C3b, C49) · verify-omo-session-import.md (C26) · verify-sqlite-live-backup.md (C20) · verify-supertonic-korean-m4pro.md (C19) · verify-mlx-whisper-korean-m4pro.md (C28) · verify-mlx-serve-tts.md (C31, C39, C41) · verify-local-vlm-m4pro.md (C33) · verify-nvd-openclaw-cves.md (C11)
Non-code: claim-graph.md `## verified-claims` digest.

## Epistemic instrumentation
intent-diff I1-I9: I1 true (with voice caveat), I2 true (posture caveat), I3 true for speed / unknown for real-mic Korean accuracy, I4 true (event-gated), I5 true (adapter pattern), I6 true only with OS containment, I7 true (verified), I8 partial (TCC/launchd), I9 true with per-origin trust. Claim graph C1-C49; observation manifest O1-O17; verification economics 11 rows; cause-disappearance K1-K3; excursions X1-X3 closed.

## Debate record
debate-log.md R1-R13. Largest changes: build-vs-reuse reframed (R5), one-conversation split into memory vs authority (R6), Discord voice claim refuted as stated (R7), OS containment added (R8), TCC/launchd added (R12), live voice via omo refuted (R13).

## Contradictions
- Approval reply shape: lane (notification) vs source (JSON-RPC response) -> source wins (R1)
- Discord intent threshold: 100 servers (2022 FAQ) vs 10,000 users (2026-06-10 doc) -> current doc wins (R4)
- Supertonic speed: vendor 167x vs measured 6.1x -> measured (R2)
- Discord voice receive: broken (Feb 2026) vs fixed (0.19.2) -> fixed, re-key risk remains (R7)

## Gaps
Unresolved: C10 gateway shape (settle test), C18 vendor CER, C35 HA discovery under Docker-on-Mac, live omo approval E2E, real-mic Korean STT accuracy.
Refuted: bot voice receive broken (as stated), live voice through omo, Supertonic 167x (v3 default), approval-as-notification, 100-server intent rule.

## Expansion trace
Wave 1: 8 members + 6 lanes (quota loss -> re-route) -> ~40 leads. Wave 2: access-control, browse, skeptic lanes + 11 lead verifications + 3 excursions -> leads closed or converted into owner settle-tests. Convergence: zero unchecked leads; every supported claim passed a skeptic round.

## Revision 2 (user follow-up, 2026-09-25)
- Assistant name is zigmini; "JARVIS" is the role. OpenClaw dropped entirely.
- Flow revised per zigmini docs (aa906e8) [S166-S170]: client -> adapter (Docker) -> omo (native) <-> zigmini bank (native). zigmini injects knowledge via its omo extension hooks and MCP; it is not a proxy/orchestrator in front of omo.
- report.html sections 'architecture' and 'actor' rewritten; diagram redrawn; summary/roadmap OpenClaw items removed.
