# P1 correction for independent re-review

Work `01543a8c-ef0b-4e2e-83ec-015e9cc2b43a`, command sequence **3**.
Delta base: rejected controller `cb2b456ab75b0d8b9e8f858094f97f44ca56f01c`.
This is verified local correction evidence, NOT independent approval or activation.
Return this delta to the same reviewer, work `dd4c42fa-e3e6-468a-90de-a75f108fb331`.

## Root correction

The original controller compared direct native reopen, then ordinary gateway
recovery reapplied saved defaults before the final command route. Its VERIFIED
receipt was false for a peer whose model differed from the gateway default.

The corrected contract:

- Release validates the exact retained paths against the current ledger.
- Hub and WorkRouter bind those existing peers without creation-time model or
  compaction defaults. Native must acknowledge `attached: true`; an unexpected
  new peer fails rather than being silently configured.
- Binding runs under the owned admission fence. Ordinary requests cannot enter
  a peer's default-setting path while another peer's rebind is still awaited.
- Cutover binding is not ordinary recovery/reconciliation. It does not inject
  report wakes or schedule work. Ordinary cancellation/recovery and explicit
  user model selection retain their old behavior.
- After release and actual ordinary commands access, the controller compares
  every protected invariant again and requires controller plus gateway
  attachments. Only then can `gateway-preserved` and `verified` be emitted.

The comparisons were strengthened, not weakened: full model-definition digest,
thinking level AND selection provenance, compaction, service tier, fast mode,
durable UUID/path/cwd/kind/context, raw history prefix, Goal bytes, protected
files and accepted-input cutoff are all checked.

Older endpoints without `retainedRebind: true` are now an explicit unsupported
case: `cutover_rebind_contract_unavailable`, before any mutation. Current
production still lacks the cutover endpoint itself; the refreshed read-only
check returned `cutover_contract_unavailable`, exit 2. No fallback bypass was
added. This remains a real deployment prerequisite, not claimed live support.

## Reproduction and real-surface evidence

Evidence directory:
`/Users/janos/Developer/zigmini-gateway-artifacts/gpt-account-01543a8c/controller/rebind-delta`.

| Criterion | Evidence | Result |
| --- | --- | --- |
| Original independent P1 before fix | `repro-before.log` | Strict equality FAIL: fake-2/high/explicit became fake-1/medium/no selection despite VERIFIED |
| Repository regression before fix | `regression-red.log` | Same strict failure, with peer and worker deliberately different from saved defaults |
| Unmodified independent reproduction after final fix | `repro-after.log` | 1 pass, strict before/after controls identical; reviewer file was not edited |
| Final repository runtime coverage | `final-checks.log` | 8 pass, including distinct peer+worker, HTTP-200 corruption refusal and unsupported-capability refusal |
| Rebind admission race before fix | `fence-red.log` | Expected held owner while callback awaited; received null |
| Rebind admission race after fix | `test/unit/cutover.test.ts`, `final-checks.log` | Binding event latch remains fenced; concurrent input rejected; owner released only after completion |
| Separate manual HTTP/native QA | `manual-qa.json`, `final-checks.log` | PASS after real native replacement and owning gateway command access |
| Explicit user selection regression | Same manual receipt | PUT model fake/fake-1 changed the formerly distinct interactive peer as requested |
| Whole existing test scope | `final-checks.log` | Compiler, 414 unit / 66 contract tests, all passing |
| Builds | Same log | Gateway 21 modules; controller 10 modules, exit 0 |

The final wave was `mon_6TV1VCERKBJ4VQKT` / `bash_66`, exit **0**.
It ran test:all, the eight runtime cases, the unchanged reviewer reproduction,
strict compilation of the separate QA script, the manual QA script, and both
builds. Each final test command passed in one run.

Manual QA was NOT a test-runner-only claim. The standalone entry point
`.omo/evidence/gpt-account-controller/rebind-qa.ts` drove:

```text
GET http://127.0.0.1:50174/api/commands?conv=main -> 200
GET http://127.0.0.1:50174/api/commands?conv=peer -> 200
PUT http://127.0.0.1:50174/api/model
    {"provider":"fake","modelId":"fake-1"} -> 200
```

