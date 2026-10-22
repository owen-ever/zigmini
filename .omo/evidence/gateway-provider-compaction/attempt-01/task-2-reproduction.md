# Task 2 reproduction

Baseline: `a547f246ff9a787bee9795b173dc2700424f7930`, engine `5.1.35-zgw.5`.

The task loader applies the existing request-rules patch to pristine fixtures before execution. Calling `load(src, root, false)` omits only the new refusal patch. The real provider adapter, SDK boundary override, auth lane, failover, stream protocol, event stream, summary error constructor and fallback classifier execute. File, auth, executable and SDK process boundaries are synthetic; no provider process or live call starts.

Command (inside the isolated test environment):

```sh
bun -e 'import {load} from "./test/fixtures/engine-compaction-refusal.ts"; import {strictEqual} from "node:assert/strict"; const m=await load(process.cwd()+"/src",process.cwd(),false); const r=await m.run({lane:"ambient"}); console.log(JSON.stringify(r)); strictEqual(r.response.stopDetails?.type,"refusal");'
```

Exit: **1**, expected red proof. Observed `stopReason="error"`, absent `stopDetails`, `SummaryRequestError.refused=false`, `transient=false`, one dispatch, zero retries, fallback authorization count **1**. Assertion: `undefined !== "refusal"`. The same case with the patch is covered by the passing unit guards: `stopDetails.type="refusal"`, `refused=true`, fallback **0**.

Root cause: SDK classification used message text before typed refusal semantics. Failover could retry or mark accounts spent for refusal descriptions containing transport/quota words. The provider catch then discarded the original wrapper structure. Finally, the fallback classifier accepted a retry-suppression prefix before checking refusal metadata. The patch fixes each boundary without changing request construction.

Failures resolved during execution: the first mutation invocation used a task-owned TMPDIR inside the worktree. The existing runner rejected it with `mutation_reap_refused` (exit 1). The invocation was moved to its own allowed `/tmp/zgw-mutant-task2-*` root; no runner safety rule changed. A mutation-coverage review added a non-refusal traversal case and explicit classifier/fallback gate-removal operators. No test was weakened.

TypeScript language-server initialization failed because locked TypeScript 7.0.2 has no `tsserver.js`. The repository TypeScript compiler check passed instead. No language-server dependency was installed.

The first repository-wide security invocation also exited 1: removing `USER` made Bun return `unknown` from `userInfo().username`. The fixed scanner then treated that generic word as a private-list term (5,203 tracked-file matches; two failing security tests). A separate environment probe confirmed this behavior without printing the account name. The corrected invocation preserves `USER`/`LOGNAME` and explicitly supplies the existing operator private-list path while retaining an isolated HOME/TMPDIR. All 19 security tests then passed. No scanner, allowlist, source history or test assertion changed.
