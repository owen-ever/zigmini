# F2 final code review, attachments 293 (third review)

- Tree: `~/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3`
- Reviewed: HEAD `9975f987463f22419c863fde89b8de4274734f24` plus uncommitted changes, compared with `origin/dev` (`2183330a`)
- recommendation: APPROVE
- verdict: confirmed
- blockers: none

## originalIntent

Pick a file on the gateway Mac with `@` from the existing web or enrolled Android client, with no setup. The recipient agent then reads only that sealed copy, per file and per conversation, including HTML, MD, TXT and text, scanned or mixed PDFs.

## desiredOutcome

The agent receives the selected document's content page by page, correctly labelled, inside the plan's budgets and authority limits. The owner can revoke a sent file and is told what that cannot take back.

## userOutcomeReview

The last blocker is closed. OCR started by a tool read now shares the two processing slots, runs once per document, and stops when its readers leave or the last grant is revoked. Each sent chip now reports its own grant after a reload. All earlier blockers (B1, B2, B3, R1) are fixed.

## R1: FIXED at the cause

| Question | Finding | Basis |
| --- | --- | --- |
| Same limit for preparation and tool reads | Yes. `track` and OCR both go through `inProcessingSlot`. | `service.ts:202,212,229` |
| One job per document | Yes. The same key joins the running job, and a different key waits for it. | `service.ts:219-238` |
| All tool-read OCR routed | Yes, both late OCR and on-demand OCR. | `service.ts:580,655` |
| Deadlock | None found. No slot holder acquires another slot, and `documentOcr` waits outside the slots. | `service.ts:212-238` |
| Starvation | Bounded. Slots wake in FIFO order and each job has the 600 s document limit, so preparation can wait for up to that long behind two OCR jobs. | `service.ts:212-216,287` |
| Cancellation reaches the reader | Yes. The request signal releases the reader, the last reader leaving aborts the job signal, and `readNativeDocument` kills the child with SIGKILL. | `api.ts:139,142`; `service.ts:244-248`; `document-reader.ts` `abort` |
| Revoke and recipient retirement | Stop the job only when no live grant is left. | `service.ts:240,407,459` |
| Job queued when its last reader leaves | Starts with an aborted signal and fails at the first helper admission check. | `document-reader.ts`, start of `readNativeDocument` |

**Evidence.** `r1-b1r-red.log` shows 1 pass, 12 fail. `r1-b1r-green.log` shows 15 pass, 0 fail. `r1-b1r-affected.log` shows 199 pass, 0 fail. `r1-b1r-mutation.log` passes.

**The gap the done claim left open is closed by this review.** It said no test proved that `Bun.serve` fires `req.signal` on a real disconnect. I ran a probe on the tree's Bun 1.4.2 through the test heavy slot, using the same default server options as `src/main.ts:1081`:

- A client that aborted at 1 s fired `req.signal` on the server at 1002 ms.
- A client that stayed connected through a 16 s silent wait was not aborted, and received 200 at 16004 ms. The default idle timeout therefore does not cancel a long OCR read that is still wanted.

The probe was a scratch script, moved to macOS Trash by exact path. It did not go through the bridge's 120 s path.

## `grantRevoked` and `revokedGrantIds`

| Question | Finding | Basis |
| --- | --- | --- |
| Correctness | Read from the exact grant row. A missing row reports revoked, which fails safe. References report their own grants. | `store.ts:299-313` |
| History and live frames | Applied in `history` (all modes), `publishStored` and the retry reply. `message.user` frames reach clients through these paths. | `hub.ts:811,1136,3274-3278` |
| Not persisted | The stored event is copied, not changed. Admission reads raw stored references, so digests are unaffected. | `store.ts:304-310`; `hub.ts:3277`; guard "not written into the stored message" |
| Query cost | One primary-key lookup per attachment on `message.user` events only: at most 4 direct and 16 referenced per message. Acceptable for a history page. | `store.ts:299` |
| Authorization | No leak beyond existing visibility. Conversation subscribers already receive the grant ID in the message, and the field adds one boolean. `revokedGrantIds` goes only to the owning principal's sockets. | `service.ts:179` |
| Backward compatibility | Additive and optional. Android uses `ignoreUnknownKeys` and a nullable field. Web `validDocument` ignores extras. An absent field keeps the old behaviour. | `Protocol.kt:22`; `HostDocuments.kt:86-90`; `web/attachments.js:38-41,168` |

The consumers are correct: web settles the chip when `grantRevoked` is true, and Android's `sentDisplayStatus` shows Unavailable and removes Revoke. This resolves the reload cases of W1 and A2.

## Non-blocking findings

| ID | Status | Finding | Location |
| --- | --- | --- | --- |
| R2 | CONFIRMED (read) | A read that arrives after the last reader left, but before the aborted job has settled, joins that job and gets `cancelled`, returned as HTTP 500. The next retry works. | `service.ts:219-221,244-248`; `api.ts` `failure` |
| R3 | CONFIRMED (read) | A revoke during OCR reports `cancelled` (500) to the tool read rather than revoked. No content is released. | `service.ts:240`; `api.ts` `failure` |
| R4 | CONFIRMED (read, disclosed) | `document.pages` tool renders stay outside the two slots and use a never-aborted signal, at most two pages per call. | `service.ts` `readAuthorizedDocument` |
| R5 | CONFIRMED (read) | No client consumes `revokedGrantIds`. A second connected tab or session of the same owner stays stale on a multi-grant file until reload, and web's W1 message can still appear there. | grep across `web`, `android` |
| W2 | CONFIRMED (read) | The web confirm text still says the file can no longer be downloaded. Download is refused only when every grant is revoked. | `web/i18n/attachments.js` `revokeConfirm` |
| W3 | CONFIRMED (read) | Web shows Revoke on a file another principal sent, then a "no record" message. | `web/attachments.js` `sentDocumentRow` |

Also unchanged from earlier reviews: N1 to N14 except where noted, W4, W5 and A1. N2, N3 and N9 remain follow-ups. N12 and N14, W4 and W5 are GUESS.

The revision-1 ruling from the previous review stands.

## Slop and overfit pass

The `remove-ai-slops` and `programming` skills were not available, so their criteria were applied to the production changes. `revokedGrantIds` has no client yet (R5), but it is a small documented part of the live contract. The new guard file's names and mutation results were read; its bodies were not read in full.

## Checked artifact paths

- `.omo/evidence/attachments-293/takeover/f-fix-documents/done-claim-r1-b1r.json` and `r1-b1r-{red,green,affected,mutation}.log`
- Working-tree diff of `src/attachments/{api,document-reader,store,types}.ts` and `src/hub.ts`; `src/attachments/service.ts` lines 60-265 and the read path to the end of the file
- Consumers: `web/attachments.js:38-41,160-170`, `web/attachments.d.ts`, `android/core/.../HostDocuments.kt:84-98`, `android/app/.../ui/HostDocuments.kt:219-247`, `AppModel.kt:1654-1682`

## Evidence gaps

- Q03 passed on the previous tree and was not re-run after this round. The OCR-route `representation` branch changed only to go through `documentOcr`, and the contract suite in `r1-b1r-affected.log` passed.
- `bun run test:all`, the security scan and the full runtime suite were not run by this review.
- The web and Android changes since the previous review were reviewed only for the `grantRevoked` consumers. Their hashes are recorded in `f2.json`.
- The bridge's 120 s abort was not exercised end to end. The disconnect-to-signal step was proved by the probe.
- Plan lines 268-522 were not read, apart from references in the done claims.
- No real or paid model was called, and `~/.zigmini/data` was not opened.
