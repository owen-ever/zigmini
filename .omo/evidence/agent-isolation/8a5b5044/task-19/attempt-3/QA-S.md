# QA-S cases in attempt 3

The QA-S cases are the ones in test/contract/agent-skill-registry.contract.test.ts (one row per skill; attempt-2/F2.md lists them).
30 registered skills have H/F/A cases. x-search (S27) and memory-discipline (S31) have F/A cases only:

conditional skills: F/A only, operator decision 2026-11-30 (card 648013d8).

Reason: x-search registers only when an xAI credential exists; memory-discipline registers only from the memory extension's identity
repository. Neither registers in a registered agent's session in the harness, and tests use no real credentials. Their F/A cases check that
the skill is unavailable, gets no workspace or package, and that writes are refused.

Attempt-3 change to the registry contract (F2-R): the expected children and tools come from vocabularies outside the requirement module
(every subagent_type in the bound texts, the whole gateway tool catalog). Results are in progress.md and doneclaim.json.
