# Improvement 181 verification

## Scope

- Base rules: `assets/agent/gateway-rules.md`; the existing session extension loads them as the persistent system-instruction base.
- Request rules: `assets/agent/gateway-request-rules.md`; a separate file with one ASD-STE100 instruction. The extension captures it at initialization. Each eligible response request gets one temporary instruction block.
- Eligible requests: gateway main/work response production, including tool continuations, steering and retries. The engine already marks these streams `main`. Missing or auxiliary stream kinds are excluded.
- Internal compaction, projections and housekeeping retain their existing prompts. No conversation message, session setting or base prompt is rewritten.
- Local response-language and other installation rules remain local. Existing local ASD guidance stays until the new package is installed.

## Checks planned before implementation

| Check | Target and command | Pass condition |
| --- | --- | --- |
| Rule loading and insertion | `bun test test/unit/agent-request-rules.test.ts test/unit/agent-rules.test.ts` | Independent files, initialized content, main/work routing, one request block, immutable inputs, unchanged auxiliary requests |
| Engine request boundary | `bun test test/unit/engine-request-rules.test.ts` | Existing stream kind reaches the final hook; Claude awaits it before SDK dispatch |
| Real engine request and persistence | `bun test test/contract/agent-request-rules.contract.test.ts` with the isolated candidate | Captured initial, tool, steering, next-turn and retry requests carry one block; session messages and compaction input carry no request block |
| Provider adapters | Final GPT transport and Claude SDK option captures from the candidate | Correct instruction slot, stable prefix and one block, including retained Claude session options; no snapshot of the request instruction |
| Mutation guards | `bun run heavy mutation -- bun test test/mutation/agent-request-rules.test.ts test/mutation/engine-request-rules.test.ts` | Fresh printed seed, bounded real code mutations, no unexplained survivors, at least 20% of new cases are guards |
| Merge gate | `bun run test:all` on the latest-dev result tree with the candidate | Type check, unit and contract checks pass, including tracked files, package and Git-object security checks |
| Independent review | One final gate review of source and evidence | No unresolved blocking finding |

All heavy commands use the shared `heavy` wrapper with inherited `ZGW_*` and `ZIGMINI_*` production settings removed, then explicit test-only overrides added. Test and mutation runs use their respective slots. The scoped mutation command avoids the old global-lock path still present inside `scripts/mutation-run.ts`. Harness processes, watchers and scratch directories are removed after each run. Candidate artifacts and sanitized evidence remain until the handoff.

## Live response QA budget

Use existing authenticated subscriptions only. Do not copy or print credentials. Do not use paid API keys or production conversations.

- Maximum four examples: GPT and Claude, one Korean and one English example each.
- Each example has a 90-second bound and a maximum output budget of 1,200 tokens where the provider supports that limit.
- Benign task: explain how to prepare and run a local backup, separating prerequisites, steps, completed work and next action. Supply a short synthetic status, not personal files or settings.
- Observe language, short active sentences, explicit actors/actions, consistent terms and truthful status. These are observations, not a formal certification or guaranteed output validator.
- No identical retries to improve style. Record a provider that cannot be exercised as unverified.

## Results so far

