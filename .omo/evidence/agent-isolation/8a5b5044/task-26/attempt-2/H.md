# Todo 26 attempt 2: H (happy path)

Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t26 (474dcca5 + uncommitted change). Final hashes: gates/gate-bytes.json = doneclaim.json.

## Real surface (qa/qa.json, qa-run-1.log exit 0)

Isolated gateway from this worktree (own home under ~/Developer/zigmini-gateway-wt/.t26-root, free loopback port, PATH without tailscale, ZGW_TAILSCALE_ROOT an owned empty folder), the verifier's wire-level engine double (install, then activate: confirm / hold / refuse; skills report set per case), real owner API and DOM, Aside CLI with one persistent `aside repl` and one tab it opened (`aside guide repl` read; `aside help` never run; no WebView). Desktop 1280x900; mobile 390x844 (light and dark; the web has one theme). Script: qa-run2.ts.txt.

| Item | Case | Observed | Result |
| --- | --- | --- | --- |
| N1 (H-G02) | Saved skills alpha, beta; the session's report applies alpha | Page reads GET /api/agents/:id/runtime (200). CAN: "In the / menu now (1): alpha" (tip: only these appear in the / menu). CANNOT: "Saved, not in the open session yet (1): beta". No CAN line names beta (n1-skills-desktop.png, n1-skills-mobile.png) | PASS |
| N1 | Both applied | CAN "2 allowed skills: alpha, beta", tip "Only the checked skills appear in this agent's / menu." | PASS |
| N1 | Report not ready | CANNOT "2 allowed skills: alpha, beta", tip "The open session hasn't loaded its skills yet ..." (runtime skills.state not_ready) | PASS |
| N2 | Owner adds read from the search while the engine holds activate | Row "Applying"; search mark "Applying" (chip-applying); note "Read the knowledge folder was added. Its chip in the list shows when the open sessions apply it."; API pending (n2-pending-desktop.png, n2-pending-mobile.png) | PASS |
| N2 | Engine activates; editor reopened | Row "Allowed", search mark "Allowed" (chip-allowed), API applied | PASS |
| N3 | Same three states | Read under CANNOT with "Allowed, but the open sessions haven't applied it yet" while pending; under CAN once applied (n3-pending-capabilities-desktop.png) | PASS |
| V2 | Fresh agent, policy revision 0 | "No tool permission has been saved yet." (v2-fresh-desktop.png) | PASS |
| V1 | Revoke all, then the disabled button | disabled true, background rgb(56, 58, 64) (--bg-input, no danger fill), opacity 0.5, cursor default (v1-blocked-desktop.png, v1-blocked-mobile.png) | PASS |

Cleanup: viewport restored to 1440x900, prefers-color-scheme dark false, tab closed (`OPEN 0`), `aside repl` exit 0, gateway stopped, engine double stopped.

## Unit / DOM (gates/g3-planqa-t26.log 80/0)

- Web guards (test/unit/agent-isolation-t26-web.guards.ts): N1 skillsRuntime + the skill line for applied subset, applied superset, equal, none, not_ready, unknown, no read; N2 toolGrantMark for every ACK state, suspended, blocked, revoked, none; N3 toolAccess granted vs waiting and the box; V2 the revision-0 line.
- DOM (test/unit/agent-tool-web.test.ts): the search mark per ACK state; the editor's /runtime read (newest read wins, a failed read is unconfirmed, a new agent has none); the V1 rule.
- N4: "T26 mutation regions: every region yields at least one mutant".
- N5: the owner-grant contract (real engine) compares the two grants as a set; dev-contract-x10.log 10/0; its ownership checks are unchanged (foreign not_owned x2, own session self_refused x2, created thread archived and closed).
