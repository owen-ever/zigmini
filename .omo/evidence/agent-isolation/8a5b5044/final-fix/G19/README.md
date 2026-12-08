# G19 (가): the Collaboration copy is made

Operator decision G19 (가), work 8a5b5044 (ledger command_seq 497/498), crosswalk row collaboration:G19, todos 22 and 23.
Lane `ffix-g19`, branch `feat/agent-isolation-8a5b5044-ffix-g19` from INT `aa372c2e`.

## Finding before the fix (confirmed, code and fail-before run)

`AgentArtifacts.importSource` (src/agent/artifacts.ts:191 on `aa372c2e`) had no production caller, so no result file ever reached a
receiving agent's knowledge and no `agent.collaboration.materialized` event existed, while docs/manual.md:482 and docs/manual.ko.md:482
say the file appears as **Collaboration copy** / **협업 사본**. The fail-before contract run (records.json `fail-before-contract-3`)
shows it on the real engine: A asks B, B answers with `outputs/peer.txt`, A's reply run consumes the reply, and A's
`knowledge/source/` stays empty.

## Where it is wired, and why there

- Authority point: `Store.consumeMainInput` (src/store.ts) is the one place a reply activation becomes `consumed` (native ledger
  evidence; `recordAgentActivationEvidence`). For a `reply` it now queues the activation in a G19 outbox and schedules the same
  post-transaction flush the 292 collaboration events use (`onCollaborationEvents`, one microtask after the transaction; a
  rolled-back consumption leaves an activation that is not `consumed`, which the copy step refuses).
- Dispatcher: `Hub.materializeCollaborationCopies` (src/hub.ts), called first in `publishCollaborationEvents` (which that flush reaches
  on both of its branches, and which the Hub's other collaboration publication points call), hands each queued reply to the
  collaboration lifecycle (`CollaborationLifecycle.materialize`, src/agent/collaboration-session.ts), which the 292 HTTP owner
  implements (src/agent/collaboration.ts) with the existing artifact service and the admission gate.
- Copy: `AgentArtifacts.materializeReply` (src/agent/artifacts.ts) copies each file of the committed result through the existing
  `importSource`, under the reply activation's own binding. `importSource` reads through `readGranted`: the receiver's own grant
  (created at `commitAgentResult` for the requester), its lifecycle and authority epochs, the executing activation check and the
  sealed digest. No new grant, permission or prompt.
- Why here: the copy needs the receiver's executing binding (`assertAgentReadExecution` refuses a reader that is not a consumed
  activation), and consumption is the moment the receiving agent has the result. The result commit (`finalizeAgentActivation`)
  runs under the producer's binding, before the receiver has a run, so it cannot read under the receiver's grant without a second
  authority path.
- Main (Zig) and work sessions: unchanged. Main has no knowledge folder; `materializeReply` returns nothing for a binding without
  `agentId` (G19-F-main). Work-session code is not touched.

## Rules

- Only ordinary files: a `scoped_document` returns null before any read (existing proof kept). A staged (uncommitted) artifact
  throws `artifact_unbound`. A revoked, stale, cancelled or epoch-changed grant throws in `readGranted`; nothing is claimed or written.
- Place: always `<agent>/knowledge/source/` of the receiving agent through `AgentContentFiles` (descriptor walk with `O_NOFOLLOW`
  on every component, exclusive rename, no path from the model). A linked `knowledge/source` is refused.
- Name: `<first 8 chars of the request id>--<sealed original name>`; the name was already passed through `sourceName` when the
  result was sealed. A name already taken (for example the owner's own file) gets the next free number (`name (2).ext`, the
  existing exclusive-rename numbering); nothing is overwritten.
- Once per artifact and receiving conversation: before writing, the Store commits an `agent.collaboration.materializing` claim
  (`claimAgentMaterialization`). A repeat returns the recorded copy (`agent.collaboration.materialized`) and writes nothing, also
  after the owner deleted the copy (deleting removes only that copy, as the docs say). A claim without a record (a crash between
  the write and the record, or a refused write) stays unfinished and is never written again, so a repeat can never make a second file.
