# Changelog

Known bugs planned for the next patches: [`docs/patch-notes-next.md`](docs/patch-notes-next.md).

## Unreleased

- Improvement 252: settings items for the check of messages to the engine, the output check and formal verification (master and per tool) use switches (`role=switch`) on the web and new Switch rows in the app; each item shows a one or two line summary with the full description in an info tooltip (web) or info dialog (app). New gateway-wide UI language (English or Korean) at `GET/PUT /api/settings/language`, stored in the gateway home `language` file written by the setup wizard (English when missing); web screens, tooltips, app screens and the manual follow it. Compatible: existing settings APIs are unchanged; installs whose wizard language was Korean keep Korean, others start in English. Server-sent fixed messages stay Korean for now (improvement 253).
- Improvement 251: persona add and edit happen only in the 페르소나 screen. The web sidebar no longer has the "+ 페르소나" button under the persona group, and the persona chat header no longer has the "편집" button beside the name. Open the screen with "⋯" beside the group name or "페르소나" at the top of the chat, then use "+ 페르소나" or a row's "편집". No API or Android change.
- Improvement 250: the security check group gets a separate output check switch "결과물 검사" (on by default; off makes `zigmini scan` exit 4 without scanning and removes the scan rule from the package agent rules of new sessions; this repository's test:all checks and the check of messages to the engine are not affected) and a formal verification switch (off by default) with one switch per tool (TLA+/TLC 1.7.4 today). Turning formal verification on installs `openjdk@21` with Homebrew (no `brew link`) and the pinned tla2tools.jar (size and SHA-256 checked); a missing Homebrew or a failed install leaves the switch off and shows the cause. New `bun run formal:check` runs the enabled, installed tools and skips the rest. The old "보안검사" button is now "엔진으로 가는 메시지 검사". No migration needed.
- Docs only: patch notes record improvement 249 (new feature: work status view shows idle, foreground and background apart; background blinks only the lightning particle above the head).
- Mutation suite repairs (bugs 228, 229, 232, 238-244; tests and test tooling only, no product behavior change):
  - Bug 228: `test:mutation` makes each file's temp dir under a short base (`ZGW_MUTATION_TMP_BASE`, default `/tmp`, owned by the user's own group so file modes such as setgid survive) so contract-harness socket paths stay under the 103-byte limit; harness-mcp-isolation passes again.
  - Bug 229: the version mutation guard reads the engine pin from `src/engine/compat.json` instead of the stale 5.1.44 value.
  - Bug 232: the setup guard checks that an engine-only setup saves the language only when the engine step finishes.
  - Bug 238: the engine-install store guard uses the pinned thread schema + 1, so the pinned-version pre-check is observable again.
  - Bug 239: the rpc-host-gc guards start independent fake daemons together and run the process guards together; the unmutated control drops from about 1 s to about 0.55 s (limits unchanged).
  - Bug 240: a new failover guard keeps an existing `.original` on a selection error.
  - Bug 241: the fresh-install-check guard covers an option whose value position holds the next `--` option.
  - Bug 242: the schema-guard guard compares the whole refusal notice.
  - Bug 243: the persona-history guard sends a non-integer limit and expects the default 20.
  - Bug 244: a private-strings guard checks that DEX strings skip the text-only patterns (MAC address, NAS volume path).
- Security check unification (improvement 232, gateway part). The gateway now owns one security baseline:
  private terms you add in Settings > Security check ("보안 기준"), this Mac's home folder and account name
  (computed automatically), and the remembered allow values with a scope per value ("transport" only by default;
  "repository too" only when you switch it on). Every change exports the baseline to
  `~/.zigmini/secrets/security-baseline.json` (mode 600, folder 700, atomic replace). New `zigmini scan [<repo>]`
  runs the repository security check for any project from that file without opening the gateway database or
  starting the gateway: exit 0 clean, 1 findings, 2 usage/input/output error, 3 baseline missing, empty or stale
  (a weakened check no longer passes silently). Reports show rule, file and line only, never values. New
  `zigmini security import-baseline` copies the old release list (`~/.zigmini-release/private-strings`) into the
  baseline over HTTP (counts only). New API `/api/settings/security-check/baseline` (+ `/revision`), `PATCH` scopes on
  allowed values, and a `security` field in `/api/health`. The Android settings screen lists and deletes baseline
  terms. The repository scanner moved to `src/security/`; release scripts read the baseline file first. The
  security inbox (hold/send/remember) and the detection rules, salt and Git-object scope are unchanged.
  Compatibility: additive DB table and JSON field; after updating, `zigmini scan` exits 3 until terms are added or
  imported. Other projects (blog, zigmini, radar) switch to `zigmini scan` in separate works.
- Engine pin moves to OMO 5.1.51 / senpi 2026.10.27-1 (thread schema 10, unchanged). The package selects
  patched build `5.1.51-zgw.3` (manifest revision 3, seven patches, 68 files). The five 5.1.48 patches are ported
  (none absorbed upstream). The sixth fixes bug 234: Claude's "Usage credits required for 1M context" refusal is
  a long-context refusal again (legacy `[1m]` requests retry at the standard window instead of blocking the
  account), compaction summaries carry the caller session so a limit no longer becomes a shared 60-second block
  for every session, and "all accounts blocked" keeps the original provider error. The seventh fixes bug 237:
  with automatic summary model selection on a Claude subscription, summaries go first to the newest Sonnet
  (today Sonnet 5.5, which opens 1M without usage credits) for every input size, then to the main model (for
  example Opus 5.5), then to the older Sonnets newest first, then to another model of the provider. A model with a
  recorded quota or account block is skipped for the next one, and a summary request that such a block stops is
  tried once on the next model; only when every candidate is blocked does the summary fail, with the first cause. Each model
  counts only the window it opens without credits, so Sonnet 4.6's credit-gated 1M window is never used and a
  summary over 200k no longer fails with "Usage credits required for 1M context". Revisions 1 and 2 (`5.1.51-zgw`,
  `5.1.51-zgw.2`, never released) used Sonnet 4.5 for small inputs and Opus above 200k (revision 1) or failed the
  summary while Sonnet 5.5 was blocked (revision 2). An explicit `compaction.model` still
  wins; other providers are unchanged. Installed releases keep their
  own engine until `zigmini update`; the update installs the new engine. Session, auth and memory files need no
  migration. README install steps now name `omo-ai@5.1.51`.
- Docs only: `docs/patch-notes-next.md` records bug 236 (a work's instruction stays queued behind its open
  required question until the question closes) and bug 237 (main compaction input over 200k tokens needs 1M
  context and fails without usage credits; this remains after the bug 234 engine fix). No behavior change.
- Docs only: `docs/patch-notes-next.md` records bug 232 (a setup CLI mutation watcher gap
  found by the persona-sessions full mutation run). No behavior change.
- Plan only: `.omo/plans/security-scan-unification.md` turns the improvement 232 design into an executable plan:
  28 implementation todos in five phases (engine move to `src/security/`, gateway baseline store and export,
  `zigmini scan`, settings UI, then 블로그 -> 지그미니 -> 레이더 migration as separate works), six final checks,
  the API contract, mutation-guard bundles and the parity rules for each migration. Owner decisions recorded: hash list
  only in the gateway repository, one read-only revision GET allowed for work sessions, per-repository OID exception
  files. The plan passed the high-accuracy plan review on round 13. No product or operation change.

- Docs only: `docs/security-scan-unification-design.md` designs one security baseline owned by the gateway. The
  security inbox (runtime) and the repository security check would read the same baseline and the same allow list, the
  gateway would add this Mac's home path and user name automatically, and a new `zigmini scan <repo>` command would run
  the repository check for every project (work branch + dev scope). The design also covers migrating the release Mac's
  plain list, the gateway-off fallback file, public-repo exposure (hashes only), another Mac's setup flow, the test scope
  and a five-step plan. `docs/patch-notes-next.md` improvement 232 records it as 설계 중. No product or operation change.

- Development check: the pre-dev-merge security check (`test:all`, bug 163) now reads Git objects only from the work branch
  and dev: the current HEAD, the local `dev`, `origin/dev` (each when it exists) and every tag. Other local branches,
  other remote-tracking branches and PR refs belong to other work and no longer block a merge. Tracked-file checks,
  detection patterns and `ZGW_PRIVATE_SCAN_GIT_DIR` are unchanged. No product or operation change; no migration.

- Docs only: `docs/patch-notes-next.md` improvement 231 records a review of formal verification tools (TLA+, Alloy, Z3, Dafny, Lean 4, Coq/Rocq) with project candidates, selection rules, cost and licenses checked against the official repositories. No product or operation change.
- Persona sessions: compaction, manual `/compact`, context overflow, compaction failure,
  forced rotation and restart recovery are covered for persona chats by a contract suite. A
  MEMORY.md over the size cap now shows a warning in the persona conversation.
- Persona sessions: Android regression tests confirm the app stays on the main conversation
  and ignores persona conversations. No app change.
- Persona sessions: web persona screens (sidebar group, editor with field origins, defaults,
  clone, delete with name retype, 보관함 restore, knowledge files and source upload, stale
  badge with 새 세션). The "/" menu hides skills a persona may not use.
- Persona sessions: personas can search only their own conversation history
  (`zgw_persona_history_search`); with `tools.web` on, research notes go to
  `knowledge/notes/` with source URLs.
- Persona sessions: gateway restart and update readiness accepts open persona sessions with
  the same owner and continuity checks as main. Main and work behavior is unchanged.
- Persona sessions: main gets a read-only `zgw_persona_list` tool (name, description, link;
  trashed personas are never listed).
- Persona sessions: the hub opens a persona conversation with its own knowledge folder, model
  and thinking from the merged definition; a broken definition shows an error instead of opening.
  Reply notifications for persona chats follow the `notify` field (off by default).
- Persona sessions: trusted-device REST API `/api/personas` (list, create, edit, clone,
  delete with name retype, trash restore, common defaults, knowledge file list and `source/`
  upload). Deleting is refused while the persona conversation has a running turn or open question.
- Persona sessions: gateway cleanup (GC) lists and removes persona trash entries older than
  30 days (`persona-trash` kind). Hidden conversation rows stay in the database.
- Persona sessions: new bridge extension `persona-control` gives persona sessions their
  instructions, MEMORY.md snapshot and a tool allowlist (no shell or code execution; file
  writes only inside the persona `knowledge/` folder).
- Persona sessions: persona file store under `~/.zigmini/personas` with definition history
  (newest 20), clone, trash (`.trash/`) and restore.
- Persona sessions: persona definition model and field registry (`src/persona/`): YAML
  frontmatter definitions, common defaults merge, unknown keys kept, `bash`/`eval` rejected.
- Persona sessions (improvement 231): conversations get `persona_id` and `hidden` columns
  (added automatically on start); hidden conversations leave the conversation list but stay
  recoverable. No migration step needed.
- Add the persona sessions design draft (improvement 231,
  `docs/persona-sessions-design.md`): user-defined specialist chats with their own
  engine session and knowledge folder, separate from the main assistant.
  Documentation only; no behavior change.
- App: the open 쪽지 (memo) now hides the chat input and the "새 앱 버전" row and fills
  the chat area, so the memo shows many lines with the keyboard up. A new 닫기 button
  (or Back) closes it and brings the input back; tapping beside the memo no longer
  closes it because the memo now covers the chat. Needs a new APK. No migration.
- Add `/compact` to gateway chats (improvement 230). The web and app "/" menu
  now lists it. Sending `/compact` makes the gateway ask the engine to summarize
  that chat's session right away instead of passing the text to the model;
  `/compact <text>` adds summary instructions. It's refused with a one-line notice
  and not queued while an answer, summary, retry or session replacement runs or
  the engine is disconnected. A failed
  `/compact` doesn't count toward bug 224's fresh-session rule. No migration.
- Record the 0.9.0-beta.3 publication results (main merge, tag, npm and GitHub
  bytes) and remove its shipped items 222-227 from the patch notes. Documentation
  and evidence only; the tag and package bytes are unchanged.

## 0.9.0-beta.3 - 2026-10-29

Release scope: **0.9.0-beta.3**, Android versionCode **29**. Engine `5.1.48-zgw`
(upstream OMO `5.1.48`, patch manifest revision 3, immutable build `5.1.48-zgw.3`,
senpi `2026.10.25-2`, thread schema 10). Fixes failed compactions that left main
stuck (bugs 223-227) and the release procedure that left a local path in npm
metadata (bug 222). Updating an installed 0.9.0-beta.2 installs and selects the
revision-3 engine; no store, database or settings migration is needed, and the
app has no behavior change. GitHub CI is replaced by local checks on the same
release source for this release only, as the operator authorized; the results
are in `.omo/evidence/release-0.9.0-beta.3/verification.md`. Known open items:
228 and 229 (two mutation files fail their unmutated control run; test harness
only), 217, 80, 184, 205, 212. See the [English release notes](docs/releases/0.9.0-beta.3.md)
and [Korean release notes](docs/releases/0.9.0-beta.3.ko.md).

- Fix a follow-up of bug 224 found by the integration review: after two failed
  compactions open a fresh session, a late refusal from the retired session no
  longer closes its input again or shows a second error. Docs now give the
  current revision-3 manifest hash and say that a failure logged right after a
  gateway restart can show `unknown` for a listed model. Record bugs 228 and 229
  (two local mutation files fail their unmutated control run, also on dev). No
  migration is needed.

- Harden the unreleased compaction recovery (bugs 223 and 224): manual rotation
  waits for pending user-input admission, provider diagnostics redact complete
  private-key blocks, and failure logging uses cached model identities instead
  of waiting for another engine request. The model-isolation contract also
  checks the revision-3 response's actual current, pending and applied fields.
  No configuration migration is needed.

- Fix bugs 226 and 227 in the same engine revision 3: with
  automatic compaction turned off, a turn no longer starts a proactive summary
  (the context reduction ceiling ignored the off switch); at the hard limit the
  engine can append a deterministic checkpoint without a summary request instead
  of aborting the turn; and pooled summaries use the normal multi-account
  credential rotation instead of pinning a pre-resolved OAuth token, so a spent
  account no longer blocks summaries while another account is usable. Explicit
  keys and manual compaction keep their behavior. Candidate only; no engine
  activation or gateway deployment.

- Fix bug 225 with engine manifest revision 3 (`5.1.48-zgw.3`, same OMO
  5.1.48 / senpi 2026.10.25-2 / thread schema 10). After a summary provider's
  usage limit or account-pool block, the engine does not start or send the same
  summary again until the retry time (30 minutes when unknown); ordinary 429,
  5xx and network errors keep the existing bounded retry. An explicit switch to a
  smaller-window model applies through the existing deterministic resume slice
  without calling the blocked summarizer; the original branch stays and the old
  model is kept when nothing fits. `zgw.set_model` reports the actual
  `current`, `pending` and `applied` state. The new engine is installed only by
  the next release; a dev merge does not change an installed gateway.

- Fix bug 224 (failed compaction deadlocked main). A prompt the engine refuses
  before accepting it because compaction did not complete now closes only that
  input (`main.input.handled`, reason `prompt_rejected`); the message stays in
  history, is not resent, and the chat says what to do next. Unknown delivery
  still keeps the input open. A manual "새 세션" / `zigmini rotate-main` now
  proceeds when the main turn holds only such residue and the engine reports
  idle with no compaction, retry, queued input or question; the residue closes
  as `interrupted` without replay. Automatic rotations are unchanged. By the
  user's decision, two failed blocking compactions in a row of one session
  (counted once per request ID; a completed compaction resets the count) open a
  fresh session without waiting for the old one: the old session is detached
  (its late output is not shown) and gets one abort and one close attempt, its
  file stays, and the handoff names the old file plus the recent exchange only.
  No migration; an existing session keeps working.

- Fix bug 223 in the gateway: compaction failures gain the kind
  `account_blocked` (the provider's local account pool refused to send; quota
  versus auth is not determined) and every failed blocking compaction writes
  one `compaction_failed {...}` line to `gateway.log` with failureKind,
  provider, model, the provider's own error sentence (one line, at most 512
  characters, every value the repository security check finds replaced by
  `[redacted]` before the cut, cause wording kept), input tokens with their
  source (estimate or provider), whether the request was sent, and the retry
  time. Unlisted providers/models and malformed values are written as
  `unknown`; the engine's errorMessage and conversation text are not read. The engine fields come with the engine
  revision of bug 225.

- Record bug 224 in the patch notes: when main compaction does not complete, the
  engine refuses every `prompt`, the refused input never gets `main.input.handled`,
  so the main turn stays unfinished and "새 세션" rotation is refused too (no way
  out for the user). Documentation only; no code change.

- Fix bug 222 in the release procedure: publish with
  `bun scripts/release-publish.ts --publish --otp <code>` instead of
  `npm publish <file>.tgz`. The script publishes the checked tarball from its
  extracted folder (same bytes, no `_resolved`/`_from` local path), checks the
  document npm would upload on a local capture registry first and blocks the
  publish on any location field, home path, Mac user name or private string,
  then checks the registry metadata after the publish. release-pack prints the
  new command; docs/operator.md and docs/operator.ko.md describe it. Already
  published versions are unchanged. Operators only; no package change.

- Record the 0.9.0-beta.2 publication results (main merge, tag, npm and GitHub
  bytes) and remove its shipped items from the patch notes. Record bug 222: npm
  registry metadata of six published versions holds the publishing Mac's local
  tarball path. Documentation and evidence only; the tag and package bytes are
  unchanged.

## 0.9.0-beta.2 - 2026-10-29

Release scope: **0.9.0-beta.2**, Android versionCode **28**. Engine `5.1.48-zgw`
(upstream OMO `5.1.48`, patch manifest revision 2, immutable build `5.1.48-zgw.2`,
senpi `2026.10.25-2`, thread schema 10). A hotfix so an installed 0.8.0-beta.7
(engine `5.1.35-zgw.8`, schema 7) can update without losing state; 0.9.0-beta.1
could not start against a schema 10 store. No manual migration; the app has no
behavior change. Verified locally on the candidate engine (typecheck, 2766 unit,
161 contract, the actual packaged beta.7-to-candidate update, 20 consecutive RPC
bundle runs after bug 221, fresh-seed mutation with no survivor, security check
0 findings, two independent reviews). GitHub CI is replaced by these local
checks for this release only, as the operator authorized. Known open items: 217
(health model), 80, 184, 205, 212. See the [English release notes](docs/releases/0.9.0-beta.2.md)
and [Korean release notes](docs/releases/0.9.0-beta.2.ko.md).

- Connect the gateway to its engine bridge through a small RFC 6455 client over TCP
  for `ws://` bridge URLs instead of Bun's built-in WebSocket client (221). Bun
  1.4.2 and 1.4.4 misread valid bridge frames in long sessions and closed the
  connection (1002/1011), which dropped requests with engine 5.1.48. The bridge
  server and wire protocol are unchanged; non-`ws://` URLs keep the built-in client.

- Add a bounded, fresh-seed mutation check for the bridge's ASCII JSON encoder.
  The same guard checks large Unicode round trips, supplementary characters
  and short escapes in ordinary tests. Product behavior is unchanged.

- Select OMO 5.1.48 / senpi 2026.10.25-2 with thread schema 10 and preserve
  the eleven gateway patch behaviors. Authenticate native RPC through the
  selected engine's client helper without changing retained legacy engines.
- Pass the session working directory to Claude auxiliary compaction requests
  (218). Finish the native handoff socket before closing it so the last
  worker's terminal record reaches the gateway (219). Use immutable engine
  revision 2; retain the earlier candidate and its failed verification records.
- Encode non-ASCII native JSON text as JSON escapes on the bridge WebSocket
  wire (220). Preserve decoded message contents and bounded queues while
  avoiding the reproduced Bun 1.4.2 protocol closure after large Korean events.
- Reject a target that cannot read the shared thread schema before package
  installation or engine selection, even with force and schema consent (214).
  Preserve a matching candidate startup refusal instead of reporting only
  a readiness timeout (215). Report isolated functional checks separately
  from target-store compatibility (216). No state downgrade is performed.
- Add a repeatable existing-state package check: keep the old engine alive
  while its synthetic schema 7 store moves to 10, then verify real update,
  durable registration, both replies, prior history, settings and cleanup.
  Add real authentication and bounded mutation regression coverage.

- Record the failed 0.9.0-beta.1 update investigation (214-217): the shared
  thread store is schema 10 while both the old 5.1.35-zgw.8 engine and the
  5.1.44-zgw candidate support 7. Document the missing compatibility refusal,
  the startup error lost behind a 90-second timeout, the isolated-check gap,
  and thread-store failures hidden by a live RPC connection. This is an
  investigation record, not a fix or a migration. Production remains unchanged.

## 0.9.0-beta.1 - 2026-10-28

Release scope: **0.9.0-beta.1**, Android versionCode **27**. Engine `5.1.44-zgw`
(upstream OMO `5.1.44`, patch revision 1, senpi `2026.10.21-3`, thread schema 7).
Published to npm latest and GitHub Pre-release on 2026-10-28 KST from PR 22,
main merge `0109d29906dd908fce5cd3ba0c02eecbe33283b1`, tag `v0.9.0-beta.1`.
Downloaded npm and GitHub artifact bytes match the checked local outputs.
Fresh typecheck, 85 release regressions, 592 Android tests (1 existing live-only
skip), submitted-file and retained-history security checks passed. The unchanged
2621 unit, 152 contract, 87 candidate and 47 mutation results were reused.
The independent readiness review approved this release. Canonical signed
release-pack passed with 0 security findings. GitHub CI did not run; the operator
authorized the local replacement for this release only. No installed gateway,
engine or phone was updated. This is a post-publication local record; the tag and
published package bytes remain unchanged. See the
[English release notes](docs/releases/0.9.0-beta.1.md) and
[Korean release notes](docs/releases/0.9.0-beta.1.ko.md).

The entries below were written while the work was unreleased. Phrases such as
"no version bump", "no release-version change", "planned target" or "awaiting
deployment" describe each change at implementation time. This section's header
is the current release metadata. Bug 80 is documentation only. Bugs 184, 205
(historical PR 1-19 findings), and 212 (mutation receipt writers) are not fixed.
Diagnostic reporting and its receiver are excluded.

- Select the diagram test engine from the repository pin and patch revision
  instead of the old fixed 5.1.35 build (213). Keep the explicit immutable
  executable and reported-version checks. Diagram delivery behavior is unchanged.

- Verify notification saving and settings placement together with the delivered
  header, diagram and security controls. Scroll the existing version-screen
  test to Close before checking visibility; keep its value/display assertions.
- Record the independent combined notification approval, actual APK evidence
  and canonical retained-history checks. Preserve historical failures and
  distinguish timeout mutation kills from assertion failures.
- Fix HTTP 500 when enabling all reply notifications with a large historical
  session. Read notification history locally without opening dormant sessions,
  while preserving historical suppression, completed-work tail recovery and
  per-device acknowledgements. No settings migration is required (196).
- Move both Android app notification choices from work status to the existing
  settings screen that contains Manual. Keep the shared gateway preference,
  loading, saving and retry behavior. No migration is required (197).

- Verify the web navigation and Android header fixes (185, 199) on the combined
  development tree with the diagram and security-inbox changes. Preserve the
  earlier failed evidence and keep report 184 unconfirmed. No migration or
  release-version change.

- Reserve space for the Android header model picker before measuring the
  connection-status group, keeping model selection usable with larger fonts
  and an inbox badge (199). Preserve the single-row header and existing actions.
  The earlier voice-button clipping report (184) remains unconfirmed.
- Keep web scroll-navigation buttons outside the message viewport, so long
  replies and compaction notices remain readable at narrow widths (185).
  Previous/next and unread-message navigation remain available. No migration.

- Record the final independent approval and candidate security checks for the
  diagram development integration. Keep individual mutation timeout verdicts
  distinct from assertion kills and preserve the original failed runs.

- Normalize home paths in the two newly generated OMO mutation receipts without
  changing their seeds or results. Track the existing output-writer issue as 212.

- Strengthen existing mutation guards for DEX metadata versus ordinary findings,
  the final millisecond of session-path retry, and web security state transitions
  and the immediate-newline/key-end canonical-value and missing-hold boundaries
  (206-211). Record exact
  equivalent mutations with contract, control-flow and compiled
  bytecode proof. Product behavior, detector policy and release versions stay unchanged.

- Clarify that per-request ASD-STE100 guidance covers all user-facing replies and
  explanations, while preserving the single conditional diagram instruction.
- Add bounded `zigmini-diagram` flow and structure blocks to web and Android chat
  (180; planned target `0.9.0-beta.1`). Preserve source text for copy, references and
  history; invalid or unsupported blocks remain source. Older clients keep their
  code-block display. No protocol migration, version bump or installation change.
- Limit the development Git-object security gate's traversal roots to exclude
  only deferred historical PR 1-19 head/merge refs (205). Current heads, tags,
  newer PRs, other refs, HEAD and objects shared with retained refs remain checked.
  Detection rules and private-value lists are unchanged; historical findings and
  deferred records are preserved.

- Record the final independent gate approval and verification evidence for
  security inbox work 203/204. Mark its reviewed fixes as awaiting deployment;
  this documentation update does not change runtime behavior or release versions.
- Make security-held message acceptance and receipt linking atomic, so a failed
  receipt write cannot leave a recoverable message behind. Keep independently
  quoted values separate from earlier paths when remembering exact values.
  An already-admitted message whose session recovery is exhausted stays
  unconfirmed until its receipt arrives, rather than claiming definite failure.
  These corrections apply to the unpublished improvement 204 candidate.
- Add gateway-controlled security transmission items to the existing web and
  Android confirmation inbox. Approval sends the original and remembers the
  disclosed complete values in an installation-private exact-value list.
  Both settings surfaces show approval metadata and support individual removal
  and clear-all. Android places this list beside Manual, not in work status.
  Repository and release security checks remain independent (204).
- Fix Android security-card processing and result handling. Lock choices before
  dispatch, apply HTTP results and cross-client events, and reconcile reconnects
  without duplicate transmission or an unsupported sent claim. Cancel affects
  only the held transmission and leaves an original inbox question unanswered;
  clients preserve newer drafts and explain their restoration behavior (203).
- Document send-and-remember consent and partial failures in both user manuals
  and Android guides. Older send-only clients continue to send once without
  registering values. Remembering requires explicit request intent. Saving
  failure prevents dispatch; a later failed or unconfirmed dispatch can leave
  values remembered. No release version or production installation changes.

- Document the 2026-10-23 Android reference-drag report under existing open bug 80.
  Record horizontal-drag ownership and vertical-scroll locking requirements.
  Keep beta.12 observations historical; the current phone version and root cause
  remain unconfirmed. Documentation only; no gesture implementation or release
  version is assigned.
- Prepare the immutable `5.1.44-zgw` engine candidate (senpi `2026.10.21-3`,
  thread schema 7) with the existing eleven patch behaviors and 62 file bindings.
  Align compatibility and paired installation/operator guidance. Installed
  `5.1.35-zgw.8` remains unchanged until an authorized release and update.
- Correct the status-notification contract's missing trigger and event
  synchronization (200). Validate the optional reload idle duration separately
  from stable session state (201), retaining the other preservation assertions.
  These are test corrections, not new notification or reload features.
- Bind the existing synthetic compaction harness to the newer candidate's module
  dependencies and package exports. Preserve the sparse baseline mode and record
  actual candidate module hashes. Add a bounded source-mutation sentinel for
  real WebSocket notification delivery.
- Preserve full remote-history security inputs and add per-rule aggregate
  diagnostics to the canonical check without changing its zero-finding rule.
  The committed bug 205 gate retains current refs, HEAD and shared history;
  legacy PR 1-19-only findings stay deferred. Candidate CI remains a separate gate.
- Reconcile engine 5.1.44 preparation with the latest development tree, preserving
  the integrated diagram, navigation, notification and security features. Keep
  historical failed runs separate from the resumed local checks; Support stays on hold.

## 0.8.0-beta.7 - 2026-10-23

Release scope: **0.8.0-beta.7**, Android versionCode **26**.
This source record is prepared before publication; actual artifact identities
and publication results belong to the same-tag release receipt. See the
[English release notes](docs/releases/0.8.0-beta.7.md) and
[Korean release notes](docs/releases/0.8.0-beta.7.ko.md).

- Check user messages for sensitive values before engine delivery. Hold findings
  for an explicit send/drop decision on web and Android; held values stay out of
  model requests and history unless the user sends the message. The setting is
  enabled by default. Pending holds are discarded on gateway restart (165).
- Guide setup in English or Korean, save the selected language, guide the global
  OMO install and model login, and direct phone setup to the web settings QR
  flow. A skipped login keeps an explicit warning (169, 174; fixes 171, 172).
- Switch the active gateway directly from Android work status when at least
  two gateways are registered (173).
- Share each gateway app notification level between web and Android. Choose
  inbox-only notifications (default) or all completed agent replies. Preserve
  vibration-only delivery and avoid duplicate reply notifications (175).
- Separate base and per-request agent rules. Apply clear technical-writing
  principles in the requested language without adding rule text to conversation
  history or compaction input. New session extensions load changed rule files;
  existing sessions do not hot-reload them (181).
- Keep automatic compaction model selection within the active provider. Preserve
  working context, pending input and durable task intent on failed, refused,
  oversized or stale compaction. Show blocking progress and recovery notices
  once; speculative preparation and idle application do not ask users to wait.
  Main and work sessions use the app prompt surface (177).
- Show available completed-answer generation speed, model processing time and
  cache hit rate in web and Android metadata. Bind values to the exact stored
  answer through reconnect and replay. Copy, reference and notification content
  stays separate. Missing/invalid values and sub-500 ms rates are omitted (183).
- Read APK DEX strings from validated string sections and validate compiler
  metadata against actual declarations. Reject malformed DEX without weakening
  sensitive-value rules or allowlists (167, 178).
- Update paired installation, operation and Android documentation. Extend
  regression fixtures and mutation guards for the integrated behavior; these
  checks and their historical approvals are not new product features.

Compatibility: the gateway installer selects combined engine `5.1.35-zgw.8`.
The stock OMO `5.1.35`, senpi `2026.10.16` and thread schema 7 pins stay unchanged.
Use the matching gateway/engine and updated Android app for new client features.
No manual data or settings migration is required. Keep local writing rules
until the new release is installed and new session extensions load.

Excluded: diagnostic reporting and its receiver await a prepared server.
Diagram display (180) and a per-request diagram rule are not implemented.
Existing bugs 184 (Android enlarged-font header clipping) and 185 (mobile web
navigation overlap) remain open; other unresolved issues remain in the patch
notes. Internal-only test corrections are recorded in the preserved inventory.

Verification: reuse the integrated source typecheck, 2,432 unit and 132
contract passes, Android 522 passes with one pre-existing live-only skip, and
103 passing mutation bundles. These do not verify a beta.7 release artifact or
installation. The real subscription probe established time/cache statistics,
not numeric TPS; UI values were synthetic. Android gateway isolation used
actual AppModel HTTP interceptors, not two concurrent live servers. The earlier
steering-timeout cause remains unknown. Unchanged subsequent passes do not
resolve its cause.

For this release only, the operator explicitly authorized local checks instead
of required GitHub CI. CI is skipped, not passed; no standing policy changes.
Changed metadata/docs/package inputs and new refs receive the existing fixed
checks. Clean tagged-SHA release-pack must build and scan the signed APK and
tarball before publication. Final hashes, source SHA and remote results are
recorded in the GitHub Pre-release and local release receipt, not predicted here.
Installed Mac gateway/engine updates and phone installation are not authorized
by this publication.

Internal test corrections: Android authentication expectations (182), request
rule boundaries (187), mutation fixtures (188/189), CLI/setup/migration and
recovery boundary guards (135,190-195). These are not new runtime features.
All original verification narratives and failed evidence remain preserved in
`.omo/evidence/release-prep-52ea26a7/unreleased-history.md` and their source reports.

## 0.8.0-beta.6 - 2026-10-21

- The security check now detects device, network, SSH, cloud and session exposure while preserving public GitHub identifiers and ignoring Git identity headers; scoped fixture exceptions and the Korean policy in `docs/security-check.md` explain the checks (bug 163). No runtime compatibility changes.
- `bun run test:all` now fails when any file git tracks, or any commit, tag, file or ref name in the history, holds a home folder path, the user name of the Mac or a private string; evidence writers write the home folder as `~`. The repository history was rewritten to remove such values (bug 163). Developers re-clone or reset their checkouts to the new history.
- Main session rotation after an update no longer fails with session_retirement_unconfirmed: engine revision 4 (5.1.35-zgw.4) releases the attachment a successor host kept when it reopened a parked session without a connection (bug 156). Needs the engine replacement that ships with the release.
- The web settings "update finished … reload the page" line no longer stays after reloading on the new version (bug 157).
- 웹 툴팁을 새 세션, 음성 관련 버튼(음성 켜짐/꺼짐, 음성 설치, 박수 감지, 호출어, 음성 답변, 마이크), 확인함, 이벤트 버튼에만 남깁니다. 채팅 입력창, 설정 "정리" 목록 등 다른 요소에는 페이지 툴팁도 브라우저 기본 툴팁도 뜨지 않습니다. 설명은 화면 읽기용 `aria-description`으로 남습니다. 단축키 동작과 호환성은 바뀌지 않습니다(버그 161).
- 웹 설정 "정리" 목록의 후보 수 옆에 "전체 선택" 체크박스를 둡니다. 누르면 모든 후보를 고르거나 모두 풉니다. 일부만 고르면 중간 상태로 보입니다. "선택한 항목 정리" 버튼 규칙과 호환성은 바뀌지 않습니다(개선 142).
- New `zigmini rotate-main [--restart] [--wait <초>] [--foreground]` moves the main conversation to a fresh engine session (the web "새 세션" request) from the CLI. It runs detached, waits for main's turn, logs to `~/.zigmini/logs/rotate-main.log` and ends with ROTATED, FAILED, BLOCKED or TIMEOUT. `--restart` stops and starts the gateway first. Operators no longer need temporary scripts. Running it on production still needs operator permission each time. Compatibility: new command only, nothing else changes (improvement 162).

## 0.8.0-beta.5 - 2026-10-20

main 세션 닫기 확인 실패 복구(버그 152), 감시가 있는 main의 세션 교체(버그 153), 다시 묶인 질문의 웹 카드(버그 154), 엔진의 질문 나뉨(버그 151)과 예전 이미지 재전송(버그 150), 웹 툴팁(버그 90·개선 143), "엔진" 표기(개선 148), 공통 규칙 16(개선 149), 개발용 시험 정리(버그 136·141)를 출하하는 릴리스입니다. 버전: `package.json`과 Android `versionName` `0.8.0-beta.5`, Android `versionCode` 24. 엔진 고정 버전은 `src/engine/compat.json`의 OMO `5.1.35` / senpi `2026.10.16`이고, 엔진 패치 리비전이 3으로 올라 설치되는 엔진은 `5.1.35-zgw.3`입니다. npm `zigmini@0.8.0-beta.5`(dist-tag `latest`)로 발행합니다.

- 사용자에게 달라지는 점:
  - main 세션 교체 중 기존 세션 닫기를 확인하지 못해도 main이 멈추지 않습니다. 게이트웨이가 다시 확인해 교체를 끝내거나 기존 세션으로 돌아갑니다(버그 152).
  - main에 지속 감시가 있어도 세션 교체가 막히지 않습니다(버그 153).
  - 같은 결정의 웹 채팅 카드가 두 장이어도 답을 보내면 둘 다 "답변이 전달됐습니다"로 바뀝니다(버그 154).
  - 업데이트 뒤 다시 연 세션에서도 질문이 확인함 결정 하나로 옵니다(버그 151).
  - 엔진이 예전 차례의 첨부 이미지를 모델 요청마다 다시 보내지 않습니다(버그 150).
  - 웹 버튼 툴팁과 단축키 안내가 보이고, 설정 "정리" 목록의 잘린 글자를 마우스로 전체 확인합니다(버그 90, 개선 143).
  - 화면, 명령 출력, 문서가 게이트웨이의 OMO를 "엔진"으로 부릅니다(개선 148).
  - 공통 에이전트 규칙 16(mass-ulw 활용)이 새 세션부터 적용됩니다(개선 149).
  - 개발용 뮤테이션·빌드 잠금 시험이 위험한 신호와 남은 프로세스를 만들지 않습니다(버그 136·141). 운영 동작은 바뀌지 않습니다.
- 호환성과 이전:
  - 이 업데이트는 엔진을 `5.1.35-zgw`에서 `5.1.35-zgw.3`으로 바꿉니다. 업데이트가 새 엔진 폴더를 빌드하고 교체합니다. 라이선스·권한 동의는 다시 묻지 않습니다.
  - DB 스키마와 권한 안내문은 바뀌지 않습니다. 이전 작업은 필요 없습니다.
  - 0.8.0-beta.4 APK와 같은 서명 키로 서명하므로 앱을 지우지 않고 위에 설치합니다. 이번 APK에는 앱 동작 변경이 없습니다.
