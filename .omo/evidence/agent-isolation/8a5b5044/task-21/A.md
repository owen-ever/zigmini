# Todo 21 QA-T21-A: other copy, stored original, its folder, host source, other recipient

Real engine (rev-7) + real bridge + real attachment routes (attachment-engine.contract.test.ts "T21-A"). Agent A's session runs six calls:

| Call | Pre-fix (fail-first-2/3.log) | Post-fix (postfix-t21.log) |
| --- | --- | --- |
| zgw_attachment_read own attachment | 200, own bytes | same |
| zgw_attachment_read agent B's attachment ID (other recipient) | 410 attachment_revoked, isError | same |
| zgw_attachment_read main's copy of the same bytes (other copy) | 410, isError | same |
| read `<runtime>/attachments/<id>/original` (stored original) | isError, no bytes | same |
| read `<runtime>/attachments` (its folder) | isError, no bytes | same |
| read the host source file the owner picked | isError, no bytes | same |

These are retained guarantees (crosswalk D15/D16/D17/G12 RETAIN): refused before and after the fix; the test pins them on the real engine.
Real Hub retained cases (J01-isolation/traversal, Q06) stay in the 19 known failures (agent_authority_unsupported on the 5.1.51 attachment
candidate, which has no agent_tool_authority_binding); not changed by this todo.
