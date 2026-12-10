# Todo 27 QA-T27-H (happy path)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t27, branch feat/agent-isolation-8a5b5044-w5-t27, base d9c36fbc, uncommitted. Model Claude Opus 5.5 (claude-opus-5-5).
Final source sha256: gates/gate-bytes.json (same values in doneclaim.json). Commands ran through
~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts via the lane wrapper heavy.sh.txt (clean env, own engines under
~/Developer/zigmini-gateway-wt/.t27-root, removed at the end; disk and fseventsd readings are the pre:/post: lines of every log).

## Unit (real app.js functions, held fetch answers)
test/unit/agent-isolation-t27.test.ts "t27 H": request card -> listing (queued rev 1) -> live running rev 2 -> live completed rev 3: one card,
state follows forward, the completed card has no cancel. Passes on d9c36fbc too (regression guard) and on the final bytes
(fail-first/fail-first-final.log, gates/g3-planqa-t27.log 36/0).

## Real surface (qa-run-3.log exit 0, qa/qa.json 14/14, driver qa-run.ts.txt)
Isolated gateway: test/fixtures/inbox-server.ts (own temp root and HOME, isolated ports, no tailscale), real bridge, own contract engine
5.1.79-zgw.10, scripted fake model (test/fixtures/agent-collaboration-gaps-model.ts). Browser: Aside CLI (`aside repl`, persistent stdin
session, rank 1); one tab opened and closed by the run at http://localhost:<isolated port> (the agent-tool client cookie is host-scoped).
- The owner typed Q1T27H into the real composer -> main's real `zgw_agent_request` -> one sent card (title, kind, parties to 요약가).
- Listing: the page's own first listing returned queued rev 1 (held in the page, see F.md).
- Live terminal state: the request is never dispatched to the agent on this tree (B-t27-1, progress.md), so `completed` through an agent
  cannot be reached on the real surface. The live terminal state came from the owner's real cancel (POST /api/agent-collaboration/requests/
  <id>/cancel, 200, cancelled rev 2) and arrived as a live `agent.collaboration.status`: card history ["unconfirmed", "cancelled"].
- Recheck (real listing): stays cancelled, line "상태를 다시 읽었습니다.". Reload (history replay + listing): cancelled, no cancel.
- Screens: qa/h1-cancelled-desktop-dark.png, -desktop-light.png, -mobile-dark.png (390x844), -mobile-light.png, h1-reloaded-desktop-dark.png.
  The app keeps its dark theme under emulated light (observation in progress.md).
- Not shown on the real surface: `completed` with a result (blocked by B-t27-1); covered by the unit H case above.