- 검증: 릴리스 트리(dev `06d0b21` + 버전 커밋)에서 CI와 같은 검사(`bun run test:all`: `tsc --noEmit`, 단위, 계약. `ZGW_*`·`ZIGMINI_*` 변수를 뺀 환경, 엔진 5.1.35-zgw.3)와 엔진 빌드 검사, `./android/build.sh test`, 릴리스 APK 빌드, `scripts/release-pack.ts`(비밀 값 검사, 개인 문자열 검사, 패키지 모양 검사)를 이 맥에서 돌렸습니다. GitHub Actions 무료 시간이 11월 1일까지 없어 이번 한 번은 이 로컬 결과로 PR CI를 대신합니다(사용자 허가). 뮤테이션 시험은 같은 코드의 단위 작업 결과를 다시 씁니다(버그 152·153 시드 54346597, 버그 154 시드 2037776293). 명령·통과 수·커밋 SHA는 PR 본문과 GitHub Pre-release 본문에 적습니다.
- 0.8.0-beta.5의 알려진 문제:
  - 뮤테이션 감시 테스트가 변이를 잡지 못하는 빈틈이 남아 있습니다(버그 115·120·123·128·130·135). 버그 128의 변이는 시드 54346597에서도 살아남았습니다(runtime-generations 23/24). 운영 동작 결함은 확인되지 않았습니다.
  - 변이 실행기 시험의 시간 상한 여유가 부족합니다(버그 140). 운영 동작에는 영향이 없습니다.
  - 터치 기기에서 웹 툴팁을 확인하는 방법은 아직 없습니다.
  - 필수 질문에서 멈춘 세션은 무중단 업데이트 때 바로 옮겨지지 않습니다(개선 77의 남은 것).
  - 패치 예정 노트의 버그 95·97과 개선 129는 아직 고치지 않았습니다.

- 문서(배포 전 확인): 운영 문서 두 판의 남은 "OMO 작업" 표기를 "엔진 작업"으로 고쳤습니다(개선 148). 코드 동작은 바뀌지 않습니다.
- 수정(버그 152): main 세션 교체 뒤 기존 세션이 닫혔는지 확인하지 못해도 main이 멈추지 않습니다. 게이트웨이가 5초 간격으로 최대 3번(재시작 때도) 다시 확인해 교체를 끝내거나 기존 세션으로 돌아가고, 기다린 메시지를 전달합니다. 모두 실패하면 화면과 `/api/health`에 알립니다. 운영 문서에 비상 절차를 적었습니다. 이전 작업은 없습니다.
- 수정(버그 153): main에 지속 감시(monitor)가 있어도 세션 교체가 막히지 않습니다. 감시는 기존 세션을 닫을 때 꺼집니다. 하위 작업, 분리 실행, 백그라운드 터미널, 질문은 지금처럼 교체를 기다리게 합니다.
- 웹: 다시 묶인 질문처럼 같은 결정의 카드가 채팅에 두 장 있어도, 답을 보내면 두 카드 모두 "답변이 전달됐습니다"로 바뀝니다. 전에는 첫 카드만 바뀌었습니다. 두 번째 카드는 열린 채 보내기에 반응하지 않았고, 새로 고침 뒤에는 "확인 중…"에 멈췄습니다. 운영 반영은 게이트웨이 업데이트가 필요합니다. 앱 설치는 필요 없습니다(버그 154).
- 문서: 패치 예정 노트에 버그 152(main 세션 닫기 확인 실패 뒤 main이 멈추고 스스로 풀리지 않음)와 버그 153(main의 감시가 세션 교체를 막아 설치 규칙 13과 부딪침)을 기록했습니다(미착수). 동작 변화는 없습니다.
- 엔진: 엔진이 연결 없이 다시 연 세션(업데이트의 무중단 이관 뒤)에서도 질문이 확인함 결정 하나(구조화 질문 카드)로 옵니다. 전에는 영어 선택 질문과 필수로 표시된 "Anything else? (optional)" 입력 두 개로 나뉘었습니다. 엔진이 질문할 때 세션에 붙은 연결의 기능 목록을 봅니다. 질문이 나뉘는 경우가 다시 생겨도 "Anything else?" 입력은 필수로 표시되지 않습니다. 엔진 패치 리비전이 `5.1.35-zgw.3`으로 올라가므로 운영 반영은 게이트웨이 업데이트(새 엔진 폴더 빌드와 교체 포함)가 필요합니다(버그 151).
- 문서: 엔진이 연결 없이 다시 연 세션에서 질문 하나가 영어 선택 질문과 필수 "Anything else? (optional)" 두 개로 나뉘는 버그를 패치 예정 노트에 기록했습니다(버그 151, 미착수). 동작 변화는 없습니다.
- 웹·앱·명령·문서: 게이트웨이가 설치해 쓰는 OMO를 화면과 명령 출력, 사용자·운영 문서에서 "엔진"(영어 판 "engine")으로 부릅니다. 예: "엔진 연결됨", 버전 조회 "엔진: 5.1.35-zgw", 정리 목록 "엔진 버전 폴더". 전역 OMO, 패키지 이름, 환경 변수, 경로, API 필드는 그대로입니다. 동작과 호환성 변화는 없습니다(개선 148).
- 엔진: 사용자가 예전 차례에 붙인 이미지를 모델 요청마다 다시 보내지 않습니다. 전에는 Claude 모델이 그 이미지를 새 첨부(`[Image: source: …/images/N.png]`)로 읽었습니다. 이미지를 보낸 차례 안에서는 모델이 이미지를 그대로 봅니다. 그 뒤 차례에서는 "이미 본 이미지"라는 안내만 받습니다. 엔진 패치 리비전이 `5.1.35-zgw.2`로 올라가므로 운영 반영은 게이트웨이 업데이트(새 엔진 폴더 빌드와 교체 포함)가 필요합니다(버그 150).
- 수정(버그 136): 뮤테이션 시험의 프로세스 트리 끝내기(`killTree`·`killGroup`)를 변이 대상이 아닌 안전 모듈로 옮겼습니다. 신호는 이 프로세스의 직접 자식과 그 자손에만 갑니다. pid 0·1, 자기 자신, 자기 조상에는 어떤 변이에서도 신호가 가지 않습니다. 개발용 시험만 바뀌고 운영 동작은 같습니다.
- 수정(버그 141): 빌드 잠금 시험 프로세스가 SIGKILL·시간 초과로 죽어도 감독 프로세스가 build.sh, 가짜 docker, `zgw-build-lock-*` 임시 폴더를 정리합니다. 개발용 시험만 바뀌고 운영 동작은 같습니다.
- 문서: 패치 예정 노트에 버그 150(OMO의 Claude 에이전트가 예전 첨부 이미지를 새 요청마다 다시 붙임)을 기록했습니다.
- 에이전트 규칙: 공통 규칙 16(mass-ulw 활용)을 추가했습니다. 여러 항목이나 단계 의존이 있는 작업은 mass-ulw로 하위 작업을 나눠 병렬로 돌리고, 같은 파일은 동시에 고치지 않으며, 무거운 명령은 프로젝트나 설치 규칙의 동시 실행 상한을 지킵니다. 새 세션부터 적용되고 이전 작업은 필요 없습니다(개선 149).
- 웹: 버튼 설명과 단축키 안내 툴팁을 페이지가 직접 그립니다. 브라우저가 `title` 툴팁을 보이지 않아도 마우스를 올리거나 키보드로 포커스하면 보입니다(버그 90). 설정 "정리" 목록에서 "…"로 잘린 이름과 설명에 마우스를 올리면 전체 내용을 보입니다(개선 143). 터치 기기의 확인 방법은 아직 없습니다. 호환성 변화와 이전 작업은 없습니다.
- 문서: 패치 예정 노트 개선 148의 미정 두 개를 사용자 결정으로 바꿨습니다(문서의 게이트웨이 OMO 표기도 모두 "엔진", "OMO 기반" 설명 없음). 코드 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트 개선 148에 사용자 결정(CLI 출력도 "엔진"으로 바꿈)과 관련 문서를 함께 고친다는 범위를 적었습니다. 코드 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 개선 148(웹·앱 화면의 "OMO" 표기를 "엔진"으로 정리, 바꿀 위치 목록 포함)을 기록했습니다. 코드 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 개선 142(웹 설정 "정리" 목록 전체 선택), 개선 143(웹 설정 "정리" 목록의 말줄임 글자 hover 툴팁, 버그 90과 연결), 개선 144(main 세션 교체 기준 재정의: 시간 48시간, 강제 10MB 또는 압축 10회), 개선 145(작업 상태 카드 hover 상세의 말줄임 없애기: 최대 4줄 높이와 세로 스크롤)를 기록했습니다. 코드 동작은 바뀌지 않습니다.

## 0.8.0-beta.4 - 2026-10-20

main 세션 교체(버그 72·86), 업데이트 직후 세션 멈춤(버그 134·131), 사용자 매뉴얼(개선 138), 설치 뒤 setup 안내(개선 132), 문서 영어화·최신화(개선 94), 뮤테이션 시험 정리(버그 133·137)를 출하하는 릴리스입니다. 버전: `package.json`과 Android `versionName` `0.8.0-beta.4`, Android `versionCode` 23. OMO 고정 버전은 그대로 `src/engine/compat.json`의 OMO `5.1.35` / senpi `2026.10.16`입니다. npm `zigmini@0.8.0-beta.4`(dist-tag `latest`)로 발행합니다.

- 사용자에게 달라지는 점:
  - main 세션이 다시 교체됩니다. eval·memory·task 같은 도구를 쓴 main도 나이 교체와 "새 세션" 교체를 합니다. 끝나지 않은 작업과 받은편지함 결정은 새 세션으로 넘어갑니다(버그 72·86).
  - 업데이트 직후 작업·main 세션이 `session_held` 거절로 멈추지 않습니다. 업데이트 직후 첫 main 메시지도 오류로 끝나지 않습니다(버그 134·131).
  - 웹 설정의 "매뉴얼" 버튼과 앱 연결 화면(상태 태그를 눌러 여는 화면)의 "매뉴얼" 버튼으로 사용자 매뉴얼을 봅니다(개선 138). 앱 버튼은 새 APK가 필요합니다.
  - `bun add -g zigmini` 뒤 `zigmini setup`을 마치기 전에 다른 명령을 실행하면 먼저 setup을 안내합니다(개선 132).
  - npm 페이지와 설치본의 README가 영어가 되고, 한국어 판 `README.ko.md`도 패키지에 들어갑니다(개선 94).
  - 개발용 `bun run test:mutation`이 프로세스와 임시 폴더를 남기지 않고, 시스템 파일을 지울 수 없습니다(버그 133·137). 운영 동작은 바뀌지 않습니다.
- 호환성과 이전:
  - OMO 엔진, DB 스키마, 권한 안내문은 바뀌지 않습니다. 이전 작업은 필요 없습니다.
  - 새 앱을 옛 게이트웨이에 붙이면 매뉴얼 화면에 "이 게이트웨이 버전에는 매뉴얼이 없습니다"가 보입니다. 옛 앱은 새 게이트웨이와 그대로 동작합니다.
  - 0.8.0-beta.3 APK와 같은 서명 키로 서명하므로 앱을 지우지 않고 위에 설치합니다.
- 검증: 릴리스 트리(dev `4eb76f9` + 버전 커밋)에서 CI와 같은 검사(`bun run test:all`: `tsc --noEmit`, 단위, 계약. `ZGW_*`·`ZIGMINI_*` 변수를 뺀 환경, OMO 5.1.35-zgw)와 `./android/build.sh test`, `bun run test:mutation`, 릴리스 APK 빌드, `scripts/release-pack.ts`(비밀 값 검사, 개인 문자열 검사, 패키지 모양 검사)를 이 맥에서 돌렸습니다. GitHub Actions 무료 시간이 11월 1일까지 없어 이번 한 번은 이 로컬 결과로 PR CI를 대신합니다(사용자 허가). 명령·통과 수·커밋 SHA·시각은 PR 코멘트와 GitHub Pre-release 본문에 적습니다.
- 0.8.0-beta.4의 알려진 문제:
  - 뮤테이션 감시 테스트가 변이를 잡지 못하는 빈틈이 남아 있습니다(버그 115·120·123·128·130·135). 운영 동작 결함은 확인되지 않았습니다.
  - 개발용 시험의 문제가 남아 있습니다: 변이 실행기의 위험 변이(버그 136), 변이 실행기 시험의 시간 상한 여유 부족(버그 140), 빌드 잠금 시험이 남기는 가짜 docker 프로세스(버그 141). 운영 동작에는 영향이 없습니다.
  - 필수 질문에서 멈춘 세션은 무중단 업데이트 때 바로 옮겨지지 않습니다(개선 77의 남은 것).
  - 버그 119의 개선량은 폰에서 아직 재지 않았습니다.
  - 패치 예정 노트의 버그 95·97과 개선 129는 아직 고치지 않았습니다.

- 문서(배포 전 확인): 운영 문서(`docs/operator.md`, `docs/operator.ko.md`)의 "작업 중인 세션 유지" 절을 버그 72·86 수정 뒤의 교체 규칙에 맞췄습니다. Android README 두 판의 기능 목록에 매뉴얼 버튼을 더했습니다. 코드 동작은 바뀌지 않습니다.
- 개선 138: 사용자 매뉴얼(`docs/manual.ko.md`, 영어 `docs/manual.md`)을 더했습니다. 화면 구성, 모든 웹 단축키, 앱 동작, 질문·업데이트 흐름, 자주 묻는 문제를 담습니다. 웹은 설정 창의 "매뉴얼" 버튼, 앱은 상태 태그를 눌러 여는 연결 화면의 "매뉴얼" 버튼으로 봅니다(한국어 먼저, 영어로 전환 가능). 게이트웨이는 읽기 전용 `GET /api/manual?lang=ko|en`을 웹 포트와 앱 포트(기기 인증)에 둡니다. 새 앱을 옛 게이트웨이에 붙이면 "이 게이트웨이 버전에는 매뉴얼이 없습니다"를 보입니다. 이전 작업은 필요 없습니다.
- 문서: 패치 예정 노트에 버그 140(`mutation-runner.test.ts` 변이 실행이 파일당 상한 300초에 가까워 부하가 있으면 시간 초과)를 더했습니다. 코드는 바꾸지 않았고 사용자 동작도 바뀌지 않습니다.
- 버그 137: 변이 실행기의 뮤테이션 시험이 더는 시스템 파일을 지울 수 없습니다. 감독 스크립트와 임시 폴더 삭제를 변이 대상이 아닌 별도 파일(`test/fixtures/mutation-supervisor.pl`, `test/fixtures/mutation-safe.ts`)로 옮겼고, `/tmp`·`/var/folders` 아래 `zgw-mutant-*` 폴더만 지웁니다. 실행기 뮤테이션 스위트는 임시 HOME·PATH·BUN_INSTALL 안에서 돕니다. 2026-10-19 개발 중 한 변이가 bun 실행 파일을 지웠고, Homebrew 캐시의 같은 1.4.2로 복구했습니다. 운영 게이트웨이 동작은 바뀌지 않습니다.
- 버그 133: 개발용 `bun run test:mutation`과 변이 실행기 감시 시험이 부모가 죽거나 시간 초과로 끝나도 자식 프로세스와 임시 폴더를 남기지 않습니다. 자식마다 감독 프로세스(perl)를 두어, 부모의 stdin 파이프가 닫히면 자식 트리를 끝내고 임시 폴더를 지웁니다. 자식의 TMPDIR은 지울 수 있는 임시 폴더(`zgw-mutant-tmp-*`, 파일마다 `zgw-mutant-run-*`)로 돌립니다. 버그 121의 판정과 상한은 그대로입니다. 운영 게이트웨이 동작은 바뀌지 않습니다. 패치 예정 노트에 버그 136(`killTree`의 `&&` → `||` 변이 위험)을 더했습니다.
- 버그 72·86: main 세션이 다시 교체됩니다. 브리지 교체 준비 확인은 eval·memory·task 같은 도구를 쓴 기록만으로 더는 거부하지 않고, 결과가 없는 도구 호출과 살아 있는 비동기 일(하위 작업, 분리된 eval 셀, 백그라운드 터미널, monitor)만 기다립니다. 나이 교체(6시간, 20분 조용)와 "새 세션" 교체는 이제 main 턴과 main의 열린 대화상자·질문만 기다리고, 끝나지 않은 작업·보고하지 않은 작업 결과·받은편지함 결정은 새 세션으로 넘깁니다(인계 메모, `ZGW_WORK_STATE`, 작업 알림 한 번, 열린 기다림은 받은편지함 이어서 답하기). `/api/health`의 `rotation`도 같은 기준으로 막는 것만 보입니다. 업데이트 잠금 조건과 50MB·압축 10회 강제 교체는 그대로입니다. 게이트웨이 업데이트로 반영되고(브리지 코드 포함), 이전 작업은 필요 없습니다.
- 버그 131 수정: 재시작 직후 main의 첫 세션 열기가 이전 OMO 호스트의 점유로 `session_held` 거절을 받으면, 이제 최대 60초 다시 시도합니다. 그래서 업데이트나 재시작 직후 첫 main 메시지가 오류로 끝나지 않고, 계약 테스트 `update-restart-continuity`가 가끔 실패하던 문제가 없어집니다. 버그 134와 같은 수정입니다. 설정 변경이나 이전 작업은 필요 없습니다.
- 버그 134 수정: 업데이트(무중단 세대 교체)로 게이트웨이가 다시 뜰 때, `config.env`의 `ZGW_OMO_URL`이 이 맥의 슬롯 a 브리지를 가리켜도 `run/runtime-slots.json`의 모든 세대에 연결합니다. 그래서 이전 세대가 쥔 세션을 새 세대에 열다 `session_held`로 거절되어 작업·main 세션이 다음 명령까지 이어지지 않던 문제(두 번에 한 번 업데이트)가 없어집니다. 세션 열기는 `session_held`도 최대 60초 다시 시도합니다. 다른 OMO를 가리키는 `ZGW_OMO_URL`(Docker, 시험)은 지금처럼 한 세대만 씁니다. 설정 변경이나 이전 작업은 필요 없습니다.
- 문서(개선 94): 사용자·공개용 문서 4개(`README.md`, `docs/operator.md`, `docs/second-mac-check.md`, `android/README.md`)를 영어 기본으로 바꾸고, 한국어 판을 같은 폴더의 `.ko.md`로 두었습니다. 각 파일 첫 줄에서 다른 언어 판으로 갑니다. npm 페이지와 설치본의 `README.md`가 영어가 되고, 한국어 `README.ko.md`도 패키지에 들어갑니다. 한국어 절 링크는 `.ko.md`로 옮겼습니다. 오래된 내용(옛 예시 버전, setup 단계, 명령 표, 업데이트 거절 조건, 앱 등록·업데이트, 무중단 업데이트 설명, OMO 버전)도 현재 코드에 맞춰 두 판 모두 고쳤습니다. 코드 동작과 호환성은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 135(migrate-run 끝난 결과 읽기의 논리 조건 변이를 감시 테스트가 잡지 못함)를 더했습니다. 코드는 바꾸지 않았고 사용자 동작도 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 133(변이 실행기 감시 테스트가 CPU 100%로 도는 고아 `bun test` 프로세스와 임시 폴더를 남김)을 더했습니다. 원인은 추정이고 코드는 바꾸지 않았습니다. 사용자 동작은 바뀌지 않습니다.
- 개선 132: npm 설치에서 `zigmini setup`을 마치기 전에는 `zigmini`(인자 없음), `start`, `stop`, `restart`, `status`, `doctor`, `pair`, `update`가 먼저 "아직 설치를 마치지 않았습니다. 먼저 `zigmini setup`을 실행하세요."를 보입니다. 도움말 맨 위에도 같은 안내가 있습니다. Bun 1.4가 `bun add -g`의 postinstall을 막아서 설치 스크립트는 넣지 않았습니다. 명령 동작과 종료 코드는 그대로이고, 이전 작업은 필요 없습니다.
- 문서: 패치 예정 노트에 버그 134(업데이트 세대 교체 직후 세션 열기가 `session_held`로 거절되면 다시 시도하지 않아 작업 세션이 약 25분 이어지지 않음)를 더했습니다. 0.8.0-beta.3 업데이트에서 관찰했습니다. 코드는 바꾸지 않았고 사용자 동작도 바뀌지 않습니다.
## 0.8.0-beta.3 - 2026-10-19

앱 렉(버그 119), 작업 질문 답 불가(버그 127), 뮤테이션 검사 멈춤(버그 121), 공통 규칙 15번(개선 126)을 출하하는 릴리스입니다. 버전: `package.json`과 Android `versionName` `0.8.0-beta.3`, Android `versionCode` 22. OMO 고정 버전은 그대로 `src/engine/compat.json`의 OMO `5.1.35` / senpi `2026.10.16`입니다. npm `zigmini@0.8.0-beta.3`(dist-tag `latest`)로 발행합니다.

- 사용자에게 달라지는 점:
  - main이 답하는 동안 Android 앱이 덜 버벅입니다(버그 119). 새 APK와 게이트웨이 업데이트가 모두 필요합니다.
  - 작업이 올린 확인함 질문에 업데이트 뒤에도 답할 수 있습니다(버그 127). 권한 질문은 지금처럼 재확인·새 승인 요청만 받습니다.
  - 공통 에이전트 규칙 15번: main이 오래 걸리는 작업의 기록이 30분 넘게 멈추면 직접 확인합니다(개선 126). 업데이트 뒤 새 세션부터 적용됩니다.
  - 개발용 `bun run test:mutation`이 시간 상한 안에 끝납니다(버그 121). 운영 동작은 바뀌지 않습니다.
- 호환성과 이전:
  - OMO 엔진, DB 스키마, 권한 안내문은 바뀌지 않습니다. 이전 작업은 필요 없습니다.
  - 옛 앱과 새 게이트웨이, 새 앱과 옛 게이트웨이를 섞어도 동작합니다(버그 119).
  - 0.8.0-beta.2 APK와 같은 서명 키로 서명하므로 앱을 지우지 않고 위에 설치합니다.
  - 공통 규칙 파일의 변경은 업데이트 뒤 새 세션부터 적용됩니다.
- 검증: 릴리스 트리(dev `10687a1` + 버전 커밋)에서 CI와 같은 검사(`bun run test:all`: `tsc --noEmit`, 단위, 계약. `ZGW_*`·`ZIGMINI_*` 변수를 뺀 환경, OMO 5.1.35-zgw)와 `./android/build.sh test`, `bun run test:mutation`, 릴리스 APK 빌드, `scripts/release-pack.ts`(비밀 값 검사, 개인 문자열 검사, 패키지 모양 검사)를 이 맥에서 돌렸습니다. GitHub Actions 무료 시간이 11월 1일까지 없어 이번 한 번은 이 로컬 결과로 PR CI를 대신합니다(사용자 허가). 명령·통과 수·커밋 SHA·시각은 PR 코멘트와 GitHub Pre-release 본문에 적습니다.
- 0.8.0-beta.3의 알려진 문제:
  - 버그 119의 개선량은 폰에서 아직 재지 않았습니다.
  - 뮤테이션 감시 테스트가 변이를 잡지 못하는 빈틈이 남아 있습니다(버그 120·123·128·130). 운영 동작 결함은 확인되지 않았습니다.
  - eval, memory, task 같은 도구를 쓴 main 세션은 나이 교체가 계속 막힙니다(버그 86의 나머지).
  - 필수 질문에서 멈춘 세션은 무중단 업데이트 때 바로 옮겨지지 않습니다(개선 77의 남은 것).
  - 계약 테스트 `update-restart-continuity`가 가끔 실패합니다(버그 131). 릴리스 검사의 `test:all`에서 1번 실패했고, 같은 파일만 다시 돌리면 5번 모두 통과했습니다. 업데이트·재시작 직후 main의 첫 메시지가 답 없이 끝날 수 있는지는 확인하지 않았습니다(추정).
  - 패치 예정 노트의 버그 95·97·115와 개선 129는 아직 고치지 않았습니다.

- 테스트 도구(버그 121): `bun run test:mutation`이 끝나지 않는 일을 막았습니다. 명령은 `scripts/mutation-run.ts`이고, 테스트 파일마다 별도 프로세스와 300초 상한, 전체 1800초 상한을 둡니다. 공용 잠금은 실패·중단 때도 풀립니다. 변이마다 감시 테스트를 자식 프로세스에서 돌리고 상한(기본 10초)에 걸리면 '잡힘(timeout)'으로 셉니다. 대조 실행은 상한의 1/10 안에 통과해야 합니다. 새 스위트는 감시 모듈에서 `load(src, root)`를 내보냅니다. 전체 뮤테이션 실행은 같은 시드에서 약 7% 느려졌습니다(스위트 71개 424초 → 약 454초). 운영 동작은 바뀌지 않습니다. 문서: 패치 예정 노트에 버그 130(업데이트 이관 반복문의 마감 경계 조건 변이 2개 생존)을 더했습니다.
- 수정(버그 127): 작업이 올린 확인함 질문이 업데이트 세대 교체 뒤에도 답할 수 있습니다. 대기하지 않는 질문(waitForAnswer false)의 엔진 대기가 끝나면 '답하고 이어가기'가 남고, 재확인 차례가 교체 없이 끝난 일반 질문도 '답하고 이어가기'를 허용합니다. 브리지는 작업 보고의 JSON 문자열 `details`를 객체로 풀고, 게이트웨이는 재확인 명령에 대한 질문 보고의 `details`가 교체 객체가 아니면 400(`invalid_replacement_details`)으로 거절합니다. 권한 질문은 지금처럼 재확인·새 승인 요청만 허용합니다. 호환성: 기존 결정은 그대로이고, 이전 작업은 필요 없습니다.
- 문서: 패치 예정 노트에 개선 129(게이트웨이 1개당 등록 기기 최대 3대 제한)를 더했습니다. 4번째 기기의 등록을 모든 등록 경로에서 거절하고, 기존 연결을 끊어야 새 기기를 연결할 수 있다고 안내합니다. 미착수이고 코드는 바꾸지 않았습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 127을 더했습니다. 작업이 올린 확인함 질문(waitForAnswer false)이 업데이트 세대 교체 뒤 '다시 확인'만 남고, 재확인의 교체 보고는 `details`가 JSON 문자열이면 조용히 무시되어 사용자가 답할 수 없습니다(운영 0.8.0-beta.2, 결정 49206f84). 확인된 원인 두 가지와 해결안을 적었고, 코드는 바꾸지 않았습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트 버그 121(로컬 `bun run test:mutation`이 끝나지 않음)에 확인된 원인과 해결안을 더했습니다. 원인은 `open_session` 문장을 지운 변이가 만든 동기 무한 반복입니다. 공용 변이 실행기는 변이를 같은 프로세스에서 돌리므로 bun 테스트 상한(이벤트 루프 타이머)이 반복을 끊지 못합니다. 해결안은 스위트·전체 실행의 시간 상한과 변이별 자식 프로세스이고, 코드는 바꾸지 않았습니다. 사용자 동작은 바뀌지 않습니다.
- 버그 119 수정: main이 답하는 동안 Android 앱이 버벅이던 문제를 줄였습니다. 앱은 `thinking.delta`를 버리고, 답 조각(`message.delta`)을 64ms씩 모아 한 번에 반영하며, 이때 질문 카드·확인함 연결을 다시 계산하지 않고, 스트리밍 답의 마크다운은 마지막 줄만 다시 처리합니다. 게이트웨이는 앱 연결(hello client `android`)에 `thinking.delta`를 보내지 않습니다. 웹은 그대로입니다. 최종 답, 메시지 순서, 카드 표시는 같습니다. 옛 앱·옛 게이트웨이와 섞여도 동작합니다. 효과를 보려면 새 APK와 npm 발행·운영 업데이트가 필요합니다.
- 문서: 패치 예정 노트에 버그 128(세션 경로 재시도 마감 조건의 변이를 감시 테스트가 잡지 못함)를 더했습니다. 코드는 바꾸지 않았고 사용자 동작도 바뀌지 않습니다.
- 패키지 공통 에이전트 규칙(`assets/agent/gateway-rules.md`)에 15번 규칙을 더했습니다(개선 126). main은 오래 걸리는 작업의 세션 기록이 30분 넘게 바뀌지 않으면 깨어나는 감시를 걸고, "기다리는 중" 보고를 믿기 전에 마지막 기록 시각과 프로세스를 확인합니다. 업데이트 뒤 새 세션부터 적용됩니다. 코드와 호환성은 바뀌지 않습니다.

## 0.8.0-beta.2 - 2026-10-19

확인함 질문과 main의 대기(버그 124·93·85·91·125), 업데이트·재시작 뒤 이어가기(버그 118·108), 공개 패키지의 개인 정보 제거(버그 116), OMO 5.1.35 이전(개선 122)을 출하하는 릴리스입니다. 버전: `package.json`과 Android `versionName` `0.8.0-beta.2`, Android `versionCode` 21. OMO 고정 버전은 `src/engine/compat.json`의 OMO `5.1.35` / senpi `2026.10.16`입니다. npm `zigmini@0.8.0-beta.2`(dist-tag `latest`)로 발행합니다.

- 사용자에게 달라지는 점:
  - main이 확인함에 질문을 올려도 멈추지 않습니다. 답을 기다리는 동안 보낸 채팅을 바로 처리하고, 나중에 고른 답도 main에 갑니다(버그 124, 93).
  - 확인함에서 한 질문의 선택이 다른 질문의 선택을 지우지 않습니다. 교체 질문의 선택지가 Android에서도 보입니다(버그 85, 125).
  - 확인함의 '상태 확인'·답·삭제가 보내는 내부 명령이 채팅에 보이지 않습니다(버그 91).
  - 업데이트나 브리지 재시작 뒤 main의 첫 메시지가 오류로 끝나지 않습니다. 재시작으로 끊긴 작업은 10분을 기다리지 않고 바로 이어집니다(버그 118, 108).
  - 답을 기다리는 질문이 있으면 업데이트를 시작하지 않고, 먼저 확인함에서 답하라고 안내합니다.
  - npm 설치의 `/version`이 빌드 커밋을 보입니다(버그 111).
  - 게이트웨이가 쓰는 OMO가 5.1.35로 바뀝니다(개선 122).
  - Android(새 APK): 복사 안내가 한 번만 나오고(버그 84), 연결 관리 화면에 버전이 보이고(개선 114), 작업 상태창의 지그가 조금 더 선명합니다(개선 36).
- 호환성과 이전:
  - 0.8.0-beta.1에서 이 버전으로 가는 업데이트는 OMO 엔진을 바꿉니다. 업데이트 중 진행 중인 턴이 끊길 수 있습니다. 엔진 설치에 실패하면 이전 `5.1.30-zgw`로 되돌립니다. 라이선스·권한 동의는 다시 묻지 않습니다.
  - 업데이트 API에 거절 코드 `409 pending_questions`가 늘었습니다. 이전 앱·CLI는 서버 문구를 그대로 보입니다.
  - 운영자 닉네임을 정하지 않은 설치는 "나"로 보입니다(버그 116).
  - main 지시문과 에이전트 규칙 파일의 변경은 브리지 재시작이나 업데이트 뒤 새 세션부터 적용됩니다.
  - DB 스키마와 권한 안내문은 바뀌지 않습니다. 0.8.0-beta.1 APK와 같은 서명 키로 서명하므로 앱을 지우지 않고 위에 설치합니다.
  - 개인 정보가 남아 있는 이전 발행본 0.7.0-beta.16·0.7.0-beta.17·0.8.0-beta.1은 이 버전을 발행한 뒤 npm에서 지웁니다(사용자 결정).
- 검증: 릴리스 트리(dev `fa1bbcc` + 버전 커밋)에서 CI와 같은 검사(`bun run test:all`: `tsc --noEmit`, 단위, 계약. 작업 세션의 `ZGW_*`·`ZIGMINI_*` 변수를 뺀 환경, 버그 97 우회)와 `./android/build.sh test`, 릴리스 APK 빌드, `scripts/release-pack.ts`(비밀 값 검사, 개인 문자열 검사, 패키지 모양 검사)를 이 맥에서 돌렸습니다. GitHub Actions 무료 시간이 11월 1일까지 없어 이번 한 번은 이 로컬 결과로 PR CI를 대신합니다(사용자 허가). 명령·통과 수·커밋 SHA·시각은 PR 코멘트와 GitHub Pre-release 본문에 적습니다. 뮤테이션 감시 테스트는 각 단위 작업이 dev 머지 전에 새 무작위 시드로 돌렸고, 이 버전 커밋은 코드를 바꾸지 않아 다시 돌리지 않았습니다.
- 0.8.0-beta.2의 알려진 문제:
  - Android 앱이 답을 받는 동안 화면이 버벅일 수 있음(버그 119), 다음 배포에서 수정.
  - eval, memory, task 같은 도구를 쓴 main 세션은 나이 교체가 계속 막힙니다(버그 86의 나머지).
  - 필수 질문에서 멈춘 세션은 무중단 업데이트 때 바로 옮겨지지 않습니다(개선 77의 남은 것).
  - 개선 36의 흰 점 감소량은 형님 화면 확인 뒤 조정할 수 있습니다.
  - 패치 예정 노트의 버그 95·97·115·120·121·123은 아직 고치지 않았습니다.