The receipt contains actual headers/bodies, before/after full invariant
summaries, successful explicit model selection and cleanup. Both command
responses contain gpt-account. Main, peer and worker controls/Goal/identity/
history matched after ordinary access, before the separately requested model
change. Synthetic auth/settings remained unchanged.

The adversarial case forwards actual gateway HTTP/WS traffic, then changes a
real native peer before returning HTTP 200 for ordinary commands. It produces
HOLD, never VERIFIED. It does not mock successful native preservation.

## Iteration findings retained

- First correction exposed another real effect: ordinary recovery sent a
  `zgw.work_update` custom message and changed the input cutoff. Wire evidence
  remains in `repro-after-fixtures/zgw-inbox-server-PppsAG/rpc-wire.jsonl`.
  Binding-only recovery removed that side effect.
- `repro-after-first.log` preserves that failed intermediate run.
- `manual-qa-before-fence.json` preserves the earlier manual pass. The final
  `manual-qa.json` was rerun after the admission-order correction.
- Manual script TS7022 was fixed with an explicit readonly response type;
  it was not suppressed. That compile failure spawned no runtime fixture.
- LSP remains unavailable: TypeScript 7.0.2 has no tsserver.js; Biome is absent.
  The repository compiler and explicit strict QA compiler passed.

## Exact refreshed artifacts

| Artifact | SHA-256 |
| --- | --- |
| `host/omo-check/account-cutover-cli.ts` | `375594e15ab56ac6644281e01be5d97429cb18d882d18a4b928dad03869893b1` |
| `host/omo-check/account-cutover.ts` | `10751740c6f7f0229664de897fcff642f2e885677d08cb22c9ded7dc7dd8683e` |
| Prepared `controller/config.json` | `c5588f1e02c7d6ddfb4551700d976a1a146aaa8f4fd88a692d4a31d5215fdf7e` |
| Accepted package inventory, unchanged | `c6a9d4d51560a64b6d096d66812bf8b339b26012e6963a12ed3b3efe34586a42` |

The config is outside the checkout under the existing controller artifact
directory; its pinned core digest was refreshed. The executable remains the
TS entry point with its pinned dependency graph, not the compile-only bundle.
No source/startup-path migration or startup plist installation was performed.

## Cleanup, live scope and limits

All delta runtime rounds, including failures, were audited: **39 contract
cleanup receipts** have no remaining processes and absent roots; **19 inbox
roots** are absent. Proxy upstream closures were awaited and owned proxy
servers stopped. Unit latch roots are absent. No candidate package files are
open; all monitors completed. Final manual root
`/private/tmp/zgw-contract-SWbq7T` and reviewer root
`/private/tmp/zgw-contract-8Oeckv` were removed.

Production bridge/native and voice PIDs/start times remained unchanged.
Both LaunchAgent files remained byte-identical. Package inventory is unchanged.
No production fence, drain, reload, restart, deployment, merge, push, phone
operation, production DB connection, Goal mutation or child agent was issued.
Separate app planning work was not read or changed.

Do not claim the live global auth/settings hashes stayed frozen relative to
the earlier command-2 snapshot: they differ. Auth mtime is 00:57:25Z, before
this command-3 run began at 01:18Z. Settings mtime is 01:49:24Z, between this
lane's manual fixture completion (01:41:57Z) and final native fixture wave
(01:50:22Z); the only intervening new runtime test was the isolated unit DB
latch at 01:47:38Z. The writer was not attributed or reverted. This lane's
auth/settings writes are fixture seeds under isolated HOME/agent directories,
and their before/after preservation assertions pass. Future operation must
take a fresh protected-file baseline, not restore stale bytes.

## Review disposition

Self-review: HEAVY tier remains appropriate for session and admission changes.
The final diff keeps ordinary model selection/recovery semantics, scopes the
new bind to authenticated cutover ownership, and includes exact red/green and
real HTTP evidence. No ulw-plan was run for this lane; no child reviewer was
spawned. **The same independent reviewer's delta verdict is still pending.**
Nothing in this handoff authorizes or arms production.
