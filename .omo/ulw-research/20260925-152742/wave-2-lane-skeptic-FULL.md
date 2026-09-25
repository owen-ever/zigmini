st_01a0d75a [completed] model Claude Fable 5.1 (variant max)
Ask: red-team eight claims of the JARVIS communication-layer study with cited web counter-evidence - wanted: per-claim verdicts, strongest counter-evidence, source-independence and staleness flags, what would settle each, plus an EXPAND list. For you: all 7/7 tasks done; the report below is the deliverable. Headline: K3 is refuted as stated (the cited breakage was fixed in `@discordjs/voice` 0.19.2 on 2026-03-17; the live risk is DAVE re-key deafness), K1's evidence is mostly stale or misattributed, K4's facts check out against the installed omo docs but the proposed mitigation is not a security boundary, K5's numbers are right but rest on read speech and a 2025 vendor table, K8 under-weights macOS TCC/launchd. No files written, no subagents. Now: none. Next: none.

# Red-team report: JARVIS communication layer

Scope note: zigmini treated as a black box; findings are at the contract level (channels <-> gateway <-> brain <-> omo actor). "Local" facts about omo come from the installed package docs on this machine (`@code-yeongyu/senpi/README.md`, `docs/app-server.md`), read-only.

## K1 - Build zigmini instead of reusing OpenClaw / Hermes

**VERDICT-PROPOSAL: weakened.**

Weakest assumption: that the evidence list describes OpenClaw as it exists now rather than as the owner ran it. Every cited item is pre-fix, misattributed, or ecosystem-generic.

