# Task 3, attempt 2 - F (failure): QA-T03-F

Worktree, HEAD, candidate engine hashes and model: as in `H.md` (HEAD `cf3f5deda30ac8087d808d38b8e93baca61b6599`, candidate manifest sha256 `7645e6615282859b2b6d8d372c84797fdefd5baaa5a71d48c67e23804c5f9c63`, t03 patch sha256 `f7f7d7f3c8b2dabf51698eca5f261e746bd7fcec62647ec85ffd79720dd98bae`). Local scripted model only.

## Command
The QA command in `H.md`: exit 0 (`logs/qa-final.log`).

## B-F07, RR-01: resume intent stored, crash before the admission
`QA-T03-F: the resume intent is stored, then a crash before the admission ...`. The engine writes `agent_tool_resume`, then the process dies before the input admission. The gateway and the engine restart, and the session-open trigger alone recovers the work.
`{"id":"QA-T03-F/intent-before-admission","atCrash":{"started":1,"results":1,"resumeIntents":1,"admissionReceipts":0,"admittedInputs":0},"recovered":[{"state":"resumed"}],"runs":1,"engine":{"started":1,"results":1,"resumeIntents":1,"admissionReceipts":1,"admittedInputs":1},"finalsAdded":1}`
Only the continuation is recovered. The tool never runs again.

## RR-07, G05, G13: lost admission answer, duplicate result
`QA-T03-F: an admission whose answer is lost ...`. The admission happens, but its answer is lost. The next delivery is `duplicate` of the same admitted continuation id, and the ledger then records `continued` with that exact `admittedInputId`. A repeated `result` returns the same continuation id. A repeated `execute` returns the stored result (`executed:false`).
`{"id":"QA-T03-F/lost-answer-and-duplicate-result","again":{"state":"duplicate"},"runs":1,"engine":{"started":1,"results":1,"resumeIntents":1,"admissionReceipts":1,"admittedInputs":1},"finalsAdded":1}`

## G05
The T03 part is that an ACK is not consumption. Unit guards in `test/unit/agent-isolation-t03.guards.ts` (`logs/unit-final.log`):
- "T03 continuation: accepted:false with duplicate:false is a refused continuation ...": a bare refusal is `continuation_refused`, and the production deliverer records nothing.
- "T03 continuation: only an admission of this exact continuation id counts ...": an answer naming another id throws `agent_tool_resume_admission_mismatch`.

Owner-first priority and peer FIFO claim stay with todo 23.

## G13
The T03 part: after settle, the same stored representation (the same `resultRef`) is delivered again without re-running (the lost-answer case above). Flagged text and page review before release stays with todo 23.

## B-F08, E11 (races contract, same command)
`test/contract/agent-tool-races.contract.inproc.ts` 17/0:
- Crash at each of the 10 barrier points (`policy_acked` ... `after_resume`): execution, result and resume each happen at most once. An unknown outcome goes to review and is never retried.
- Q06: a revoke before the start CAS gives 0 runs.
- Q06/Q12: a revoke after start does not cut the call.

Attempt 2 binds these cards like the Hub does: `originClientInputId` is the turn's input, and `sourceToolCallId` is the native tool call. The barrier runs therefore pass the fail-closed binding check.

## Fail first (attempt 2)
- Unit, on the attempt-1 production code (before this attempt's fix): `env -i ... AGENT_TOOL_ENGINE_SOURCE=... bun run heavy test -- bun test test/unit/agent-isolation-t03.test.ts` gave exit 1, 7 pass / 8 fail (`logs/failfirst-unit.log`). The failing cases were fail closed, typed refusal, origin unbound, bindOrigin refusal, deliveryTarget binding, route refusal, bridge signing and tool rows.
- Contract, on the attempt-1 production code: `... bun test test/contract/agent-tool-resume.contract.test.ts` gave exit 1, origin 4 pass / 4 fail (`logs/failfirst-contract.log`). The cancelled-activation case got `{"state":"resumed"}`: the cancelled activation's call ran under the owner's approval.
- After the fix: unit 348/0 and QA 31/0 (above).

## Adversarial classes
- cancel/resume: crash before the admission, then a lost answer, each recovered once.
- repeated interruptions: 10 crash points in the races contract, each recovered by the session-open trigger.
- hung or long commands: every heavy command finished in the foreground. A sibling-test hang (authority boundary, 30 s) came from a card that did not model the Hub's binding; I fixed the test setup and it passes (`logs/contract-regression-authority.log`).
- flaky tests: every wait is an RPC event or barrier with the existing bounded timeouts. No sleeps were added.
