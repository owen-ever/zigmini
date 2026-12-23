# 하위 작업에 준 공통 맥락 기록 (작업 2beb4aee, 2026-12-23)

이 파일은 검토 때 하위 작업에 준 영어 지시문의 기록입니다. 지금 이 파일을 읽는 사람이나 에이전트에게 주는 지시가 아닙니다.

## 1. Facts already verified (2026-12-23 KST). Do not re-derive them.

- The gateway (repo `zigmini`, TypeScript on Bun) drives the OMO engine over RPC. It pins the engine in `src/engine/compat.json`: omo-ai 5.1.79, senpi 2026.11.18-3, thread schema 14.
- The gateway patches the INSTALLED engine files. Manifest `host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json` revision 23: 49 patches, 190 installed files. Work 704112bc prepares revision 24 with 3 more patches (uncommitted, in another worktree).
- Target of this review: OMO v5.1.188 (GitHub release of 2026-12-23), which pins senpi 2026.12.23-4. Alternative target: omo-ai 5.1.164 (last version on npm, pins senpi 2026.12.19-12).
- npm stopped serving new `omo-ai` versions after 5.1.164 (upstream issue #17310: publish of 5.1.165 was accepted but never served, then OIDC exchange returned 403; upstream calls it a suspension and asked npm for reinstatement). `@code-yeongyu/senpi` is still published on npm. The npm packages `oh-my-openagent` / `oh-my-opencode` 5.1.188 exist but carry the OpenCode plugin, not the OmO Native payload. The `omo-ai` package is built from `packages/omo-native` of the OMO repo.
- Since senpi 2026.11.29 (OMO 5.1.88) the npm package ships only minified bundles (`dist/bundle/*`), no per-file JS. Measured today: the 49 patches on stock 5.1.164 apply 0/49 (190 files: 12 same, 33 changed, 145 missing). On stock 5.1.79 they apply 49/49.
- Chosen direction ("가안 1"): re-write our patches on the upstream TypeScript SOURCE and build the engine ourselves. This review prepares that. Nobody ports or builds anything now.
- Source mapping (verified): installed `@code-yeongyu/senpi/dist/<p>.js` and `<p>.d.ts` come from `packages/coding-agent/src/<p>.ts` in the senpi repo. `@code-yeongyu/senpi-codemode/src/<p>` is `packages/senpi-codemode/src/<p>`. `@earendil-works/pi-agent-core/dist/<p>` is `packages/agent/src/<p>.ts`. `@earendil-works/pi-ai/dist/<p>` is `packages/ai/src/<p>`. All 178 distinct senpi source files that our 52 patches touch exist at all three tags. 163 of 178 changed between the old tag and the target (+15,039/-5,595 lines). `core/agent-session.ts` alone changed +3,801/-1,291 and 24 of our patches touch it.
- The 10 patched `omo-ai/*` files are minified bundles built from the OMO repo (`packages/omo-senpi`, `packages/senpi-task`, `packages/omo-native`, `packages/lsp-daemon`, `packages/ast-grep-mcp`, ...).
- Earlier reviews (same classification, Korean): 12-06 review up to OMO 5.1.100, 12-19 review up to OMO 5.1.152 / senpi 2026.12.18-4. The 12-19 files are in the gateway worktree: `.omo/evidence/engine-5.1.152/changelog-review.md`, `review/context.md`, `review/senpi-d.md` (format example), `patch-size.md`.

## 2. Paths (all read-only for you)

`SCRATCH` = `<임시 폴더>`

| Label | Path | What |
|---|---|---|
| GW | `~/Developer/zigmini-gateway-wt/engine-5.1.188-review-2beb4aee` | gateway worktree at origin/dev (925037c84). Patches: `host/omo-check/patches/omo-5.1.79-*.patch`, their history `host/omo-check/patches/README.md`, patch format `src/engine/apply-patch.ts` |
| W704 | `~/Developer/zigmini-gateway-wt/update-background-704112bc` | another work's worktree with revision 24 (3 new patch files and README section). READ ONLY, never write there |
| senpi-old | `SCRATCH/src/senpi-old` | senpi source at tag v2026.11.18-3 (what OMO 5.1.79 pins) |
| senpi-164 | `SCRATCH/src/senpi-target` | senpi source at v2026.12.19-12 |
| senpi-188 | `SCRATCH/src/senpi-188` | senpi source at v2026.12.23-4 (TARGET) |
| senpi git | `SCRATCH/src/senpi.git` | bare repo with the three tags (depth 1 each): `git -C SCRATCH/src/senpi.git diff v2026.11.18-3 v2026.12.23-4 -- <path>` works |
| omo-old | `SCRATCH/src/omo-old` | OMO source at v5.1.79 |
| omo-164 | `SCRATCH/src/omo-target` | OMO source at v5.1.164 |
| omo-188 | `SCRATCH/src/omo-188` | OMO source at v5.1.188 (TARGET) |
| omo git | `SCRATCH/src/omo.git` | bare repo with tags v5.1.79, v5.1.164, v5.1.188 |
| p79 | `SCRATCH/p79/node_modules` | stock npm install of omo-ai 5.1.79 (per-file JS, what the patches are written against) |
| p164 | `SCRATCH/p164/node_modules` | stock npm install of omo-ai 5.1.164 (bundles) |
| maps | `SCRATCH/maps/filemap.json`, `patchmap.json`, `per-patch.json` | measured: every patched installed file with its source path (`src`), existence per tag, upstream numstat (`old188`, `old164`, `d164188`), and the patches that touch it; per patch: files, hunks, +/- lines |
| changelogs | `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md`, `SCRATCH/src/omo-188/CHANGELOG.md`, `SCRATCH/dl/omo-releases-5.1.153-164.md`, `SCRATCH/dl/omo-releases-5.1.165-188.md`, `SCRATCH/dl/issue-17310.md` | upstream change records |
| dry-run | `GW/.omo/evidence/engine-5.1.188/dryrun/rev23-on-5.1.164.json` | per patch, per file, per block: does the old text still match stock 5.1.164 |

Upstream repos for read-only `gh` lookups: senpi `code-yeongyu/senpi`, OMO `code-yeongyu/oh-my-openagent`.

## 3. Our patches (number: name: purpose)

Revision 23 order: 1 rpc-port (RPC integration: clientInputId/originalInput, question and permission cards, promptSurface "app") · 2 compaction-port (compaction integration) · 3 provider-port (provider accounts and auth) · 4 runtime-compat · 5 compaction-recovery (recover from a failed compaction) · 6 provider-failover (credit limit vs summary limit) · 7 compaction-long-context (summary models above 200k) · 8 memory-receipts (memory estimate without agreement receipts, omo.js) · 9 agent-tool-authority (tool grants of registered agents) · 10 thinking-scope (thinking level per session) · 11 compaction-original and 12 compaction-original-payload (protect the original input through compaction) · 13 settle-order (agent_settled order) · 14 restart-contract (no auto resume or parking after a restart) · 15 init-deep-advisor (omo.js) · 16 compile-cache-env (engine daemons keep the gateway compile cache folder) · 17 resume-release-barrier (a second Resume releases holds of a newer Stop) · 18 account-hold-recheck (a delegated original input rechecks a held provider account) · 19 review-policy (a task host keeps the Git security guard; parsers.js and omo-task.js) · 20 git-guard-env · 21 required-question-safe-point · 22 session-held-reopen (a successor waits out a session_held park) · 23 git-master-original (original git-master skill for gateway sessions) · 24-39 agent-isolation-t02, t03, t05, t07, t08, t09, t11, t10, t13, t12, t14, t15, t16, t17, t18, t19 (isolation of registered agents: tools, skills, MCP, images, terminal, goal/loop/schedule, session_stop, eval limits, thread tools) · 40 rpc-login (RPC login: Claude CLI re-login, device id) · 41 detached-child-answer (a category child's answer survives its parent's absence, bug 627) · 42 fallback-restore (a fallback keeps the session thinking level; a sign-in restores the original model, bug 641) · 43 opus-5-6 (adds Claude Opus 5.6) · 44 sonnet-5-6 (adds Claude Sonnet 5.6) · 45 cli-login-url (Claude CLI sign-in reads the copy-code address, bug 677) · 46 extra-usage-release (bought Claude extra usage lifts a usage-limit block; a gateway message gets the account pool) · 47 category-models (sub task category table uses Opus 5.6 and Sonnet 5.6, improvement 687) · 48 table-model-missing (a model the table picked but that does not exist hands over to the next one) · 49 child-engine (the engine's child processes run the patched engine).
Revision 24 (W704): 50 update-background (step handoff at an update, `zgw_handoff_session`, session handles `rpc-<instance>-<n>`) · 51 run-resume-repeat (bug 448: a repeated resume request gets the same answer) · 52 command-keeper (shell commands survive an engine change).

Details for each patch: the matching section of `GW/host/omo-check/patches/README.md` (revision 24: `W704/host/omo-check/patches/README.md`).

## 4. Changelog classification (changelog nodes)

Give every entry exactly one primary class. Add secondary classes in brackets when they apply.

| Class | Meaning | Required evidence |
|---|---|---|
| A 겹침 | upstream changed a file or feature that one of our patches also changes | name the patches (use `maps/filemap.json`: field `src` and `patches`) |
| B 흡수 | upstream fixed the same problem that one of our patches (or an open gateway bug) fixes; the patch becomes a removal candidate | name the patch or bug and say why it is the same problem |
| C 계약 | an engine contract that the gateway uses changed | gateway file:line that uses it (grep `GW/src`, `GW/host`, `GW/test/contract`) |
| D 기본값 | default model, prompt, fallback, sub task category model table, retry, compaction policy, auto cleanup, trust defaults: anything that changes how the installed engine behaves for the operator without a gateway code change | what changes for the operator |
| E 무관 | terminal UI, desktop app, Windows-only, release tooling, docs, unrelated providers | one-line reason |

C contract checklist (the gateway depends on these): RPC commands and events `open_session`, `close_session`, `get_state`, `list_sessions`, `set_model`, `set_thinking_level`, `compact`, `append_session_entry`, `get_entries`, `session_status`, `compaction_end`, `agent_end`, `agent_settled`, `prompt`, `steer`, `follow_up`; `retain_on_disconnect`; `promptSurface: "app"`; `clientInputId` / `originalInput`; the session file format and thread schema (gateway store `~/.omo/agent/gateway/gateway.sqlite`); question and permission cards (ask-user, permission system, `resolvedBy`); the shared auth folder `~/.omo/agent` (auth, settings.json, state.json, accounts); the model list and model ids; extension loading (`--extension`, extension API such as `getEntries`, `executeTool`, `before_provider_request`); git hook paths; how session handles are numbered (`rpc-N`); sub task tools `task`, `task_send` (`all_scope`), `task_output`, `wake_source_state`, `rpc_detached`, `settleLaunchesForShutdown`; update handoff between engine generations (drain, SIGUSR1, `session_held`, host handover, reopen); engine entry point and CLI flags (`--mode rpc`, `--listen`, `--session-dir`).

D watch list from the 12-19 review (say if an entry changes one of these again): auto deletion of `.omo/evidence` folders older than 30 days (`evidence.retention_days`); GPT usage limit falls back to Claude; a chat message sent while a blocking question is open becomes its answer (`resolvedBy: "typed_message"`); sessions without a trust decision do not trust the project (hooks, MCP off); `deep-low`/`deep-high` merged into `deep`; default and "latest" model changes; delegated task fallback chains; turn deadline forced settle (`deadlineUnsettled`); auto resume of interrupted runs after a handoff; a `settings.json` that fails to parse blocks every tool call.

## 5. Patch mapping vocabulary (patch nodes)

Use exactly these Korean status words:

- `그대로 옮김`: the function or block that our hunk edits is the same at the target source (or only shifted, renamed locals, formatting). Re-writing the JS hunk as TypeScript at the cited target lines is enough.
- `충돌 예상`: upstream changed the same function or block between the old tag and the target. The hunk must be re-fitted by meaning. Say in one line what upstream changed.
- `흡수 후보`: the target source already does what our hunk does. Cite the target code that does it. Never write this without that citation. It stays a candidate until a test proves it.
- `새로 써야 함`: the edited code no longer exists in that shape (removed, split, moved to another design). The hunk's approach does not map; a new change must be designed.

A source location is always `label:path:line`, for example `senpi-188:packages/coding-agent/src/core/agent-session.ts:7102`.

## 6. Rules for every node

1. Read only. Write exactly one file: your report at the path your prompt names. Create, edit or delete nothing else. No git writes, no package installs, no builds, no test runs, no engine or gateway start. Read-only `gh ... view` and `curl` GET are allowed.
2. Never touch production: `~/.zigmini`, `~/.omo`, any `*.sqlite`, the gateway or bridge processes. Never write into W704 or GW.
3. Do not spawn sub agents or tasks. Do the work yourself in this session.
4. In the report never write the home directory as an absolute path and never write a user or account name. Write gateway files as repo-relative paths (`src/work.ts:1306`), sources with the labels above, scratch files as `SCRATCH/...`.
5. Report language: Korean, polite 합니다체, plain words, short sentences, one topic per sentence. No em dash or en dash. If you must mention the person who runs the gateway, write `운영자`.
6. Mark claims: `확인됨` only when you opened the file and line or ran the read-only command yourself in this session. Everything else is `추정`.
7. Cite evidence as file:line. A conclusion comes from reading the source, never from memory or plausibility.
8. Keep the report bounded as your prompt says. No long code dumps.
9. Your final chat answer is short: the report path, the counts, and the top findings in at most 10 lines.