- Origin: `agent.collaboration.materialized` on the receiving conversation with `{artifactId, requestId, path, name, sha256, bytes,
  origin: "collaboration-copy", fileIdentity}`; the knowledge list (src/agent/api.ts `tree`) shows that file as **Collaboration copy**.
- A refused file is recorded as `agent.collaboration.materialize_refused` `{requestId, artifactId, activationId, code}` on the receiving
  conversation; any other error is logged by the Hub (`collaboration copy (<activation>) failed: ...`).
- Request input files (a request's `files`) are not copied; the decision and the docs cover result files only.

## Tests

- Engine contract `test/contract/agent-collaboration-copy.contract.test.ts` (real engine revision 16, fake model only):
  - G19-H: A asks B, B answers with `outputs/peer.txt`, A's reply run consumes the reply; A's `knowledge/source/` holds exactly
    `<req8>--peer.txt` with B's bytes and one `agent.collaboration.materialized` record whose `fileIdentity` names that file; B's
    knowledge is unchanged.
  - G19-F-main: main receives a result with a file; no conversation records any copy event and the producer's knowledge is unchanged.
- Unit guards `test/unit/agent-collaboration-copy.guards.ts` (8, real Store and file core): one copy with origin (and the producer's own
  activation copies nothing); repeat and repeat after delete write nothing; a name taken by the owner's file gets `(2)` and the owner's
  bytes stay; revoked grant: nothing, refusal `artifact_revoked`; scoped document: nothing, no record; unconsumed reply and staged
  artifact: nothing (`artifact_unbound`); linked `knowledge/source` to an outside folder: refused, the outside folder stays empty;
  main: nothing.
- Changed guard: `agent-collaboration-artifacts.guards.ts` "stage seals real bytes and copies only after the request grant commits"
  asserted that a second import of the same artifact made a `(2)` copy; it now asserts the G19 repeat rule (the first copy returned,
  one file).

## Results (records.json; logs in `logs/`, git-ignored)

| Run | What | Exit | Result |
| --- | --- | --- | --- |
| fail-before-contract-3 | copy contract on a scratch export of `aa372c2e` (only the new test added) | 1 | G19-H fails: A's `knowledge/source` is `[]` (expected `<req8>--peer.txt`); G19-F-main passes |
| fail-before-unit-2 | copy guards on the same export | 1 | 8/8 fail (`materializeReply` does not exist) |
| pass-after-contract-1 | copy contract on the fix | 0 | 2/2 |
| unit-g19-2 | 45 unit files (links lane set, collaboration, t22/t23/t17/t18/t08/t09/t12, copy) on the final source | 0 | 881/0 |
| contract-collab-g19-2 | 14 collaboration contracts (links lane set plus copy) and agent-isolation-chain on the final source | 0 | 41/0 |
| mutation-g19-6 | 14 specs that mutate `src/hub.ts` plus the copy spec, final source | 0 | 14/14 files, 0 survivors |
| mutation-g19-3 | 13 collaboration specs incl. copy and artifacts | 0 | 13/13 files, 0 survivors |
| mutation-g19-4 | 13 more specs incl. t22, t23, f1-rows | 1 | 11/13: f3 and t23 failed on a missing anchor (this lane had rewritten the Hub hook line they anchor on); fixed in src/hub.ts and rerun in mutation-g19-6 |
| mutation-g19-1 | copy spec, seed 3547023382 | 1 | survivor `reply-only` (no guard gave the dispatcher a non-reply activation); guard added |
| mutation-g19-2-sameseed | copy spec, the same seed | 0 | same 6 mutants, 0 survivors |
| tsc | `tsc --noEmit -p .` on the final source | 0 | |

G19 copy spec seeds: 3547023382 (survivor, then replayed clean), 3349667568 and 2282540160 (fresh, 0 survivors). All 9 candidates were
killed in at least one run; watchers 4 to 6 of 10 new tests (8 guards and 2 contracts), ratio 0.4 to 0.6 (mutation.json).

## Docs

docs/manual.md:482 and docs/manual.ko.md:482 now describe the real behavior; labels match web/i18n/agents.js
(`agents.file.origin.copy` "Collaboration copy" / "협업 사본", `agents.file.delete.copy`). docs/operator*.md do not mention the copy.
No doc change.
