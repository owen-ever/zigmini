# agent-ux-ae654616 - plan-reviewer notes (round 2 OKAY)

Round 1 (REJECT, 3 blockers) was fixed in the plan. Round 2 returned OKAY with these non-blocking notes. The executor applies them while running the plan:

1. GAP-4: the shell and code execution rows are not drawn today (`web/agents.js:532` skips `forbidden` rows; `test/fixtures/agent-web-qa.ts` checks `#pe-field-tools-bash` count 0). Todo 8 draws them as read-only rows that cannot be turned on, adds the explanation, and updates that QA check.
2. The `~/.zigmini` new-file check must exclude paths the production gateway writes itself (`data/`, `logs/`) or look only at paths a test could create.
3. Todo 13: use a save-specific key for the `agent_busy` save message; do not change `agents.error.agent_busy` used by the delete path.
4. Mutation filter: also include the existing `gc` and `profile-prompt` pairs, because todos 2, 6 and 9 change `src/gc.ts` and `src/profile-prompt.ts`.
5. Todo 7: build the overlapping archive entry directly on disk in the test; the API alone cannot produce two archive entries with one id.