- Stock `omo-ai@5.1.35` reported engine `2026.10.16`. `buildPatched` produced `5.1.35-zgw.5` under `/tmp/zgw-request-rules-d7b6cc2e`. All original and patched manifest hashes passed. The installed engine was not modified.
- The initial type check and existing/new rule unit checks passed: 23 tests, exit 0. LSP initialization is unavailable because the repository's TypeScript 7.0.2 package has no `tsserver.js`; the actual `tsc` check passed.
- Engine boundary regression checks passed: 14 tests. The engine mutation run killed 7/7 mutants with seed `179190319`; see `test/fixtures/engine/request-rules/evidence/`.
- Request-rule mutation seed `1713047905` initially killed 15/16. The surviving string-form Anthropic instruction branch exposed a missing guard. That guard was added. Seed `708942446` and replayed seed `1713047905` then killed 16/16.
- After the final hook-replay guard, seed `308202401` found an equivalent mutant: deleting the final Claude case return falls through to the default return of the same payload. The exact mutant and reason are recorded in the exclusion map. Fresh seed `1430853556` killed 16/16 non-equivalent mutants.
- The first bridge run stopped before startup because inherited production slot selection reached the isolated harness. Removing all gateway production environment variables fixed the invocation; no product code was changed for this.
- A shared harness let main's background compaction requests reach the next work scenario's fake-provider controls. Main had passed all assertions. The fixture now starts and stops a separate harness for each role. The final single run passed both role scenarios (2 tests, exit 0).
- `bridge-main.json` and `bridge-work.json` record actual OpenAI Completions transport captures for initial response, tool continuation, next turn, steering, retry, compaction and post-compaction. Eligible requests have one request block; compaction has zero. Both session JSONL and `get_messages` have zero request blocks. Harness teardown completed.
- Actual candidate provider probes passed 20 cases: 20 payload-hook calls and 19 new provider boundaries. `providers-mock.json` records GPT Codex fetch payloads, Claude SDK full/preset/override modes, managed authentication and resident delta reuse. Main requests contain one block; auxiliary/unspecified streams contain zero. Base prefixes, original context and history remain unchanged. Claude input messages contain zero request blocks. Resident delta reuses the existing query rather than creating another query.
- Live subscription QA completed the four-example budget once, using `gpt-6.1-sol-fast` and `claude-sonnet-5-5`. `providers-live.json` stores the actual outputs and request-slot evidence. All four calls had one request block, unchanged base/history and no timeout. Both Claude calls passed `snapshot: false` at the real SDK query boundary. No credentials were copied or printed, and worker scratch directories/processes were removed.
- Observed response quality: all four outputs used the requested language, separated prerequisites/next actions/unverified work and accurately said the backup had not run. Terms were consistent and most sentences were short. The English GPT output placed multiple actions in some numbered steps; the Korean Claude output also combined a test backup and checking its result. This is limited observed adherence, not guaranteed ASD-STE100 compliance. No extra calls were made to improve the wording.
- Persistence evidence is layered: the real bridge proves zero added entries in engine JSONL and `get_messages`; provider captures prove unchanged transport history and SDK prompt input; live Claude proves the documented no-snapshot option reaches the SDK. The SDK's private on-disk transcript was not separately inspected. No claim is made about arbitrary model outputs or untested provider adapters.
- Package-shape validation now requires both common-rule files. Four stale fixture expectations were updated to include the new required paths; the 20-test package suite then passed. Existing package mutation guards killed 20/20 mutants with seed `612283405`.
- The first merged-tree `test:all` passed type checking and ran 1,980 unit tests. Two security assertions failed: four `credential-assignment` findings in the synthetic SDK fixture and the same four locations in its earlier unpublished Git blob. The package/APK-source scan passed. No pre-existing finding was reported.
- The fixture now constructs the synthetic SDK identity field at runtime, without scanner changes or allowlist exceptions. The unchanged provider scenarios passed again after this fixture-only edit. The four live results remain valid: the live path and its inputs did not change.
- The earlier local task commits remain unpublished and are not integration inputs. A separate checkout from the remote dev history receives only the corrected final file diff, then runs the unchanged file/history security gate against all its refs. No existing history or ref is rewritten or deleted. This does not claim the earlier local repository is clean.
- The failed unit gate prevented `test:all` from starting contracts. The complete contract suite then passed separately on the same product source: 122 tests across 43 files, exit 0.
- The clean integration checkout's full run passed all three security gates: tracked files, all reachable Git objects and npm/APK sources, with zero findings. It exposed five stale release-pack fixture assertions: that independent fixture also listed the package's required files. The fixture now includes both rule files; no test assertion was removed or weakened. The focused release-pack run passed 17 tests.
- Final source commit `76086b44d6f646f0b79fb9e29e111b8b875e8664` passed `bun run test:all` in one run with candidate `5.1.35-zgw.5`: type checking, 1,980 unit tests across 144 files, and 122 contract tests across 43 files; zero failures and exit 0. Tracked files, all reachable Git objects and npm/APK-source security gates passed. The runtime was Bun 1.4.2. The command ran under the shared test slot with inherited production settings removed.
- Independent final review approved this exact source commit with no blockers. `gate-review.md` records the reviewer's direct candidate hash checks, source traces and evidence audit. The reviewer explicitly left final full-run confirmation to the parent; the successful run above closes that item. The read-only review worktree was removed.

## Release handoff

- The deployable source is based on remote dev `dc5eb78c3bd56f4433dc9dceb8eb585b9426920f`. Earlier unpublished prototype commits are not ancestors of this source.
- The release must carry both packaged rule files, the gateway hook, revision 5 manifest and `omo-5.1.35-request-rules.patch`. The existing installer builds/selects `5.1.35-zgw.5` from stock OMO 5.1.35 with engine 2026.10.16.
- Candidate artifacts remain at `/tmp/zgw-request-rules-d7b6cc2e/5.1.35-zgw.5` for the authorized next release work. The manifest and source fixtures preserve reproducible hashes if the temporary candidate is removed later.
- No gateway package version, tag, main branch, npm publication, installed engine, live local rule or phone app was changed. Existing local ASD guidance must remain until the release is installed; then only its redundant ASD portion may be removed while keeping language and other installation preferences.