- 수정(버그 124, 버그 93 관련): main은 확인함 질문을 올린 뒤에도 멈추지 않습니다. 필수 질문(`waitForAnswer: true`)이어도 게이트웨이가 OMO 대기를 바로 끝내고 질문을 확인함에 열어 둡니다. 그동안 보낸 채팅은 바로 처리됩니다. 나중에 고른 답은 거절되지 않고 질문·답과 함께 main에 사용자 메시지로 갑니다. 필수 질문은 시간 초과로 사라지지 않습니다. 작업 세션의 필수 질문은 지금처럼 그 작업만 멈춥니다. 공통 규칙 1·3번과 main 지시문도 바꿨습니다(지시문은 브리지 재시작 뒤 새 세션부터). 확인함에는 "답변 대기"로 보입니다(웹, 새 APK).
- 수정(버그 125): main이 재확인에 보고한 교체 질문을 게이트웨이가 `ask_user_question` 카드와 같은 모양(질문 id, 제목, `detail`, `options`)으로 저장합니다. Android 확인함에서도 선택지가 보입니다. 이미 저장된 id 없는 교체 질문은 바뀌지 않습니다.
- 수정(버그 86 일부): main 세션 교체 준비 확인이 끝난 `ask_user_question` 기록 때문에 교체를 막지 않습니다(브리지 재시작 필요). sweep의 세션 교체가 실패하면 30분 뒤에 다시 시도하고, 같은 실패 로그는 한 번만 남깁니다. eval 같은 다른 도구 기록이 나이 교체를 막는 문제는 남아 있습니다.
- 문서: 패치 예정 노트에 버그 123(버그 118 수정의 재시도 대기시간 조건 변이 하나를 뮤테이션 감시 테스트가 잡지 못함, 시드 1939046677)을 추가했습니다. 운영 동작 영향은 확인되지 않았습니다.
- 변경: 게이트웨이가 쓰는 OMO를 5.1.30(senpi 2026.10.11)에서 5.1.35(senpi 2026.10.16)로 올렸습니다. 게이트웨이 패치(공유 인증, 질문 권한, 답 대기 질문과 재시작 뒤 다시 묻기 등)는 모두 새 버전에 이식했습니다(`omo-5.1.35-gateway-port`). 웹 설정의 "업데이트"나 `zigmini update`가 새 OMO를 내려받아 패치하고 `omo/current`를 바꿉니다. 실패하면 이전 `5.1.30-zgw`로 되돌립니다. 라이선스·권한 동의는 다시 묻지 않습니다. 엔진을 바꾸므로 업데이트 중 진행 중인 턴이 끊길 수 있습니다.
- 문서: 패치 예정 노트에 버그 121(로컬 `bun run test:mutation`이 끝나지 않을 수 있음, 원인 조사 예정)을 추가했습니다. 운영 동작 영향은 없습니다.
- 수정(버그 118): 브리지가 다시 뜬 직후 이전 OMO 호스트가 세션 파일을 아직 쥐고 있으면, 게이트웨이가 `session_path_in_use`를 받고 최대 60초 동안 OMO가 알려 준 간격(기본 2초)으로 세션을 다시 엽니다. 업데이트나 브리지 재시작 뒤 main 대화의 첫 메시지가 오류로 끝나지 않습니다. 다른 호스트의 점유는 빼앗지 않습니다. 호환성 영향은 없습니다.
- 문서: 패치 예정 노트에 버그 120(업데이트 대상 확인의 뮤테이션 감시 테스트가 엔진 리비전 조건의 변이 하나를 잡지 못함, 시드 2065263559)을 추가했습니다. 운영 동작 영향은 확인되지 않았습니다.
- 변경(개선 117): 패키지 공통 에이전트 규칙(`assets/agent/gateway-rules.md`)에서 개발 방식에 속한 세 항목(무거운 명령 공용 잠금, 모르는 버그 기록·알림, 배포 순서와 단계별 허가)을 빼서 14개가 되었습니다. 공개 설치의 에이전트는 이 세 규칙을 받지 않습니다. 필요한 설치는 `~/.zigmini/rules.md`에 직접 씁니다. 호환성 영향은 없습니다.
- 문서: 패치 예정 노트에 버그 119(Android 앱이 스트리밍 이벤트 하나마다 메인 스레드에서 상태 전체를 다시 계산해 화면이 버벅일 수 있음)를 추가했습니다. 코드·운영 동작은 바뀌지 않았습니다.
- 수정(버그 108): 업데이트나 브리지 재시작으로 모델 호출이 끊긴 작업에 작업 감시자가 재연결 직후 상태 보고를 요청합니다. 그런 작업이 약 10분 동안 멈춰 있지 않고 바로 이어집니다. 끊기기 전에 이미 멈춰 있던 작업은 지금처럼 10분 뒤에 요청합니다. 호환성 영향은 없습니다.
- 수정(버그 111): npm 설치의 `/version`이 빌드 커밋을 보입니다. `scripts/release-pack.ts`가 태그 커밋 SHA만 담은 `assets/build.json`을 패키지에 넣고, 게이트웨이는 `ZGW_BUILD_SHA`가 없을 때 그 값을 읽습니다. Docker와 checkout 설치의 표시는 바뀌지 않습니다. 다음 npm 발행부터 적용됩니다.
- 수정(버그 84): Android 13 이상에서는 채팅 글 복사와 작업 카드 "ID 복사" 때 앱이 자체 안내를 보이지 않아, 시스템 안내 하나만 나옵니다. Android 13 미만은 지금처럼 앱 안내를 보입니다. 새 APK를 설치해야 적용됩니다.
- 개선(36): Android 작업 상태창의 지그 파티클에서 가장 밝은 흰 점의 15%를 그리지 않아 지그가 조금 더 선명하게 보입니다. 다른 점, 궤도, 움직임은 그대로입니다. 감소량은 형님 화면 확인 뒤 조정할 수 있습니다. 새 APK를 설치해야 적용됩니다.
- 업데이트: 확인함에 답을 기다리는 질문(확인 필요 상태, main과 작업 모두)이 있으면 게이트웨이가 업데이트 요청을 409 `pending_questions`로 거절하고 업데이트를 시작하지 않습니다(`--force`도 거절, 개선 77 사용자 결정 2026-10-18). 웹 설정 업데이트 영역과 Android 버전 알림은 버튼을 막고 "답을 기다리는 질문이 N개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다."와 "확인함 열기" 버튼을 보이며, 질문에 모두 답하면 열린 화면에서 바로 다시 동작합니다. `zigmini update`는 같은 문구와 질문 제목을 출력합니다. 업데이트가 시작된 뒤 생긴 질문은 지금처럼 이전 세대에 남습니다. API에 거절 코드 하나가 늘었고, 이전 앱·CLI는 서버 문구를 그대로 보입니다.
- 문서: 패치 예정 노트에 버그 118(계약 테스트 `update-restart-continuity`가 업데이트 뒤 main 세션을 다시 열지 못해 가끔 실패함, `session_path_in_use`)을 추가했습니다. 운영 동작 영향은 확인되지 않았습니다.
- 기능: 브리지가 main·작업 세션 지시문 뒤에 패키지 공통 규칙(`assets/agent/gateway-rules.md`)과 설치별 규칙(`~/.zigmini/rules.md`)을 붙입니다. 새 세션부터 적용되고, `zigmini setup`은 `rules.md`가 없을 때만 빈 파일(설명 주석)을 만듭니다. 운영 문서와 `AGENTS.md`의 Docker 운영 배포 설명을 npm 방식(`zigmini update`, launchd, `~/.zigmini`)으로 바꿨습니다. 호환성 영향은 없습니다(개선 117).
- 문서: 패치 예정 노트에 버그 115(개선 77의 뮤테이션 감시 테스트가 세대 라우터의 변이 하나를 잡지 못함, 시드 1627216342)를 추가했습니다. 운영 동작 영향은 없습니다.
- 수정(버그 93): 질문과 무관한 채팅 한 줄이 main의 질문을 '현재 상황 확인' 전용 상태로 바꾸지 않습니다. 확인함에서 고른 답이 409로 버려지지 않고 main에 갑니다. main의 선택 질문(select 등)과 권한 요청은 지금처럼 채팅 뒤 재확인이 필요합니다. 이미 재확인 상태가 된 main 질문도 다시 답할 수 있습니다. 호환성 영향은 없습니다.
- 수정(버그 91): 확인함의 '상태 확인'·답·삭제가 main에 보내는 내부 명령(`ZGW_DECISION_COMMAND`)이 웹·Android 채팅, 웹의 '마지막으로 보낸 메시지' 줄, 작업 상태창의 사용자 신호에 나타나지 않습니다. 웹 이벤트 패널에는 그대로 보입니다. 이미 저장된 기록도 숨겨집니다. main에 가는 내용은 바뀌지 않습니다. Android는 새 APK를 설치해야 적용됩니다.
- 수정(버그 85): main이 질문 id 없이 보고한 대체 질문에 게이트웨이가 `q1`, `q2`처럼 고유 id를 붙입니다. 웹·앱에서 한 질문의 선택이 다른 질문의 선택을 지우지 않고, 답을 보낼 수 있습니다. id가 이미 있는 질문은 바뀌지 않습니다. 이미 저장된 id 없는 질문은 바뀌지 않습니다.
- 개선(114): Android에서 연결 상태("omo 연결됨")를 짧게 누르면 열리는 게이트웨이 연결 관리 화면에 앱 버전 이름·번호와 활성 게이트웨이 버전을 보입니다. 길게 눌러 여는 앱 버전 화면은 그대로입니다. 새 APK를 설치해야 적용됩니다.
- 수정(버그 116): 공개 npm 패키지에서 운영자 닉네임 기본값(이제 "나"), 내부 OMO 검증 문서, 이 맥 운영 스크립트·도구, `CHANGELOG.md`를 뺐습니다. 발행 전 검사에 개인 문자열 검사(`scripts/private-strings.ts`, 솔트 해시와 이 맥 전용 목록, APK 문자열 포함)를 넣어 발견되면 `release-pack`이 실패합니다. 호환성: 닉네임을 정하지 않은 설치는 "나"로 보입니다. 이미 발행된 0.7.0-beta.16·0.7.0-beta.17·0.8.0-beta.1에는 그대로 남아 있습니다.
- 문서: 패치 예정 노트에 개선 114(Android 앱 버전 정보를 연결 상태 짧게 누르기 화면인 게이트웨이 연결 관리로 옮기기)를 추가했습니다. 앱 동작은 아직 바뀌지 않습니다. 호환성 영향은 없습니다.

## 0.8.0-beta.1 - 2026-10-18

무중단 업데이트(개선 77)를 처음 넣은 0.8.0의 첫 beta 릴리스입니다. 메시지 전송 지연(버그 99)과 재연결 때의 멈춤(버그 113), npm 설치의 시작·업데이트·이전 문제(버그 98·100~105, 개선 107의 남은 한계), 엔진 패치 리비전(버그 109)을 함께 출하합니다. 버전: `package.json`과 Android `versionName` `0.8.0-beta.1`, Android `versionCode` 20. npm `zigmini@0.8.0-beta.1`(dist-tag `latest`)로 발행합니다.

- 사용자에게 달라지는 점:
  - main이 쉬는 동안 메시지를 보내도 약 10초씩 늦지 않습니다. 웹·앱 응답과 `/api/health`가 막히지 않습니다(버그 99).
  - 게이트웨이가 OMO에 다시 연결될 때 수 초~수십 초씩 멈추지 않습니다(버그 113).
  - 다음 업데이트부터 무중단으로 바뀝니다. 새 실행 세대를 먼저 띄워 확인한 뒤 게이트웨이만 다시 시작하고, 진행 중인 세션은 이전 세대에서 안전한 지점까지 진행한 뒤 새 세대로 옮깁니다(개선 77).
  - `zigmini setup`·`start`·`restart`와 업데이트 도우미가 느리게 준비되는 게이트웨이를 실패로 보지 않습니다(최대 600초 대기, 요청 1회 15초, 버그 104, 개선 107).
  - 웹 설정을 연 채 QR로 기기를 등록하면 "등록된 기기" 목록이 바로 바뀝니다(버그 100).
- 호환성과 이전:
  - 0.7.0-beta.17에서 이 버전으로 가는 업데이트는 이전 버전의 도우미가 실행하므로 무중단이 아닙니다. 게이트웨이와 브리지가 한 번 다시 시작하고, 그동안 연결과 진행 중인 턴이 끊깁니다. 무중단 업데이트는 이 버전에서 다음 버전으로 갈 때부터 적용됩니다.
  - 슬롯 기록 파일(`run/runtime-slots.json`)이 없으면 지금과 같은 단일 세대로 동작합니다. API·DB 스키마·OMO 엔진 버전(5.1.30, 리비전 1 폴더 `5.1.30-zgw`)·권한 안내문은 바뀌지 않습니다.
  - 이미 이전한 맥의 `config.env` PATH는 자동으로 바뀌지 않습니다(버그 98은 새 이전에만 적용).
  - 0.7.0-beta.17 APK와 같은 서명 키로 서명하므로 앱을 지우지 않고 위에 설치합니다.
- 검증: 릴리스 트리(dev `3098eaa` + 버전 커밋)에서 CI와 같은 검사 세 가지(`unit`: `tsc --noEmit`과 `bun test test/unit`, `contract`: `bun test test/contract`, `android`: `./android/build.sh test`)를 이 맥에서 돌렸습니다. GitHub Actions 무료 시간이 11월 1일까지 없어 이번 한 번은 이 로컬 결과로 PR CI를 대신합니다(사용자 허가). 명령·통과 수·커밋 SHA·시각은 PR 코멘트와 GitHub Pre-release 본문에 적습니다. 뮤테이션 감시 테스트는 각 단위 작업이 dev 머지 전에 새 무작위 시드로 돌렸고(버그 99 64 스위트 990/990, 버그 113 65 스위트 통과, 개선 77 새 시드), 이 버전 커밋은 코드를 바꾸지 않아 다시 돌리지 않았습니다.
- 0.8.0-beta.1의 알려진 문제:
  - 필수 질문에서 멈춘 세션은 무중단 업데이트 때 바로 옮겨지지 않습니다. 답을 받거나 겹침 마감까지 이전 세대에 남고, 마감 뒤 새 세대에서 같은 질문이 같은 결정 카드에 다시 묶입니다(개선 77의 남은 것).
  - 업데이트 재시작으로 모델 호출이 끊긴 작업은 약 10분 뒤 작업 감시자의 상태 보고 요청이 올 때까지 멈춰 있습니다(버그 108).
  - npm 설치의 `/version`이 빌드 커밋을 "알 수 없음"으로 보입니다(버그 111).
  - 패치 예정 노트의 버그 93·95·97은 아직 고치지 않았습니다. beta.15~beta.17 절의 나머지 알려진 문제도 남아 있습니다.

- 수정(버그 113): OMO 연결 상태가 바뀔 때 결정 갱신을 작업마다 하지 않고 한 번만 합니다. 네이티브 권한 수신 확인은 모든 결정 대신 답한 권한 결정만 읽습니다. beta.17 직전 백업 사본에서 재연결이 반복되는 동안 `/api/health` 최대가 13.0초에서 78ms로, 시작이 24.6초에서 0.8초로 줄었습니다. 결정 상태 전이는 같고 DB 스키마는 바뀌지 않습니다.
- 수정(버그 99): main 대화의 보내지 못한 메시지 조회(`Store.pendingMainUsers()`)가 대기·전달 기록을 한 번씩만 읽습니다. beta.17 직전 백업 사본에서 조회 1회가 약 6초에서 약 20ms로, `/api/health`가 약 5초에서 약 45ms로 줄었습니다. main이 쉬는 동안 메시지 표시, 작업 보고, health가 막히지 않습니다. 결과는 같고 DB 스키마는 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 113(OMO 연결 상태가 바뀔 때마다 결정 정합이 작업 수 × 결정 수만큼 돌아 이벤트 루프를 수 초 막음)을 기록했습니다. 사용자 동작은 바뀌지 않습니다.
- 업데이트(개선 77): 새 업데이트 전략 `generationHandoff`를 더했습니다. 설치된 새 패키지가 `package.json` `zigmini.updateStrategies`에 이 전략을 두면 도우미가 새 패키지의 `zigmini _update-handoff`를 실행합니다. 새 실행 세대를 빈 슬롯에서 띄워 확인하고, 게이트웨이만 다시 시작하고, 새 세대를 승격하고, 이전 세대를 네이티브 drain으로 배수합니다. 새 세대 확인에 실패하면 실행 중인 것은 건드리지 않고 설치만 되돌립니다(DB 복원 없음). 무중단 전략이면 바쁜 게이트웨이도 업데이트를 거부하지 않고, 이전 세대를 정리하는 동안에는 다음 업데이트를 거부합니다. park된 필수 질문이 새 세대에서 새 요청 id로 다시 나오면 같은 결정 행에 다시 묶습니다(`decision.rebound`). GC는 살아 있는 슬롯의 엔진 데몬을 멈추지 않습니다.
- 게이트웨이·브리지(개선 77, 무중단 업그레이드 준비): 실행 슬롯 a·b(슬롯 b는 `-b` 파일 이름과 다음 브리지 포트), 슬롯 기록 파일 `run/runtime-slots.json`, 세대 실행본 사본(`generations/`), 게이트웨이의 세대 라우터(세션마다 소유 세대로 명령을 보내고 새 세션은 활성 세대에 엶, `/internal/runtime` status·reload, `/api/health`의 `runtime`), 브리지의 `/internal/generation`(status·drain·terminate)을 더했습니다. 슬롯 기록 파일이 없으면 지금과 같은 단일 세대로 동작하므로 기존 설치·Docker 설치의 동작은 바뀌지 않습니다.
- Add the resource-based runtime overlap policy, read-only macOS resource probes, and bounded source-mutation guards for improvement 77; production upgrade behavior is not enabled yet.
- 문서: 패치 예정 노트 버그 99에 메시지 전송 약 10초 지연과 원인을 더했습니다. 원인은 `Store.pendingMainUsers()` SQL(백업 사본에서 1회 6~10초)이고, main이 쉬는 동안 `activity()`·`/api/health`·세션 교체 확인마다 이벤트 루프를 막습니다. 버그 101은 원인이 아니고, 현재 dev(`9791df5`)도 같은 지연을 보였습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 111(npm 설치의 `/version`이 빌드 커밋을 "알 수 없음"으로 보임)과 개선 112(GitHub Actions 결제가 막혔을 때 이 맥을 self-hosted runner로 CI 돌리기)를 기록했습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 104(npm `zigmini start`·`restart`·`status`가 느리게 준비되는 게이트웨이를 실패로 판정, 대기 120초·health 요청 3초), 105(migrate-run 되돌리기가 옛 `start.sh`를 두 번 실행), 98(migrate가 옛 plist PATH를 거르지 않고 옮김), 99(복구가 끝난 뒤에도 게이트웨이 CPU가 거의 100%이고 모든 HTTP 응답이 약 5.6초, 원인 미확인)를 기록했습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 100(웹 설정 창을 연 채 폰을 QR로 등록하면 "등록된 기기" 목록에 바로 나타나지 않음, QR 등록 경로가 `device.list`를 보내지 않음)을 기록했습니다. 사용자 동작은 바뀌지 않습니다.
- 수정(버그 104): npm `zigmini setup`·`start`·`restart`가 게이트웨이 준비를 최대 600초(이전 120초) 기다리고 30초마다 진행 줄을 보입니다. health 요청 1회 제한을 15초(이전 3초, migrate-run은 5초)로 늘려 느리게 답하는 게이트웨이를 `zigmini status`와 migrate-run이 "응답 없음"으로 보지 않습니다. 호환성 변경은 없습니다.
- 수정(개선 107의 남은 한계): npm 업데이트 도우미(웹 설정 "업데이트" 버튼, `zigmini update`)가 새 버전 준비를 최대 600초(이전 120초) 기다리고, health·업데이트 상태 요청 1회 제한을 15초(이전 3초)로 늘렸습니다. 느리게 준비되는 정상 새 버전을 실패로 보고 되돌리지 않습니다(버그 104와 같은 기준). 호환성 변경은 없습니다.
- 수정(버그 105): `zigmini migrate-run`의 되돌리기가 옛 `start.sh`를 직접 실행하지 않습니다. `host/launchd/install.sh` 등록 때 launchd가 한 번 실행합니다. 되돌리기 성공은 health 200과 omo ready로 판단하고 최대 20분 기다립니다. 화면에 보이는 수동 되돌리기 순서에서도 `start.sh`를 뺍니다.
- 수정(버그 98): `zigmini migrate`가 옛 plist의 PATH를 setup의 launchd PATH 규칙(Bun 폴더 첫째, 개인 OMO·`node_modules`·없는·중복 폴더 제외)로 걸러 config.env에 씁니다. 이미 이전한 맥의 config.env는 바뀌지 않습니다.
- 수정(버그 102): `zigmini migrate-run`이 모든 종료 경로에서 일회 예약(`<접두어>.migrate-once`)을 해제하고, 이미 끝난 이전(`migrated`·`rolled_back`·`rollback_failed`)은 다시 실행하지 않습니다. 다시 하려면 상태 파일(`migrate-state.json`)을 옮깁니다.
- 수정(버그 101): 미확인 명령 때문에 거부된 완료 보고가 복구 커서를 막지 않습니다. 재연결마다 같은 `unresolved_work_commands` 오류가 반복되지 않고, 그 뒤의 보고가 적용됩니다. 작업을 끝내려면 여전히 새 유효 보고가 필요합니다.
- 테스트(버그 103): `deploy.sh` 단위 테스트의 시간 제한을 30초로 정해, 맥 부하가 높을 때 기본 5초를 넘겨 `test:all`이 실패하지 않게 했습니다. 제품 동작은 바뀌지 않습니다.
- 수정(버그 100): QR로 기기를 등록하면 게이트웨이가 `device.list`를 보내, 열려 있는 웹 설정 창의 "등록된 기기" 목록이 바로 바뀝니다. 호환성 변경은 없습니다.
- 문서: 패치 예정 노트 운영 메모에 npm 이전 뒤 설정이 옛 세션 폴더(`~/.zigmini-gateway/omo-agent/sessions`)와 개발 체크아웃을 가리키는 것이 의도된 설계이고, 세션 폴더를 지우면 작업 기록을 잃는다는 설명을 적었습니다.

## 0.7.0-beta.17 - 2026-10-18

버그 92·96·106 수정과 웹 설정 업데이트 버튼 보강(개선 107)을 출하하는 릴리스입니다. 버전: `package.json`과 Android `versionName` `0.7.0-beta.17`, Android `versionCode` 19. npm `zigmini@0.7.0-beta.17`(dist-tag `latest`)로 발행합니다.

- 사용자에게 달라지는 점:
  - 게이트웨이가 다시 시작하거나 OMO에 다시 연결될 때, 끝난 작업의 세션을 하나씩 다시 열지 않습니다. 재시작 뒤 준비 시간과 OMO 메모리 증가가 작업 카드 수에 비례해 늘지 않습니다(버그 92).
  - 웹 채팅의 지그 말풍선이 글자 "Z" 대신 지그 아이콘을 보입니다(버그 96).
  - 웹 설정 "업데이트"에 "지금 확인" 버튼과 재시작 안내가 생겼습니다. 버전 확인이 실패하면 이유를 보이고 5분 뒤 다시 확인합니다(개선 107, 버그 106).
- 호환성과 이전: API·DB 스키마·OMO 엔진 버전·권한 안내문은 바뀌지 않습니다. 이전 절차는 필요하지 않습니다. 0.7.0-beta.16 APK와 같은 서명 키로 서명하므로 앱을 지우지 않고 위에 설치합니다.
- 검증: 릴리스 트리(dev `48bca19` + 버전 커밋)에서 `bun run test:all` 종료 코드 0(단위 1525/0, 계약 101/0, 문서 링크 테스트 포함, 작업 세션의 `ZGW_*`·`ZIGMINI_*` 변수를 뺀 환경, 버그 97 우회), `./android/build.sh test` BUILD SUCCESSFUL(실패 0, 실기기 연동 테스트 1개 건너뜀). 뮤테이션 감시 테스트는 각 단위 작업이 dev 머지 전에 새 무작위 시드로 돌렸고(버그 92 57/57, 업데이트 버튼 작업의 시드 기록), 이 버전 커밋은 코드를 바꾸지 않아 다시 돌리지 않았습니다.
- 0.7.0-beta.17의 알려진 문제:
  - beta.15·beta.16 절에 적은 알려진 문제가 남아 있습니다. 단, beta.16의 "재시작 때 모든 작업 세션을 다시 엶"은 이 릴리스에서 고쳤습니다.
  - npm 설치의 업데이트 도우미(설정 "업데이트" 버튼, `zigmini update`)는 새 버전 준비를 120초만 기다리고 health를 3초 제한으로 묻습니다. 게이트웨이가 늦게 준비되면 실패로 보고 이전 버전으로 되돌릴 수 있습니다(추정, 패치 예정 노트 개선 107의 남은 한계).
  - 업데이트 재시작으로 모델 호출이 끊긴 작업은 약 10분 뒤 작업 감시자의 상태 보고 요청이 올 때까지 멈춰 있습니다(패치 예정 노트 버그 108).
  - 패치 예정 노트의 버그 93·95·97은 아직 고치지 않았습니다.

- 웹 설정 "업데이트"(개선 107, 버그 106·108): "지금 확인" 버튼이 npm 최신 버전을 바로 확인합니다(새 `POST /api/update/check`). 새 버전이 있으면 "업데이트" 버튼 위에 "업데이트하면 게이트웨이와 브리지가 다시 시작됩니다. 그동안 연결과 진행 중인 대화·작업이 잠시 끊길 수 있습니다." 안내를 보입니다. 업데이트(DB 백업 → 설치 → 게이트웨이·브리지 재시작 → 상태 확인, 실패하면 되돌리기)는 이전과 같고, 웹은 다시 연결할 때마다 업데이트 상태를 다시 읽어 새 버전과 결과를 보입니다. 버전 확인은 제한 시간을 5초에서 15초로 늘렸고, 실패하면 5분 뒤 다시 확인합니다(성공하면 6시간 주기). 실패 이유와 다시 시도 안내를 설정에 보입니다. Docker·저장소 설치는 지금처럼 업데이트 버튼 없이 이유를 보입니다. 호환성: 기존 API는 그대로이고, 이전 절차는 필요하지 않습니다. 운영 배포 절차(`docs/operator.md`)에 npm 설치의 업데이트 방법을 더했습니다.
- 수정(버그 92): OMO에 다시 연결될 때, 미전달 명령이 없는 끝난 작업(완료·실패·취소)의 세션은 더 이상 하나씩 다시 열지 않습니다. 그 세션은 보고·조회·새 명령이 있을 때 엽니다. 게이트웨이 재시작·재연결이 작업 카드 수에 비례해 늦어지지 않고, 다시 열기 부하로 생기던 브리지 끊김·재연결 반복을 줄입니다(격리 측정: 끝난 작업 50개에서 세션 열기 51회 → 1회). 호환성 변경은 없습니다.
- 웹: 채팅의 지그 말풍선 아바타가 글자 "Z" 대신 지그 아이콘을 보입니다(버그 96). 사용자 지정 아이콘이 없으면 사이드바와 같은 기본 지그 그림을 쓰고, 아이콘을 바꾸면 열린 화면의 말풍선도 바로 바뀝니다. Android 앱은 이미 아이콘을 보여 바뀌지 않습니다. API·호환성 변경은 없습니다.
- 문서: 패치 예정 노트에 버그 97(게이트웨이 작업 세션 안에서 `bun run test:all`을 돌리면 운영 환경 변수 `ZGW_OMO_TOKEN_FILE` 상속으로 계약 테스트가 거짓 실패함)와 우회 명령을 기록했습니다. 사용자 동작은 바뀌지 않습니다.
- 엔진(버그 109): 패치 매니페스트에 리비전을 두고, 리비전 2 이상은 `<버전>-zgw.<리비전>` 폴더에 설치하며, 업데이트는 OMO 버전과 리비전을 함께 비교해 엔진을 다시 설치합니다. 같은 OMO 버전에서 패치만 바꾼 릴리스도 npm 설치가 받습니다. 리비전 1은 지금 폴더 이름(`<버전>-zgw`)을 그대로 쓰므로 이미 발행한 패키지와 호환됩니다.
- 계획 기록: npm 배포 계획 Todo 35(첫 npm 발행, `zigmini@0.7.0-beta.16`)의 발행·레지스트리 설치·GitHub Pre-release 확인 증거를 남겼습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 92(게이트웨이 재연결 때 끝난 작업까지 모든 작업 세션을 하나씩 다시 열어 재시작이 늦음)를 다음 버그 패치 1순위(사용자 지정)로 기록했습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 개선 94(README 같은 사용자·공개용 문서를 영어 기본으로 바꾸고 한국어 판을 `*.ko.md` 별도 파일로 제공)을 대상 문서와 지금 언어 현황과 함께 기록했습니다. 문서는 아직 바뀌지 않았고 사용자 동작도 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 93(질문과 무관한 채팅 한 줄이 main의 답 대기 없는 질문을 재확인 상태로 바꿔, 확인함에서 고른 답이 버려짐)을 기록했습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 패치 예정 노트에 버그 95(Docker 운영에서 기기 등록 QR 만들기가 `/sbin/route` 없음으로 500 실패하고, 웹 설정 외부 접속도 access 홈(`/home/bun/.zigmini`)이 마운트 밖이라 저장하지 못함)를 기록했습니다. 사용자 동작은 바뀌지 않습니다.

## 0.7.0-beta.16 - 2026-10-18

0.7.0-beta.15와 같은 사용자 변경을 출하하는 릴리스입니다. 버전: `package.json`과 Android `versionName` `0.7.0-beta.16`, Android `versionCode` 18. beta.15는 태그(`v0.7.0-beta.15`)만 붙었고, 운영 배포의 헬스 확인이 실패해 운영에 배포되지 않았고 npm에도 발행되지 않았습니다.

