# Static findings (todo-26 verifier attempt 1), collected while slots were busy

## S1 mutation regions that yield no mutant (probes/regions-all.ts, logs/p-regions-final.jsonl, p-regions-pristine-request.jsonl, p-region-*.json)

`test/fixtures/mutation.ts` region(): a brace region ends at the first line where the brace depth returns to 0 after an opening.
`export function agentToolKey(name: string, tools: readonly { readonly name: string }[] = AGENT_TOOLS):` opens and closes a
brace on its own first line, so the region is that one line, with no operator: 0 mutants.

- agent-tool-request spec: pristine anchor `export function agentToolKey(name: string):` -> 9 mutants on lines 407-412 (the
  membership check, the catalog lookup, the zgw_aside digest branch, the return). Final anchor `export function agentToolKey(name: string, tools:`
  -> 0 mutants. Candidates 48 -> 39. The re-anchor removes the rule from the spec; it does not target the same rule.
- agent-isolation-t26 spec: `export function agentToolKey(` -> 0 mutants; `export const OWNER_GRANT_TOOLS:` -> 0 (same cause);
  `return { agentId, mode, tools: OWNER_GRANT_TOOLS.map(` lines 2 -> 0 (no operator). 91 candidates = 2+8+2+17+10+19+6+17+10.
  mutation.md lists agentToolKey as a covered region; its body (the owner-list check that refuses js_kernel_guard and the
  three browser tools, and keeps thread tools out of the agent request side) is never mutated.
- Pre-existing, same cause: agent-tool-request `ownerGrant(agentId: string, input: { ... }` -> 0 mutants on pristine and final.

## S2 B-t26-1 (static)

test/mutation/agent-tool-web.test.ts:16 and agent-tool-web-names.test.ts:17 TREE lists, and agent-web.test.ts:24-27 copies,
lack web/agent-model-lanes.js; web/agents.js:10 imports it since 16530952 (todo 9).

## S3 web code paths

- web/app.js renderToolSearchRow: `row.granted` (any held operation, web/decisions.js:931) -> chip `chip-allowed` "Allowed"
  ("허용됨"), whatever `application.state` says. agents.tool.search.added: "... was added and applies at once."
- web/agents.js toolAccess: every `state === "active"` grant counts as held; capabilities() marks it "can" with the tip
  "Allowed by a tool permission." whatever `application.state` says.
- web/app.js revokeGrant / submitScopeEdit: on 200 the page is patched locally (applyRevoke: policyRevision moves on,
  `application` stays the old answer). policyEventStale compares the event revision with the patched page, so the reload
  depends on whether the event lands before the POST answer.
- No web module reads GET /api/agents/:id/runtime (grep "runtime" in web/app.js, web/agents.js: no request path).
  capabilities() builds the skills line from the saved `skills` field only, tip "Only the checked skills appear in this
  agent's / menu."
- #pe-tool-revoke-all sits in .pe-tool-all, not .pe-actions: style.css:839 (disabled dimming) does not match; :840
  `.text-btn.danger { background: var(--danger) }` applies when disabled too.
- .tool-internal-name (style.css:1048) `overflow-wrap: anywhere` inside the name row.
