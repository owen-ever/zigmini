# Bug 224 real-engine contract evidence

Date: 2026-10-29.
Worktree: `~/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa-contract`.
Branch: `fix/compaction-recovery-a2a758aa-contract`.
Gateway fix baseline: `54ef13aa`.
Contract commit: `df100926`.
Installed engine: `~/.zigmini/omo/5.1.48-zgw.2/node_modules/.bin/omo`, used read-only.

## Delivered scope

- `test/contract/compaction-deadlock.contract.test.ts`: two real Hub/Store/bridge/engine scenarios.
- `test/fixtures/compaction-deadlock-model.ts`: independent HTTP provider and disposable-home configuration.
- This evidence file.

No existing fixture or harness was edited. The command recorder delegates to the real OmoClient unchanged; it does not fabricate replies, failures, or engine events.

The independent fixture is needed because the shared compaction model fixture belongs to another work. It also configures a larger summary model before bridge startup: the bridge caches its model registry. Updating models.json after startHarness returned did not change that cached registry and produced context_budget failures without any provider requests. Those exploratory runs were not accepted as coverage.

The main fake model has a 131072-token window and 4096 maximum output tokens. The summary fake model has a 2000000-token window so its source, summary instructions, tools, and output reserve fit. Both use only the harness's loopback fake provider. The fixture edits only the harness's temporary explicit-agent directory before the bridge starts. Speculative and idle compaction are disabled. Source history is generated through the installed candidate's real SessionManager and token estimator, above the main model's hard reserve.

## Passing command

Run from the worktree:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- \
  env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" \
  ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.48-zgw.2/node_modules/.bin/omo" \
  bun test test/contract/compaction-deadlock.contract.test.ts
```

The final source passed in one run. Completion subscription: `mon_PTQQMGWX6GMFZGCT`, deadline 480000 ms. Each test has a 180000 ms limit. Event waits have bounded timeouts and are registered before their triggering actions. There are no fixed sleeps.

```text
bun test v1.4.2 (744846f84)
2 pass
0 fail
52 expect() calls
Ran 2 tests across 1 file. [8.77s]
exit code: 0
```

### Scenario 1 observations

- The provider received one real summary HTTP request and returned an empty summary.
- The native engine emitted compaction_start and compaction_end, reason pre_prompt, accepted false, failure.kind empty.
- The actual prompt RPC rejected with OmoCommandError.command prompt and the exact code:
  `Context remains above the compaction threshold because compaction did not complete`.
- Hub emitted exactly one main.input.handled with that input_seq and reason prompt_rejected. Store.mainTurn("main") was null. The original message.user remained in Store history.
- Calling Hub.recover did not replay the input. There was one prompt RPC before rotation and two total after the next user message.
- Manual rotation emitted session.rotated reason manual, changed the thread, and kept the old session file.
- The next message produced message.final with PUBLIC_DEADLOCK_ANSWER and turn.completed. The provider log contained exactly one main request, with the new input.

### Scenario 2 observations

- Two real compact RPCs produced distinct requestIds and failed blocking compaction terminals. The provider log contained exactly two summary requests.
- The fake HTTP invalid_request_error response is classified by this installed engine as failure.kind provider, not structured refused. The test asserts the observed category.
- The first failure did not rotate. The second emitted session.rotated reason compaction_failed.
- At the rotation event, zero abort or close_session calls had started. Afterwards, Hub made exactly one abort and one close_session for the old session.
- An independent real OmoClient attachment kept the old session present in list_sessions after Hub's close RPC finished. Rotation therefore did not require old-session disappearance or close confirmation. The old file remained on disk.
- The next Hub message used a new session, produced message.final and turn.completed, and made exactly one main HTTP request. That request carried a handoff naming the old session file.
- The retained old session then selected the larger fake model and answered a real prompt. Its actual assistant message_end and agent_settled events were forwarded to Hub. Hub's message.final count did not change. The provider log confirmed the late old input was answered.

## Fail-before proof

Only src/hub.ts was temporarily replaced, exactly as requested:

```sh
GIT_MASTER=1 git checkout 73d32b9f -- src/hub.ts
# Run the same passing command above, with unchanged test and fixture files.
GIT_MASTER=1 git checkout HEAD -- src/hub.ts
GIT_MASTER=1 git diff --exit-code -- src/hub.ts
GIT_MASTER=1 git diff --cached --exit-code -- src/hub.ts
```

Completion subscription: `mon_9S2AV6QCE45XV7VD`, deadline 480000 ms.

```text
0 pass
2 fail
25 expect() calls
Ran 2 tests across 1 file. [4.61s]
exit code: 1
```

Both failures detect missing gateway behavior, not setup or import errors:

1. Scenario 1, test line 113: expected main.input.handled data `[{ input_seq: 3, reason: "prompt_rejected" }]`; received `[]`. The same real required-compaction refusal and empty-summary HTTP request were observed before this assertion.
2. Scenario 2, test line 186: expected one session.rotated event after two failed blocking compactions; received zero.

The fixed Hub was restored. Both working-tree and staged diffs for src/hub.ts were empty. The restored source and test inputs match the passing baseline; no redundant unchanged run was required.

## TypeScript and cleanup

```sh
bun x tsc --noEmit
```

Final source: exit code 0. Automatic LSP initialization was unavailable because the installed TypeScript 7.0.2 package has no tsserver.js; the actual tsc command passed.

Both tests await harness teardown in finally. The harness closes owned sessions, stops and drains its processes, runs the existing owned-processes.py cleanup, and removes its temporary root. Each test additionally asserts that its temporary root no longer exists.

After the fail-before run and Hub restoration:

```sh
ps -axo pid,ppid,command | /usr/bin/grep -E 'compaction-deadlock|zgw-contract-' | /usr/bin/grep -v grep
```

No matching processes remained. The recorded check printed `OWNED_PROCESS_MATCHES=0`.

The contract file has 213 nonblank, noncomment lines; the provider fixture has 56. Their responsibilities are contract recovery scenarios and fake HTTP transport respectively. No paid provider, operational data, installed engine modification, push, or merge was used.