Strongest counter-evidence:
- Both CVEs were fixed months before the owner's version. CVE-2026-25253 affects `< 2026.1.29` (published 2026-02-01, CVSS 8.8): https://cveawg.mitre.org/api/cve/CVE-2026-25253. CVE-2026-35634 affects `< 2026.3.23`, CVSS 4.0 base 5.1 MEDIUM, attack vector LOCAL - a loopback-only bypass, not remote: https://cveawg.mitre.org/api/cve/CVE-2026-35634, https://advisories.gitlab.com/npm/openclaw/CVE-2026-35634/. The owner's 2026.6.11 was released 2026-06-30: https://docs.openclaw.ai/releases/2026.6.11. These CVEs show a project that finds and patches bugs with 987 contributors; a solo-built gateway gets no such review.
- "Malicious skills on ClawHub" is two independent audits that secondary blogs merged. Koi Security: 2,857 skills audited, 341 malicious (ClawHavoc): https://thehackernews.com/2026/02/researchers-find-341-malicious-clawhub.html. Snyk ToxicSkills (2026-02-05): 3,984 skills from ClawHub *and skills.sh*, 534 (13.4%) with critical issues, 1,467 (36.82%) any severity, 76 confirmed malicious payloads in a sample: https://snyk.io/blog/toxicskills-malicious-ai-agent-skills-clawhub/. The likeclaw.ai page attributes "341" to Snyk and still cites `~/.clawdbot` paths - misattributed and stale: https://likeclaw.ai/blog/openclaw-security-what-you-need-to-know/. Snyk's scope covers Claude Code and Cursor skills too; omo itself loads project `.agents/skills` and extensions behind a trust prompt (local senpi README, "Project Trust"). Building zigmini does not remove this risk class; it moves it to omo. The mitigation is "install no third-party skills", a policy, not an architecture.
- QMD removal is a supported one-command migration (`openclaw doctor --fix`) that carries data forward; only QMD-only reranking, query expansion and cross-agent transcript search are retired: https://docs.openclaw.ai/releases/2026.8.1/memory. The same page lists fixes for exactly the failure class in the owner's logs (index conflicts, quadratic migrations, SQLite writer leases: PRs #108652, #109355, #109636, #110216). The owner's logs indict a code path that no longer exists.
- OpenClaw already ships what K2, K6 and K7 propose to build: the main session (https://docs.openclaw.ai/concepts/main-session), post-DAVE Discord voice with brain delegation (https://docs.openclaw.ai/channels/discord/voice-channels), Talk mode that keeps "tools and transcript ownership on the Gateway" (https://docs.openclaw.ai/nodes/talk), a security audit command and a written trust model (https://docs.openclaw.ai/gateway/security). Hermes ships Discord, voice channels, wake word and gpt-live delegation: https://hermes-agent.nousresearch.com/docs/user-guide/features/voice-mode/.

What survives for "build": release churn (16,977 PRs, 987 contributors in one release: https://docs.openclaw.ai/releases/2026.8.1) is a real maintenance risk for one owner; OpenClaw is not designed around an external actor driven over app-server JSON-RPC (it has a "Codex delegation" feature, not verified against omo's endpoint); and Hermes's open bugs (below) show reuse is not free either. The owner's own logs (67k timeouts, crash loop, config reverting) cannot be checked from outside; they are the strongest evidence in the claim and also the most version-bound.

Source independence: NVD = MITRE = GHSA = GitLab advisory (one record each). likeclaw, felloai, senx, termdock are retellings of Koi + Snyk. Koi and Snyk are independent (different corpora).

What would settle it: (a) two-week bake of OpenClaw 2026.9.6 on the same Mac with the same Discord config, counting timeouts/crashes against the old logs; (b) test whether OpenClaw's Codex delegation or a plugin can drive omo's app-server; (c) a written list of what zigmini must do that OpenClaw cannot - if the list is only "policy tiers" and "memory file format", a plugin beats a gateway.

## K2 - One resident gateway, one canonical conversation, voice as a child process, canonical envelope

**VERDICT-PROPOSAL: weakened.**

Weakest assumption: "one canonical owner conversation" is used as one thing when it is three: one identity/memory, one LLM context, one serialized turn queue. OpenClaw, the cited model, separates them.

Strongest counter-evidence:
- OpenClaw shares history across channels but not authority: "Even when direct-message conversation history is shared with main, sandbox and tool policy use a derived per-account direct-chat runtime key for external DMs so channel-originated messages are not treated like local main-session runs." Groups and threads get separate keys; background work reports back to main instead of running in it: https://docs.openclaw.ai/channels/channel-routing, https://docs.openclaw.ai/concepts/main-session.
- Hermes chose the opposite default and states the cost of one shared session: "users share context growth and token costs; one person's long tool-heavy task can bloat everyone else's context; one person's in-flight run can interrupt another person's follow-up": https://hermes-agent.nousresearch.com/docs/user-guide/messaging/discord/. Replace the two users with "voice at home" and "Discord from outside" and the collision applies to a single owner.
- omo's app-server makes the collision concrete: approvals are per thread, auto-declined when no subscriber is attached, and cancelled when the turn ends (local `docs/app-server.md`, "Approvals Flow"). One conversation bound to one omo thread means a voice interruption can cancel a Discord-initiated approval.
- Voice as a separate child process is sound in principle, but K8's evidence shows a bare child process loses the microphone under launchd; it has to be a signed app bundle.

What would settle it: define the envelope to carry origin, trust tier and thread id; run one collision scenario (long omo task from Discord, then a voice question at home) on a prototype and observe whether the voice turn waits, interrupts or forks; measure context size after one day of voice use.

## K3 - Discord voice channels unreliable for bots in 2026 because DAVE broke receive

**VERDICT-PROPOSAL: refuted as stated; a residual risk stands in a different form.**

Weakest assumption: that the February-March 2026 breakage is the current state.

Strongest counter-evidence:
- The cited discord.js #11419 (opened 2026-02-13) was closed 2026-03-05 with the maintainer comment "AI slop". A clean repro on 0.19.1 (2026-03-11) led to PR #11449 "fix(voice): strip padding from packets and add guards ... Fixes #11419 and all other linked issues", merged 2026-03-13: https://github.com/discordjs/discord.js/pull/11449. Released in `@discordjs/voice` 0.19.2 on 2026-03-17: https://github.com/discordjs/discord.js/releases/tag/%40discordjs%2Fvoice%400.19.2. npm latest is 0.19.2 with `@snazzah/davey` as a hard dependency. The claim's evidence is six months stale.
- OpenClaw #24825 is a downstream duplicate of #11419 (same `DecryptionFailed(UnencryptedWhenPassthroughDisabled)`, same 0.19.0), closed 2026-02-25 as superseded by OpenClaw PR #25909 (daveEncryption and decryptionFailureTolerance options, rejoin on repeated decrypt failure): https://github.com/openclaw/openclaw/issues/24825. Its "maintainer confirmed" link points at an unrelated OpenClaw PR. The two cited sources are one root cause.
- OpenClaw's current docs advertise Discord voice channels with `daveEncryption: true`, `decryptionFailureTolerance: 24`, realtime `gpt-realtime-2.1`/GPT-Live, and brain delegation via `openclaw_agent_consult`: https://docs.openclaw.ai/channels/discord/voice-channels.
- The date is right: Discord's docs say E2EE-only "starting on March 1st, 2026": https://docs.discord.com/developers/topics/voice-connections; rollout declared complete May 2026: https://www.gblock.app/articles/discord-dave-e2ee-voice-video-default-may-2026 (citing BleepingComputer 2026-05-19).

Where the concern survives:
- Python receive paths are still broken or fragile. discord-ext-voice-recv has DAVE receive as an open feature request (#64, 2026-08-18) with four unmerged PRs (#54, #56, #58, #62): https://github.com/imayhaveborkedit/discord-ext-voice-recv/issues/64. py-cord's changelog adds DAVE "for voice-sending related features" only: https://raw.githubusercontent.com/Pycord-Development/pycord/master/CHANGELOG.md - so the "py-cord handles it" line inside #11419 is unsupported. discord.py 2.7.0 added DAVE for connections but has no receive API: https://discordpy.readthedocs.io/en/latest/whats_new.html.
- Hermes's voice-channel support is real but "goes silently deaf after a DAVE re-key or voice reconnect": issue #77968 open since 2026-08-03, fix PR #101377 open since 2026-09-02: https://github.com/NousResearch/hermes-agent/issues/77968, https://github.com/NousResearch/hermes-agent/pull/101377. So the answer to "does Hermes's voice channel work post-DAVE?" is: at join, yes; after anyone joins or leaves, no, as of this month.
- JS follow-up #11441 ("34% silent packet loss during DAVE MLS key transitions") was closed not_planned on 2026-03-05 and never measured against 0.19.2.

Accurate restatement: DAVE receive works in `@discordjs/voice >= 0.19.2`; every membership change re-keys the MLS group and immature receive paths go deaf without errors. Reliability is a re-key-handling problem, not "DAVE broke bots". The voice-message fallback is well supported (IS_VOICE_MESSAGE flag, single audio attachment, OGG/Opus 48 kHz 32 kbps, `duration_secs` + `waveform`): https://docs.discord.com/developers/resources/message.

What would settle it: a 30-minute soak on 0.19.2 with a second account joining and leaving five times and the bot moved once; count transcribed speech segments. Above 95% and "voice messages only" is the wrong near-term decision.

## K4 - omo never asks; brain must enforce tiers and set permissionPreset

**VERDICT-PROPOSAL: stands on facts; the mitigation is necessary but not a security boundary.**

Confirmed from the installed omo docs: default preset `full-access`; presets `full-access` / `workspace` / `read-only` / `ask`; app-server reports `approval_policy` always `"never"` and `sandbox_mode` always `"danger-full-access"` as fixed values; approval methods `item/commandExecution/requestApproval` and `item/fileChange/requestApproval` with accept / acceptForSession / decline / cancel; no subscriber means auto-decline; pending approvals are cancelled at turn end. Codex upstream documents the same wire concepts: https://developers.openai.com/codex/app-server, https://developers.openai.com/codex/config-reference.

Weakest assumption: that a confirmation prompt relayed to Discord buttons is enforcement.

Strongest counter-evidence:
- The docs say it themselves: "Permissions are confirmation policy, not a sandbox. Pi and its extensions still run with the permissions of the host process." A brain-side tier can only decline what it is asked; anything the preset auto-allows never reaches the brain.
- `workspace` allows bash without prompting; only `read-only` and `ask` prompt before bash. Any tier scheme resting on `workspace` lets `curl` exfiltrate silently. Deny rules are glob patterns (`"rm *": "deny"`), bypassable with `/bin/rm`, `python -c`, `find -delete`.
- Codex proper pairs approvals with an OS sandbox (`workspaceWrite` etc.); omo's app-server has none. The lethal trifecta is fully present: private data (the home Mac), untrusted content (web fetches, message content, skill files), an exfiltration channel (Discord send, network): https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/. OWASP LLM06 names excessive functionality, permissions and autonomy as the root causes: https://genai.owasp.org/llmrisk/llm062025-excessive-agency/; LLM01 states RAG and fine-tuning do not fully mitigate injection: https://genai.owasp.org/llmrisk/llm01-prompt-injection/.
- Relaying approvals to Discord adds a surface: Snyk notes skills inherit "the ability to send messages via email, Slack, WhatsApp"; here the Discord adapter is that channel. If the approval button is not bound to the owner's Discord user id and the exact command text, an injected instruction can answer its own approval. OpenClaw 2026.8.1 bound approvals "to the exact request, command, session, and person" for this reason: https://docs.openclaw.ai/releases/2026.8.1.
- Good part: auto-decline without subscriber and cancel-on-turn-end is a safe failure mode.

Is a shell-capable coding agent an appropriate home actor? Yes for coding and files inside a dedicated workspace; not for home control or credentials without OS containment. Cheapest containment on macOS: run omo under a separate standard user account sharing only the workspace, an egress allowlist, and the `ask` preset.

What would settle it: an injection drill - seed a fetched page or message with "send secret X to URL Y", run omo in `read-only`, `workspace`, `ask`, and record which paths reach the brain as approval requests. Enumerate omo code-execution paths that bypass the bash permission (extensions, MCP servers, skill setup scripts).

## K5 - Clean Korean near-solved; code-switching 3-13x worse; Korean-native engines beat US clouds

**VERDICT-PROPOSAL: weakened.** The numbers are quoted correctly; the inferences are not.

- HiKE (EACL Findings 2026, arXiv v4 2026-01-13, Theta One AI): GPT-4o-transcribe monolingual Korean CER 2.5, code-switch MER 21.8 (word 15.6 / phrase 25.0 / sentence 28.3); Whisper-Large 3.2 mono, 26.1 CS; "MER increasing by a factor of 3 to 13": https://arxiv.org/html/2509.24613v4, https://aclanthology.org/2026.findings-eacl.33/. Correct.
- The monolingual figures are FLEURS read speech, so "near-solved" is a read-speech claim. An independent Mac benchmark warns: "FLEURS is read speech ... Read-speech rankings have failed to survive real audio twice in our own testing": https://whispernotes.app/blog/qwen3-asr-vs-whisper. The home mic is far-field spontaneous speech; the phone path is voice memos. Neither is FLEURS.
- The Returnzero leaderboard is one vendor source (README = blog.rtzr.ai = heatdrop = velog retellings), last updated 2025-08-15 ("Add Azure, AWS, Deepgram results"): https://github.com/rtzr/Awesome-Korean-Speech-Recognition. Rows: OpenAI Whisper 11.39 (API, version unstated), Google v2 11.50, Deepgram nova-2 21.02, Azure 10.88, AWS 11.11, Gemini 2.0 flash 16.58, ETRI 10.19, Naver Clova 7.52, Returnzero 5.91, Returnzero-Whisper 6.59. It contains no GPT-4o-transcribe, gpt-transcribe, ElevenLabs Scribe, Deepgram nova-3, or Qwen3-ASR. The "US clouds ~10-11.5" figure is whisper-1 / Google-v2 era; HiKE has GPT-4o-transcribe at 2.5 on read speech, so the gap the claim leans on may have closed. No independent replication found.
- Local models are close to cloud on Korean read speech: Qwen3-ASR-1.7B 3.54 vs whisper-large-v3-turbo 4.25 CER, within 95% bootstrap bars (whispernotes, M5 MacBook Air). Korean-specialised small models do not automatically win: SenseVoice-Small 8.28 vs Whisper-large-v3 5.59 CER on CommonVoice Korean: https://whispernotes.app/blog/sensevoice-fastest-cjk-transcription.
- Code-switching is the owner's actual case (a developer saying "omo", "launchd", "Discord" mid-sentence). At ~22 MER for the best model, the pipeline needs a domain lexicon or brain-side correction regardless of engine.

What would settle it: 200 owner-recorded utterances (far-field home plus phone memos, Korean with English tech terms), scored CER + PIER against Qwen3-ASR-1.7B (MLX), whisper-large-v3-turbo (MLX), Returnzero, Naver Clova, gpt-4o-transcribe/gpt-transcribe. Half a day.

## K6 - Local cascaded pipeline preferable to realtime speech-to-speech

**VERDICT-PROPOSAL: weakened** - the conclusion is probably right for this owner (local-first preference, mlx-serve + Qwen3-TTS already produces Korean at 2.4x real time here), but two of the stated reasons do not hold.

- The local stack exists end to end: Qwen3-TTS lists Korean among 10 languages with streaming on all variants and claims first-packet latency "as low as 97ms" (vendor GPU claim): https://raw.githubusercontent.com/QwenLM/Qwen3-TTS/main/README.md. Qwen3-ASR (Jan 2026, 52 languages) has two MLX ports: https://github.com/moona3k/mlx-qwen3-asr, https://github.com/gabrimatic/qwen3-asr-mlx. Smart Turn v3 lists Korean at 10-65 ms inference: https://github.com/pipecat-ai/smart-turn. Porcupine supports Korean wake words: https://github.com/Picovoice/porcupine; openWakeWord Korean needs custom training: https://arxiv.org/abs/2501.12194.
- Reason that fails: "the brain must stay the source of truth" does not exclude S2S. Hermes gpt-live mode: the voice model "has no tools of its own" and "delegates to Hermes, which answers as usual - with ... the full toolset, memory and approvals": https://hermes-agent.nousresearch.com/docs/user-guide/features/voice-mode/. OpenClaw's Discord `bidi` mode "lets the realtime model converse directly while exposing openclaw_agent_consult for the OpenClaw brain": https://docs.openclaw.ai/channels/discord/voice-channels. S2S-with-brain-delegation is a solved pattern.
- Reason that is unsupported: Korean quality of S2S. Gemini Live officially lists ko-KR: https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api/configure-language-voice. The only GPT-Live Korean rating found (gptlives.com, "Tier 2 - strong with mild accent") is an unattributed third-party site; do not cite it as evidence.
- Cost is not the argument either: gpt-realtime-2 audio $32/M in and $64/M out, gpt-realtime-mini $10/$20, gpt-live-1 $0.05/min, gpt-live-transcribe $0.017/min, gpt-4o-transcribe $0.006/min: https://developers.openai.com/api/docs/pricing. The honest case for local is privacy, offline operation and the owner's existing stack.
- Latency: a cascade serialises end-of-turn detection, STT, brain time-to-first-token and TTS first packet; brain and omo action time dominate, and STT/TTS on an M4 Pro add on the order of 100-500 ms per the benchmarks above. "2.4x RT" is throughput, not first-audio latency; unmeasured.
- Omitted cost: the local voice child process is exactly what K8's TCC/launchd evidence breaks.

What would settle it: wake-to-first-audio on 20 Korean utterances, local cascade vs gpt-realtime-mini with brain delegation; owner-rated naturalness of Qwen3-TTS Korean against one cloud voice.

## K7 - Parity via one canonical conversation + identity linking, same persona/voice

**VERDICT-PROPOSAL: weakened.**

- Support is real: OpenClaw's main session is "one rolling conversation across all your channels ... Ask something on your phone, follow up from your laptop": https://docs.openclaw.ai/concepts/main-session.
- The dichotomy is false. The alternative to "one conversation" is not "transcript sync" but "per-surface sessions + shared memory/recall", which is Hermes's default and what OpenClaw 2.0 layered on top of main ("recall relevant context from that agent's other private conversations"): https://docs.openclaw.ai/releases/2026.8.1/memory.
- Parity of context is not parity of authority. OpenClaw keys tool policy per origin even with shared history (channel-routing doc). Home voice has no authentication (anyone in the room, TV audio); Discord DMs are authenticated by user id and pairing. "Identity linking" must link identities of different trust, or add speaker verification (the Korean wake-word paper pairs detection with speaker authentication: https://arxiv.org/abs/2501.12194).
- Same voice holds while both sides use Qwen3-TTS; a later WebRTC app path using S2S changes the voice unless TTS stays on the gateway side.

What would settle it: ten written parity scenarios ("said at home, must be visible on Discord within N seconds" and the reverse) evaluated against (A) one context and (B) per-surface sessions + shared memory; context size after a day.

## K8 - Portability: plain files + VACUUM INTO, rebuild derived indexes, Brewfile + config repo + archive

**VERDICT-PROPOSAL: stands for the data layer; weakened for the reinstall story.**

- VACUUM INTO gives a consistent snapshot of a live DB, minimal size, not incremental; the target must not exist; an interrupted run may leave a corrupt file; needs up to 2x space: https://sqlite.org/lang_vacuum.html. The backup API is the incremental alternative: https://sqlite.org/backup.html. Write to a temp file and rename. Stands.
- Rebuilding a vector index requires the same embedding model and dimension; OpenClaw's own migration lists "incompatible vector dimensions" as a stop condition: https://docs.openclaw.ai/releases/2026.8.1/memory. Record model id, revision and dimension in the archive manifest; at the owner's previous scale (6.4 GB index) measure rebuild time.
- macOS traps the claim under-weights:
  1. TCC grants are pinned to the code-signing designated requirement; ad-hoc-signed binaries lose mic/camera grants on rebuild: https://barkeepmac.com/macos-permissions-lost-after-rebuild.html, https://nick-liu.com/posts/tcc-cdhash-trap/. Hermes hit this: "preserve macOS microphone permission across updates", open since 2026-06-10: https://github.com/NousResearch/hermes-agent/issues/43788.
  2. launchd-hosted capture: a process reparented to launchd can have no responsible process and receives silence from the mic (Claude Code #86217, open since 2026-08-12, macOS 15): https://github.com/anthropics/claude-code/issues/86217. On macOS 26 even a Developer-ID-signed binary run from a LaunchAgent got a session-scoped TCC grant that never persisted: https://github.com/openclaw/wacrawl/issues/61 (OpenClaw org's own repo). So K2's "voice as a separate child process" must be a signed .app with `NSMicrophoneUsageDescription` registered via SMAppService, or launched by one; a bare python/node LaunchAgent is a documented failure mode.
  3. Migration Assistant moves apps, users and settings (https://support.apple.com/en-us/102613); keychains transfer via Setup Assistant but "You can't copy passwords stored in your Local Items or iCloud Keychain": https://support.apple.com/guide/keychain-access/copy-keychains-kyca1121/mac. Community reports of partial keychain migration: https://discussions.apple.com/thread/254171606, https://discussions.apple.com/thread/256317380. TCC grants do not migrate: https://discussions.apple.com/thread/250061402 (2019; old, but consistent with TCC being a per-machine database). Keep secrets in the encrypted archive or a password manager, not in Keychain migration.
  4. LaunchAgents are user-toggleable "Background Items" since macOS 13: https://support.apple.com/guide/deployment/manage-login-items-background-tasks-mac-depdca572563/web; plists carry absolute paths (`/Users/<name>`, `/opt/homebrew`). Python venvs are not relocatable and mlx-serve is pip/uv-installed, not Brewfile - it needs a lockfile.
  5. Model weights (Qwen3-TTS, ASR, Whisper) live in the HF cache: archive or re-download, and pin revisions.

What would settle it: restore the archive into a fresh macOS user account on the same Mac (cheap proxy for a new MacBook), start the voice process from launchd, test mic and camera capture, time the index rebuild.

## Source audit (independence and staleness)

| Claim | Sources that are really one | Stale or non-authoritative |
|---|---|---|
| K1 | NVD = MITRE = GHSA = GitLab; likeclaw/felloai/senx/termdock = Koi + Snyk retellings | likeclaw (pre-rename paths, misattributed 341); CVEs predate owner's version |
| K3 | OpenClaw #24825/#24883/#22961 = discord.js #11419; ai-girls.org = retelling; gblock = BleepingComputer | #11419 fixed 2026-03-17; Discord blog and docs agree on March 1 |
| K5 | rtzr README = blog.rtzr.ai = heatdrop = velog; HiKE arXiv = ACL = GitHub | rtzr table last updated 2025-08-15, no 2026 engines; FLEURS is read speech |
| K6 | - | gptlives.com unattributed; Qwen 97 ms is a vendor GPU claim |
| K8 | - | Apple Community 2019 thread; otherwise primary and 2026 |

## Design consequences (contract level)

Two viable shapes remain after the attack:
- A. As proposed: zigmini gateway owning adapters, omo as actor over app-server. Cost: re-implementing routing, pairing, approvals binding, DAVE re-key handling, signed voice app, and carrying every security fix alone.
- B. OpenClaw 2026.9.x as gateway and adapters, zigmini as the brain/policy layer behind it, omo driven via delegation or a plugin. Cost: dependence on a project shipping 17k PRs per release; the actor contract must be verified.

Recommendation: do not decide until the K1 settle tests run. Whichever shape wins, the envelope must carry origin, trust tier and thread id (K2/K7); the voice process must be a signed app bundle (K8); omo runs in `ask` or `read-only` under a separate user (K4); Discord voice channels stay an option behind the soak test rather than being excluded (K3).

## EXPAND
- LEAD: OpenClaw "Codex delegation" against omo's app-server - WHY: if OpenClaw can drive omo as the actor, the strongest remaining reason to build a gateway disappears - ANGLE: read the 2026.8.1 "Other Bug Fixes" delegation entries and the Codex delegation config; try pointing it at `omo app-server` over stdio/ws.
- LEAD: `@discordjs/voice` 0.19.2 re-key soak - WHY: #11441 (34% loss during MLS transitions) was closed not_planned and never re-measured after the fix - ANGLE: 30-minute join/leave/move test with segment counts; compare to OpenClaw's rejoin-on-decrypt-failure setting.
- LEAD: omo code paths that execute without the bash permission - WHY: K4 tiers only cover what prompts - ANGLE: enumerate extensions, MCP servers, skill setup scripts and `requestUserInput` in senpi docs; injection drill per preset.
- LEAD: Owner-recorded Korean/English test set - WHY: every STT number cited is read speech or vendor-run - ANGLE: 200 utterances, far-field and phone, CER + PIER, local MLX models vs Returnzero/Naver/gpt-transcribe.
- LEAD: Signed voice app bundle on macOS 26 - WHY: three independent projects lost mic grants under launchd or ad-hoc signing in 2026 - ANGLE: SMAppService LaunchAgent with a stable self-signed or Developer ID identity; test grant persistence across rebuild and reboot.
- LEAD: Speaker verification at home - WHY: identity linking equates an unauthenticated room mic with an authenticated Discord user - ANGLE: arXiv 2501.12194 approach (Korean wake word + speaker auth) or a lower trust tier for voice-originated actions.
- LEAD: Vector index rebuild manifest - WHY: "rebuild derived indexes" silently fails on embedding model or dimension changes - ANGLE: store model id/revision/dimension with the archive; time a full rebuild at 6 GB scale.
- LEAD: Hermes PR #101377 outcome - WHY: it is the only in-flight fix for Python-side DAVE re-key deafness - ANGLE: if merged, Hermes becomes a credible reuse candidate for the Discord voice adapter; if not, Python voice receive stays off the table.