- 사용자에게 달라지는 점: [0.7.0-beta.15](#070-beta15---2026-10-17) 절과 같습니다. 호환성과 새 APK 서명 키도 그 절을 봅니다. 새 서명 키 때문에 앱을 한 번 지우고 다시 설치해야 합니다.
- 이 릴리스에서 새로 바뀐 점: `deploy.sh`가 재시작 뒤 게이트웨이 헬스를 최대 600초 기다리고, 30초마다 진행 줄을 보입니다. 롤백한 컨테이너도 같은 시간만큼 기다립니다. 자세한 내용은 아래 항목입니다.
- 호환성과 이전: beta.15와 같습니다. 이 맥은 이전 단계(npm 배포 계획 Todo 36)까지 Docker로 운영합니다.
- 검증(릴리스 트리, dev `a5e54ce` + 버전 커밋): `bun run test:all` 종료 코드 0(단위 1514/0, 계약 99/0, 임시 실행 홈), `./android/build.sh test` 412 테스트 0 실패 1 건너뜀(Gradle 버전 값이 바뀌어 다시 실행), `bun run test:mutation` 새 무작위 시드(스위트마다 따로)로 56 스위트 819/819 kill(결과 `.omo/evidence/mutation/2026-10-17T20*.json`), 문서 링크 테스트 통과, `npm pack --dry-run` 177개 파일의 패키지 비밀 값 검사 0건. beta.15의 최종 관문(커밋 `b6a7a35`, [0.7.0-beta.15](#070-beta15---2026-10-17) 절)도 이 릴리스의 사용자 변경에 그대로 적용됩니다.
- 0.7.0-beta.16의 알려진 문제:
  - beta.15 절에 적은 알려진 문제가 모두 남아 있습니다.
  - 게이트웨이가 다시 시작하면 끝난 작업을 포함한 모든 작업 세션을 하나씩 다시 엽니다(세션 204개에 약 68초). 그동안 게이트웨이가 늦게 준비됩니다. 이 문제는 패치 예정 노트에 다음 버그 수정의 최우선 항목으로 기록할 예정입니다.

- `deploy.sh` waits up to 600 seconds (was 60) for the new gateway container, and again for a rolled-back one, to answer `/api/health` (with omo ready when the bridge runs). The health call times out after 10 seconds (was 2), and the wait prints `헬스체크 대기 중: N초 / 600초 (최근 응답: …)` every 30 seconds. Cause: after a restart the gateway can answer late for several minutes, which failed the 0.7.0-beta.15 deploy and its rollback. `HEALTH_WAIT_SECONDS` overrides the wait (tests only). No other deploy behavior changed; no migration.

## 0.7.0-beta.15 - 2026-10-17

npm 배포 전환의 첫 릴리스입니다(npm 배포 계획 Wave 0~6: Todo 1~34, 38, 39, 41~52). 버전: `package.json`과 Android `versionName` `0.7.0-beta.15`, Android `versionCode` 17. OMO 고정 버전은 `src/engine/compat.json`의 OMO `5.1.30` / senpi `2026.10.11` 그대로입니다. 아래 항목은 작업 단위의 원래 문장을 그대로 두고, 그 안의 "배포 대기"·"아직" 문구는 이 릴리스가 대신합니다.

- 사용자에게 달라지는 점:
  - 설치: Apple Silicon 맥에서 Bun을 설치한 뒤 `bun add -g zigmini`와 `zigmini setup`으로 설치합니다. setup은 풀 액세스 권한 안내문에 `동의`를 입력해야 진행합니다.
  - 폰 등록: 4자리 코드 대신 웹 `설정`이나 `zigmini pair`가 보이는 QR(유효 10분, 한 번만 사용)로 등록합니다. 앱은 기기 인증 값으로만 접속합니다.
  - 여러 게이트웨이: 앱 하나가 게이트웨이를 여러 개 따로 저장하고, 모든 게이트웨이의 알림을 받으며, 알림을 누르면 그 게이트웨이로 전환합니다. 앱 안 화면은 각 게이트웨이의 에이전트 프로필 이름·아이콘을 따릅니다.
  - 업데이트: 웹과 앱이 새 버전을 알립니다. npm 설치에서는 업데이트 버튼(웹 설정, 앱, `zigmini update`)이 업데이트하고, 실패하면 자동으로 되돌립니다.
  - 음성: 기본은 꺼짐입니다. 웹 상단의 "음성 설치 (약 8GB)"로 원할 때 설치하고 켭니다.
  - 그 밖: 게이트웨이가 APK 내려받기 QR을 보이고, 채팅 `/usage`가 모델 계정 사용량을 보이고, 웹 설정의 '정리' 영역과 `zigmini doctor`가 생겼습니다.
  - 새 APK 서명 키: 이 릴리스의 APK는 새 릴리스 키로 서명합니다. 서명이 바뀌었으므로 새 APK는 기존 앱 위에 설치되지 않습니다. 기존 앱을 한 번 지우고 새 APK를 설치한 뒤 QR로 다시 등록해야 합니다. 인증서 지문은 README의 "앱 서명 지문" 절에 있습니다.
- 호환성과 이전:
  - 이 맥은 이전 단계(npm 배포 계획 Todo 36)까지 지금처럼 Docker로 운영합니다. checkout·Docker 실행에는 업데이트 버튼이 없고(`updatable: false`), `/usage`는 "이 실행 방식에서는 쓸 수 없습니다"로 답하고, 공유 스키마 검사(버그 73)는 경고만 합니다.
  - 기존 폰 앱은 새 서명 키 때문에 그 자리에서 업데이트할 수 없습니다. 게이트웨이는 이미 등록된 기기의 기존 인증 값을 계속 받으므로, 다시 설치하기 전까지 옛 앱도 연결됩니다. 옛 앱으로 새 기기를 등록할 수는 없습니다(4자리 코드 요청이 없어짐).
- 검증(최종 관문, 커밋 `b6a7a35`): `bun run test:all` 단위 1508/0, 계약 99/0(실행 홈 변수 없음·임시 두 환경), `bun run test:mutation` 3회 × 56 스위트 생존 변이 0, Docker 이미지 검사 통과, 새 설치 검사 18 통과·0 실패·1 건너뜀(음성), 패키지 비밀 값 검사 0건, Android 412 테스트 0 실패. 최종 검증 F1~F4 APPROVE. 다른 맥 새 설치 시험(Todo 33) 통과. 증거는 `.omo/evidence/npm-distribution/final-checks.json`입니다.
- 검증(릴리스 트리, dev `b8361a6` + 버전 커밋): `bun run test:all` 종료 코드 0(단위 1508/0, 계약 99/0, 임시 실행 홈), `./android/build.sh test` 412 테스트 0 실패 1 건너뜀(Gradle 버전 값이 바뀌어 다시 실행), `bun run test:mutation` 새 무작위 시드 284947932로 56 스위트 819/819 kill(결과 `.omo/evidence/mutation/*-seed284947932.json`), `npm pack --dry-run` 177개 파일의 패키지 비밀 값 검사 0건.
- 이 릴리스의 알려진 문제:
  - 브리지가 다시 뜬 뒤 남은 현재 버전 RPC 호스트 데몬을 `zigmini stop`이 정리하지 않습니다.
  - `src/update/check.ts:178`에서 처리되지 않은 promise 거부가 생길 수 있습니다(코드 검토 지적, 재현하지 않음).
  - 웹 390px 폭에서 머리 줄과 '정리' 영역의 줄바꿈이 어색합니다(정리 이유 말줄임, 업데이트 알림이 버전을 하이픈에서 끊음). 기능에는 영향이 없습니다.
  - 웹 포트의 POST 경로 중 Origin 검사는 `POST /api/access`에만 있습니다. 다른 웹 포트 POST 경로는 아직 검사하지 않습니다.
  - 그 밖의 남은 항목(개선 26의 예약 활성화, 버그 58의 간헐 실패 원인, 개선 66의 나머지 정리 대상, 개선 77의 무중단 업그레이드)은 `docs/patch-notes-next.md`에 있습니다.

- 문서(npm 배포 계획 Todo 34): 새 릴리스 서명 키의 인증서 SHA-256 지문을 공개 README의 "앱 서명 지문" 절과 `docs/operator.md`의 "릴리스 서명 키" 절에 썼습니다. 운영 문서에는 키 파일 위치, 키체인 비밀번호 항목, 오프라인 백업, 빌드용 임시 비밀번호 파일 절차를 적었습니다. 이 키로 서명한 APK는 이전 debug 키 APK 위에 설치되지 않으므로, 기존 설치는 앱을 한 번 지우고 다시 설치한 뒤 QR로 다시 등록해야 합니다. 코드 변경은 없습니다.
- 계획 기록: npm 배포 계획의 마지막 관문과 최종 검증 F1~F4 통과 증거를 남겼습니다. 사용자 동작은 바뀌지 않습니다.
- 계획 기록: npm 배포 계획 Todo 33(다른 맥 새 설치 시험) 결과 판정 증거를 남겼습니다. 사용자 동작은 바뀌지 않습니다.
- 문서: 공개 README와 `docs/second-mac-check.md`의 설치 단계에 `zigmini --version` 확인을 더했습니다. `zsh: command not found: zigmini`이면 지금 터미널용 `export PATH="$(bun pm bin -g):$PATH"`, `ls ~/.zshrc`와 `grep -cF` 결과에 따른 `~/.zshrc` 추가 줄, 다시 확인 순서로 안내합니다. 동작 변경 없음.
- 테스트(npm 배포 계획 Todo 32): `scripts/fresh-install-check.ts`의 Bun 설치 단계가 새 공개 README 순서를 그대로 따릅니다. `touch ~/.zshrc` 없이 격리 홈에서 공식 설치 스크립트를 BUN_INSTALL 없이 실행해 `~/.bun`에 설치하고, `ls ~/.zshrc`가 없다고 하면 README 설치 5번의 `printf` 줄을 그대로 실행합니다. 격리 Bun 폴더는 시험 홈 안의 `.bun`으로 옮겼고, 가드 테스트가 README의 `printf` 줄과 스크립트 상수가 같은지 확인합니다. 운영 코드 변경 없음.
- 문서(npm 배포 계획 Todo 33): 다른 맥 설치 시험 안내 `docs/second-mac-check.md`를 더했습니다(다운로드, Bun 확인, 설치, 로그인과 채팅 한 번, `zigmini doctor --json` 결과 파일, 결과 보내기, 정리; 질문·출력 문구는 코드와 같음). 공개 README의 Bun 단계를 `bun --version` 결과별 분기, 설치 방식별 업그레이드 명령, `~/.zshrc` 유무에 따른 PATH 설정과 지금 터미널용 `export PATH`로 다시 썼고 `touch ~/.zshrc` 안내를 뺐습니다. 동작 변경 없음.
- 계획 기록(Todo 52): stop 프로세스 트리 정리의 원인, 격리된 launchd 재현 결과(수정 전 종료 코드 1과 남은 프로세스 2개, 수정 뒤 종료 코드 0과 남은 프로세스 0개), 전체 변이 후보 실행 결과를 `.omo/evidence/npm-distribution/task-52-npm-distribution.txt`에 남겼습니다. 코드 변경은 없습니다.
- 수정(Todo 52): `zigmini stop`과 `zigmini stop --uninstall`이 브리지의 프로세스 트리 전체를 멈춥니다. 이전에는 launchd bootout이 따로 분리되어(detached) 도는 OMO RPC 호스트와 그 자식 프로세스에 닿지 않아, 두 프로세스가 남고 명령이 15초 뒤 종료 코드 1로 끝났습니다. 이제 bootout 뒤 남은 이 설치의 프로세스(명령줄이 패키지 또는 ZIGMINI_HOME 안의 파일을 실행하는 프로세스)에 SIGTERM을 보내고, 15초 뒤에도 남으면 SIGKILL을 보냅니다. 모두 멈추면 종료 코드 0입니다. SIGKILL 뒤 2초가 지나도 남은 프로세스가 있을 때만 종료 코드 1이며, 그 PID를 보입니다. 이 설치의 프로세스가 아니거나 bootout 뒤 PID가 다른 프로세스로 바뀐 경우에는 신호를 보내지 않습니다. 이전 방법은 필요 없습니다.
- 계획 기록: npm 배포 계획의 Wave 3~5 통합 관문 통과 증거(test:all 두 번, 뮤테이션 3회 생존 0, 패키지 비밀 값 검사 0)와 계획 진행 표시를 남겼습니다. 사용자 동작은 바뀌지 않습니다.
- 계획 기록(Todo 51): 전체 변이 후보 실행 결과(스위트별 시드·조각·후보·실행·kill 수)와 test:all 결과를 `.omo/evidence/npm-distribution/task-51-npm-distribution.txt`에 남겼습니다. 코드 변경은 없습니다.
- 테스트(Todo 51): 공용 변이 도구의 `sampleMutants`가 `ZGW_MUTATION_SLICE=k/n`을 받습니다. 같은 시드로 1..n 조각을 따로 실행하면 어느 감시 스위트든 모든 후보를 정확히 한 번씩 돌립니다(음성 설치 스위트의 자체 조각 필터는 이 기능으로 바꿨습니다). 이 기능으로 56개 스위트의 후보 3835개를 모두 돌렸고 살아남은 변이는 없었습니다. 환경 변수가 없으면 표본 동작은 같습니다. 코드 변경은 없습니다.
- 테스트(Todo 51): doctor 감시 테스트에 가드를 더했습니다. 음성 설정이 켜짐이고 음성이 설치되지 않았으면 doctor가 `voice.install` 경고를 보이고, 설치되었거나 음성이 꺼짐이면 경고가 없습니다. Wave 3~5 관문에서 `!voiceInstall.installed` 변이가 살아남았던 빈틈을 닫습니다. 코드 변경은 없습니다.
- 테스트(Todo 50): launchd 소유 판정 감시 테스트에 가드를 더했습니다. 음성 에이전트(stt·tts)는 음성 폴더 안 인자를 가지면 이 패키지 소유로, 음성 에이전트가 아닌 에이전트는 같은 인자여도 남의 것으로, 어느 폴더에도 없는 인자는 남의 것으로 판정합니다. Wave 3~5 관문에서 `voice !== null` 변이가 살아남았던 빈틈을 닫습니다. 코드 변경은 없습니다.
- 테스트(Todo 49): 음성 설정 감시 테스트에 가드를 더했습니다. 음성 서버가 설치되지 않은 npm 설치에서 음성을 켜는 PUT은 409 `voice_not_installed`로 거절되고, 설정 파일과 알림이 바뀌지 않으며, 끄기와 설치된 상태의 켜기는 통과합니다. Wave 3~5 관문에서 이 거절 줄의 변이가 살아남았던 빈틈을 닫습니다. 코드 변경은 없습니다.
- 릴리스 노트: Todo 32 줄에 적었던 가상 IP 주소를 지웠습니다. CHANGELOG는 npm 패키지에 들어가므로 패키지 비밀 값 검사가 이 줄을 개인 값으로 잡았습니다(Wave 3~5 관문 지적).
- Android(Todo 48 검증 지적): 업데이트 버튼이 "업데이트 중"에 멈추지 않게 했습니다. 게이트웨이는 `update.result`를 한 번만 보내므로, 기다리는 동안 다시 연결되면 앱이 `GET /api/update/state`를 읽고 결과가 있거나 진행 중인 업데이트가 없으면(기록 없음, 20분 지남) 기다림을 끝내고 결과 줄을 보입니다. 변이 테스트는 `Boolean.valueOf(Z)`를 0만 보는 읽기로 보고 제외하던 잘못된 동등 처리를 없앰고(JIT 뒤에는 2가 false가 됨), `ok` 판독을 `?: false`로 바꿨으며, boolean 인자로 바로 가는 상수의 0·1 밖 변이는 변이 도구 규칙(형식 위반)으로 건너뜁니다. 서버 변경 없음.
- 앱 업데이트 버튼(npm 배포 계획 Todo 48): Android 새 버전 알림에 npm 설치 게이트웨이일 때만 "업데이트" 버튼이 보입니다(checkout·Docker 게이트웨이는 버튼 없음). 누르면 지금 버전 → 새 버전과 게이트웨이가 잠시 다시 시작된다는 확인을 묻고, 확인하면 기기 자격 증명으로 `POST /api/update { version }`을 보냅니다. 업데이트가 시작되면 `update.result`까지 버튼이 "업데이트 중"으로 잠기고 기존 진행 줄이 단계를 보입니다. 409 `consent_on_mac`이면 "맥의 웹 설정에서 새 안내문에 동의한 뒤 업데이트하세요."를, 다른 거절이면 서버 문구를 보이고 다시 시도하지 않습니다. 서버와 앱 포트 인증 규칙은 바뀌지 않습니다.
- 시험 증거 정리: 새 설치 검사(Todo 32)의 감시 시험과 증거에 들어간 이 맥의 실제 LAN 주소를 가상 주소와 `<lan>`으로 바꿨습니다(Todo 32 검증 지적). 검사 동작은 바뀌지 않습니다.
- 테스트(npm 배포 계획 Todo 32): `scripts/fresh-install-check.ts`를 더했습니다. 커밋된 트리(HEAD)로 시험 버전 tarball 세 개(N, N+1, 실패하는 N+2, debug 키 APK 포함)를 만들고, 임시 홈·임시 `BUN_INSTALL`·시험 포트 18640~18645·launchd 라벨 `com.zigmini.qa-32.<id>.*`·가짜 모델로 공개 README 설치 순서(`touch ~/.zshrc` → Bun 설치 스크립트 → 새 터미널 `bun --version`(node·npm 없음) → `bun add -g` → `zigmini setup`)를 그대로 실행한 뒤 동의 거부, health, doctor, QR 등록(Bearer 200·인증 없음 401·토큰 재사용 410), APK 내려받기 sha256, `/usage`, 업데이트 N→N+1, 실패 업데이트의 자동 되돌리기, GC 보고, `zigmini stop --uninstall`과 정리를 확인하고 단계별 통과·시간을 결과 JSON에 남깁니다. `--from-registry <버전>`은 레지스트리 패키지를 받아 업데이트 단계를 건너뛰고(Todo 35), `--with-voice`는 실제 음성 설치를 더하며, 중단된 실행은 `--cleanup <id>`가 라벨·프로세스·폴더를 지웁니다. 실행 기록은 `.omo/evidence/npm-distribution/task-32-npm-distribution.json`입니다. 운영 코드·운영 맥 변경 없음.
- 계획 기록: npm 배포 계획의 Wave 0~2 진행 표시와 Wave 1·2 통합 관문 결과(.omo/evidence/npm-distribution/wave1-gate.json, wave2-gate.json)를 기록했습니다. 실행 중 추가한 Todo 41~48을 계획에 적었습니다. 코드 변경은 없습니다.
- 문서: 공개 README의 Bun 설치 단계에 `touch ~/.zshrc`를 더했습니다. 새 맥 계정에는 이 파일이 없어 Bun 설치 스크립트가 PATH를 설정하지 않고, 다음 단계의 `bun --version`이 실패했습니다(Todo 31 검증 지적).
- 문서(npm 배포 계획 Todo 31): `README.md`를 npm 설치 사용자 안내로 다시 썼습니다(요구 사항, 권한 안내, Bun만 쓰는 설치 순서 `curl -fsSL https://bun.sh/install | bash` → `bun add -g zigmini` → `zigmini setup`, 외부 접속 세 가지, 폰 등록, 음성 설치, 업데이트, 명령, 문제 해결, 제거, 라이선스). 옛 README의 운영·개발 내용(이 맥의 Docker 운영, 배포, 브리지, 브랜치·릴리스 규칙, 테스트, launchd, 보안 메모)은 내용을 바꾸지 않고 `docs/operator.md`로 옮겼습니다(패키지에 들어가지 않음). `AGENTS.md`, `host/omo-check/patches/README.md`, `docs/design-v0.md`, `docs/diagrams/README.md`의 참조를 새 위치로 고쳤습니다. `test/unit/doc-links.test.ts`가 README·AGENTS.md·docs·host·android 문서의 상대 링크와 다른 문서 절 링크, 공개 README의 `zigmini <명령>`이 `zigmini --help`에 있는지 확인합니다. 운영 규칙과 동작 변경 없음.
- 테스트(Todo 26): 음성 설치 변이 테스트가 음성용 Python 고정(`src/voice/install.ts`의 `VOICE_PYTHON = "3.12"`, 설치기와 음성 에이전트의 `UV_PYTHON`)도 바꿔 봅니다. 따옴표 안 `주.부` 버전의 부 번호를 올리는 연산자(`version-shift`)와 그 줄 영역을 더했고, 전체 설치 감시 테스트가 이 변이를 잡습니다. `ZGW_MUTATION_SLICE=k/n`(시드로 섞은 전체 후보의 k번째 조각)과 변이당 시간 상한 `ZGW_MUTATION_MUTANT_MS`(기본 30초)를 더해 후보 122개를 60개 이하 조각으로 모두 돌릴 수 있습니다. 운영 코드 변경 없음.
- 음성 설치 수정과 실제 설치 기록(Todo 26): 격리 홈에서 실제 uv·의존성·모델(약 7.5GB)을 받아 설치하고 시험 launchd 라벨로 STT·TTS를 켜 전사("안녕하세요.")와 음성 합성을 확인한 기록을 `.omo/evidence/npm-distribution/task-26-npm-distribution.txt`에 남겼습니다. 이때 찾은 결함을 고쳤습니다: uv가 최신 CPython 3.15를 골라 torch 휠이 없어 의존성 설치가 실패하던 것을, 설치기와 음성 에이전트의 uv 환경에 `UV_PYTHON=3.12`를 넣어 막았습니다. 이 맥의 checkout·Docker 음성 구성은 바뀌지 않습니다.
- 음성을 원할 때 설치하고 켜기(npm 배포 계획 Todo 26): npm 설치의 웹 상단에 "음성 설치 (약 8GB)" 버튼이 생기고, 누르면 게이트웨이가 `<홈>/voice`에 uv 0.13.1(고정 sha256 `host/voice/uv.lock.json`과 다르면 폴더를 만들지 않고 중단)·Python 의존성·모델(whisper-large-v3-turbo, Qwen3-TTS CustomVoice)을 받고 진행률을 `voice.install.progress` 이벤트로 보냅니다(실패한 단계부터 다시 시작). 설치가 끝나면 launchd `<접두사>.stt`·`<접두사>.tts`를 음성 켜짐일 때만 등록하고, 끄면 두 에이전트를 bootout하고 plist를 지웁니다. npm 설치는 `voice-setting`이 켜짐이고 `installed.json`이 있을 때만 음성을 켜짐으로 보며, 설치 전 켜기 요청은 409 `voice_not_installed`, `zigmini doctor`는 켜짐인데 설치가 없으면 경고합니다. STT 서버(`host/stt-server/server.py`)는 받은 소리를 PyAV로 직접 디코딩해 ffmpeg 없이 webm·wav·m4a를 받고, TTS 서버는 `ZGW_TTS_MODEL_DIR`로 모델 폴더를 바꿀 수 있습니다. 이 맥의 checkout·Docker 실행은 음성 규칙과 구성(`host/voice/*`, mlx-serve)이 그대로이며, STT 서버는 다음 재시작 때 `av` 의존성을 한 번 설치합니다.
- 테스트(Android, Todo 45 검증 지적): 음성 상태 규칙 변이 테스트가 여러 경로가 함께 쓰는 `return`(`number@ARETURN#0`, `text@ARETURN#0`)을 동등 변이로 잘못 빼던 문제를 고쳤습니다. Todo 44의 제외 규칙(값이 곧바로 null인 반환만, 기본값 마스크는 기본값 없는 비트만)을 대상 클래스를 받는 함수로 바꿔 등록 규칙과 음성 상태 규칙이 같이 씁니다. 두 변이는 이제 후보이고 감시 테스트가 잡습니다. 앱 동작은 바뀌지 않으며 테스트 파일만 바뀝니다.
- Android: 게이트웨이 연결 관리 화면(연결 상태 표시를 누르면 열림)에 활성 게이트웨이의 음성 상태를 읽기 전용으로 보입니다(npm 배포 계획 Todo 45, 사용자 결정 "앱은 상태만 표시"). 앱이 앱 포트의 인증된 `GET /api/settings/voice/install`과 `GET /api/settings/voice`를 읽고 `voice.install.progress`·`voice.updated`로 바로 갱신해 "설치 안 됨 · 약 8GB"(지난 설치 실패 사유 포함), "설치 중 N%"(진행 막대와 단계), "설치됨 · 켜짐/꺼짐", 이 맥의 checkout·Docker 실행이면 "켜짐/꺼짐 · 맥의 음성 구성"을 보이고, "음성 설치와 켜기·끄기는 맥의 웹 설정에서 합니다." 안내를 둡니다. 앱에는 음성 상태를 바꾸는 버튼이 없고, 앱 포트의 설치(`POST`)와 켜기·끄기(`PUT`)는 그대로 403입니다(계약 시험 `test/contract/voice-app-read.contract.test.ts`). 서버 코드는 바뀌지 않았고, 상태 경로가 없는 옛 게이트웨이(404)에서는 앱이 음성 상태를 보이지 않습니다.
- 정리(GC, 개선 66): 게이트웨이가 더 쓰지 않는 리소스 후보(DB 백업은 최근 10개와 30일 안을 보존, npm 설치에서는 현재·직전이 아닌 OMO 버전 폴더, 7일 지난 업데이트 로그·요청 파일, 쓰는 프로세스 없는 7일 지난 `zgw-*`·`zigmini-*` 임시 폴더, 이전 버전 RPC 호스트 데몬)를 `GET /api/gc`, 웹 설정의 '정리' 영역, `zigmini doctor`의 후보 수로 보입니다. 사용자가 항목을 골라 누를 때만(`POST /api/gc/clean`, 웹 포트) 지우고, 데몬에는 SIGTERM만 보냅니다. `rpc-host-gc.ts list --json`을 더했습니다. 이 맥의 Docker 실행은 DB 백업 후보만 보이고 자동으로 지우는 것은 없으며, 기존 동작과 호환됩니다.
- Android: Todo 17 검증 지적을 고쳤습니다. 질문 알림을 누르면 받은함을 열고 그 질문(질문의 action id)을 화면에 보이게 스크롤합니다. 앱에서 게이트웨이를 지우면 그 게이트웨이의 알림 채널과 채널 그룹을 지워 시스템 설정에 남지 않습니다. 연결 유지 알림 제목은 Todo 19의 활성 에이전트 이름을 따르고 게이트웨이별 연결 줄은 그대로 보입니다. 뮤테이션 감시 테스트가 여러 경로가 함께 쓰는 `return`을 동등 변이로 잘못 빼던 문제도 고쳐, 알림 대상이 항상 null이 되는 변이를 이제 잡습니다. 호환성 변화는 없습니다.
- Android: 앱이 등록된 모든 게이트웨이의 알림을 받고, 알림을 누르면 그 게이트웨이로 전환합니다(개선 88, npm 배포 계획 Todo 17). 연결 유지 서비스가 게이트웨이마다 알림 전용 소켓(`role=notify`)을 하나씩 열고, 포그라운드 알림 하나에 게이트웨이별 연결 상태를 줄로 보입니다. 알림 채널(`<종류>.<gatewayId>`, 게이트웨이 이름으로 묶음)과 알림 id(gatewayId 해시 + 종류)를 게이트웨이별로 나누고, 알림 제목과 큰 아이콘은 그 게이트웨이의 에이전트 이름·아이콘(`GET /api/gateway`, `/api/profile/icon`)입니다. 질문 알림을 누르면 그 게이트웨이의 받은함을, 일정 알림을 누르면 채팅을 엽니다. 한 게이트웨이의 인증 거부(401)는 그 게이트웨이 소켓만 멈추고 다른 게이트웨이 연결은 유지합니다(전에는 서비스 전체가 멈춤). 진동 전용 알림 규칙은 그대로이고, 예전 공용 알림 채널(`reminders_v3`, `questions_v2`)은 지우므로 사용자가 그 채널에 둔 설정은 게이트웨이별 새 채널로 옮겨지지 않습니다.
- Android: 앱 안 화면이 활성 게이트웨이의 에이전트 프로필을 따릅니다(개선 87, npm 배포 계획 Todo 19). 앱이 `/api/profile`에서 agentName·agentIcon을 읽고 `profile.updated`로 바로 다시 적용하며(느린 GET이 새 값을 덮지 않음), 아이콘은 `/api/profile/icon?v=<버전>`에서 받아 게이트웨이별·버전별로 캐시합니다. 채팅 지그 말풍선의 이름·아바타, 참조 표시, 머리 얼굴, 작업 상태 허브(파티클 샘플과 접근성 이름), 게이트웨이 목록, 연결 유지 알림 제목("<이름> 연결 유지 중")에 적용하고, 사용자 말풍선은 고정 "redacted" 대신 nickname(없으면 "나")을 씁니다. 값이 없거나 아이콘을 받지 못하면 내장 그림 `zigmini_profile`과 "지그"를 보입니다. 런처 이름·아이콘은 그대로 "지그미니"입니다. 서버·저장 형식 호환: 게이트웨이 목록 항목에 선택 필드 `icon`이 생기며 이전 저장값은 그대로 읽힙니다.
- 기록(Todo 47): Wave 2 게이트 실패 세 건의 원인, 변경, 검증 결과(부하 30/30, 음성 호스트 변이 3회 35/35, cli-launchd 변이 3회 60/60와 전체 187/187, `test:all` 두 환경 통과)를 `.omo/evidence/npm-distribution/task-47-npm-distribution.txt`와 변이 증거 JSON에 남겼습니다.
- 테스트(Todo 47): `zigmini pair --apk` 인자 처리 감시 테스트를 더했습니다. `pair --apk`는 APK 내려받기 QR 경로로 가고(게이트웨이가 없으면 종료 코드 1과 앱 QR 실패 문구), `pair --apk x`·`pair x --apk`는 사용법 오류(2)입니다. `src/cli/main.ts`의 `const apk = ...` 줄 변이 3개가 살아남던 cli-launchd 변이 실행이 이제 후보 187개를 모두 잡습니다.
- 테스트(Todo 47): 음성 호스트 변이 테스트의 시간 예산을 표본 크기에 맞췄습니다. 후보 35개 전체를 고르는 실행(`ZGW_MUTATION_COUNT=60`)이 고정 330초 예산을 넘어 `mutation_budget_exceeded`로 끝났습니다(변이당 평균 약 15초, 시간 초과로 죽은 변이는 없음). 이제 예산 기본값은 (표본+1)×25초이고(`ZGW_MUTATION_BUDGET_MS`로 지정 가능), 변이 하나가 90초(`ZGW_MUTATION_MUTANT_MS`)를 넘으면 실패하며, 변이마다 걸린 시간을 기록합니다. 탐지 범위는 그대로입니다.
- 테스트(Todo 47): 음성 호스트 테스트 정리 함수(`cleanup`)가 자기 포트에서 듣는 프로세스를 출처와 관계없이 SIGKILL 하던 문제를 고쳤습니다. 두 `test:all`이 동시에 돌면 한쪽이 중간에 비운 포트를 다른 쪽이 집을 수 있어, `off-stops-only-matching-listeners`의 가짜 mlx-serve가 정지 전에 죽고 SIGTERM 기록이 빠졌습니다(Wave 2 게이트 실패). 이제 정리는 자신이 띄운 프로세스(샌드박스 폴더를 명령줄에 담은 것과 직접 띄운 자식)만 죽이고, 테스트는 정지 직전 두 가짜 서버의 /health 를 확인합니다. 회귀 테스트를 더했습니다. 운영 코드 변경 없음.
- 릴리스 패키지: 새 `bun scripts/release-pack.ts`가 npm 발행용 tarball을 만들고 검사합니다(npm 배포 계획 Todo 28). 작업 트리가 깨끗하고 HEAD가 `v<package.json 버전>` 태그이며 권한 안내문과 Android `versionName`이 맞을 때만 진행하고, 비밀 값 검사(패키지 파일·APK 소스·tarball) 0건, `./android/build.sh release`로 만든 `assets/android/zigmini.apk`와 `zigmini.apk.json`, 60MB 상한과 tarball 안 APK sha256을 확인한 뒤 `dist/release/zigmini-<버전>.tgz`와 `.omo/evidence/release/<버전>/pack.json`을 남기고 발행 명령만 출력합니다. 발행과 npm 로그인은 하지 않으며(로그인 전이면 안내만), npm 이름을 다른 사람이 가졌으면 멈춥니다. README "운영 배포의 버전 번호"에 태그 push 뒤 release-pack → npm 로그인 확인 → publish → `npm view` 확인 → Pre-release APK 첨부 단계를 넣고, `assets/android/`는 커밋하지 않습니다. 게이트웨이 동작, 버전 번호, 이 맥의 Docker 배포는 바뀜지 않습니다.
- 이전 도구(npm 배포 계획 Todo 30): `zigmini migrate [--from ~/.zigmini-gateway] [--dry-run]`가 Docker 설치를 새 홈(`~/.zigmini`)으로 복사합니다(이동 아님). 옛 게이트웨이가 멈춰 있고(Docker 게이트웨이 없음, 8700·8701·18990 비어 있음) 유효한 권한 동의가 있을 때만 돕니다. `gateway-data/`를 복사하고 복사본에 `PRAGMA integrity_check`를 하고, `secrets/`를 권한 그대로 복사합니다. `config.env`에는 옛 세션 폴더 절대 경로, 포트, 옛 launchd plist의 PATH, `compose.yaml`의 비컨테이너 값(컨테이너 경로와 `host.docker.internal`은 호스트 값으로 바꿈)을 씁니다. 고정 버전과 같은 OMO 폴더는 복사하고, STT·TTS 넘겨받기 계획은 `voice/installed.json`에 씁니다. 실패하면 새 홈에 만든 것만 지웁니다. `zigmini migrate-run`은 유휴 대기(최대 60분) → `./stop.sh` → 백업 → migrate → 옛 launchd 해제 → setup → start·doctor·음성·접속 확인을 하고, 실패하면 옛 Docker 실행으로 되돌리고 `migrate-result.json`을 씁니다. 끝나지 않은 시도가 있으면 다시 돌지 않습니다. 옛 폴더는 바뀌지 않습니다. 이 맥의 실제 이전은 Todo 36에서 하며, 지금 운영에는 영향이 없습니다.
- 테스트: 음성 호스트 부팅 테스트(`boot-stops-at-the-first-server-that-never-becomes-ready`)가 부하에서 가끔 실패하던 문제를 고쳤습니다. 뒤 단계에 필요한 STT·TTS 가짜 서버를 테스트가 먼저 띄우고 /health 를 기다린 뒤(상한 30초) 라이브러리가 "이미 실행 중"으로 건너뛰게 해, 결과가 파이썬 기동 속도에 의존하지 않습니다. 운영 코드 변경 없음.
- CI(개선 47, Todo 29): `unit` job이 `npm pack --dry-run` 파일 목록 검사(`bun test test/unit/package-shape.test.ts`)를 먼저 돌리고, 새 job `mutation`은 수동 실행(`workflow_dispatch`)에서 입력 `mutation`을 켰을 때만 커밋 SHA 앞 8자리를 10진수로 바꾼 시드로 `bun run test:mutation`을 15분 상한 안에서 돌립니다. dev push 트리거와 자동 실행 job은 늘지 않았고 dev→main PR의 필수 job은 `unit`·`contract`·`android` 그대로입니다. dev 머지 전 로컬 뮤테이션(새 무작위 시드) 규칙도 그대로이고, `test/unit/ci-workflow.test.ts`가 트리거·조건·시간 상한을 확인합니다. 호환성 영향은 없습니다.
- 업데이트 버튼과 자동 되돌리기(npm 배포 계획 Todo 23, 개선 77 연결 지점): npm 설치에서 웹 설정의 "업데이트" 버튼, `zigmini update [버전] [--force]`, 앱 포트의 인증된 `POST /api/update`가 업데이트를 시작합니다. 게이트웨이가 자기 DB 연결로 `VACUUM INTO <home>/data/backups/preupdate-<시각>.sqlite` 백업을 만들고 일회 launchd 작업 `<prefix>.updater`(`zigmini _update-helper`)가 지금 패키지를 `bun pm pack`으로 저장(npm 불필요) → `bun add -g` → 권한 동의 전환 → 엔진 고정 버전이 바뀌면 `setup --engine-only` → 브리지·게이트웨이 재시작(`UpdateStrategy` `restartAll`) → health `omo:"ready"`를 120초까지 기다리고, 실패하면 DB·패키지·엔진 링크·동의 기록을 되돌립니다(백업 뒤에 생긴 기록은 없어질 수 있음). 진행 중인 턴이 있으면 409(`force`로 진행), 권한 안내문 버전이 바뀌면 맥의 웹 창이나 터미널에서 `동의`를 입력한 뒤에만 진행(앱 요청은 409), 공유 스키마를 올리는 엔진 변경은 확인 뒤에만 진행합니다. 진행·결과는 `update.progress`/`update.result` 이벤트로 웹과 Android 앱(진행 줄만, 앱 안 업데이트 버튼은 아직 없음)에 보입니다. `src/engine/compat.json`에 `threadSchema`를 더했습니다. checkout 설치(이 맥의 Docker 운영)는 바뀌지 않습니다(버튼 없음, 요청은 409).
- 새 버전 알림: 게이트웨이가 시작할 때와 6시간마다 npm 레지스트리에서 `zigmini`의 `dist-tags.latest`를 읽고(`ZIGMINI_REGISTRY_URL`로 시험 레지스트리 지정), 지금 버전보다 새 버전이면(prerelease 비교, 예: `0.7.0-beta.15` > `0.7.0-beta.14`) 이벤트 `version.available`을 버전마다 한 번 보냅니다(npm 배포 계획 Todo 22). 웹은 상단 알림 줄과 설정의 "업데이트" 영역, Android 앱은 활성 게이트웨이의 알림 줄에 보이고, 새 `GET /api/update/status`가 상태를 줍니다. checkout 설치(이 맥의 Docker 운영)는 알림만 받고 업데이트 버튼 대상이 아닙니다(`updatable: false`). 조회 실패(404 포함, 아직 npm에 발행 전)는 화면에 보이지 않고 다음 주기로 넘어가며 `zigmini doctor`의 "새 버전 확인" 경고에만 나옵니다. 업데이트 실행은 하지 않으며 버전 번호와 기존 API는 바뀌지 않습니다.
- 테스트(Android, Todo 44): 등록 게이트웨이 가져오기의 변이 테스트 제외 목록을 고쳤습니다. GatewayEntry에 기본값 필드(icon)가 생겨 `legacyGatewayEntry` 생성자 호출의 기본값 마스크가 16에서 48로 바뀌었는데, 제외 목록이 옛 위치(16to17)만 가리켜 `legacyGatewayEntry@BIPUSH#1:48to49` 변이가 살아남았습니다(기본값 없는 gatewayId 비트만 바꾸는 동등 변이). 이제 마스크 제외는 생성자 바이트코드의 기본값 비트에서 유도하므로 다음 기본값 필드가 생겨도 목록을 고치지 않습니다. `return null` 제외는 값이 곧바로 null인 반환으로 좁혔습니다(분기가 합쳐지는 반환은 제외하지 않음). 앱 동작은 바뀌지 않으며 테스트 파일만 바뀝니다.
- 보안: 웹 포트의 외부 접속 변경 요청(`POST /api/access`)이 Origin(없으면 Referer) 헤더가 게이트웨이 자신의 웹 주소(`http://127.0.0.1:<웹 포트>`, `http://localhost:<웹 포트>`)가 아니면 403(`forbidden_origin`)으로 거부하고 아무것도 쓰지 않습니다(Todo 27 검증 후속). 주인 브라우저에 열린 다른 사이트가 등록 QR 주소를 바꾸는 것을 막습니다. 헤더가 없는 CLI·curl 요청과 게이트웨이 웹 화면은 그대로 되고, 다른 경로는 바뀌지 않습니다.
- 외부 접속 선택: `zigmini setup --access <tailscale|lan|domain>`(대화형이면 질문)이 폰 접속 주소를 정해 `<홈>/access.json`에 쓰고, 앱 포트(`ZGW_LAN_PORT`, `ZGW_LAN_HOST=0.0.0.0`)를 launchd 환경에 넣습니다(Todo 27). Tailscale은 `tailscale status --json`의 MagicDNS 이름(없으면 100.x)을 읽고 CLI가 없으면 맥·폰 설치 안내를, 집 Wi-Fi는 기본 경로의 사설 IP를, 자기 도메인은 `https://` 주소만 받아 서비스 시작 뒤 `/api/enroll/ping`으로 확인하고 실패하면 설치는 두고 경고와 Caddy 예시를 보입니다. 등록 QR은 이 주소를 쓰고, `zigmini doctor`에 "외부 접속" 항목이, 웹 `설정`에 다시 고르는 영역(`/api/access`, 웹 포트 전용)이 생겼습니다. Tailscale·공유기·프록시 설정은 바꾸지 않습니다. `--access` 없이 비대화형으로 돌리면 앱 포트는 지금처럼 꺼진 채로 남고, 이 맥의 Docker 운영에는 영향이 없습니다.
- Android 앱 새 버전 규칙(`servedAppOf`)이 검증을 통과한 앱을 별도의 return으로 돌려주게 나눴습니다(Todo 20 후속). 뮤테이션 실행의 "이미 null을 돌려주는 return" 제외 규칙이 성공 경로를 숨기지 않고, 새 감시 테스트가 이를 확인합니다. 앱 동작과 호환성은 바뀌지 않습니다.
- 앱 내려받기: 게이트웨이가 패키지의 `assets/android/zigmini.apk`와 `zigmini.apk.json`(versionCode·versionName·sha256)을 앱 포트 `GET /app/zigmini.apk?t=<토큰>`으로 제공합니다(npm 배포 계획 Todo 20, 개선 88). 링크는 웹 포트 `POST /api/app/download-link`가 만들고 10분 동안 여러 번 쓸 수 있으며, 토큰이 없거나 틀리면 403, 만료되면 410입니다. 이 경로만 앱 포트의 브라우저 차단에서 빠지고, 다른 앱 포트 경로와 웹 UI 차단은 그대로입니다. 웹 `설정`에 "앱 내려받기" QR·버전·"출처를 알 수 없는 앱 설치 허가가 필요합니다" 안내가 생기고(기기 등록과 한 스크롤 영역으로 묶어 QR이 잘리지 않음), `zigmini pair --apk`와 `zigmini setup` 마지막 단계가 같은 QR을 터미널에 그립니다. Android 앱은 활성 게이트웨이의 `GET /api/app/version` versionCode가 설치된 값보다 크면 "새 앱 버전" 줄과 내려받기 버튼(브라우저로 새 링크 열기)을 보입니다. 호환성: APK 파일이 없는 설치(이 맥의 checkout 포함)는 기능 꺼짐(`available:false`)으로 보이고, 이 기능이 없는 옛 게이트웨이(404)에서는 앱이 안내를 보이지 않습니다. 버전 번호는 바꾸지 않습니다.
- 사용량 명령: 웹·앱 채팅의 `/usage`를 게이트웨이가 직접 답합니다(Todo 25, 개선 30). 에이전트 폴더의 `auth.json`과 `credential-pool-state.json`을 읽기만 하고, 계정 슬롯마다 Claude·ChatGPT·Grok·Kimi 사용량 API를 병렬로 불러 슬롯 이름, 제공자, 남은 비율, 초기화 시각, 고정 슬롯, 최근 사용 시각을 알림으로 보입니다. 한 계정이 실패해도 그 슬롯만 "조회 실패"로 표시하고, 토큰·이메일·계정 id·서버 응답 본문은 응답과 로그에 넣지 않습니다(이메일 모양의 슬롯 이름은 "계정 N"). 슬래시 메뉴(웹·앱 공통 `/api/commands`)에 `/usage`가 붙습니다. 이 맥의 Docker 실행은 `auth.json`이 마운트되지 않아 "이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)"로 답하며, `compose.yaml`은 바뀌지 않습니다.
- 비밀 값 검사: Android 시험 `EnrollmentGuardTest.kt`의 가짜 등록 토큰(알파벳 순서 문자열)을 허용 목록(`scripts/secret-scan.allow.json`)에 이유와 함께 넣었습니다. 실제 비밀 값이 아니며 검사 규칙은 바뀌지 않습니다.
- 수정: Todo 15 검증 지적을 반영했습니다. 통합 브랜치 머지 때 손상된 CHANGELOG의 Todo 21 줄을 원본대로 복구하고, `zigmini pair`·setup의 터미널 QR 여백을 QR 규격의 4모듈로 넓혔으며(블록 문자를 비트맵으로 그려 jsqr로 디코드해 확인, `test/fixtures/qr-decode.ts --ansi`), 앞 항목의 오타(끊습니다)를 고쳤습니다. 동작 변화는 터미널 QR 여백뿐입니다.
- 증거: Todo 15의 뮤테이션 증거(`.omo/evidence/mutation/*enroll-web*`, `*cli-pair*`)를 통합 브랜치 머지 뒤 트리에서 새 시드로 다시 만들고, QA 증거 텍스트에 머지 뒤 재확인 결과를 덧붙였습니다. 코드와 동작 변화는 없습니다.
- 기기 등록 화면과 터미널 QR: 웹 상단의 새 `설정` 버튼이 모달 패널을 열고 "기기 등록" 영역에 등록 QR(`zigmini://enroll` payload, 유효 10분·한 번 사용)과 남은 시간을 보입니다(Todo 15, 개선 89). 만료되면 QR을 지우고 "새로 만들기" 버튼만 남기며, 등록된 기기 목록(이름·모델·마지막 접속)에서 "등록 취소"를 5초 안에 두 번 누르면 그 기기를 지우고 연결을 끊습니다. `zigmini setup`의 마지막 단계와 새 명령 `zigmini pair`가 같은 라이브러리(`web/vendor/qrcode.js`, qrcode-generator 1.4.4, MIT)로 터미널에 QR을 그리고, 화면과 터미널 어디에도 토큰 문자열을 따로 출력하지 않습니다. 웹 UI는 여전히 127.0.0.1에서만 열리고 앱 포트 동작과 버전 번호는 바뀌지 않습니다. 개발 의존성 `jsqr`(Apache-2.0)은 QA 캐처 디코드(`test/fixtures/qr-decode.ts`)에만 씁니다.
- 테스트: `zigmini setup`의 뮤테이션 감시 테스트에 npm 설치가 전체 접근 동의를 거절하면 종료 코드 3으로 끝나고 홈 폴더를 만들지 않으며 엔진 설치와 서비스 시작을 하지 않는 것을 확인하는 항목을 추가했습니다(Todo 43). 이전에는 `return EXIT_DECLINED;` 삭제 변이가 살아남았습니다. 제품 코드와 호환성은 바뀌지 않습니다.
- 테스트: Android 라이브 테스트 `GatewayLiveTest`가 4자리 코드 요청 대신 QR 등록 방식으로 기기를 등록합니다(npm 배포 계획 Todo 42). 웹 포트 `POST /api/enroll/tokens`로 토큰을 받고 앱 포트 `POST /api/enroll/exchange`로 바꿔 `Authorization: Bearer` 인증 값을 씁니다. `./android/build.sh test-live` 전용 테스트이며 앱·게이트웨이 코드와 호환성에는 영향이 없습니다.
- Android: 앱이 여러 게이트웨이를 따로 저장하고 QR로 등록합니다(개선 88·89, npm 배포 계획 Todo 16). 게이트웨이마다 주소·인증 값(`zigmini.secret.<gatewayId>`, Keystore 별칭 `zigmini-device-<gatewayId>`)·음성 답변 설정을 따로 두고, 전환하면 채팅·기록 커서·확인함·진행 중인 요청을 새로 시작해 한 게이트웨이의 요청·답이 다른 게이트웨이로 가지 않습니다. 연결 화면(연결 상태 표시를 누름)에서 게이트웨이를 고르고 지우며, `zigmini://enroll` QR(zxing-android-embedded, Apache-2.0)이나 주소+등록 토큰 붙여 넣기로 추가합니다. 4자리 코드 요청 버튼은 없앴습니다. 모든 요청은 `Authorization: Bearer`를 쓰고, 집 밖 주소는 https만 받습니다(http는 사설 IP·100.64/10·`*.ts.net`·`.local`만). 호환성: 기존 앱의 `server`와 인증 값은 첫 실행 때 첫 게이트웨이로 그대로 옮겨지고(다시 등록 불필요, 옛 저장 값은 지우지 않음), 이 항목은 `/api/gateway`가 200을 줄 때까지 기존 `zgw_device` 쿠키도 함께 보내므로 Todo 35 배포 전의 운영 게이트웨이에도 계속 붙습니다.
- Android: release 서명 후속 수정입니다(Todo 21 검증 지적). `android/build.sh`가 환경에서 상속된 `DOCKER_EXTRA` 값을 쓰지 않고 항상 비운 뒤 시작하는 것을 감시 테스트로 확인하고, Gradle의 release 작업 감지를 `^(assemble|bundle|package|sign)Release$` 로 고정해 `packageReleaseResources` 같은 작업이 서명 변수를 요구하지 않게 했습니다. 서명 변수가 없으면 release 빌드는 그대로 실패합니다. 호환성에는 영향이 없습니다.
- Android: `./android/build.sh release`와 `android/app/build.gradle.kts`의 release 서명 설정을 추가했습니다(npm 배포 계획 Todo 21). 키·별칭·비밀번호 파일을 `ZIGMINI_ANDROID_KEYSTORE`·`ZIGMINI_ANDROID_KEY_ALIAS`·`ZIGMINI_ANDROID_STORE_PASSWORD_FILE`·`ZIGMINI_ANDROID_KEY_PASSWORD_FILE`로 받고(키는 `volume:<볼륨>/<파일>` 형식으로 Docker 볼륨 안 파일도 지정), 하나라도 없으면 debug 키로 대신 서명하지 않고 종료 코드 1로 실패합니다. 키와 비밀번호 파일은 빌드 컨테이너에 읽기 전용으로만 마운트하며, 결과는 `android/dist/zigmini.apk`와 sha256, `apksigner verify --print-certs` 인증서 출력입니다. `apk`·`test` 명령, CI `android` job(debug 빌드)과 `versionCode`·`versionName` 규칙은 바뀌지 않습니다. 이 맥의 기존 debug 키로 서명한 release APK는 지금 폰 앱과 같은 인증서라 호환 문제가 없습니다.
- 증거: Todo 14 QA 증거 파일(`.omo/evidence/npm-distribution/task-14-npm-distribution.txt`)에 남은 이 맥의 LAN IP를 `<lan-ip>`로 가렸습니다. 코드와 동작 변화는 없습니다.
- 기기 등록: QR 등록 토큰(유효 10분, 한 번만 사용, 해시만 저장)을 추가했습니다(개선 89, Todo 14). 웹 포트 `POST /api/enroll/tokens`가 토큰과 `zigmini://enroll` payload를 만들고, 앱 포트 `POST /api/enroll/exchange`(IP당 분당 10회, 넘으면 429)가 토큰을 승인된 기기 인증 값으로 바꿉니다. 앱 포트는 이제 `Authorization: Bearer` 또는 기존 `zgw_device` 쿠키가 없으면 401이고, 4자리 코드 요청(`/api/device/request`)은 없어졌습니다. 기존 페어링 기기와 `GET /api/device/status`는 그대로 동작하고 새 `GET /api/gateway`·`/api/enroll/ping`이 생겼습니다. 웹 포트 동작과 버전 번호는 바꾸지 않습니다. 4자리 코드로 새 기기를 등록하던 옛 앱은 QR 등록 앱(Todo 16)이 필요합니다.
- 웹: 채팅의 지그 말풍선이 에이전트 프로필을 따릅니다(개선 87, npm 배포 계획 Todo 18). 말풍선 이름은 고정 "zigmini" 대신 프로필의 에이전트 이름(기본 "지그")이고, 아바타는 에이전트 아이콘이 있으면 그 이미지, 없으면 지금의 기본 글자 "Z"입니다. 참조 칩과 참조 인용의 에이전트 라벨도 같은 이름을 씁니다. 이름이나 아이콘을 바꾸면(`profile.updated`) 이미 그린 말풍선과 라벨도 사용자 말풍선처럼 바로 바뀝니다. 사용자 말풍선과 게이트웨이 API는 바뀌지 않으며 호환성 변경은 없습니다.
- 계획: npm 배포 계획의 Wave 1 체크박스(Todo 7·8·9·10·11·12·13·38)를 완료로 표시하고 Wave 0 통합 관문 결과(`.omo/evidence/npm-distribution/wave0-gate.json`)를 기록했습니다. 코드와 운영 동작 변화는 없습니다.
- CLI: `zigmini doctor [--json] [--fix]`를 추가했습니다(Todo 11). `doctor.sh`의 검사를 옮겨 launchd 라벨(게이트웨이·브리지), 브리지 포트, `/api/health`와 omo 연결, 음성(켜짐일 때만), OMO 고정·전역·npm 최신 버전, RPC 호스트 데몬 목록(나열만), thread gateway 스키마, 디스크 여유, 권한 동의 상태를 점검하고, 게이트웨이에 숫자만 돌려주는 `GET /api/doctor`(승인된 기기 수, 저장된 대화 턴 수, 모델 제공자 수)를 더했습니다. 이상이 하나라도 있으면 종료 코드 1이며, `--fix`는 이상 있는 launchd 에이전트만 다시 띄우고(등록되어 있으면 `kickstart -k`, 아니면 plist로 `bootstrap`) 프로세스에 신호를 보내지 않습니다. 이 맥의 운영 `doctor.sh`는 그대로이며 호환성 변경은 없습니다.
- 엔진: 공유 에이전트 폴더 스키마 충돌 예방을 추가했습니다(버그 73, Todo 12). 브리지 시작 전과 `zigmini start`가 `<에이전트 폴더>/gateway/gateway.sqlite`의 스키마(복사본으로만 읽음)를 엔진 지원 최대와 비교하고, 더 새면 브리지를 띄우지 않고 로그·`/api/health`(`omo: "schema_too_new"`, `schemaGuard` 안내)·웹 상단·앱 알림으로 `zigmini update` 또는 전용 폴더(`zigmini setup --agent-dir`)를 안내합니다(`zigmini start` 종료 코드 1). 도크터는 전역 OMO가 엔진 고정 버전보다 새면 경고하고, 업데이트 사전 검사용 스키마 상승 안내 함수를 두었습니다. 이 맥의 운영 브리지는 `start.sh`·`host/omo-bridge/restart.sh`가 `ZGW_SCHEMA_GUARD=warn`을 정해 경고만 하고 멈추지 않습니다. 저장소를 고치거나 스키마를 내리지 않으며 호환성 변경은 없습니다.
- 엔진 설치 수정: 후보의 실행 링크가 순정 폴더를 가리키지 않게 재배치하고 current 전환 전에 확인합니다. upstream SUL 전문을 해시로 고정해 MIT 고지와 구분하고 기존 후보의 수정 고지도 복구하므로 실제 패치 엔진과 올바른 동의 기록을 사용합니다. 운영 설치·버전은 바꾸지 않습니다.
- 엔진 설치: Bun만으로 고정 OMO를 받고 git·npm 없이 30개 파일의 패치 전후 해시를 확인합니다(Todo 8). 수정·라이선스 고지와 동의 기록을 남기고 RPC 세션·확장 도구 확인 뒤에만 current 링크를 바꾸므로 실패 시 기존 엔진을 유지합니다. 운영 설치와 버전 번호는 바꾸지 않습니다.
- 테스트: OMO 검증(`check-omo.sh`)이 실패한 묶음의 `processes`·`slots`·`failureCapturedAt`을 체크 JSON에 쓰는 연결을 `check.ts`를 실제로 실행하는 테스트로 확인합니다(Todo 13 재검증 지적). 통과한 실행에는 이 값이 없음도 확인합니다. 제품 동작과 호환성은 바뀌지 않습니다.
- 호스트: OMO 검증(`check-omo.sh`) 보완입니다(Todo 13 검증 지적). 실패 시각의 `processes`·`slots`를 모든 묶음이 끝난 뒤가 아니라 처음 실패한 묶음 직후에 남기고, 시험 묶음은 이 검증이 정한 실행 홈을 `ZGW_HOME`으로 받습니다(`ZIGMINI_HOME`만 준 경우에도 운영 홈에서 돌지 않음). 운영 동작과 호환성에는 영향이 없습니다.
- 호스트: OMO 검증 도구(`check-omo.sh`, `host/omo-check/check.ts`)가 엔진 어댑터(`src/engine/omo-ai.ts`)의 설치 폴더·패키지 이름을 쓰고, 테스트 묶음이 실패하면 체크 JSON에 실패 시각의 `processes`(bun·omo 프로세스 요약, 비밀 값 인자는 가림)와 `slots`(슬롯 상태)를 남깁니다(개선 26, 버그 58, npm 배포 계획 Todo 13). 시험용 테스트 묶음은 상속된 `ZIGMINI_HOME` 없이 실행해 `ZGW_HOME`만 준 격리 홈에서도 통과합니다. 두 도구는 checkout 전용 개발자 명령이며 예약 `com.zigmini.omo-check`는 disabled·미등록 그대로입니다. 운영 동작과 호환성에는 영향이 없습니다.
- 내부 구조: OMO 실행·환경·지원 스키마·버전 정보를 Docker에 포함되는 `src/engine/` 어댑터로 모았습니다(Todo 7). checkout 실행 인자와 환경 및 `ZGW_OMO_BIN` 우선순위는 유지하며, npm 설치는 Node 대신 Bun으로 엔진을 실행합니다.
- 테스트: 상속된 `ZIGMINI_HOME`이 샌드박스의 `HOME`·`ZGW_HOME`을 덮지 않도록 격리했습니다. 테스트 환경 변수만 변경하며 게이트웨이 우선순위와 운영 동작은 그대로입니다.
- 권한 동의 검증 수정(Todo 38): npm 설치 판별(`installKind`)이 Bun 폴더와 패키지 폴더를 실제 경로로 비교합니다. 그래서 `BUN_INSTALL`이 `/tmp` 같은 심볼릭 링크를 지나도 setup이 동의를 묻고, 동의 없는 `zigmini start`·`restart`는 서비스처럼 종료 코드 0으로 끝납니다. checkout 판별과 운영 동작은 바뀌지 않습니다.
- 권한 동의: npm 설치(`bun add -g zigmini`)는 풀 액세스 권한 안내문(`assets/permission-notice.json`, 버전 1)에 정확히 `동의`를 입력해야 설치·시작합니다(Todo 38). 거부·Enter·EOF면 `zigmini setup`이 아무것도 만들지 않고 종료 코드 3으로 끝나고, 동의 기록(`<home>/consent.json`, 0600)이 없거나 안내문 버전이 바뀌면 `zigmini start`·`restart`, 게이트웨이와 브리지가 거부 문구를 남기고 포트를 열지 않고 종료 코드 0으로 끝납니다. `zigmini consent`로 다시 동의하고 `zigmini status`가 동의 상태를 보입니다. 동의를 건너뛰는 옵션·환경 변수는 없습니다. 이 맥의 checkout·Docker 실행은 검사하지 않으므로 운영 동작은 바뀌지 않습니다.
- CLI: `zigmini setup` 검증 수정입니다(Todo 10). `--agent-dir` 없이 다시 돌려도 `config.env`의 `ZGW_OMO_AGENT_DIR`를 전용 폴더로 보고 그 폴더에서 모델 계정을 세며, 잘못된 `config.env`는 에이전트 단계 전에 멈춥니다. 로그인 안내는 엔진이 아직 없어도 실패하지 않고 setup의 환경 값(`ZGW_OMO_BIN`)을 씁니다. 운영 동작은 바뀌지 않습니다.
- CLI: `zigmini setup`을 추가했습니다(npm 배포 계획 Todo 10). 플랫폼(Apple Silicon 맥, Bun 1.4 이상, 아니면 종료 코드 2) 확인 → 홈 폴더와 권한(secrets·run 0700, 토큰 0600) → 브리지 토큰 → 엔진 설치·라이선스 동의 → 에이전트 폴더(기본 공유 `~/.omo/agent`, `--agent-dir`로 전용) → 모델 계정 확인(제공자가 없으면 `/login` 안내, npm 설치의 `/api/health`에 `providers`, 0이면 웹 상단 안내) → Notion 토큰(선택) → `config.env`에 `ZGW_OMO_PERMISSION_PRESET=full-access`와 셸 PATH(없을 때만) → 음성 설정 파일이 없을 때만 `off` → launchd 등록과 시작을 차례로 하며, 다시 돌려도 결과가 같습니다. `config.env`의 다른 키와 기존 음성 설정·토큰은 바꾸지 않고, 옵션 값의 줄바꿈은 거부합니다. `--access`는 받기만 하고 접속 주소 설정은 Todo 27이 추가합니다. checkout·Docker 실행과 이 맥의 운영 동작은 바뀌지 않습니다.
- CLI: `zigmini stop`(과 `stop --uninstall`)이 plist 파일이 지워졌지만 launchd에 아직 등록된 에이전트를 건너뛰고 "실행 중인 에이전트가 없습니다"로 끝나던 문제를 고쳤습니다(npm 배포 계획 Todo 9 후속). 이제 plist가 없어도 라벨 상태를 확인해 등록되어 있으면 bootout하고 프로세스가 끝날 때까지 기다립니다. 없는 plist는 지우지 않습니다. 이 맥의 운영 라벨과 Docker 운영에는 영향이 없습니다.
- CLI: launchd 에이전트 생성기 `src/cli/launchd.ts`와 `zigmini start`·`stop`·`stop --uninstall`·`restart [gateway|bridge]`·`status`를 추가했습니다(npm 배포 계획 Todo 9). `<접두사>.gateway`·`<접두사>.bridge` plist(기본 `com.zigmini`, `ZIGMINI_LAUNCHD_PREFIX`로 바꿈)는 비정상 종료만 다시 띄우고(`KeepAlive` `SuccessfulExit:false`, `ThrottleInterval` 10), 로그는 `<홈>/logs/<이름>.log`, 환경은 실행 홈·포트·`PATH`·`BUN_INSTALL`에 `<홈>/config.env`를 합칩니다. `start`는 `/api/health`의 `omo:"ready"`를 120초까지 기다리고, `stop`은 에이전트와 그 하위 프로세스가 끝날 때까지 15초 기다립니다(신호는 보내지 않음). 같은 라벨에 이 패키지의 스크립트를 돌리지 않는 plist(이 맥의 옛 `com.zigmini.gateway`처럼 `start.sh`를 도는 형태)가 있으면 start·stop·restart가 그 plist를 건드리지 않고 "`zigmini migrate`를 쓰세요"로 거부합니다(종료 코드 1). `~/Documents`·`~/Desktop`·`~/Downloads` 안의 패키지도 거부합니다. 이 맥의 Docker 운영과 기존 라벨은 바뀌지 않습니다. npm 설치의 브리지가 OMO를 띄우려면 Todo 7(Bun으로 실행) 전까지 `config.env`의 `PATH`에 node가 있어야 합니다(setup, Todo 10이 씁).
- 계획: npm 배포 계획의 Wave 0 체크박스(Todo 1·2·3·4·5·6·39)를 완료로 표시하고, 실행 중 발견한 Todo 41(테스트 샌드박스의 `ZIGMINI_HOME` 격리)을 추가·완료로 기록했습니다. 코드와 운영 동작 변화는 없습니다.
- 호스트: 무거운 명령 슬롯의 검증 수정입니다(Todo 1). 슬롯 폴더를 `src/runtime/paths.ts`의 실행 홈 아래 `heavy-slots`로 정해 `check-omo`와 `android/build.sh`가 같은 환경에서 같은 폴더를 씁니다(환경 변수가 없으면 `~/.zigmini/heavy-slots`, 이 맥 운영 스크립트처럼 `ZGW_HOME`을 주면 그 아래). `check-omo`도 `ZGW_HEAVY_SLOT` 표시를 따라 `bun run heavy omo-check -- ./check-omo.sh`가 더 이상 자기 슬롯을 기다리며 멈추지 않습니다. 등동 변이로 잘못 제외한 변이 2개를 감시 테스트로 잡습니다. 운영 게이트웨이와 CI 동작은 바뀌지 않습니다.
- 호스트: 무거운 명령의 실행 슬롯 `host/heavy-slot.ts`를 추가했습니다(개선 40, npm 배포 계획 Todo 1). `bun run heavy <android|test|mutation|omo-check> -- <명령>`은 종류별 상한(android 1, test 2, mutation 1, omo-check 1)과 전체 상한 2 안에서만 명령을 시작하고, 기다리는 동안 10초마다 "슬롯 대기"를 출력하며, 죽은 PID의 슬롯은 신호 없이 회수합니다. `./android/build.sh`(apk, test, release, mutation, app-test, test-live)와 `./check-omo.sh`의 테스트 실행이 스스로 슬롯을 얻습니다(슬롯 폴더 `$ZGW_HOME/heavy-slots`). `ZGW_HEAVY_SLOTS=off` 또는 `CI=true`이면 슬롯 없이 실행하므로 CI 동작과 `test:all`은 그대로입니다. 게이트웨이 컨테이너와 브리지 동작은 바뀌지 않습니다.
- 패키지: 패키지 파일 목록 검사(`scripts/package-shape.ts`)가 `secrets` 폴더를 최상위뿐 아니라 어느 깊이에 있어도(`host/secrets/x`, `a/secrets`) 금지 경로로 보고 실패합니다. `*.sqlite`도 어느 깊이에서나 금지합니다. 검사를 더 엄격하게 할 뿐 운영 동작이나 호환성에는 영향이 없습니다.
- 패키지: 공개 npm 패키지 `zigmini`의 형태를 만들었습니다(npm 배포 계획 Todo 4, 발행 없음). `package.json`에서 `private`를 없애고 `bin`(`bin/zigmini`), `files` 허용 목록, `license`, `engines`(Bun 1.4 이상), `os`/`cpu`(darwin/arm64)를 정했으며 설치 때 실행되는 스크립트는 없습니다. `bin/zigmini`는 Apple Silicon 맥(종료 코드 2)과 Bun 설치(종료 코드 127)를 확인한 뒤 `src/cli/main.ts`(지금은 `--version`·`--help`만)를 실행합니다. `LICENSE.md`(Sustainable Use License 1.0)와 `THIRD_PARTY_NOTICES.md`를 추가했고, `scripts/package-shape.ts`와 단위·뮤테이션 테스트가 패키지 파일 목록(금지 경로, 필수 파일, 압축 60MB 상한)을 검사합니다. 운영 Docker 배포와 게이트웨이 동작은 바뀌지 않으며 호환성 문제는 없습니다.
- 내부 구조: 홈·데이터·로그·비밀 값·OMO·세션·음성·백업 경로와 포트, launchd 라벨 접두사를 `src/runtime/paths.ts` 한 곳에서 정합니다(npm 배포 계획 Todo 2). 우선순위는 명시 `ZGW_*` 변수 → `ZIGMINI_HOME` → `ZGW_HOME` → `~/.zigmini`이고, 홈에 `gateway-data/`가 있으면 지금 폴더 배치를 그대로 씁니다. 운영 셸 스크립트가 `ZGW_HOME`을 `~/.zigmini-gateway`로 export하고 `Dockerfile`이 Notion 토큰 경로를 지정하므로, 이 맥의 Docker 운영 경로와 설정 값은 바뀌지 않습니다. 변수 없이 호스트에서 띄우면 데이터 기본값이 `./data`에서 `~/.zigmini/data`로, TTS 기본 포트가 23244에서 23245로 바뀝니다. 설치 방식 판별 `installKind()`를 추가했습니다.
- 스크립트: 비밀 값·개인 값 검사기 `scripts/secret-scan.ts`를 추가했습니다(npm 배포 계획 Todo 5). `--history`(모든 ref의 커밋 변경 내용·메시지·작성자), `--pack`(npm·bun dry-run 목록 또는 tarball), `--apk-sources`(Android main 소스)를 검사하고, 규칙은 `scripts/secret-scan.rules.json`, 허용 목록은 `scripts/secret-scan.allow.json`(항목마다 이유)에 있습니다. 결과 JSON에는 값의 앞 4글자와 길이만 남고, 자격 증명은 모든 입력에서, 개인 값(이메일·IP·개인 경로·도메인)은 패키지·APK 소스에서만 실패(종료 코드 1)합니다. 이력 검사 결과는 `.omo/evidence/npm-distribution/secret-scan-history.json`입니다. 게이트웨이·앱 동작과 운영 변경은 없고, 호환성 영향도 없습니다.
- 테스트: 이미지 검사 가드가 컨테이너 안에서 실행하는 `bun -e` 코드를 받아 구문 검사를 하도록 보강했습니다(뮤테이션 재검증 수정). 스크립트 동작과 호환성 변화는 없습니다.
- 테스트: 이미지 검사 스크립트의 건강 확인 재시도(40회) 가드, 가드 실행 뒤 임시 폴더 제거, compose와 같은 `ZGW_TTS_MODEL` 환경 변수를 보강했습니다(Todo 39 검증 수정). 동작·호환성 변화는 없습니다.
- 운영/테스트: `scripts/docker-image-check.sh`를 추가했습니다(npm 배포 전환 Todo 39). 운영 태그 `dev`·`previous`와 `docker compose`를 쓰지 않고 `zigmini-gateway:qa-<시각>` 이미지와 `zigmini-qa-<시각>` 컨테이너(시험 포트 18780·18781, 임시 데이터 폴더)를 만들어 `/api/health` 200과 `ok` 필드, `/version` 답의 패키지 버전과 OMO 고정 버전을 확인한 뒤 모두 지웁니다. 실패하면 종료 코드 1이고 정리는 끝까지 합니다. 운영 코드·동작 변경과 호환성 문제는 없고, 감시 테스트(`test/mutation/docker-image-check.test.ts`)를 함께 추가했습니다.
- 호환성: OMO·senpi 고정 버전을 `src/engine/compat.json`으로 옮겼습니다. Docker 빌드와 버전 확인은 새 경로를 사용하며 고정 버전 값은 유지합니다.
- 배포 파일: 앱의 기본 게이트웨이 주소를 비우고, 주소 저장 전 등록 요청을 막았습니다. 기존 저장 주소는 유지합니다. 공개 앱 소스와 패치 기록에서는 개인 IP·도메인·사용자 홈 경로를 제거했습니다. 사용자 결정에 따른 예외로 0.7.0-beta.6의 두 adb 설치 기록에서는 계정 이름만 `실행 계정 이름@redacted`으로 바꾸고 나머지 내용은 보존했습니다.
- 문서: npm 배포 전환 계획 `.omo/plans/npm-distribution.md`를 추가했습니다(작업 b378c7c3). 패치 예정 작업 A(89·88·87·73·77·66)와 B(30·40·26·58·47), 노트에 없는 필요 작업 7개, 풀 액세스 권한 필수 동의를 할 일 40개와 단계 8개로 정리했습니다. 사용자 결정과 기본값은 계획 맨 앞 표에 있습니다. plan-reviewer 고정밀 검토 11회 끝에 OKAY를 받았습니다. 코드와 동작 변경은 없습니다.
- 문서: 패치 예정 노트에 개선 89 "QR 기기 등록 토큰으로 앱 페어링, 앱은 기기 인증 값으로만 접속"을 추가했습니다(사용자 필수 요구, npm 배포 선행 조건, 미착수). 지금의 LAN 포트 앱 구분(`Origin`·User-Agent 검사, `src/main.ts:479-489`)과 4자리 코드 승인 흐름의 한계, 기기 목록·취소, 토큰 만료·일회용, 보안 메모, 미결정 사항(주인 브라우저 접근 정책, 기존 폰 앱 이전)을 적었습니다. 코드와 동작 변경은 없습니다.
- 문서: 패치 예정 노트에 버그 90 "웹 버튼 툴팁(단축키 안내 포함)이 사용자 브라우저에서 표시되지 않음"을 기록했습니다(사용자 결정: 기록만, 미착수). 코드와 동작 변경은 없습니다.
- 문서: 패치 예정 노트에 버그 91 "확인함의 '상태 확인'·답·삭제가 main에 보내는 내부 명령(`ZGW_DECISION_COMMAND`)이 채팅창에 사용자 메시지로 보임"을 기록했습니다(원인 확인됨: 결정 명령을 `message.user`로 저장하고 웹·앱이 거르지 않음. 수정 방향: 채팅에서 숨기고 이벤트 패널에만 표시, 미착수). 코드와 동작 변경은 없습니다.
- 테스트: 패키지 모양 시험의 실행기 확인 두 개(`bin/zigmini --version`, Bun 없는 PATH의 종료 코드 127)가 Linux CI에서도 같은 결과를 내도록 가짜 `uname`(Darwin arm64)으로 플랫폼을 고정했습니다(npm 배포 계획 Todo 53, PR #12 CI `unit` 실패). 출하 코드는 바뀌지 않습니다.
- 테스트: 단위 시험 전체(`bun test test/unit`)가 Linux CI에서도 통과하도록 했습니다(npm 배포 계획 Todo 54, PR #12 CI `unit` 2차 실패 8건). macOS `plutil`을 일부러 쓰는 launchd 시험 세 개는 macOS에서만 돌고(로컬 검사에서는 그대로 실행), 실제 CLI를 부르는 동의·doctor 시험 다섯 개는 Bun preload(Darwin arm64)와 가짜 `launchctl`로 플랫폼을 고정해 모든 플랫폼에서 돕니다. 출하 코드는 바뀌지 않습니다.

## 0.7.0-beta.14 - 2026-10-14

Release of the completed dev changes through the improvement 88 record (release work b23018e7). Version: `package.json` and Android `versionName` `0.7.0-beta.14`, Android `versionCode` 16. `test/contract/compat.json` stays OMO `5.1.30` / senpi `2026.10.11`. The entries below keep each work unit's original text; this release supersedes their deployment-pending statements.

- Gateway and bridge: ship the bug 72 follow-up (work 5bbac546). A main input whose consumption was never proven is released from the turn after two settled idle turns (`main.input.handled`, reason `unconsumed_released`), which ends the permanent `unfinished_turn` rotation blocker. Forced main session rotation (bug 72 proposal 4): the main session rotates between main turns when its file reaches 50 MiB or after 11 completed compactions (first + 10 update compactions), even with works, updates, decisions or questions open; open native questions become inbox decisions answered by resume. The bridge adds the RPC `zgw.continuity_readiness_forced`. No database migration.
- Docs: bug 85, bug 86 and improvements 87 and 88 are recorded in `docs/patch-notes-next.md`; they are not fixed or implemented in this release.
- Android: no code change. The beta.14 APK only carries the new version; phone installation is optional.
- Compatibility and operation: gateway container update (`./deploy.sh`), then a bridge restart (`host/omo-bridge/restart.sh`) to load `zgw.continuity_readiness_forced`. The OMO directory does not change (`omo/current` stays `5.1.30-zgw`, the bug 32/69 build from beta.13). Until the bridge restarts, forced rotation logs `session rotation failed (main, size)` every 5 minutes and does not rotate. The restart interrupts running OMO turns. Expected after the restart (추정): the first finished main turn releases the five stuck main inputs, and the main session rotates at the next safe point with `session.rotated` reason `size`. Rollback: deploy the previous tag and restart the bridge. Older apps keep working.
- Verification: the release tree passed `bun run test:all` with Bun 1.4.2 and the production OMO `5.1.30-zgw` (bug 32/69 patch present): typecheck, 915 unit tests and 98 contract tests, 0 failures (`.omo/evidence/release-beta14/test-all.log`, main checkout). The release commit changes only version fields and release notes, so the Android tests run in the PR CI `android` job. PR CI, same-merge-SHA `main` CI, `./deploy.sh` with `/api/health`, the bridge restart result and the APK version/hash are recorded in the GitHub pre-release `v0.7.0-beta.14` and the release handoff.
- Known issues: bug 86 (the age and direct rotation readiness check reads the whole session tool history, so a main that used a tool such as `eval` cannot age-rotate; forced rotation uses its own check and is not affected). Bug 72 proposals 1 and 3 and the 400k compaction setting are not implemented. Bugs 49, 56, 58 (intermittent cause), 73 (prevention), 74, 79, 80, 81, 83, 84 and 85 stay open. Other open items are in `docs/patch-notes-next.md`.

- 문서: 패치 예정 노트에 개선 88 "Android 앱 다중 게이트웨이 연결"을 추가했습니다(주소 추가·게이트웨이별 격리·모든 게이트웨이 알림 수신·프로필로 구분, 미착수). 개선 87 제안 2는 사용자 결정 (a)로 적었습니다: 런처 이름 "지그미니"와 지금 아이콘을 고정하고 프로필은 앱 안에서만 씁니다. 개선 70은 "대체 검토 (사용자 확인 전)"으로 표시했습니다. 코드와 동작 변경은 없습니다.
- 문서: 패치 예정 노트의 개선 70(게이트웨이별 APK, 한 폰에 앱 두 개)을 "개선 88로 대체 (사용자 확정 2026-10-14)"로 바꿨습니다. 개선 70은 구현하지 않고 기록으로 남깁니다. 게이트웨이의 APK 내려받기와 QR 설치는 개선 88로 옮겼고, 개선 88의 대체 관계를 확정으로 적었습니다. 코드와 동작 변경은 없습니다.
- Docs: renumber the agent-profile improvement from 86 to 87 (bug 86 was recorded at the same time) and add the required chat part: on web and Android, every Zig chat bubble shows the agent name and icon and changes live on `profile.updated`, like the user's nickname bubbles. No code change.
- Docs: record patch-plan improvement 87 (first recorded as 86). The Android app should show the agent (Zig) name and icon from the gateway profile (`/api/profile`, `/api/profile/icon`, `profile.updated`) with the built-in picture and "지그" as fallback; home-screen icon options are recorded for a user decision. No code change.
- Docs: record patch-plan bug 85. A replacement question that main reports with `zgw_work_report kind=question` and question entries without `id` cannot be answered: the web card's selections overwrite each other, and the gateway rejects every answer. No code change; workaround for main (ask again with `ask_user_question`) is in the note.
- Gateway and bridge: bug 72 follow-up (work 5bbac546). A user input whose consumption was never proven is no longer carried into every later main turn: once an idle native has settled two turns past it with an empty queue, the gateway releases it from the turn (`main.input.handled`, reason `unconsumed_released`; the input and its warning stay, nothing is resent). This ends the permanent `unfinished_turn` rotation blocker. New forced rotation (bug 72 proposal 4, user-confirmed limits): the main session rotates between main turns when its file reaches 50 MiB or after 10 update compactions, even with works, updates, decisions or questions open. The handoff names the reason, the open works and the open decisions; open native questions become inbox decisions answered by resume into the new session. The bridge adds the RPC `zgw.continuity_readiness_forced`. Deploy needs both `./deploy.sh` and `host/omo-bridge/restart.sh`. No database migration. Bug 86 (age rotation blocked by tool history) is recorded, not fixed.

## 0.7.0-beta.13 - 2026-10-14

Release of the completed dev changes through the bug 84 record (release work 63e833ca). Version: `package.json` and Android `versionName` `0.7.0-beta.13`, Android `versionCode` 15. `test/contract/compat.json` stays OMO `5.1.30` / senpi `2026.10.11`. The entries below keep each work unit's original text; this release supersedes their deployment-pending statements.

- Gateway and web: ship bug 75 (a final report on an older `command_seq` returns `work_not_closed`), bug 72 proposals 2 and 5 (a stopped cancelled work is stored as `cancelled`; `/api/health` gains `rotation`), bug 82 (chat rows follow the gateway seq after a reconnect), improvement 59 (agent name, default "지그"), improvement 60 (agent profile icon), improvement 71 (one voice setting for the three voice servers and every voice feature; default stays on) and improvement 76 (copy a work card's ID on the web). No database migration.
- Bridge: ship improvement 59 (the agent name in the main role text) and bug 62 (`restart.sh` stops idle RPC host daemons of non-current OMO versions; `./doctor.sh` lists them).
- OMO: ship bugs 32 and 69. `5.1.30-zgw` is rebuilt from the manifest with `omo-5.1.30-required-question-resume.patch` (31 entries), so a required question survives every OMO restart, including the bridge's normal stop. `omo/current` keeps pointing at `5.1.30-zgw`; the directory is swapped.
- Android: ship bug 64 (reference swipe no longer releases mid-drag), bug 82, improvement 33 (no '참조' button; left swipe only, TalkBack '참조' action), improvement 71 (voice controls hidden when voice is off) and improvement 76 ('ID 복사' in the work name bubble). Test fixes for bugs 55 and 61. The APK is built from the release merge SHA; phone installation is a separate step.
- Host scripts, tests and dev tooling: ship bug 58 part 1 (`./check-omo.sh` keeps failing suite output), bug 73 detection (`./doctor.sh` and `./check-omo.sh` compare the thread gateway schema), bug 63 (contract harness starts no MCP server), bugs 65, 67 and 68 (Android build lock and CI parity), bug 78 (voice-host mutation guard), and CI no longer runs on `dev` pushes.
- Docs: bugs 74, 79, 80, 81, 83 and 84 and improvements 66, 70 and 77 are recorded in `docs/patch-notes-next.md`; they are not fixed or implemented in this release.
- Compatibility and operation: gateway container update (`./deploy.sh`); the voice watcher LaunchAgent `com.zigmini.voice-watch` (`host/launchd/install-voice-watch.sh`) on this Mac so the web voice toggle also starts or stops the host voice servers; then the OMO directory swap (`omo/5.1.30-zgw` to `omo/.prior-beta13-5.1.30-zgw`, rebuilt candidate to `omo/5.1.30-zgw`) and a bridge restart (`host/omo-bridge/restart.sh`), which also loads the bridge changes for improvement 59 and bug 62. The restart interrupts running OMO turns, and it still runs the old OMO's shutdown, so a required question that is live at that moment is lost once more. Rollback: swap the directories back and run `host/omo-bridge/restart.sh`. Older apps keep working (they ignore the new profile fields; on a gateway with voice off they get an error notice); the Android changes need the beta.13 APK. No database migration.
- Verification: the release tree passed `bun run test:all` with Bun 1.4.2 and an isolated `5.1.30-zgw` candidate built from the new manifest (`omo 5.1.30`, senpi `2026.10.11`): typecheck, 905 unit tests and 98 contract tests, 0 failures. The same candidate passed the check-only `./check-omo.sh 5.1.30` (integration 29/0, unit 905/0). The release commit changes only version fields and release notes, so the Android tests run in the PR CI `android` job. PR CI (`unit`, `contract`, `android`), same-merge-SHA `main` CI, `./deploy.sh` with `/api/health`, the voice watcher status, the OMO switch result and the APK version/hash are recorded in the GitHub pre-release `v0.7.0-beta.13` and the release handoff.
- Known issues: bug 58 (the intermittent `./check-omo.sh` integration failure is still unexplained), bug 72 proposals 1, 3 and 4 (session rotation criteria) are not implemented, bug 73 prevention is open (only detection ships), bugs 49, 56, 74, 79, 80, 81, 83 and 84 stay open. On the web, touch phones have no work ID copy gesture. Other open items are in `docs/patch-notes-next.md`.

- Docs: record [bug 84](#080-beta2---2026-10-19): in the Android app, a drag-select copy shows two notices, '복사했어요' (the Android 13+/One UI system clipboard notice, confirmed on the user's phone because KakaoTalk shows the same notice) and then the app's own '복사했습니다' toast (`ui/AutoCopy.kt`). Decided fix (not implemented yet): the app shows its own copy toast only below Android 13 (API 33), where the OS shows no notice; on API 33+ it shows none. This applies to the chat drag auto-copy and the improvement 76 'ID 복사' toast. The earlier direction (keep the app toast, remove the system notice) is withdrawn because apps cannot hide the system notice. Docs only; no app or API change (works a130d0e7, efada833).
- Web, Android: fix [bug 82](docs/patch-notes-next.md#82-재연결-직후-채팅에서-답변이-사용자-질문보다-위에-보임): after a reconnect the answer could show above the user's question. Chat rows now follow the gateway seq: a missed event from the `after` history page goes to its seq place instead of the end; a seq-less streaming answer stays last until its `message.final` moves it to the final's seq (one row); seq-less notices sit after the newest seq seen. Duplicates are dropped by "seq already seen" instead of "seq <= newest", so a live stored frame that overtakes the history page no longer hides older missed events. The answer read aloud (web `tts.lastText`, Android `lastAnswer`) only moves to a final with a higher seq, so a late older final does not replace it; after a missed report final the next ordinary turn now reads that report, as after a reload. No gateway API change; precomment rows unchanged. Web: new `web/chatorder.js`, `web/app.js`; Android: `Chat.kt` (`chatOrderIndex`, `ChatState`), `AppModel.kt`. Needs `./deploy.sh` (web) and an APK install (Android) (work e05e9ba0).
- Docs: update [bug 81](docs/patch-notes-next.md#81-세션-시작-직후-mcp-도구가-늦게-등록되면-omo가-진행-중인-압축을-취소하고-다음-프롬프트를-거부할-수-있음) with production evidence: 0 occurrences. The production OMO log (`~/.omo/agent/logs/session.log*`, 2026-09-25 to 2026-10-14) has 17 pre-prompt compaction decisions (9 committed, 8 refused because the Claude SDK owned compaction, 0 aborted); the only aborted compaction (2026-10-04 04:42 KST) coincides with the bridge shutdown. No code or production setting change; mitigations (wait for MCP, retry, OMO patch, disable remote MCP) are recorded with the condition to revisit. Also record new [bug 83](docs/patch-notes-next.md#83-main-턴이-끝난-직후-main-세션이-주차되면-결정-정리decision-reconciliation가-unknown_session으로-실패함): main decision reconciliation failed twice on 2026-10-13 with `get_entries: unknown_session` right after the main session was parked. Docs only (work b400e657).
- Docs: record [bug 82](docs/patch-notes-next.md#82-재연결-직후-채팅에서-답변이-사용자-질문보다-위에-보임): in the Android app the answer showed above the user's question (15:06 KST turn, user report 2026-10-14). Gateway seqs are in order (user 47629 < precomment 47639 < final 47643) and a fresh web load renders correctly; cause in code: after a reconnect the client draws live seq-less `message.delta` rows before the `history.get after` reply and appends the missed events behind them (Android `AppModel.kt`/`Chat.kt`, same structure in `web/app.js`); that this turn hit it is presumed. Fix proposals not decided. Docs only (work ceeb2ac0).
- Tests: fix [bug 63](docs/patch-notes-next.md#63-계약-테스트-자동-임계-압축이-같은-커밋에서-간헐적으로-compaction-did-not-complete로-실패함), the intermittent contract failure "compaction did not complete". Cause: the contract harness OMO started MCP servers (remote `grep_app`/`context7`, local `ast_grep`) whose tools register at an uncontrolled time after the session binds; OMO aborts an in-flight compaction on that tool change (`agent-session.js` `setActiveToolsByName`), so the pre-prompt compaction could be cancelled and the prompt refused. The harness now sets `disabledBuiltinExtensions: ["mcp"]` (senpi's documented switch), so contract runs start no MCP server and reach no network service. New guard `test/contract/mcp-isolation.contract.test.ts` and mutation runner `test/mutation/harness-mcp-isolation.test.ts`. Before: 0/26 local natural failures, 1/1 failure with injected MCP/summary delays (same error as CI); after: 30/30 consecutive passes and the injected case passes. Tests only; no production or OMO change, no deploy needed (work b2e2fd57).
- Docs: record [bug 81](docs/patch-notes-next.md#81-세션-시작-직후-mcp-도구가-늦게-등록되면-omo가-진행-중인-압축을-취소하고-다음-프롬프트를-거부할-수-있음): in production OMO, an MCP server that registers tools during a pre-prompt compaction can cancel it and the prompt is refused (mechanism confirmed, production impact presumed, not observed). No change made (work b2e2fd57).
- Host scripts: [bug 73](docs/patch-notes-next.md#73-운영-omo보다-새-omo가-공유-thread-gateway-스키마를-올리면-운영-omo가-세션을-등록하지-못함) detection. `./doctor.sh` gains a "thread gateway 스키마 (버그 73)" section: the schema of the agent-dir store (`~/.omo/agent/gateway/gateway.sqlite`, SQLite `user_version`, read from a temp copy of the file and its WAL, never opened in place), the highest schema the production OMO (`omo/current`) supports (the migration-list length in `omo-ai/plugin/extensions/gateway-store-worker.mjs`), and a `[경고]` when the store is newer or when `logs/bridge.log` has "is newer than this binary's supported version" lines since the last bridge start. Warnings do not count as 이상, do not change the exit code and are not touched by `--fix`. `./check-omo.sh` logs the same comparison for the candidate (store vs candidate vs production, plus a note when the candidate supports a higher schema than production) and stores it as `threadGatewaySchema` in the check JSON; pass/fail is unchanged. A dedicated production agent dir, schema downgrade and pinning the global OMO stay open proposals. No deploy or bridge restart needed (host scripts only) (work 272e885b).
- Docs: record [bug 80](docs/patch-notes-next.md#80-android-왼쪽-밀기-참조가-여전히-버벅임): the Android left-swipe reference still feels janky on the phone (beta.12, user report 2026-10-14, not reproduced). The bug 64 fix (dev `6960750`) is not in `v0.7.0-beta.12`, so part of the symptom may be bug 64 (추정); five suspected causes with file:line and a frame-time check after the next APK are listed. Docs only (work 58b06227).
- Docs: revise [bug 79](docs/patch-notes-next.md#79-main이-바로-답하지-못하는-턴에서-프리코멘트를-보내지-않음-규칙이-모델-판단에만-맡겨져-있음) per user request 2026-10-14: re-examine the precomment as a structural change (the gateway/bridge produces the "received / working" line from main-turn events; the model line becomes optional or is removed; options A/B/C with trade-offs, user decisions listed; status 미착수(구조 전환 재검토)). Also records the confirmed user requirement that changes improvement 38: web and app show the precomment as a normal main (Zig) message, not a lighter "안내" notice (today `web/app.js:902-908`, `web/style.css:123`, Android `Screens.kt:865-866`); the 읽음 receipt is unaffected. Docs only (work 58b06227).
- Docs: record [bug 79](docs/patch-notes-next.md#79-main이-바로-답하지-못하는-턴에서-프리코멘트를-보내지-않음-규칙이-모델-판단에만-맡겨져-있음): main often skips `zgw_precomment` on long tool-running turns because the rule is only system-prompt text (`host/omo-bridge/task-control.ts:160`) and nothing in the bridge or gateway checks it or shows a fallback line; proposals (gateway/bridge fallback after N s, bridge nudge, health counter) are not decided. Docs only (work e0969650).
- Web, Android: [improvement 76](docs/patch-notes-next.md#76-웹앱-작업-상태창의-작업-카드에서-작업-id-복사). The user can copy a work card's full gateway work ID (the UUID main's work tools use) from the work-status screen. Web: right-click a work card (or press the ContextMenu key / Shift+F10 on a focused card) to copy the ID; the browser menu does not open on cards, and a 1.5 s "ID 복사함" notice shows in the existing copy-notice place. Other parts of the drawing (Zig hub, user card, empty slots) keep the browser menu. Without the Clipboard API (plain-http LAN address) a hidden textarea and `execCommand("copy")` copy the ID; when both fail, an 8 s notice "복사 실패: <ID>" lets the user select the ID by hand. Android: tap (clear a finished slot) and long press (show the name) are unchanged; the name bubble now has an "ID 복사" button (TalkBack: button, action "작업 ID 복사") that copies the ID and shows the toast "ID 복사함"; the bubble stays open. Limit: touch phones on the web have no copy gesture yet. No gateway API change; older apps are unaffected. Needs `./deploy.sh` (web) and an APK install (Android) (work 3737b255).
- Host scripts: [bug 58](docs/patch-notes-next.md#58-check-omosh의-연동-테스트가-같은-입력에서-간헐적으로-실패하고-실패-출력을-남기지-않음) part 1. `./check-omo.sh` now keeps the output of a failing test suite: the check JSON gains `output` (the last 64 KB of stdout+stderr) and `outputBytes`, and `logs/omo-check.log` gets the same text as a block after the summary line; a `bun test` killed by a signal gets the signal name appended. Passing suites still log one summary line and have no new fields. The intermittent failure itself did not reproduce in 6 isolated runs, so its cause stays unconfirmed. No deploy or bridge restart needed (host script only) (work ca864f45).
- Tests: fix [bug 78](docs/patch-notes-next.md#78-음성-호스트-뮤테이션-감시-테스트가-임시-파일-정리-변이를-잡지-못함). The voice-host mutation guard now covers a `voice_atomic_write` whose `mv` fails after the temp file exists (target is a read-only directory): the write must fail and leave no `.voice-setting.XXXXXX` file, which kills the `host/voice/lib.sh:47` cleanup mutant (seed 1234579131: 12/12; all 35 candidates: 35/35). Test only; no production change, no deploy needed (work 2ad441d9).
- Docs: record [bug 78](docs/patch-notes-next.md#78-음성-호스트-뮤테이션-감시-테스트가-임시-파일-정리-변이를-잡지-못함): the improvement 71 voice-host mutation guards do not kill the `host/voice/lib.sh` temp-file cleanup mutant (seed 1234579131 reproduces 11/12), so `bun run test:mutation` fails for some seeds. Production behavior is unaffected. Docs only (work af418082).
- Gateway: fix [bug 75](docs/patch-notes-next.md#75-작업이-이전-명령-번호로-보낸-취소완료-보고는-작업을-끝내지-않는데-게이트웨이는-이를-알리지-않음). A work's `completed`/`failed`/`cancelled` report on an older `command_seq` still does not close the work, but the `zgw_work_report` result now says so: it carries `work_not_closed: { reason: "stale_command_seq", report_command_seq, latest_command_seq }` and a short `notice`, so the work can report again with the latest number. Reports on the latest command are unchanged. The command envelope's report rule now says "the highest command_seq of the ZGW_WORK_COMMAND envelopes you received" instead of "the most recent" (envelopes can arrive out of order). Deploy: `./deploy.sh` only; no bridge restart, no DB migration (work af418082).
- Web, gateway: [improvement 60](docs/patch-notes-next.md#60-에이전트지그-프로필-아이콘-편집). The user can change the agent's (Zig's) profile icon on the web: double-click the agent avatar, choose a PNG/JPEG/WebP of at most 1 MB (center-cropped to a 256px square), save, or restore the default with "기본 아이콘"; Escape cancels. The icon shows in the sidebar profile, the chat header, the status back button and as the particle figure of the work status hub (clipped to a circle; the hub keeps its colours). New `GET/PUT/DELETE /api/profile/icon` (PUT and DELETE on the web port only; type checked from the file bytes; 413 `icon_too_large`, 415 `icon_type`/`icon_empty`); the image is one file in the gateway data dir (`gateway-data/profile-icon`). `/api/profile` and `profile.updated` gain `agentIcon` (content version or null), so open web pages update without reload. Android unchanged; older apps ignore the new field. Editing is not available at phone widths, where the sidebar profile is hidden. Deploy: `./deploy.sh` only. Verified: unit tests, `bun run test:mutation` (0 survivors), isolated real-surface QA with desktop and mobile screenshots (`.omo/evidence/improvement-60/qa-summary.md`) (work 764f6d24).
- Gateway: [bug 72](docs/patch-notes-next.md#72-main-세션이-10-01-뒤로-교체되지-않음-끝나지-않은-작업이-교체를-막고-상태-화면은-그-작업을-보이지-않음) proposals 2 and 5. When the work watcher judges a work `cancel_stopped` (the latest accepted cancel, run seen stopped, settle time passed), the gateway now stores it as `cancelled` (`status_reason` `cancel_stopped`, one observation update that does not wake main), so `workSummary`, `zgw_work_list`, main session rotation and the status board agree; a later report on the cancel still sets the final state. Works whose run may still be alive (running, `broken`, unobserved, settling) are not touched, and dismissing a `broken` card still only clears its slot. `/api/health` gains `rotation` (per rotatable conversation: `blocked`, `blockedSince`, `blockers` listing unfinished works, unreported updates, open dialogs/questions, open decisions, main-turn states and an unconfirmed session close), and the gateway logs one `session rotation held 6h (<conv>): ...` line when a hold lasts 6 hours. No DB migration; existing records are not edited. Deploy: `./deploy.sh` only. Verified: `bun run test:all` (847 unit, 97 contract) with the bug 32/69 OMO candidate, `bun run test:mutation` seed 1906878443 16/16 killed (work b7aaf91d).
- CI: GitHub Actions no longer runs on `dev` pushes (user decision 2026-10-13, "dev push CI 끄기": the account had used 1,800 of 2,000 free minutes and must not be billed). CI now runs only on dev→main pull requests (required), `main` pushes and manual `workflow_dispatch`; jobs are unchanged. The local checks before a dev merge (`bun run test:all`, `./android/build.sh test` when Android changed, `bun run test:mutation`) are now the only dev gate. `AGENTS.md`, `README.md` and patch note 47 updated. CI config and docs only (work 3c713801).
- Docs: mark [improvement 77](docs/patch-notes-next.md#77-게이트웨이-무중단-버전-업그레이드-실행-세대-2개와-세션-이관)'s resource rule for the max overlap time (plan 5.9) as user-confirmed on 2026-10-13 ("제안 기준 그대로"); the numbers are re-tuned after the phase-0 memory measurement. Docs only (work f3f6b2fe).
- Docs: set [improvement 77](docs/patch-notes-next.md#77-게이트웨이-무중단-버전-업그레이드-실행-세대-2개와-세션-이관)'s planned version to 0.8.0 (user decision 2026-10-13, a MINOR bump, not 1.0): the first release with zero-downtime upgrades is `0.8.0-beta.1`; releases before it stay `0.7.0-beta.N` (next unused `beta.13`); Android `versionCode` keeps +1 per release. Docs only (work f3f6b2fe).
- Docs: record the user's decisions on [improvement 77](docs/patch-notes-next.md#77-게이트웨이-무중단-버전-업그레이드-실행-세대-2개와-세션-이관) (two runtime generations; container-swap step ships first; max overlap 6h when resources are enough, else 1h) and update the plan: a proposed measurable resource rule (macOS memory pressure level, available memory vs the active generation's RSS + 2GiB, combined RSS <= 60% of RAM, swap growth <= 1GiB, rechecked every 60s; the deadline only shortens), and pending required questions now migrate immediately and reconnect to the same inbox decision row (same session file keeps the decision source key; answers given during migration are held in the DB and delivered once). This needs an OMO patch so `close_session` records the bug 69 interrupted marker, plus gateway answer-hold and rebind. Docs only, no behavior change (work f3f6b2fe).
- Gateway, host scripts, web, Android: [improvement 71](docs/patch-notes-next.md#71-음성-서버mlxstttts-없이-게이트웨이-실행-옵션과-웹앱-음성-기능-끄기). One voice setting turns the three local voice servers (STT :8787, mlx-serve :23244, TTS :23245) and every voice feature on or off, without a gateway or bridge restart. The setting is the one-line file `~/.zigmini-gateway/gateway-data/voice-setting` (`on`/`off`; missing means on, so this Mac does not change). Off: `POST /api/tts`, `/api/tts/summary`, `/api/transcribe` and `/api/voice` answer 503 `{"error":"voice_disabled"}` without calling STT/TTS; `start.sh` neither starts nor waits for the three servers; `./doctor.sh` shows them as `꺼짐(설정)` and does not count them as problems; the web hides mic, hotword, clap detection and voice answer and their `/tts` `/wake` `/clap` `/read` commands and stops anything running; the app hides the voice-answer toggle and push-to-talk and makes no voice calls even with voice answers on. Stored choices (web `localStorage`, app `KEY_TTS`) are kept and come back when voice is turned on. New: `GET/PUT /api/settings/voice` (PUT on the web port only), event `voice.updated`, `/api/health` field `voice`, web header toggle "음성 켜짐/꺼짐" and `/voice on|off`, `./voice.sh on|off|status` (writes the setting and stops or starts the three servers at once; off also stops mlx-serve, which Hermes shares), and `host/voice/watch.sh` with its launchd installer `host/launchd/install-voice-watch.sh` (agent `com.zigmini.voice-watch`, not installed by this change) so a web toggle also stops or starts the host servers. Older apps keep showing the controls and get an error notice on a gateway with voice off. Deploy: `./deploy.sh` (gateway and web); no bridge restart; `host/launchd/install-voice-watch.sh` once on each Mac where the web toggle should control the host servers (needs user permission); next APK for the app. Verified: `bun run test:all` with the bug 32/69 OMO candidate, `./android/build.sh test`, `bun run test:mutation` (0 survivors), isolated real-surface QA (`.omo/evidence/improvement-71/qa-summary.md`) (work bbbd1dbb).
- Docs: add [improvement 77](docs/patch-notes-next.md#77-게이트웨이-무중단-버전-업그레이드-실행-세대-2개와-세션-이관) and the plan [`.omo/plans/gateway-zero-downtime-upgrade.md`](.omo/plans/gateway-zero-downtime-upgrade.md) for zero-downtime bridge/OMO upgrades: run a second runtime generation (bridge + OMO on another port), open new sessions there, migrate each existing session between turns by closing it on the old generation and reopening the same session file on the new one, then stop the old generation; gateway blue/green containers are not recommended (single SQLite writer). Lists six user decisions (adoption, max overlap time, pending required questions, `check-omo.sh --accept` meaning, auto-rollback threshold, splitting the container-downtime step). Docs only, no behavior change (work f3f6b2fe).
- Docs: add [improvement 76](docs/patch-notes-next.md#76-웹앱-작업-상태창의-작업-카드에서-작업-id-복사), copying a work card's full gateway work ID (UUID) from the work-status screen. Web: right-click a work card to copy the ID with a short "복사함" notice (no browser menu on cards). Android: keep tap (clear finished slot) and long press (show name), and add an "ID 복사" button in the name bubble, exposed to TalkBack. Old apps unchanged. Open details (graph scope, keyboard/touch path, HTTP clipboard fallback) are left for the implementation order. Docs only (work 9cd1eab3).
- Docs: record [bug 72](docs/patch-notes-next.md#72-main-세션이-10-01-뒤로-교체되지-않음-끝나지-않은-작업이-교체를-막고-상태-화면은-그-작업을-보이지-않음) with its read-only cause investigation: the main session has not rotated since 2026-10-01 (one 93.8MB file, repeated compaction). Since the 2026-10-01 release only age rotation exists (size and overflow rotation were removed), and it is skipped whenever main owns a non-terminal work; works left `unknown` (`runtime_not_running`, `interrupt_unconfirmed`) never end by themselves, and the status screen shows a cancelled-and-stopped work as finished while rotation still counts it as busy. Records the user-confirmed criteria (compaction at about 400k context tokens; rotation at 50MB or 10 consecutive update compactions, even with open works or questions, with an ownership handoff; implementation not yet ordered), [bug 73](docs/patch-notes-next.md#73-운영-omo보다-새-omo가-공유-thread-gateway-스키마를-올리면-운영-omo가-세션을-등록하지-못함) (a newer OMO raised the shared thread gateway schema and the production OMO stopped registering sessions), [bug 74](docs/patch-notes-next.md#74-같은-압축-기록이-100ms-안에-세션-파일에-23번-쓰임) (one compaction written 2-3 times), [bug 75](docs/patch-notes-next.md#75-작업이-이전-명령-번호로-보낸-취소완료-보고는-작업을-끝내지-않는데-게이트웨이는-이를-알리지-않음) (a cancelled report on an older command_seq is stored without error but does not end the work, so 8caf68c4 stayed `unknown` after main's cooperative cancel), and adds rotation-blocking works and a busy-state report to [improvement 66](docs/patch-notes-next.md#66-게이트웨이-리소스-정리gc). No code or behavior change.
- OMO: fix [bug 32](docs/patch-notes-next.md#32-필수-질문-대기-중-omo가-두-번-재시작되면-질문을-다시-만들지-않음) and [bug 69](docs/patch-notes-next.md#69-omo가-정상-종료sigterm로-재시작되면-대기-중인-필수-질문이-첫-재시작에서-사라짐). A required question (`waitForAnswer: true`) now stays live through every OMO restart: after a crash it was rebuilt only once (bug 32), and after the bridge's normal stop (SIGTERM: `host/omo-bridge/restart.sh`, maintenance restart) it was lost at once (bug 69). Answered, cancelled, expired and user-aborted questions are not asked again; each restart shows one live question. New OMO patch `omo-5.1.30-required-question-resume.patch` (ask-user `resume.js`/`tool.js`, RPC host `multi-session-host.js`/`session-teardown.js`); resume records written before it keep today's behavior. Deployment: rebuild `5.1.30-zgw` and swap it in, then `host/omo-bridge/restart.sh` (steps in `host/omo-check/patches/README.md`); no gateway container change. Until then local `bun run test:all` needs `ZGW_OMO_BIN` set to a candidate built from the new manifest (work 250f8b1a).
- Docs: add [improvement 71](docs/patch-notes-next.md#71-음성-서버mlxstttts-없이-게이트웨이-실행-옵션과-웹앱-음성-기능-끄기), an option to run a gateway (for example the test gateway on the other MacBook) without the local voice servers (mlx-serve :23244, STT :8787, TTS :23245). Today `start.sh` always starts and waits for them, `./doctor.sh` reports them as problems when they are absent, and the web and the app keep showing hotword, clap detection, voice answer and mic controls that fail with 502 notices. User decisions recorded: one setting turns off all three servers; when it is off, the web and the app hide hotword, clap detection, voice answer (TTS) and mic input (STT) controls; the setting applies without a gateway restart where possible (the gateway, web and app parts can; starting or stopping the host server processes needs a host-side step, because the container cannot control them). Default stays on, so this Mac does not change. Open: where the setting is changed (web vs host file/command) and whether turning it off stops the running servers at once. Docs only (work 3f1a8371).
- Docs: add [improvement 70](docs/patch-notes-next.md#70-게이트웨이별-android-앱-빌드와-qr-코드-내려받기-한-폰에-앱-두-개), per-gateway Android app builds and a QR code download, so one phone can hold two gateway apps (production on this Mac, test on the other MacBook). Today the app ID `dev.zigmini.app` and the launcher label "지그미니" are fixed, so a second build replaces the first, and the gateway has no APK download. It proposes per-gateway build parameters (app ID suffix, launcher label from the improvement 59 agent name, default server URL), builds on the Mac host, and a short-lived one-time LAN-only download link shown as a QR code in the web UI. Naming, LAN-only vs external download (needs an exception to the app-only LAN port rule), build timing, separate pairing/notifications for the test gateway and icon distinction are left to the user. Docs only (work 1f9c8238).
- Android build: fix [bug 67](docs/patch-notes-next.md#67-buildsh가-강제-종료되면-android-빌드-컨테이너가-호스트-잠금-밖에서-계속-돈다). When `./android/build.sh` was killed (for example SIGKILL at a tool's time limit), its toolchain container kept running Gradle, and the next build removed the lock as stale and ran on the same `zigmini-android-gradle` volume. After taking the host lock, `build.sh` now also waits until no container uses that volume (`docker ps --filter volume=`), prints the container ids once, and keeps the 1800 s bound (`ZGW_ANDROID_LOCK_TIMEOUT`, exit 75); if `docker ps` fails it starts no container. Containers run with `--init` and the label `zigmini.android.build=<build.sh pid>`. Dev tooling only; no product or compatibility change (work d3f5d165).
- Android build: fix [bug 68](docs/patch-notes-next.md#68-dev-머지-전-android-검사-androidbuildsh-test가-ci-android-job의-앱-테스트를-실행하지-않음). The required pre-merge Android check `./android/build.sh test` ran only `:core:test`, while the CI `android` job also runs `:app:testDebugUnitTest` and `:app:assembleDebug`, so an app test failure (dev CI run 38333085890, `ScreensTest`) passed the local check. `test` now runs exactly the CI task list; `test/unit/android-ci-parity.test.ts` fails when the two lists differ. `AGENTS.md`, `README.md` and `android/README.md` describe the command. `test` is slower; there is no core-only command any more. Dev tooling only (work d3f5d165).

- Android tests: fix [bug 55](docs/patch-notes-next.md#55-android-변이-테스트가-버그-51-pairingstatusof의-상수-변이-하나를-잡지-못해-시드에-따라-실패함). `./android/build.sh mutation` failed on seeds that drew `pairingStatusOf@ICONST_1#0:1to2`, an equivalent mutant: the bytecode of `httpStatus !in 200..299` pushes 1 or 0 straight into `ifne`, so 2 takes the same branch as 1. `CodeMutator` now excludes a constant mutant, with its reason in the log, when the first instruction after the constant (following `goto`) is `IFEQ`/`IFNE` and both values are non-zero; other readers, such as a Boolean `ireturn`, stay mutated. New guard `CodeMutatorTest` (2 mutation guards). Sample size and other mutants unchanged. Test code only: no app change, no APK (work 7c82b02c).
- Android tests: fix the dev CI `android` failure of improvement 33 (run 38333085890). `ScreensTest.onlyTheNewestUserMessageShowsReadAndAPrecommentShowsAsANotice` looked up the '읽음' tag in the merged semantics tree; the message header is now one merged TalkBack item, so the test looks in the unmerged tree. No product change (work 97fd18a5).
- Tests: fix [bug 65](docs/patch-notes-next.md#65-buildsh-잠금-감시-테스트가-실패하면-가짜-docker-프로세스가-테스트-뒤에도-남음). The build-lock test harness (`test/unit/android-build-lock.guards.ts`) starts each `android/build.sh` in its own process group, signals the whole group on cleanup and timeout (ESRCH and the macOS zombie-only EPERM count as already ended), and waits up to 5 s for EOF on the run's output pipes, so a guard that fails before releasing its FIFO no longer leaves the fake `docker` running under launchd; the sandbox is removed in `finally`. New regression check `leakCheck` (unit test "bug 65: …") makes guard 1 fail with the lock pid line removed and asserts that no process with the sandbox path and no sandbox remain. New local mutation suite `test/mutation/android-build-lock-cleanup.test.ts` (part of `bun run test:mutation`) mutates the harness cleanup. `android/build.sh` and product behavior are unchanged; no deploy is needed. Also corrects the stale bug 62 row in the patch-notes summary table (수정 완료·배포 대기, work bd6f61a5).
- Docs: record [bug 67](docs/patch-notes-next.md#67-buildsh가-강제-종료되면-android-빌드-컨테이너가-호스트-잠금-밖에서-계속-돈다): when `./android/build.sh` is killed (here by an agent tool's watch timeout), its toolchain container keeps running Gradle, the host lock is treated as stale, and the next build runs on the same Gradle volume at the same time. Cause partly inferred (signal not confirmed); fix not decided. Docs only (work 97fd18a5).
- Android: [improvement 33](docs/patch-notes-next.md#33-android-참조-버튼-제거와-왼쪽-밀기-전용-참조). Chat messages no longer show the '참조' button; a left swipe is the only way to add a reference by touch (Discord style). The swipe itself (1:1 follow, 64dp max, 40.8dp add distance, 180ms return, bug 64 start rules), the reference tags and their '제거' button are unchanged. Because TalkBack does not pass the swipe to the app, the message header (name, time) is now one TalkBack item with a custom '참조' action, present only while a reference can be added. The web keeps its right-click and reference button. No compatibility change; needs the next APK (work 97fd18a5).
- Docs: add [improvement 66](docs/patch-notes-next.md#66-게이트웨이-리소스-정리gc), gateway resource cleanup (GC): today's stale work cards (six works shown as 확인 중 for 9-11 days, a release work left 대기 중 for about 9 hours), leftover processes after updates and tests (bugs 62 and 65), and read-only counts of other accumulations (86 worktrees / 6.6GB, nine OMO version folders / about 4.5GB, 63 DB backups / 716MB, temp folders, Docker images and volumes). It proposes a read-only periodic scan with per-type safety rules, report-only or automatic modes, and display in `./doctor.sh` and the status screen without chat notices. Automatic vs confirmed cleanup, idle thresholds, auto-closing 확인 중 cards (may conflict with the 2026-10-03 decision), worktree scope and schedule are left to the user. Docs only; nothing was stopped or deleted (work 8cf2c0ef).
- Docs: record [bug 65](docs/patch-notes-next.md#65-buildsh-잠금-감시-테스트가-실패하면-가짜-docker-프로세스가-테스트-뒤에도-남음): when the bug 53 guard "concurrent builds run their containers one after another" fails before it releases its FIFOs (as every lock-breaking mutant in `bun run test:mutation` does), the fake `docker` stays blocked on its FIFO and survives the test under launchd, because `cleanup` sends SIGKILL only to the `bash build.sh` parent and then deletes the temp dir. Main found three such processes from work db50d778's 15:20 KST mutation run and stopped them. Harmless (no container, no CPU) but against the test-cleanup rule; fix not decided. Docs only (work 0076245f).
- Gateway, web, bridge: [improvement 59](docs/patch-notes-next.md#59-웹-프로필-영역에-에이전트main-프로필-추가-기본-이름-지그와-main-정체성-연결). The web profile area now has two halves: the owner on the left and the agent (gateway main) on the right, edited the same way (double-click; Enter or leaving saves, Esc cancels). The agent name defaults to "지그", is stored as the gateway setting `profile.agentName` and is at most 20 display-width units (Hangul/CJK/full-width 2, ASCII 1); a name that does not fit is rejected by the web field and by `PUT /api/profile` (400 `agent_name_too_long`). `GET/PUT /api/profile` and `profile.updated` now carry `{ nickname, agentName }`; `PUT { nickname }` works as before and older apps ignore the new field. The bridge reads the name at the start of every main turn and adds "Your name is <name>. The user calls you <name>." to the main role text; the session hand-off labels the agent's lines with it. Android shows no agent name in text, so the app is unchanged. Deploy: `./deploy.sh` and a bridge restart (`host/omo-bridge/restart.sh`); no APK, no database migration (work ea210de4).
- Bridge restart and doctor: fix [bug 62](docs/patch-notes-next.md#62-고아가-된-이전-버전-omo-rpc-호스트-데몬이-브리지-재시작과-omo-교체-뒤에도-남아-메모리를-차지함). After the new bridge reports `"omo":"ready"`, `host/omo-bridge/restart.sh` runs the new `host/omo-bridge/rpc-host-gc.ts stop`. It stops OMO RPC host daemons (`host-lifecycle.js` plus `cli-main.js --multi-session`) under `~/.zigmini-gateway/omo/<version>/` only when `<version>` is not the `omo/current` target, the daemon's parent is PID 1, and no process outside the daemon pair holds a connected unix socket (lsof). Stopping is SIGTERM, bounded waits, never SIGKILL, and the result goes to `bridge-restart.log`. A cleanup failure does not fail the restart. `./doctor.sh` lists the same daemons (pid, version, age, RSS, verdict) without stopping them. Current-version daemons, the bridge and its OMO, and `~/.omo` CLI daemons are never touched. Bug 62 now also records why the old daemons did not idle-exit: they were `transient` with the 15-minute idle exit; a client, unclassified connection or busy-session count must have stayed non-zero (which one is unconfirmed); 5.1.10/5.1.19 have no owner-exit and 5.1.30 has one. Applying this in production needs the change in the main checkout and one `restart.sh` run (the next bridge restart); `./deploy.sh` alone does not apply it. No compatibility change (work bd6f61a5).
- Android: fix [bug 64](docs/patch-notes-next.md#64-android-왼쪽-밀기-참조가-미는-도중에-풀려-자주-실패함): the reference swipe often released in the middle of the drag and did not add the reference. A swipe slower than the long-press time (400ms) was cancelled even while the finger was moving, and a list auto-scroll during the drag looked like vertical movement. A swipe that moved sideways past the touch slop before the long-press time now lasts until the finger lifts, and the drag is measured from the finger's own movement. Holding still is still a long press; the 1:1 follow, 64dp max, 40.8dp add distance and 180ms return are unchanged. No compatibility change; needs the next APK (work 1aaa2dd1).
- Android tests: fix [bug 61](docs/patch-notes-next.md#61-android-ci의-chatcopytest-길게-누르기-복사-테스트가-같은-코드에서-간헐적으로-실패함). `ChatCopyTest` could read the clipboard before the long-press copy: Compose foundation 1.10 smart selection classifies the selection on `Dispatchers.IO` before the selection toolbar copies, so the copy ran on a worker thread that `waitForIdle()` does not wait for (confirmed with a thread probe). The test now provides `LocalTextClassifierCoroutineContext` as `Dispatchers.Unconfined`, so the copy runs on the test thread; no sleeps or polling, no product change. Adds `AutoCopyGuardTest` (4 mutation guards on the copy toolbar), the local-only `AutoCopyMutationTest`, and `./android/build.sh app-test [filter]` to rerun app Robolectric tests. Verified: `ChatCopyTest` passed 30 of 30 separate runs (work 12a76820).

## 0.7.0-beta.12 - 2026-10-13

Release of the completed dev changes through the bug 63 record and OMO `5.1.30-zgw` (release work a23a41e3). Version: `package.json` and Android `versionName` `0.7.0-beta.12`, Android `versionCode` 14. `test/contract/compat.json` moves to OMO `5.1.30` / senpi `2026.10.11`. The entries below keep each work unit's original text; this release supersedes their deployment-pending statements.

- Gateway, web, bridge: ship improvement 37 (an inbox question quotes the chat messages it is about under '대화 맥락 (N)'; main asks for answers and run permission with `ask_user_question`), improvement 42 (web 확인함 shortcut Ctrl+C, not intercepted while text is selected; Ctrl+C/Ctrl+E tooltips) and bug 54 (a wide markdown image no longer makes the web chat scroll sideways). No database migration.
- Android: ship bug 50 (a failed-request notice clears on a later success or socket reconnect and shows time, repeat count and ✕), bug 51 (a proxy 5xx, non-JSON body or network failure on the pairing status check no longer clears the device credential), improvement 34 (the message row follows the reference swipe) and improvement 48 (reference swipe at 40.8dp instead of 48dp). The APK is built from the release merge SHA; phone installation is a separate step.
- Deploy and build tooling: ship bug 52 (`./deploy.sh` runs `bun install --frozen-lockfile` before its checks) and bug 53 (`./android/build.sh` takes a host lock around the shared Gradle volume).
- OMO: ship improvement 57. Production moves from `5.1.19-zgw` to OMO `5.1.30` / senpi `2026.10.11` with the combined gateway patch (27 files: task7, shared-auth, question-permission, required-question; required questions still never time out). 5.1.30 has no startup onboarding bootstrap turn; the production `onboarding-completed` marker exists, so no session gets onboarding context. The 5.1.19 patches and the `5.1.19-zgw` installation stay for rollback.
- Docs: bugs 55, 56, 58, 61, 62 and 63 and improvements 59 and 60 are recorded in `docs/patch-notes-next.md`; they are not fixed or implemented in this release.
- Compatibility and operation: gateway container update (`./deploy.sh`), then the OMO switch (`~/.zigmini-gateway/omo/current` to `5.1.30-zgw`) and a bridge restart (`host/omo-bridge/restart.sh`), which also loads the bridge change for improvement 37. The restart interrupts running OMO turns. Rollback: `ln -sfn 5.1.19-zgw ~/.zigmini-gateway/omo/current`, then `host/omo-bridge/restart.sh`. Older apps keep working; the Android fixes and swipe changes need the beta.12 APK. No database migration.
- Verification: the release tree passed `bun run test:all` with Bun 1.4.2 and an isolated `5.1.30-zgw` candidate built like CI (`omo 5.1.30`, senpi `2026.10.11`): typecheck, 752 unit tests and 79 contract tests, 0 failures. `./android/build.sh test` passed 83 core tests (1 skipped, 0 failures); the Android app tests run in the PR CI `android` job. PR CI (`unit`, `contract`, `android`) on the release commit, same-merge-SHA `main` CI, `./deploy.sh` with `/api/health`, the check-only `./check-omo.sh 5.1.30` candidate run, the bridge switch checks and the APK version/hash are recorded in the GitHub pre-release `v0.7.0-beta.12` and the release handoff.
- Known issues: bug 58 (`./check-omo.sh` integration tests fail intermittently on the same input and keep only a one-line failure summary), bug 61 (Android `ChatCopyTest` long-press copy fails intermittently in CI), bug 55 (one Android mutation seed picks a likely-equivalent mutant), bug 63 (the contract test for automatic threshold compaction failed once in PR CI when OMO refused a prompt because pre-prompt compaction did not complete; same fail-closed code in 5.1.19 and 5.1.30, 20/20 isolated passes on both, existing product behaviour), bug 62 (detached OMO RPC host daemons of an older OMO version survive a bridge restart and an OMO switch; `restart.sh` stops only the bridge and its own OMO child), bug 49 and bug 56 stay open. The real-phone feel of improvements 34 and 48 is checked after APK installation. Other open items are in `docs/patch-notes-next.md`.

- Docs: record [bug 63](docs/patch-notes-next.md#63-계약-테스트-자동-임계-압축이-같은-커밋에서-간헐적으로-compaction-did-not-complete로-실패함): on release commit `123fefa`, the PR CI `contract` job failed once in "automatic threshold compaction preserves native identity and user-entry ownership" (`prompt` refused with "compaction did not complete"); the push CI and the local run on the same commit passed. The refusal is OMO's fail-closed pre-prompt compaction admission, the same code in 5.1.19 and 5.1.30; an isolated 20x2 run passed on both; why compaction did not complete in CI is not known. Docs only (work a23a41e3).
- Docs: record [bug 62](docs/patch-notes-next.md#62-고아가-된-이전-버전-omo-rpc-호스트-데몬이-브리지-재시작과-omo-교체-뒤에도-남아-메모리를-차지함): four detached OMO 5.1.10-zgw RPC host daemons (per-work-session senpi-task shards, parent PID 1) kept running about 3.3GB for 6+ days after bridge restarts and the switch to 5.1.19-zgw; `restart.sh`, `stop.sh` and the OMO switch steps stop only the bridge and its own OMO child. Main stopped them with SIGTERM (user permission); health stayed ok. Cause partly inferred; fix not decided. Docs only (work ce329a65).
- Docs: record [bug 61](docs/patch-notes-next.md#61-android-ci의-chatcopytest-길게-누르기-복사-테스트가-같은-코드에서-간헐적으로-실패함): the Android `ChatCopyTest` long-press copy test failed once in dev CI on unchanged Android code and passed on rerun. Cause inferred (timing). Docs only (work 33e5e18e).
- Docs: add [improvement 59](docs/patch-notes-next.md#59-웹-프로필-영역에-에이전트main-프로필-추가-기본-이름-지그와-main-정체성-연결) to the patch notes: an agent (main) profile next to the owner profile in the web, default name "지그", stored as a gateway setting and injected into the bridge main role text (user decision); name limit 20 width units (Hangul 2, ASCII 1); name only. Also add [improvement 60](docs/patch-notes-next.md#60-에이전트지그-프로필-아이콘-편집) for editing the agent icon later. Docs only; no compatibility change (work 33e5e18e).
- Docs: record [bug 58](docs/patch-notes-next.md#58-check-omosh의-연동-테스트가-같은-입력에서-간헐적으로-실패하고-실패-출력을-남기지-않음): `./check-omo.sh` integration tests failed in 2 of 3 runs on the same input and passed in the third run, and `check.ts` keeps only a one-line summary of each failure. Cause not confirmed. Docs only (work db50d778).
- OMO: prepare the OMO 5.1.30 / senpi 2026.10.11 upgrade for 0.7.0-beta.12 ([improvement 57](docs/patch-notes-next.md#57-omo-5130-업그레이드-준비-완료배포-대기)). Adds the 5.1.30 gateway patch and manifest (27 files, required questions still never time out); the 5.1.19 patches stay for rollback. Two contract fixtures now pick the onboarding wait by OMO version (5.1.30 has no startup bootstrap turn); assertions are unchanged and pass on both versions. Production still runs 5.1.19-zgw and `compat.json` stays 5.1.19 until the release PR. Production onboarding is already complete, so no session gets onboarding context. Release and rollback steps are in `host/omo-check/patches/README.md` (work db50d778).
- Docs: add [bug 56](docs/patch-notes-next.md#56-작업-세션-모델이-보안성-콘텐츠-거부를-받으면-작업이-멈추고-모델을-바꿀-방법이-없음) to the patch notes. A work session keeps its creation model, so a GPT-6 Astra work stopped on provider cybersecurity content flags during sandbox QA, and the gateway has no way to change an existing work's model. Lists four undecided proposals. No code change.
- Android build: fix [bug 53](docs/patch-notes-next.md#53-병렬-android-빌드가-같은-gradle-볼륨zigmini-android-gradle을-동시에-쓰면-gradle-시작-단계에서-실패함). `./android/build.sh` now takes a host lock (`/tmp/zigmini-android-gradle.lock`) around each toolchain container, so concurrent builds wait for each other instead of failing on the shared Gradle cache lock (Gradle cannot release locks across containers). A waiting build prints one notice; the wait is bounded (1800 s, `ZGW_ANDROID_LOCK_TIMEOUT`, exit 75); a lock whose owner process is gone is removed. Single builds are not slowed; the shared volume is unchanged. No compatibility change (work b5d806ee).
- Gateway, web, Android, bridge: [improvement 37](docs/patch-notes-next.md#37-대화에서-나온-질문과-실행-허가-요청을-확인함에서-참조하고-답변). An inbox question now quotes the chat messages it is about under '대화 맥락 (N)' in the web and app inbox: the messages cited as `[참조 #seq]` in the question, or for a main question without a citation the last main reply and the user message before it (stored once as `payload.sourceReferences`). The answer still uses the existing choices and direct-input field and the existing submitted/delivered receipt states. Main's instructions now ask for answers and run permission with `ask_user_question` stating the exact scope; a chat reply or a message reference is not permission. No DB migration; older apps ignore the new field. Deploy needs `./deploy.sh`, a bridge restart and an APK (work d9acac0b).
- Docs: record [bug 55](docs/patch-notes-next.md#55-android-변이-테스트가-버그-51-pairingstatusof의-상수-변이-하나를-잡지-못해-시드에-따라-실패함): `./android/build.sh mutation` fails on seeds that pick the `pairingStatusOf@ICONST_1#0:1to2` mutant (likely equivalent, not excluded). Local check only; no product change (work d9acac0b).
- Web: fix [bug 54](docs/patch-notes-next.md#54-게이트웨이-채팅창에-좌우-스크롤이-생김). A markdown image in a chat message (for example a 1170px screenshot posted by main) kept its natural width and made the web chat scroll sideways at every width; it now shrinks to the message width (`.msg-text img { max-width: 100%; height: auto; }`). Tables and code blocks still scroll inside themselves. Android was not affected. New guard tests in `test/unit/chat-overflow-web.test.ts` and a CSS mutation run in `bun run test:mutation`. No compatibility change (work 2ad0667d).

- Deploy: fix [bug 52](docs/patch-notes-next.md#52-deploysh가-의존성을-설치하지-않아-새-개발-의존성이-생긴-뒤-첫-배포가-검사-단계에서-멈춤). `./deploy.sh` now runs `bun install --frozen-lockfile` before the typecheck and unit tests, so a newly added dependency no longer stops the first deploy; an out-of-date `bun.lock` stops the deploy with a message and leaves the running container untouched. Later steps are unchanged. Docs: the patch-notes table rows for bugs 50 and 51 now match their sections (fixed, awaiting deploy). No compatibility change (work a21113d0).

- Docs: record [bug 53](docs/patch-notes-next.md#53-병렬-android-빌드가-같은-gradle-볼륨zigmini-android-gradle을-동시에-쓰면-gradle-시작-단계에서-실패함): parallel Android builds that share the `zigmini-android-gradle` volume can fail at Gradle startup (cache lock); rerunning after the other build container finishes passes. Cause inferred, not confirmed. Docs only, unassigned, not started; no compatibility change (works 32603305, 84caffc3).

- Android: fix [bug 51](docs/patch-notes-next.md#51-android-앱-시작-때-등록-상태-조회가-프록시-5xx를-받으면-기기-등록을-지움). The app now drops the saved device credential only when the gateway answers `GET /api/device/status` with a 2xx JSON `state: "none"`. An HTTP error (for example a proxy's HTML 502), a non-JSON body, a missing `state` or a network failure keeps the credential, shows a notice and retries every 2 seconds; this covers app start, re-saving the same server URL and the pairing poll. `./android/build.sh mutation` also mutates these rules. No compatibility change (work 84caffc3).

- Android: while a message is swiped left to reference it, the message row now follows the finger (up to 64dp) and slides back when the finger lifts or the gesture is cancelled ([improvement 34](docs/patch-notes-next.md#34-android-왼쪽-밀기-참조의-메시지-이동-효과)). The 40.8dp add distance and the cancel rules are unchanged. No compatibility change; the feel on a real phone is checked after APK install (work b314ac51).
- Android: REST 요청 실패 안내(패치 50)가 다음 요청 성공이나 소켓 재연결 때 지워지고, 시각·반복 횟수·닫기(✕)를 보여 줍니다. 중간 프록시 502와 음성 답변 요약·합성 실패를 게이트웨이 오류와 구분해 씁니다. 다른 안내는 그대로 남습니다. 호환성 변경 없음.
- Web: the 확인함 shortcut is now Ctrl+C on every platform ([improvement 42](docs/patch-notes-next.md#42-웹-확인함이벤트-버튼의-단축키-툴팁과-확인함-단축키-ctrlc-변경)). When text is selected in the page or in an input field, Ctrl+C is not intercepted and copies as usual. Ctrl+I no longer does anything. 이벤트 stays Ctrl+E. The button tooltips show Ctrl+C and Ctrl+E. No compatibility steps.

- Android: the left-swipe message reference now triggers at 40.8dp instead of 48dp (about 15% more sensitive, [improvement 48](docs/patch-notes-next.md#48-android-왼쪽-밀기-참조의-인식-민감도-약-15-상향)). Vertical-scroll, long-press and multi-finger cancellation are unchanged, so scrolling does not add references. `./android/build.sh mutation` now also mutates the swipe rules and records every mutation log. No compatibility change; the feel on a real phone is checked after APK install (work 7b6649bd).

- Docs: set [bug 51](docs/patch-notes-next.md#51-android-앱-시작-때-등록-상태-조회가-프록시-5xx를-받으면-기기-등록을-지움)'s planned version to 0.7.0-beta.12 (user decision 2026-10-10). Docs only; still not started (release work 142e3640).

- Docs: record [bug 52](docs/patch-notes-next.md#52-deploysh가-의존성을-설치하지-않아-새-개발-의존성이-생긴-뒤-첫-배포가-검사-단계에서-멈춤): `./deploy.sh` does not install dependencies, so the first deploy after a new dev dependency (`fast-check`) stopped at the host typecheck; workaround `bun install --frozen-lockfile` before deploying. Docs only, unassigned, not started; no compatibility change (release work 142e3640).

## 0.7.0-beta.11 - 2026-10-10

Release of the completed dev changes through `70ec632` (release work 142e3640). Version: `package.json` and Android `versionName` `0.7.0-beta.11`, Android `versionCode` 13. OMO stays `5.1.19-zgw` (no OMO change). The entries below keep each work unit's original text; this release supersedes their deployment-pending statements.

- Gateway: ship bugs 43, 45 and 46. A required question (main or work) that the turn is blocked on stays answerable after chat or a new instruction, its '현재 상황 확인' recheck is settled in the gateway instead of queuing behind the blocked turn, and a question seen live again after an OMO reconnect returns from `needs_review` to `pending`. No database migration.
- Gateway, bridge, web, Android: ship improvement 38 (precomment). Main can call the new bridge tool `zgw_precomment` to post one immediate line tagged 안내; web and app show a 읽음 receipt on the newest stored user message without the model.
- Android: ship bug 35 (work-status links start at satellites on Zig's inner orbit ring and are drawn under the particle hub) and its follow-up (card max width 132dp to 116dp). The APK is built from the release commit; phone installation is a separate step.
- Docs: patch-plan records 36, 37, 39-42, 44, 47, 48, 49, 50 and 51; local-only mutation test commands `bun run test:mutation` and `./android/build.sh mutation [seed]` (not in `test:all` or CI).
- Compatibility: gateway container update (`./deploy.sh`) and a bridge restart (`host/omo-bridge/restart.sh`), which the `zgw_precomment` tool needs. Older apps ignore the new `message.precomment` event (no precomment line, no 읽음 receipt) until the beta.11 APK is installed. No database migration, no OMO replacement.
- Verification: PR CI (`unit`, `contract`, `android`) on the release commit, `./deploy.sh` with `/api/health` and `/version`, the bridge restart log and post-restart checks, same-merge-SHA `main` CI, and APK version/hash/signature. Results are recorded in the GitHub pre-release `v0.7.0-beta.11`.
- Known issues: bug 49 (a running work's link crosses Zig when its satellite orbits behind Zig; not fixed), bug 50 (the Android '게이트웨이 오류 502' notice stays after later requests succeed; suspected voice-answer summary 502) and bug 51 (an Android app start that gets a proxy 5xx from the pairing status check clears the device credential; found in code, not seen in production); both recorded by work 6d230d6b, not fixed. Other open items are in `docs/patch-notes-next.md`. The real Claude-subscription behavior of precomment can be observed only after deployment.

- Docs: record [bug 50](docs/patch-notes-next.md#50-android-앱의-게이트웨이-오류-안내가-다음-요청이-성공해도-사라지지-않음) (the Android app's '게이트웨이 오류 502' notice from one failed REST request stays until tapped; nothing clears it on a later success or socket reconnect. The gateway itself answers 502 with a JSON error when voice-answer summary or synthesis fails, and this case most likely came from the voice-answer summary (inferred: TTS on, no synthesis request reached the TTS server; these failures are not logged) and [bug 51](docs/patch-notes-next.md#51-android-앱-시작-때-등록-상태-조회가-프록시-5xx를-받으면-기기-등록을-지움) (a non-JSON proxy 5xx on `GET /api/device/status` at app start is read as `state: none` and deletes the stored device credential). Investigation only; no code, behavior or compatibility change (work 6d230d6b).

- Gateway fix ([bug 45](docs/patch-notes-next.md#45-작업-필수-질문도-대기-중-새-지시가-오면-recheck-전용이-되어-교착될-수-있음), [bug 46](docs/patch-notes-next.md#46-재연결-중-채팅으로-바뀐-needs_review-상태가-질문-재관찰-뒤에도-남음); extends bug 43): a work's required question (waitForAnswer true, no idle deadline) that the work's turn is blocked on stays answerable when main sends that work a new instruction, and its '현재 상황 확인' recheck is settled in the gateway (rebind, or re-send a committed answer once) instead of becoming one more steer queued behind the blocked turn (confirmed deadlock, reproduced with a fake-OMO contract test). A question held for review while its binding was unknown (OMO reconnect) returns to `pending` when it is seen live again, unless it has a committed answer or a changed context. Unchanged: optional questions (with a deadline) and ended native waits still route a recheck to the work or main; no timeout added; web/Android unchanged. Tests: 20 new cases (10 mutation guards); `bun run test:mutation` covers the changed code. Deploy: gateway only (`./deploy.sh`).

- Android fix (follow-up to [bug 35](docs/patch-notes-next.md#35-android-작업-상태-연결-꼭지점과-지그-캐릭터의-위치-불일치)): work-status cards are narrower, max width 132dp to 116dp (height, text size and padding unchanged), so on a 390dp phone the links keep about 19dp of open run past Zig's inner orbit ring instead of about 4dp. Wide screens use the same 116dp; screens 360dp and narrower are unchanged (96dp at 320dp). Sample titles still fit their two lines. Zig, the orbits, the white-dot density (36) and the web are unchanged. Docs: record [bug 49](docs/patch-notes-next.md#49-android-작업-상태-공전하는-위성의-연결선이-지그-캐릭터를-가로지름) (a running work's link crosses Zig when its satellite orbits to the far side; not fixed, the card change does not affect it). Tests: layout guard tests plus a local-only mutation command, `./android/build.sh mutation [seed]`, that runs the guards against seeded random bytecode mutants of the changed layout code and writes the seed, mutants and survivors to `.omo/evidence/mutation/`; it is excluded from the regular test run and CI. Needs an APK build and install; no compatibility or migration change (work 96c08f55).

- Docs: record [planned improvement 42](docs/patch-notes-next.md#42-웹-확인함이벤트-버튼의-단축키-툴팁과-확인함-단축키-ctrlc-변경): a shortcut tooltip on hover for the web 확인함 and 이벤트 header buttons, and moving the 확인함 shortcut from Ctrl+I to Ctrl+C because Ctrl+I collides with a shortcut in the user's browser (the colliding action is unconfirmed). Confirmed today: the buttons already have Ctrl+I and Ctrl+E (plain Ctrl on every platform, including macOS) and native `title` tooltips naming those keys. Recorded risk: the document-level handler always calls `preventDefault()`, so a plain Ctrl+C binding would break copying on Windows/Linux (macOS copy is Cmd+C); limiting Ctrl+C to macOS or skipping it while text is selected, and keeping or dropping Ctrl+I, are left to the implementer. The tooltip proposal is a prompt custom tooltip that also shows on keyboard focus, desktop web only. Docs only, unassigned, version undecided, not started; no compatibility or migration change (work f5aecfbc).

- Docs: record [planned improvement 48](docs/patch-notes-next.md#48-android-왼쪽-밀기-참조의-인식-민감도-약-15-상향): make the Android swipe-left message reference about 15% more sensitive (user decision; user report: the swipe is recognized too rarely). Confirmed today: `referenceSwipe` (`Screens.kt:948-968`) adds a reference on release when the finger moved at least 48dp left; it has no velocity threshold and no haptic, and cancels on vertical movement past `touchSlop`, consumed events (list scroll, selection), multi-touch or the long-press timeout. Proposal: lower the distance threshold 48dp to 40.8dp (x0.85) and keep the vertical, consumption and timeout rules so vertical scrolling does not become a reference; changing those rules needs a separate user decision. Should land with or before 33 and 34; needs threshold-boundary tests, the mutation rule and a real-device check after APK install. Docs only, unassigned, version undecided, not started; no compatibility or migration change (work ea668a77).

- Gateway fix ([bug 43](docs/patch-notes-next.md#43-질문-카드의-답지-선택이-비활성화되고-현재-상황-확인만-활성화됨)): a required main question (waitForAnswer true, no idle deadline) that main's turn is blocked on stays answerable in the inbox and chat card. Confirmed cause: any chat message sent after the question marked it `context_changed`, which left only '현재 상황 확인', and that recheck was queued to main behind the same blocked turn (deadlock). Now chat queued behind a blocked main question no longer changes its context, and a recheck of a question whose native request is still pending (and not recorded as ended) is settled by the gateway: it rebinds the question, or re-sends an already committed answer once to the pending request (delivered only on the native receipt); nothing is queued to main. Optional questions (with an idle deadline) and work questions keep their behavior; no timeout was added. Deploy: `./deploy.sh` only (no bridge restart, OMO change, APK or migration). Tests: 3 fake-OMO contract tests that fail on the old code, 8 mutation guard tests, 3 fast-check property tests (seed printed, `ZGW_TEST_SEED`). New local-only `bun run test:mutation` (in-house seeded code mutator `test/fixtures/mutation.ts`, `ZGW_MUTATION_SEED`, evidence in `.omo/evidence/mutation/`), not part of `test:all` or CI; new dev dependency `fast-check`. Docs: bug 43 cause and fix, new suspected bug 45 (work required questions can deadlock the same way) and bug 46 (a `needs_review` status left after reconnect), improvement 44 (mutation testing rule: 20% guard tests, seeded code mutants per run, local before dev merge) and improvement 47 (CI mutation testing, proposal only); README test steps (work 30e48d36).

- Docs: record [planned improvement 42](docs/patch-notes-next.md#42-웹-확인함이벤트-버튼의-단축키-툴팁과-확인함-단축키-ctrlc-변경): a shortcut tooltip on hover for the web 확인함 and 이벤트 header buttons, and moving the 확인함 shortcut from Ctrl+I to Ctrl+C because Ctrl+I collides with a shortcut in the user's browser (the colliding action is unconfirmed). Confirmed today: the buttons already have Ctrl+I and Ctrl+E (plain Ctrl on every platform, including macOS) and native `title` tooltips naming those keys. Recorded risk: the document-level handler always calls `preventDefault()`, so a plain Ctrl+C binding would break copying on Windows/Linux (macOS copy is Cmd+C). User decision: Ctrl+C is not intercepted while any text is selected (page selection or a selection inside the input or another text field), so the browser copies as usual; with nothing selected it toggles 확인함 on every platform. Ctrl+I is removed with no fallback (user decision), so Ctrl+C is the only 확인함 shortcut. Required tests cover page selection, input selection, a collapsed caret, IME composition and Ctrl+I no longer opening 확인함. The tooltip proposal is a prompt custom tooltip that also shows on keyboard focus, desktop web only. Docs only, unassigned, version undecided, not started; no compatibility or migration change (work f5aecfbc).

- Docs: record [planned improvement 41](docs/patch-notes-next.md#41-웹앱-채팅-안-지도-표시-카카오맵구글-지도-1단계-마커): an interactive map embedded in web and Android chat like markdown tables, with Kakao Map for Korea and Google Maps for overseas, markers only in phase 1. The `map` block format, provider choice and geocoding source are proposals; API keys, Google billing, privacy and APK size are to verify at implementation. Docs only, unassigned, version undecided, not started; no compatibility or migration change (work 6522b892).

- Android fix ([bug 35](docs/patch-notes-next.md#35-android-작업-상태-연결-꼭지점과-지그-캐릭터의-위치-불일치)): the work-status links no longer end on Zig. Confirmed cause: the Zig-side endpoints sat 30dp (the hub radius) from the centre, inside the particle figure (about 102dp across, 51dp from the centre), and the links and dots were drawn over it. Each link now starts at a satellite on the existing inner orbit ring (~48dp); a running work's satellite turns with the ring, other works stay on the ring facing their card. Links, their endpoint dots and the user line are drawn under the particle hub (a link whose satellite is behind Zig shows through between the particles), and the user and off-board report signals end at the ring. Zig's look, the orbits and the white-dot density (36) are unchanged; web unchanged. Needs an APK build and install to reach the phone; no compatibility or migration change (work 7402f479).

- Gateway, bridge, web, Android: implement [improvement 38](docs/patch-notes-next.md#38-프리코멘트-main이-바로-답하지-못할-때-보내는-한-줄-안내와-읽음-표시) precomment. New main-only bridge tool `zgw_precomment` (one non-empty line, max 200 chars) records one `message.precomment` event per call, broadcasts it at once and returns `message_id` (the event seq); a recording failure comes back as `recorded:false` in the tool result and does not stop the turn. Usage rules are in the tool description and main instructions. Web and app show it as a lighter, smaller message tagged 안내 (not referenceable, not spoken, not the last answer, no push); the newest stored user message shows 읽음 immediately without the model. No message editing, no work-card link, final answers unchanged. Deploy needs `./deploy.sh`, `host/omo-bridge/restart.sh` and the APK; older apps ignore the new event. No database migration (work 3f729812).

- Docs: record planned improvements [38](docs/patch-notes-next.md#38-프리코멘트-main이-바로-답하지-못할-때-보내는-한-줄-안내와-읽음-표시) (precomment: a main-called bridge tool for one immediate line when main cannot answer at once, a model-independent read receipt, and usage rules; no message editing), [39](docs/patch-notes-next.md#39-작업-완료-보고의-기계-확인-신호와-게이트웨이-재확인) (optional `done_signals` on completed reports, re-checked by the gateway and shown as verified/unverified; no auto-close or cancel) and [40](docs/patch-notes-next.md#40-무거운-명령의-호스트-실행-슬롯) (host-level heavy command slot with load threshold and stale-owner recovery). Docs only, unassigned, version undecided, not started; no compatibility or migration change (work f3628616).

- Docs: record [planned improvement 37](docs/patch-notes-next.md#37-대화에서-나온-질문과-실행-허가-요청을-확인함에서-참조하고-답변): connect chat-origin questions and explicit execution-permission requests to durable inbox decisions with canonical original-message references, enough context inside the inbox and the existing free-text answer area. Route answers to the originating work/session/question, keep required items open until answer or cancel, and distinguish submission from receipt/resumption. A reference tag or arbitrary chat reply is not automatic permission. Record the confirmed input-surface gap separately from beta.10 required-question expiry behavior; leave the design open. Docs only, unassigned, version undecided and not started; no implementation, beta.10 release, compatibility or migration change (work 88082439).

- Docs: add separate Android backlog improvement 36 for a very small reduction of white dots and finer detail in the work-status Zig particles. Preserve the recognizable character, orbit/motion and overall design; the cause, reduction amount and particle layer remain unconfirmed or undecided. Future implementation must use the existing feedback-mode skill, provide a live visual preview and short user confirm/revise rounds, and obtain the user's visual confirmation before dev integration. This requirement applies only to 36; it does not start implementation now. Keep it distinct from 35's orbit-particle connection anchors. Request only, unassigned and not started, with no assigned version or beta.10 release, compatibility or migration change (work 549a776e).

- Docs: record Android backlog improvements 33 (remove the explicit reference button; add references only by right-to-left swipe) and 34 (visibly move the message sideways during that gesture), plus user-observed bug 35 (work-status connection anchors do not align with Zig). For 35, the requested direction is to place Zig-side connection endpoints at the existing satellite-like particles orbiting Zig while working, preserving the character and orbit visual; the root cause is unconfirmed. Keep web reference controls and reference-tag display/removal unchanged. Request records only, not implemented or shipped in beta.10; owners and versions are unassigned. No compatibility or migration change (work 549a776e).

## 0.7.0-beta.10 - 2026-10-08

Release of the completed dev changes through `964fda7` and OMO `5.1.19-zgw` rebuilt with a fourth patch (release work f81f93f2). Version: `package.json` and Android `versionName` `0.7.0-beta.10`, Android `versionCode` 12. The entries below preserve each work unit and describe the final release scope.

- Gateway: ship bugs 4, 5, 9 (API `pending` field) and 23, improvement 28's reference resolution and upload boundaries, and improvement 31's no-deadline question cards and report rules. No database migration.
- Web: ship bug 7, improvements 17 and 18, the web half of improvement 28, and the bug 9 pending-model label.
- Android: ship improvement 15 (particle work status hub), improvement 29 (in-app version screen), bug 6 (Korean word wrapping), the Android half of improvement 28 and the bug 9 picker label. The APK is built from the release merge SHA. Phone installation is a separate step.
- OMO: production stays on `5.1.19` / senpi `2026.10.10` with the `-zgw` suffix, but the build changes. `omo-5.1.19-gateway-port.manifest.json` now lists four patches (task7, shared-auth, question-permission and the new required-question patch) and 27 files; the required-question patch touches five of them. The build is the stock 5.1.19 package copy with these patches applied, not an upstream upgrade or a compile. The existing live `5.1.19-zgw` directory was built from the old 23-file manifest and can't be reused. The new build is staged in isolation with `buildPatched`, the prior installation is kept for rollback, and the switch uses the existing `host/omo-bridge/restart.sh`.
- Tests: bug 1's contract-test race fix (test only).
- Documentation: the improvement 29, 30 and 31 request records become final release records for 29 and 31. Improvement 30 (`/usage`-style account usage command) stays planned and unimplemented and doesn't ship.
- Not in this release: work watcher limits (8) and the watcher improvement (14), OpenAI compaction context loss (10) and Opus compaction verification (11). The `com.zigmini.omo-check` 04:00 schedule stays disabled and unregistered. No account pin, main model, reasoning or compaction setting changes.
- Known limitations: a required question that waits through two OMO restarts isn't rebuilt on the second restart (existing OMO `resume.js` behavior, follow-up unassigned). The OMO TUI countdown is unchanged. Korean phrase wrapping needs Android 14 or later. A reference refused by the server after socket enqueue doesn't restore the draft. Real Cloudflare uploads weren't probed.
- Compatibility and operation: deploy the gateway with `./deploy.sh` before new clients use references. Replace OMO and restart the bridge with `host/omo-bridge/restart.sh`. Install the APK separately. Older clients ignore the new additive fields.
- Release verification (planned; actual results go in the GitHub pre-release and release handoff): candidate `bun run test:all` with the isolated new `5.1.19-zgw` build, Android core and app tests, PR CI (`unit`, `contract`, `android`), deployment health and live version, OMO replacement with bridge restart and existing-session resume, same-merge-SHA main CI, and APK version, hash and signature continuity.
- Local release verification: Bun 1.4.2 with the explicit four-patch candidate passed typecheck, 694 unit tests and 71 contract tests (0 failures, exit 0). Android passed 74 core tests and 151 app tests; the existing separately gated `GatewayLiveTest` was not run. A virtual-clock probe verified required questions beyond the former idle and hard-cap boundaries, optional expiry, late answers and RPC cancellation. All 27 candidate hashes match. JSON/Kotlin LSP executables are unavailable; existing compiler/test checks passed. PR/main CI and production/phone checks remain release steps, not completed claims.

- Improvement 28: right-to-left swipes in Android and right-clicks on web messages add removable, identity-linked reference tags above the chat input; both surfaces also offer a reference button. Select up to four distinct own messages or completed replies in the current conversation, including image-only own messages. The gateway resolves stored event sequences, retains canonical source snapshots with the sent message, and supplies the quoted context and validated source images to OMO, including after recovery of definitely-unsent input. References can be sent without new text; slash-prefixed text with references is ordinary input. Offline sends and failed image uploads retain the draft; known combined-image overflow is rejected before upload. Web last-message labels include the reference count. The additive protocol keeps older clients working; the new clients require this gateway update. No DB migration. Ships through this release's gateway deployment and APK installation (work 92aa916d).
- Improvement 28 upload boundary: record this user's Cloudflare-domain 100 MB HTTP request limit without treating it as a universal plan, per-file, WebSocket or OMO limit. Keep the gateway's lower 10 MiB file limit and existing Content-Length check (10 MiB + 64 KiB). New images use separate raw multipart requests; references send IDs, not another upload of the original bytes. Both clients now reject oversized prepared file bytes before that file's HTTP request and explain upload 413 responses, including non-JSON proxy replies. Failed uploads keep text, reference tags and all local attachments and do not send a chat frame; files uploaded earlier in a partially failed batch may already remain on the server. No new compression, chunking, retries or proxy configuration. Verified with tiny injected limits, an 88-byte PNG in a 284-byte multipart request rejected by a local 128-byte fixture, and native Android tests/capture; real Cloudflare uploads and production runtime limits were not probed (work 92aa916d, command 2).
- Android improvement 29: long-press the top-left connection badge to open an in-app version screen showing this installed build's versionName and versionCode, including while offline. Close or system Back returns to the saved chat draft and scroll position; an ordinary tap stays unchanged. Reuses the app theme and adds an accessibility long-click action. No server/API change. Ships in this release's APK (work d9a6e618).
- Fix backlog 1's reproduced contract-test race: settle native onboarding before restarting the gateway in the retained-session-controls test. An `agent_idle` emitted while its RPC observer is disconnected is not replayed; an event-gated fake-provider reproduction fails in that order and passes when setup settles first. All control-preservation, fresh-default, explicit-selection and no-extra-inference assertions remain. No timeout or retry change, gateway log artifact or production behavior change (work d9a6e618).
- Improvement 31 (required questions): an `ask_user_question` with `waitForAnswer: true` is now a required confirmation. It no longer times out after 30 idle minutes or the 2-hour cap, so the work stays paused (inbox shows 'no deadline') until the user answers or deletes it; a late answer resumes the turn and inbox deletion still cancels. Questions with `waitForAnswer: false` keep the idle timeout and continue as before. New OMO patch `omo-5.1.19-required-question.patch` (ask-user schema/pending/tool and RPC question bridge); the gateway shows question cards without a deadline as 'no deadline' and the work report rule tells works to use `waitForAnswer: true` for required confirmations and never proceed without the answer. Rollout needs an OMO `5.1.19-zgw` rebuild and replacement, a bridge restart (`host/omo-bridge/restart.sh`) and a gateway deploy (`./deploy.sh`). Included in 0.7.0-beta.10 (work e2e76554).
- Docs: patch-plan improvement 31 records the request that a required confirmation question stops the work until it is answered or cancelled, while a non-required question keeps today's behavior (continue after the timeout). It records the 2026-10-07 10:22 KST case (work 11317e4b), the confirmed cause (OMO ask-user 30-minute idle timeout and 2-hour cap, tool text that tells the model to continue, every ask_user_question stored as required, the store allowing completion over an expired question), options A-D and the recommended A+C. The chosen required-confirmation behavior ships in improvement 31 above (work e2e76554).
- Web bug 7: at 640px and below the chat input now has its own full-width row and the buttons (쪽지, 이미지, 마이크, 전송, 중단) sit on a second row, so the 중단 button shown while a task runs no longer shrinks the input. Before the fix, with 중단 shown, the input was 47px wide at 390px and 8px at 320px; now it is the full composer width (358px / 288px). Buttons are at least 36px tall. 중단 still appears only while running. Desktop layout (641px and up) is unchanged. CSS only; needs a gateway deploy (`./deploy.sh`); no server, API or app change. Included in 0.7.0-beta.10 (work cacbd25d).
- Docs: patch-plan improvement 30 records the request for a chat slash command (web and app) that shows the usage of OMO-logged-in accounts as a system notice, like `/version`, run inside the gateway container and reading `auth.json` the way `omo-usage` does. Request only; command name, shown fields, how the container reads `auth.json` (not mounted today) and app display are undecided; tokens and account identifiers must never be exposed. No code, version or deployment change (work 9e32417e).
- Fix bug 9 (model switch): when senpi holds a model switch until the next message compacts the context (OMO 5.1.19 `pendingModelSwitch`), `GET`/`PUT /api/model` and `model.changed` now carry a new `pending` field (the held model, else `null`) and `current` stays the model that still answers. The web shows `→ <model> 대기` beside the model menu and the Android picker shows `<current> → <pending> (다음 메시지 때 압축 뒤)`; after the next main turn settles the gateway re-reads the state and tells every client. Additive field: older clients ignore it. Ships through this gateway deployment and APK for the app label; no bridge change (work a3cd9149).
- Gateway bug 5: a work's `zgw_work_report` no longer fails with 403 `source_role_forbidden` right after a gateway restart (`./deploy.sh`). Restart recovery rebinds works one at a time, and a report from a work it had not reached yet was refused (both seen cases were deploy works reporting 30-50 s after their own deploy; any report kind was affected, not only `question`). The report path now rebinds the work's own fixed session itself before checking. Reports from a session that is not the work's fixed session path are still refused with 403. Unrelated to bug 24: a question report without an inbox decision still gets 409 `question_without_decision`. Gateway only (`src/work.ts`); needs a gateway deploy (`./deploy.sh`); no bridge, API or database change (work b1dc4c27).
- Android bug 6: Korean text in chat answers, decision cards and other app text now wraps between words (eojeol) instead of between syllables (for example no more '작업/이'). The app theme applies Compose `LineBreak.Paragraph` with `WordBreak.Phrase` and the `ko` locale to every Material text style; decision prose uses the same style. Long URLs, code and table cells still wrap inside the screen. Phrase word breaking for Korean is an Android 14+ platform feature; older Android versions do not get word-level Korean wrapping. Text fields inherit the same theme style. The fixed `ko` locale may pick Korean glyph shapes for shared CJK characters (mixed Japanese/Chinese text unverified). No new dependency; selection/auto-copy, Markdown tables and the work status hub are unchanged. Ships in this release's APK. Included in 0.7.0-beta.10 (work f44123c2).
- Fix bug 23 (work watcher): an assistant reply that ends with `stopReason=aborted` (user interrupt, an OMO output rule restarting the turn, a bridge restart) no longer counts as a model error, even when it carries `errorMessage`, so a work that continues after one aborted reply is no longer judged broken and main gets no false broken alert. A work that really stops is still judged by the existing rules (no activity, unanswered status request); real model errors stay broken. Gateway-only change (`src/work-watch.ts`); ships with this gateway deployment. No compatibility change (work 024c4b47).
- Gateway bug 4: deleting a live inbox question whose native wait had already ended no longer logs `decision_cancel_not_sent`; the error is now logged only when an open wait refuses the cancel. Deletion behavior is unchanged (answered items only close, waiting questions get the cancel, later answers get 409). Gateway only; needs a gateway deploy (`./deploy.sh`); no API, bridge or app change. Patch-plan summary rows 15, 17 and 18 now match their dev state. Included in 0.7.0-beta.10 (work ba5ad349).
- Docs: patch-plan improvement 29 records the request to open a settings screen by long-pressing the Android app's top-left connection badge and show the installed app version (versionName, versionCode). The selected in-app screen ships in improvement 29 above (work c2213922).
- Web improvement 17: in the chat input, ArrowUp recalls the previously sent message (press again for older ones) and ArrowDown walks back to the draft being written. It acts only with the caret on the first line (ArrowUp) or last line (ArrowDown) and no selection, and never during Korean IME composition, with modifier keys, or while the slash menu is open; Ctrl+E/Ctrl+I are unchanged. Editing or sending restarts from the newest message. Web only (the optional Android hardware-key variant is not implemented); needs a gateway deploy (`./deploy.sh`); no server or API change. Included in 0.7.0-beta.10 (work 3b1a99ff).
- Web improvement 18: a one-line strip right under the chat header shows the last message the user sent in the current conversation, ellipsized when long; hovering shows the full text, and clicking (or Enter/Space) expands it for touch screens. Image-only messages show `[이미지 N장]`. It refreshes on new messages, conversation switches and reconnects, and hides when nothing was sent. If the first 100 history events hold no own message, older history is scanned in the background (not rendered) to find it. Web only; needs a gateway deploy (`./deploy.sh`); no server, API or app change. Included in 0.7.0-beta.10 (work 3b1a99ff).
- Android: improvement 15. The work status hub is now the web's particle formation (Zig icon points, two orbit rings and dust) drawn with Compose Canvas; rings turn and particles twinkle only while main works, and the hub stops drawing when idle, when the screen is not started, or when system animations are off. Signals (Zig to running cards, reports to Zig, user to Zig) carry comet tails and flare the hub on arrival. The user card shows the gateway profile nickname (`GET /api/profile`, `profile.updated`; display only). No server or API change; slots, +N, tap-to-clear and long-press names are unchanged. Ships in this release's APK.

## 0.7.0-beta.9 - 2026-10-06

Release of the completed dev changes through `e346d80` and OMO `5.1.19-zgw` (work 95306d41). Version: `package.json` and Android `versionName` `0.7.0-beta.9`, Android `versionCode` 11. The entries below retain each development work's original scope; this release supersedes their deployment-pending statements.

- Gateway: ship bugs 19, 21, 22 and 24. Delivered answers resume waiting works; command receipts accept OMO's trailing injected blocks; expired unanswered required questions no longer block completion; question reports without an inbox decision are refused. No database migration is required.
- Web: ship improvements 12 and 20 (header order, Ctrl+E/Ctrl+I and open-state color) and web improvement 13 (copy completed message selections).
- Android: ship improvement 13 (selection and automatic copy) and bug 27 (selectable, aligned, wrapping and horizontally scrollable Markdown tables). The same-merge-SHA APK is prepared for later installation; this deployment does not connect to or install on the phone.
- OMO: ship item 25's task7/shared-auth/question-permission port, gateway closed-session handling and updated contract comparison. The release compatibility baseline is OMO `5.1.19`, senpi `2026.10.10`; production uses `5.1.19-zgw` after the authorized bridge restart. Account pin, main model, reasoning and compaction settings are preserved.
- Scheduler: ship item 26's verification-only code and report policy, but keep `com.zigmini.omo-check` disabled and unregistered. Shipping code does not activate the 04:00 reservation. Activation still requires separate permission; the old `--nightly` auto-replacement path must not be enabled.
- Documentation: include architecture/work-delegation diagrams, candidate and scheduler verification records, Android table review evidence, and the item 28 request record. Item 28 remains unimplemented in the patch-plan note; no message-reference feature ships.
- Compatibility and operation: gateway deployment through `./deploy.sh`, then candidate acceptance and bridge restart. The APK keeps the existing application ID and signing key. Existing conversations and work sessions must be observed after restart; no work is cloned.
- Verification gates: candidate `bun run test:all`, Android core and app tests, patched-candidate PR CI (`unit`, `contract`, `android`), deployment health/live-version/web checks, bridge restart and existing-session resume observation, same-merge-SHA main CI, APK version/hash/signature continuity. Exact results and operational evidence are recorded in the GitHub pre-release and the deployment handoff.
- Local release verification: Homebrew Bun 1.4.2 with explicit `5.1.19-zgw` passed typecheck, 642 unit tests and all 68 contract tests (0 failures, exit 0). Existing Android toolchain checks passed 69 core tests and 120 app tests; the existing separately gated live-environment core test was not run. No test was changed or weakened. JSON/Kotlin language-server executables are unavailable; the TypeScript and Kotlin compiler/test results provide the local checks.
- Known issues: the unshipped items in `docs/patch-notes-next.md`, including intermittent contract CI timing (1), watcher reconnect limits (8), and aborted-turn false alarms (23), remain. The broader Opus compaction criteria (11) are not claimed complete by one restart observation. App changes require the later phone installation. The 04:00 schedule remains off.

- Add planned improvement 28 to `docs/patch-notes-next.md`: add a reference tag for a previous message to the chat input by swiping its message area right to left in the Android app or right-clicking the message on the web, so users can easily refer to earlier conversation context. Tag data and interaction details remain undesigned; unassigned, version undecided, not started, with no beta.9 commitment. Docs only; no behavior or compatibility change (work d3c7f583).
- Record independent approval and corrected original screenshot dimensions for Android table bug 27 (work 53d26217). No additional product or compatibility change.
- Fix patch-plan bug 27: Android chat answers render Markdown tables as selectable header and body cells with column alignment and grid lines. Long cells wrap within 220dp columns; wide tables scroll sideways inside the answer without widening the chat. Non-table Markdown and existing image/selection/auto-copy behavior are retained, with no new dependency; the streaming cursor stays outside table syntax. Verified on latest dev with typecheck, 642 unit and 68 contract tests, Android core (69 passed; one separate live-environment test excluded), 120 app tests, and seven native Robolectric captures at 390dp/320dp. Planned for the next deployment (0.7.0-beta.9); requires a new APK installation then. No version bump, deployment or phone installation in this work (53d26217).
- Record verification evidence and the approved native-notice correction for work 14bc7a50 in `docs/omo-check-scheduler-plan.md` and patch-plan item 26. The scheduler remains unregistered and disabled; production deployment and activation are separate authorized steps.
- Close the scheduled worker's native-notice bypass: keep ordinary native status notices in work records, and route native error alerts through the same 07:00 report gate without changing command receipts or work status. Other workers retain their immediate notices (work 14bc7a50 gate-review correction).
- Add a verification-only OMO scheduler entry and authenticated durable work admission (work 14bc7a50). Compare npm latest with the last attempted version, seeded from ee398023's 5.1.19 evidence, rather than production current; skip unchanged versions and failed lookups. Reuse WorkRouter for isolated candidate patch porting and same-source comparisons, without production replacement. Scheduled progress and successful completion stay silent; actionable reports and question notifications are deferred until 07:00 KST. Ordinary work and `/api/notify` retain their policy. Requires gateway deployment and separate scheduler activation; command 4 authorizes dev integration only, so launchd remains disabled and no runtime/version changes are made. Details and evidence: `host/omo-check/patches/README.md`, "임시 OMO 검증 전용 절차", and `docs/omo-check-scheduler-plan.md`.
- Document the temporary OMO check-only flow in `host/omo-check/patches/README.md`, with links from AGENTS and README (work 02e31b40). Freeze npm latest at check start, port patches in a separate candidate, compare the production and candidate runtimes on one source tree, and request confirmation before gateway code or test changes. Preserve failed results: ee398023 is conditionally replaceable until candidate-version release CI passes. Record the disabled 04:00 schedule (work 788baa8c); existing `--nightly` can still replace production and must not be re-enabled unchanged. Docs only; no version, runtime, schedule or automation change.
- Prepare the gateway OMO update from 5.1.10-zgw to 5.1.19-zgw (omo-ai 5.1.19, senpi 2026.10.10) for 0.7.0-beta.9: add `host/omo-check/patches/omo-5.1.19-*` (task7 hand-ported to 5.1.19; shared-auth and question-permission unchanged) and its manifest, so `buildPatched("5.1.19")` and `check.ts` build and test `5.1.19-zgw`. The work router no longer reads a session that senpi closes mid-turn (senpi now sends `agent_settled` with `reason: "session_closed"` first), and the session-reload contract test ignores the new `list_sessions` `memory` field. No production change yet: `omo/current` and `test/contract/compat.json` stay 5.1.10-zgw until the beta.9 switch (`docs/patch-notes-next.md` item 25). The work-router change needs a gateway deploy (`./deploy.sh`) (work ee398023).
- Planned improvement 13: selecting chat text copies it. Web: when a mouse selection inside the chat messages ends, the selected text goes to the clipboard and a short '복사했습니다' toast shows; selections in the input box, card text fields or outside the messages are not copied. When the Clipboard API is missing or refused (for example on a plain-http LAN address) the browser's copy of the live selection is used, and if that fails too a '복사하지 못했습니다' toast shows. App: user messages and answers can now be selected with a long press and drag; when the finger lifts (or a handle drag ends) the selection is copied, cleared, and a '복사했습니다' toast shows, instead of the system selection menu. Needs a gateway deploy (`./deploy.sh`) for the web and a new APK on the phone; no server or API change (work 86614c7b).
- Add architecture diagrams in `docs/diagrams/`: `architecture.html`/`.png` (clients, gateway container, Mac host bridge and OMO sessions, external services) and `work-delegation.html`/`.png` (work delegation and report sequence), drawn with the diagram-design skill; `docs/diagrams/README.md` lists the source files behind each element. Docs only; no runtime change (work 64347748).
- Fix patch-plan bug 24: a work's `zgw_work_report kind=question` is refused with 409 `question_without_decision` when the work has no open decision in 확인함 (the work did not call `ask_user_question`). The work no longer becomes `waiting_input` with nowhere for the user to answer (work 33fcd0ed waited about 7 h 40 min); the refusal's `detail` tells the work to ask with `ask_user_question` first and report again. A question report with an open decision of the same work, a replacement report (`replaces_decision_id`), and a stale or post-terminal question report behave as before. Session-history recovery skips a refused question entry instead of stopping. Each `ZGW_WORK_COMMAND` envelope's `report_rule` now says that a `kind=question` report alone creates no inbox question. This changes the bug 19 note above that a question report without a decision still shows 입력 대기. Gateway deploy only (`./deploy.sh`); no database migration, no bridge restart (work a8d86c8a).
- Web header (planned improvements 12 and 20): the 확인함 button now sits just left of the 이벤트 button. Ctrl+E opens/closes the 이벤트 panel and Ctrl+I opens/closes 확인함, also while the chat input has focus (the shortcut wins over macOS Ctrl+E "line end"; End or Cmd+Right still does that). Cmd, Alt or Shift combinations (for example Ctrl+Shift+I, developer tools) and keys during Korean IME composition are not taken. Both buttons show their open state with `aria-expanded`/`aria-controls` and the `--accent` color, and announce the shortcut with `title` and `aria-keyshortcuts`. Web only; no server, API or app change. Needs a gateway deploy (`./deploy.sh`) (work b24a79ba).
- Add bug 24 to `docs/patch-notes-next.md`: a work that sends only a `zgw_work_report kind=question` (no `ask_user_question`) is set to `waiting_input` with no decision in 확인함, so the user has nowhere to answer and the work keeps waiting (work 33fcd0ed waited about 7 h 40 min). Mark bug 22 fixed, waiting for deployment. Docs only.
- Fix patch-plan bug 22: a required question whose wait ended by timeout in the work's session (binding `expired`) and that the user never answered no longer blocks the work's `completed` report with 409 `required_decisions_pending`. On completion it closes with reason `work_completed`, and its record stays in 확인함. While the work runs, the user can still answer it late (resume), as before. A required question that is still waiting, an answer in transit or under review (including one the user deferred), and an expired permission request still block completion. This changes the earlier rule that an expired required question blocks completion (test "required pending survives expiry…"). Gateway deploy only (`./deploy.sh`); no database migration, no bridge restart (work 33fcd0ed).
- Fix patch-plan bug 19: when an answer reaches a work that waits for input (`waiting_input`) and it was the work's last open decision, the gateway sets the work back to `running` (status reason `decision_delivered`), so the status card no longer shows 입력 대기 until the work's next report. A work with another open decision keeps waiting, and a question report without any decision still shows 입력 대기 as before. The work-status projection is also recomputed on every `decision.updated` event. The note's option 2 (telling the work to send a progress report after an answer) is not added: the gateway change already covers it, and an extra report would wake main for nothing. Gateway deploy only (`./deploy.sh`); no database migration, no bridge restart (work 33fcd0ed).
- Fix patch-plan bug 21: a work's `zgw_work_report` was refused with `report_command_not_received` for a command it did receive. OMO appends its own block (an active ulw-execute plan, `<omo-senpi-ulw-execute>`) after the `ZGW_WORK_COMMAND` line in the same user message, and the bridge and the gateway parsed the whole message as JSON, so that envelope was not found (work 11317e4b, commands 3, 8, 12 and 15). Both now parse only the envelope's own line; a report on a command the work never received is still refused. The gateway's session-history receipt check uses the same parse, so such a command is also confirmed as delivered. Needs a gateway deploy and a bridge restart (`host/omo-bridge/restart.sh`); no database migration (work 33fcd0ed).
- Record gateway bugs still present in 0.7.0-beta.8 in `docs/patch-notes-next.md` (work 56d93177): bug 21 (work reports on a command are rejected with `report_command_not_received` when OMO appends an `<omo-senpi-ulw-execute>` block to that command message; the work then stays `submitted`), bug 22 (a work question that timed out after 30 minutes stays an unresolved required decision and blocks `completed` with 409), bug 23 (the work watcher marks a work broken after one aborted model response), and bug 19 marked as not fixed in beta.8. Docs only; no behavior change.
- Add planned improvement 20 to `docs/patch-notes-next.md`: move the web header's 확인함 button to the left of the 이벤트 button, and add Ctrl+E (open/close the 이벤트 panel) and Ctrl+I (open/close 확인함), with the presumed conflicts to check (macOS Ctrl+E moves to the line end in text inputs; browser Ctrl+E/Ctrl+I actions on Windows/Linux). Web only; the app has no 이벤트 button. Linked with item 12. Docs only.

## 0.7.0-beta.8 - 2026-10-05

Release of the 0.7.0-beta.8 dev→main pull request (works 2739430f, 02d1c6d6, 4697fd92 and the patch-plan notes of work 5ddc8043). Version: `package.json` 0.7.0-beta.8, Android `versionName` 0.7.0-beta.8, `versionCode` 10.

- User changes: a work's `completed` or `failed` report on its original command now closes the work after the watcher's status request, so the card no longer stays 대기 중 (patch-plan bug 16); main can replace its question after an inbox recheck, so the old question no longer stays open in 확인함 (bug 3); the bridge no longer runs an `omo` found on PATH and uses only `omo/current`.
- Compatibility: gateway container update (`./deploy.sh`) and a bridge restart (`host/omo-bridge/restart.sh`), which bug 3 and the PATH change need. No database migration. No OMO change; the gateway OMO stays `omo/current` (5.1.10-zgw). The launchd plists change only when `host/launchd/install.sh` or `./check-omo.sh --install-nightly` run again; this release does not re-register them. No app code change: the attached APK only carries the new version (versionCode 10), and this deployment does not install it on the phone.
- Verification: local `bun run test:all` on the release commit, CI of that pull request (unit, contract, android), `./deploy.sh` with `/api/health` and `/version` checks, and the bridge restart log. Results are recorded in the GitHub pre-release `v0.7.0-beta.8`.
- Patch plan: items 3 and 16 ship here and leave `docs/patch-notes-next.md`.
- Known issues: see `docs/patch-notes-next.md`, notably bug 19 (a work keeps showing 입력 대기 after its inbox question is answered), the intermittent CI contract timeout (item 1) and the watcher limits after reconnect (item 8). Main questions left open before this release close only by a new recheck or by deleting them in the inbox.

- The gateway no longer runs an omo from PATH. The bridge (`host/omo-bridge/bridge.ts`) uses `ZGW_OMO_BIN` when set, else `~/.zigmini-gateway/omo/current`; with neither it stops with an error that names the missing pin, instead of running the `omo` on PATH. The launchd plists written by `host/launchd/install.sh` and `./check-omo.sh --install-nightly` now drop PATH entries that do not exist or that a running agent injected (`*/node_modules/*`, `~/.omo/...`), so a removed personal omo install (`~/.local/lib/node_modules/omo-ai`) or an omo session's own paths do not get into the service PATH; `install.sh` no longer requires `omo` on PATH. Compatible while `omo/current` exists (it does in production). Takes effect for the bridge after `host/omo-bridge/restart.sh`; the production plists change only when `install.sh` / `--install-nightly` run again (work 4697fd92).

- Add bug 19 to `docs/patch-notes-next.md`: after a work's question is answered from the inbox, the work keeps the stored `waiting_input` status and shows 입력 대기 until its next report, because a delivered answer does not change the work status. Docs only.
- Fix patch-plan bug 3: main can replace a question after an inbox recheck. The bridge's main `zgw_work_report` now accepts `details` sent as a JSON string (main models did this, and the bridge answered `main_question_command_required`), and the gateway lets a recheck of an ordinary question name an existing newer question of the same conversation with `replacement_decision_id`, even one already answered. The old decision closes as replaced (`supersededBy`). Owner, received-command and `submission_id` checks are unchanged; the tool description and the recheck instructions now state this contract. Needs a gateway deploy and a bridge restart (`host/omo-bridge/restart.sh`). Old decisions left open in production are closed by a new recheck or by deleting them in the inbox.
- Fix patch-plan bug 16: after the work watcher's status request, a work's `completed` or `failed` report on the original command now closes the work, so the card no longer stays 대기 중. The watcher's status requests no longer make a report on the command before them stale; a later main or user command still does, as before. Each `ZGW_WORK_COMMAND` envelope now carries a `report_rule` field that tells the work to report `completed`/`failed` with the most recent `command_seq` it received. Compatible: gateway container update only (`./deploy.sh`); no database migration, no bridge restart, no OMO or app change. Patch-plan item 16 is marked fixed, waiting for deployment (work 2739430f).
- Add planned improvements 17 and 18 to `docs/patch-notes-next.md`: recall earlier sent messages into the chat input with the up arrow (web; app optional), and show the last sent message on one line under the web chat header. Docs only.
- Add bug 16 to `docs/patch-notes-next.md`: a completed report for an earlier command does not close a work after the watcher's status request became its latest command, so the card stays 대기 중 and cannot be cleared. Docs only.
- Add planned improvement 15 to `docs/patch-notes-next.md`: bring the web's particle work-status design (beta.7) to the Android work-status screen, which still has the earlier look and no profile nickname. Docs only.

## 0.7.0-beta.7 - 2026-10-04

Release of dev→main pull request #2 (works 18d65122, the particle design work, d43fa508, b162e80c and the patch-plan notes). Version: `package.json` 0.7.0-beta.7, Android `versionName` 0.7.0-beta.7, `versionCode` 9.

- User changes: the work watcher judges every delegated work and shows 응답 없음 / 고장 / 하위 작업 대기 on the board, replacing the 15-minute sub-task-wait heuristic that showed working works as 확인 중 / 하위 작업 대기; the web 작업 상태 region is redesigned in the particle style and the sidebar is wider; the owner nickname is editable; the Android app's socket no longer keeps a connection open after stop.
- Compatibility: gateway container update only (`./deploy.sh`). No database migration: the watcher writes ordinary `work_updates` rows and the nickname is a settings key. No bridge restart and no OMO change; the gateway OMO stays `omo/current` (5.1.10-zgw). Older apps drop work items in the two new watcher states; install the attached APK (versionCode 9) with `adb install -r` to see them. This deployment does not install the APK on the phone.
- Verification: local `bun run test:all` on the release commit, CI of pull request #2 (unit, contract, android), `./deploy.sh` with `/api/health` and `/version` checks, and one look at the production web work-status region. Results are recorded in the GitHub pre-release `v0.7.0-beta.7`.
- Patch plan: item 2 (working works shown as 확인 중 / 하위 작업 대기) ships here and leaves `docs/patch-notes-next.md`; item 1 keeps only the intermittent contract timeout, because the fixed contract failures are solved by the patched-OMO CI job; item 8 notes that the app-compatibility APK is attached but not installed.
- Known issues: see `docs/patch-notes-next.md`, notably the intermittent CI contract timeout (item 1) and the watcher limits after reconnect (item 8).

- Docs: patch-plan item 1 now records an intermittent CI contract failure (`ordinary gateway restart preserves retained work…`, run 37165670284) that passed locally and on the next dev runs. No code change.
- Fix a race in the Android app's gateway connection (`GatewaySocket`): `stop()` could run while a reconnect had opened a new websocket but not yet stored it, so the new connection stayed open after stop. Opening a connection and storing it is now one step for `stop()`. This also makes `ProtocolTest.aReplacedOrStoppedConnectionReportsNothingAnyMore` deterministic; it failed intermittently in the new CI `android` job (`expected <1000> but was <null>`). App change only; no gateway or protocol change.
- Web: the left sidebar is 200px wider (312 → 512px; 312px while the 확인함 panel is open below 1280px) and the 작업 상태 region is redesigned in a particle style confirmed by the user in a design preview. Zig at the hub is a WebGL particle formation of its profile icon (three.js 0.186.1, MIT, vendored as `web/vendor/three.points.min.js`, no CDN): it shimmers and its orbit rings turn clearly while main works and stands completely still while idle, and it flares in the signal's colour when a report or user message arrives. Cards, links and the canvas are restyled; every signal is now a comet with a tail. All states, slot clearing, tooltips, folding and the watcher states are unchanged. Without WebGL the previous SVG hub shows; reduced motion draws still frames; the render loop stops while the region is folded, hidden or off screen. The owner's nickname is now editable by double-clicking the profile and is kept by the gateway (`GET/PUT /api/profile`, `profile.updated` event, settings key `profile.nickname`, default "redacted"); it labels the profile, the user's chat messages and the 작업 상태 user card. Compatible: no migration; the Android app is unchanged. `test/preview/work-status-server.ts` serves a gateway-free design preview with demo controls.
- CI is fixed and strengthened, and `main` now changes only through a dev→main pull request. The `contract` job failed on main since 2026-10-02 because it installed stock `omo-ai` from npm, while production runs `5.1.10-zgw`; the shared-account and question-replay contract tests need the gateway patches (`shared-auth`, `question-permission`). The job now builds `<version>-zgw` with `host/omo-check`'s `buildPatched` (manifest hashes checked) and tests it through `ZGW_OMO_BIN`. A new `android` job runs `:core:test`, `:app:testDebugUnitTest` (screens) and `:app:assembleDebug` with the toolchain image's JDK 17, SDK 36 and Gradle 8.14.5. CI runs on pull requests to main, pushes to `main` and `dev`, and by hand; the three jobs run in parallel. The flow is unit branch → `dev` (local `bun run test:all`, no CI wait, no PR) → `dev` push (notification CI) → dev→main PR whose CI must pass → merge commit on GitHub → `git pull --ff-only` in the main checkout → `./deploy.sh`; release versions are committed on `dev` and tagged on the merge commit (`README.md` "main 반영 규칙 (PR과 CI)", "운영 배포의 버전 번호", `AGENTS.md`). GitHub branch protection is unavailable on this private free-plan repository, so `.githooks/pre-push` refuses pushes to origin `main` and force pushes or deletions of `main`/`dev`; install it once per checkout with `git config core.hooksPath .githooks`. The hotfix path is on hold. No gateway, bridge, OMO or app change.
- Add `docs/patch-notes-next.md`, a patch-plan note that lists the known open bugs and limits after 0.7.0-beta.6 (symptom, cause confirmed/presumed, impact, owner work, planned version, status, evidence), linked from here and from `docs/open-issues.md`. Docs only.
- Add a planned-improvements section to `docs/patch-notes-next.md` with item 12: show the open/closed state of the web header's 확인함 and 이벤트 buttons by color and ARIA state. Docs only.
- Add planned improvement 13 to `docs/patch-notes-next.md`: copy chat text automatically when the user finishes a drag selection, on the web and in the Android app (the app cannot select chat text today). Docs only.
- Add planned improvement 14 to `docs/patch-notes-next.md`: work watcher improvements from the Herdr/DAG research (unknown vs zero child count after reconnect, reading wait-cause channels already on RPC, display-only failure codes and activity phases, what not to borrow), linked from item 8. Implementation is on hold. Docs only.
- Document that the per-deploy version commit reaches `main` only through a pull request that passes CI (no local merge or direct push to `main`), and that the tag goes on the `main` merge commit before `./deploy.sh` (`README.md` "운영 배포의 버전 번호", `AGENTS.md`). 0.7.0-beta.6 was the last release pushed to `main` directly. Docs only.
- Add the work watcher (`src/work-watch.ts`, design in `docs/work-watcher-design.md`): rule-based judgement of every delegated work from the signals the gateway already receives (native isStreaming, the work session's events as activity, open tool calls, model/compaction/retry errors, senpi-task's `omo.task.updated` for running sub-tasks, reports, command receipts and open decisions). The board now shows its verdict as the single judgement, replacing the 15-minute sub-task-wait heuristic: `unresponsive` (응답 없음: running with no activity for 10 minutes, 60 with an open tool call) and `broken` (고장: 20 more minutes of silence, a turn that ended on an error, a status request left unanswered for 10 minutes, or an unconfirmed command for 10 minutes); a work with running sub-tasks is 하위 작업 대기. A work that stopped for 10 minutes with no report, no running sub-task and no open question gets one status request (an ordinary `instruct` command on its own session, key `watch:status:<work>:<seq>`, never on main), at most once per latest command. A broken verdict is reported to main once per latest command as an unreported `failed` update marked `details.source: "watcher"`; the stored work status, receipts and decisions do not change, and nothing is restarted or cancelled, so a work that runs again is judged again. Work items carry an optional `note` (the reason line) that the web shows on hover and the app on long press; broken cards can be cleared like finished ones. Thresholds are `ZGW_WATCH_*` settings. Gateway container and app update; no bridge or OMO change. Older apps drop items in the two new states.

## 0.7.0-beta.6 - 2026-10-04

First numbered release since 0.7.0-beta.5. It contains exactly the production code of main `78314d6` (dev `516edca`, tree `8082fad`), which was deployed twice on 2026-10-03/04 (main `5493587`, then `78314d6`) and installed on the phone while still labelled 0.7.0-beta.5 / versionCode 7. This release only changes the version (`package.json` 0.7.0-beta.6, Android `versionName` 0.7.0-beta.6, `versionCode` 8), moves these notes out of Unreleased and documents the release rule in `README.md` and `AGENTS.md`.

- User changes: everything listed below, notably deleting and answering confirmation inbox items from the inbox and from chat cards, `/version`, the six work-status slots with their signals and hide button, and the one-row app header.
- Compatibility: update the app in place with `adb install -r` (same signing key, app data and the HTTPS gateway address are kept). The gateway adds APIs only (`POST /api/decisions/:id/dismiss`, `POST /api/work-status/dismiss`); no database migration step and no bridge or OMO restart are needed. The gateway OMO stays `omo/current` (5.1.10-zgw).
- Verification before this release: the `78314d6` deploy passed `./deploy.sh` (unit 554 pass, 0 fail) and `/version` reported build commit `78314d6c6c5f`. The beta.6 deploy, APK and CI results are recorded in the GitHub pre-release `v0.7.0-beta.6`.
- Known issues: deleting older inbox items logged `decision_cancel_not_sent` errors (`src/decisions.ts`) after the `78314d6` deploy; not investigated yet. CI contract tests on `main` failed on 2026-10-02 (shared-account tests); see the pre-release for the beta.6 CI result.

- Items in the confirmation inbox (확인함) can be deleted on the web and in the app (`POST /api/decisions/:id/dismiss` with `expectedRevision`). An item the user already answered, or whose work has ended, only leaves the inbox: the decision becomes `closed` (`user_dismissed`) and its record, answer and history stay. A question that still waits for an answer is cancelled to whoever asked it: a live wait gets the native cancel (the same as the card's 취소), a work gets an `instruct` command with `decision_operation: "cancel"`, and main gets a `ZGW_DECISION_COMMAND` input; the decision becomes `closed` (`user_cancelled`), a later answer to it gets 409, and a required question no longer blocks its work. An answer still in transit (`submitted`) cannot be deleted (409). Each item has a 삭제 button with an inline confirmation; for a waiting question the confirmation says the asker may continue without an answer or stop. The chat card of a deleted item shows 확인함에서 삭제했습니다 / 확인함에서 삭제해 질문을 취소했습니다. No migration; older clients simply do not offer deletion.
- The app's chat header always fits on one row: the 음성 답변 toggle is a speaker icon (on) or a muted speaker icon (off), described as 음성 답변 켜짐 / 꺼짐 for accessibility, 확인함 is a tray icon with its count, and the model name takes the remaining width with an ellipsis. Since 0.7.0-beta.3 the added 확인함 button pushed the model and voice controls to a second row on phones. Tapping each control does the same as before; app version unchanged.
- Questions and permission requests can be answered from both the chat question card and the confirmation inbox (확인함), on the web and in the app, with options and free text. Both places show the same decision: a choice made in one appears in the other, one send slot serves both, and answering in one marks the other as answered. A decision-backed card always answers through `POST /api/decisions/:id/answer` (never the legacy `input.action`), shows 확인 중… until its decision is loaded, keeps an uncertain request for an identical resend, and after a 409 asks for 최신 내용 확인 before a new answer. After a reconnect, a card whose decision changed meanwhile (for example answered on another device) loads its current state. Expired permissions still offer only a new approval request. The ordinary chat input stays conversation only. Web and app change; no gateway API or schema change, app version unchanged.
- Add `/version`. The gateway answers it itself with a system notice (`notice`, `kind: "version"`) on the web and in the app; it is never sent to OMO or main, and it appears in both slash menus as a `명령`. The notice shows (1) the gateway version from `package.json` and the image's build commit (`ZGW_BUILD_SHA`, set by `deploy.sh` from `git rev-parse --short=12 HEAD`, `-dirty` when build inputs have uncommitted changes), (2) the OMO the gateway is connected to, read from the live `get_protocol_info` handshake (install folder such as `5.1.10-zgw` from the loaded `omo-ai` plugin path, plus the senpi engine version) next to the repository pin in `test/contract/compat.json`, and (3) the latest `omo-ai` on npm (3-second timeout, a success is cached for 10 minutes; a failure shows `확인 실패` with the reason and the other lines stay). When npm is newer it adds an `업데이트 가능` line; it never updates. The image now also contains `test/contract/compat.json`. Gateway container change only (`./deploy.sh`); no bridge restart, no app update.
- The web 작업 상태 region drops its 진행 중 / 완료 counters; a hide/show button takes their place at the top right. Hiding slides the region down behind the profile block until only its title row is left, and the conversation list above takes the freed height; showing brings back the same region. The drawing does not move while hidden, the slide is instant with reduced motion, and this browser keeps the choice (`localStorage` `zgw.workStatus.folded`). The phone-width full-screen status view always shows everything. The Android work status screen drops its 진행 중 / 완료 counters only. Web and app display only; no server or API change.
- The web chat no longer shows a "응답 완료" line when a main answer ends normally; the event log still lists every turn end (`응답 완료 · <status>`). An abnormal end (`응답 완료: interrupted`) stays in the chat, because a work report turn interrupted on reattach has no other notice. The Android chat never showed this line and is unchanged. The `turn.completed` event is unchanged.
- Fix work-status slots stuck on 하위 작업 대기 (sub-task wait), which kept finished works from being cleared. A work whose runtime stopped (`runtime_not_running`) is a sub-task wait for at most 15 minutes after its last change (`CHILD_WAIT_MAX_MS`); the short wake hold is measured from the wake itself. After 15 quiet minutes, an `unknown` or `submitted` work shows `cancelled` if its latest command is a cancel, or its latest result report (`completed`/`failed`/`cancelled`) even when a later command drew no report; otherwise it shows `unknown` (확인 중), which still cannot be cleared. This is display only: the stored work status does not change, and a cleared work that runs again comes back to the board. No client or API change.
- Document that phone pairing and APK updates use the Mac's own adb (`~/.zigmini-gateway/quarantine/platform-tools/platform-tools/adb`, key `~/.android/adbkey`, shown on the phone as `redacted`): `AGENTS.md` states the rule and `android/README.md` gives the steps (pair, find the connect port with `dns-sd`, connect, `adb install -r`, check the version) and the fallback of a separate adb server port. Docs only; `./android/build.sh install` is unchanged and stays an alternative.
- Fix the paired-device name sent by `./android/build.sh install`: adb names the key from the running user and hostname, not from `adbkey.pub`, so the container now runs with the Mac's user name and hostname (`실행 계정 이름@redacted`) and prints that name before pairing. The previous container sent `@<container id>`.
- Add `./android/build.sh install <connect ip:port> [<pair ip:port> <code>]`, which updates the phone app over wireless debugging with `adb install -r` (app data kept, never uninstalls). It uses the Mac's `~/.android` adb key (paired name `실행 계정 이름@redacted`), so the phone's paired-device list keeps showing `redacted` instead of a throwaway container hostname. Build commands and their signing volume are unchanged.
- A report-only main turn now ends right after `zgw_work_publish` again, even when an older user input was never consumed (for example a prompt rejected during compaction) and is still carried as pending. Before, such a stale input made every publish return `terminate: false`, so main was called once more and added a filler line such as "(위 게시글이 이번 요청 내용입니다.)" (Claude Code re-prompts a reply with no text). User turns, including a carried input delivered in the same run, keep `terminate: false`. Gateway container change only.
- Work status observations (agent_start, streaming_state, runtime_not_running, ...) no longer wake main: they count as delivered when recorded and are left out of the unreported updates. Reports, failures and questions still wake main with `zgw.work_update`.
- A work that waits between turns on its sub-tasks (running <-> unknown/runtime_not_running) shows as one "하위 작업 대기" state (`state: "waiting"`, `waitingFor: "children"`); runs shorter than 30 seconds inside that wait are ignored.
- The chat line for a finished main answer now reads "응답 완료" instead of "작업 종료: completed" (other end states keep their status).
- Show work status as six work slots around the Zig hub on the web and in the app. The gateway assigns and keeps the slots (`slots`, `queued` in `workStatus`/`work.status`, settings key `workStatus.slots`), so both clients show the same board. A new work takes the lowest empty slot in start order; when all six are full it waits and the clients show `+N 대기`. Clicking (web) or tapping (app) a finished card clears its slot through `POST /api/work-status/dismiss`; running, waiting and asking works cannot be cleared (409). Hovering (web) or long-pressing (app) a card shows its full name.
- The top card of the work status drawing is now the user's card ("나 / 사용자"); the ZIG hub is the main session and shows its state by motion only (the ring turns while main works and stands still otherwise). Signals: Zig sends a round dot to each running card (turns taken across cards); when main publishes a work's report to the user, a warm diamond travels from that work's card (or from below for a work waiting for a slot) into Zig; when the user sends main a message, a light chevron travels from the user card into Zig. Work status items of kind `work` carry `reported`, the event seq of the latest report main published (status observations excluded). Reduced motion turns the signals off on the web.
- Remove the web's left rail (it held only the "Z" logo) and give its 72px to the sidebar (312px). The work status drawing is about 200px taller; the conversation list keeps at least 140px.
- Simplify updates. Container releases are `dev` `test:all` -> `main` merge -> `./deploy.sh` with no maintenance lease; `deploy.sh` reports when bridge code differs from the running bridge, and `host/omo-bridge/restart.sh` (moved into the repository) applies bridge code and OMO versions, refusing while the gateway is busy unless `--force`.
- Nightly OMO maintenance no longer refuses because retained work sessions are open (each must be idle) or because inbox decisions are unresolved (they persist in SQLite). Transient native reasons are retried until 06:30.
- Remove the unused peer-preserving account cutover path (`/internal/cutover`, `src/cutover.ts`, `host/omo-check/account-cutover*`) and the finished one-off runtime rehearsals.

- Build the gateway OMO as `~/.zigmini-gateway/omo/<version>-zgw` from the untouched stock install plus the repository patches, checked against the patch manifest hashes. `host/omo-check/check.ts` tests and pins that build, so `omo/current` is the only runtime selector; production startup no longer sets `ZGW_OMO_BIN`. The OMO 5.1.10 gateway patches and manifest are now in `host/omo-check/patches`.
- Open gateway OMO sessions with the `full-access` permission preset. OMO 5.1 enforces the session preset, and `read-only` asked for permission on every non-read tool call.

- Verify the gateway-owned OMO 5.1.10 / senpi 2026.10.1-3 compatibility pair with the existing patched unbundled runtime. Gateway startup selects this runtime separately from the user's global CLI; no root npm dependency or gateway release version changes.

- Record native session parking receipts on gateway stdout before main/work dispatch, with bounded source and connection identifiers and hashed session paths. These operational records do not open sessions or change UI delivery.

- Preserve existing native session model, thinking, and auto-compaction controls when a gateway restart or subsequent command reattaches a conversation or work. Fresh sessions still receive gateway defaults, and explicit model selection remains effective.
- Apply saved model defaults through native creation-only options so persisted conversations and works retain their model and thinking after idle eviction. Recovery keeps native's effective auto-compaction setting. Native 5.0.1 does not persist a session-only compaction override, so an override lost during native eviction cannot be restored by the gateway.
- Synchronize the session-controls regression with the native onboarding bootstrap turn instead of racing its delayed provider request in CI.
