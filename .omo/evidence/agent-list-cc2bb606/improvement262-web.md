# Improvement 262: web sidebar is main plus one conversation per agent

Work cc2bb606, branch fix/agent-list-profile-cc2bb606.

## Failing before the fix
Command: `bun test test/unit/agent-web.test.ts` (clean env -i), with the web product files reverted to origin/dev 5d6aed30 and the new tests kept.
Result: 29 pass, 5 fail. Failing tests: the page has the agent group above the conversation list (no new-conv, main row first), app.js draws the screens (no conversation.create, shownConversation), and the guards
main-list-hides-conversations-that-are-neither-main-nor-an-agent, sidebar-lists-one-conversation-per-agent, shown-conversation-opens-main-for-a-hidden-conversation.

## After the fix
`bun test test/unit/agent-web.test.ts`: 34 pass, 0 fail. 19 web/i18n unit files: 352 pass, 0 fail.

## Mutation (fresh random seeds, bun run heavy mutation -- bun test test/mutation/agent-web.test.ts)
- seed 492580524: 23/24 killed. Survivor: statement deletion of `if (id === "main") return id;` in shownConversation. Both paths return "main", so the line was redundant; the line was removed instead of listing an equivalent mutant. Log: mutation-agent-web.txt, mutation/2026-11-02T053451.351Z-agent-web-seed492580524.json.
- seed 466098391 (after removing the line): 24/24 killed. Log: mutation-agent-web-rerun.txt, mutation/2026-11-02T053502.144Z-agent-web-seed466098391.json.
