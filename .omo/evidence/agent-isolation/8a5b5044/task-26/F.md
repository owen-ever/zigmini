# Todo 26 F (failure path) evidence (QA-T26-F)

Rule checked: after a stale cursor, an expired session, an ACK the gateway cannot confirm, or a list that cannot be read, the editor does not keep an older list or show a tool as usable.

## Real surface (qa/qa.json, qa-run-final.log; same isolated gateway and Aside tab as H.md)

| Case | How | Observed | Result |
| --- | --- | --- | --- |
| Stale cursor | Page-1 cursor taken at revision 51; the 51st grant revoked in the DOM (revision 52); the old cursor sent to the real owner API | 409 `cursor_stale` | PASS |
| List unavailable | In this tab only, `window.fetch` made to fail for `/tool-permissions` URLs (Aside's REPL has no `page.route`; noted), then the other agent's editor opened | Status "Could not reach the gateway. Nothing changed."; 0 rows, no summary/ACK line, no revoke-all button, Retry shown (f-unavailable-desktop/mobile.png). After lifting the failure, Retry loads that agent's list | PASS |
| Session expiry | Gateway stopped and started again on the same port (new generation, the page's owner session is void); the first agent's editor opened again | The list from the new process (1 row, revision 55, ACK line) without a POST (page POST counter 0); the read renewed the session once by itself | PASS (the renewal itself is inferred from the new generation; no request count of the 403 was recorded) |
| ACK not confirmed | No real engine session in this QA: every state was `no_session` ("Saved") | Covered in unit tests below | Unit only |

## Unit / DOM (agent-tool-web.test.ts, same fake owner fetch for every case)

- "T26 F: a stale cursor restarts from the first page; a cursor that stays stale drops the list and offers a retry": one stale page-2 answer -> the load starts over (GETs LIST, c2, LIST, c2) and shows 52 rows at revision 5; a cursor that stays stale -> after 2 restarts (6 GETs) status failed, page null, 0 rows, "policy changed" note, Retry, 0 POST.
- "T26 F: an expired session, an unavailable list, a network failure and an agent mismatch drop the old list; nothing is posted": each starts with an older 3-row list; expired (403 page_nonce_invalid twice; 2 GETs), 503, network, another agent's page -> status failed, page null, 0 rows, the matching note, no revoke-all button, 0 POST.
- "T26 H: a saved grant shows applying, saved or unknown...": `application.state` unknown -> chip "Not confirmed" (never "Allowed"); an older answer without `application` and without a numeric appliedRevision -> "Not confirmed".
- Web guards: collectToolPage (stale revision, other authority epoch, foreign agent, invalid page, non-string cursor), grantState and applicationLine for every ACK state.

Fail-first on 474dcca5 (fail-first-unit-2.log): the stale case made no second request and kept the page; the failure case kept 83 lines of the old page; the ACK case showed "허가됨" for pending/no_session/unknown.

## Not done here

- ACK failure on the real surface needs a real engine session bound by the Hub; this QA had none (fake RPC). The state values come from todo 25's API (its contract agent-tool-application.contract.test.ts passed in gates/g4-t25.log); the web reads them as shown by the unit tests.
