# files.read gap (292 N5 / C-6, F3, F4) - evidence

Base 6e9dea59, branch gap/read-56c69b17.

## Change
- `src/agent/collaboration-read.ts` (new): produces each release. Raw = whole bytes scanned; `view: "text"` and
  `view: "pages"` come only from the 293 `readNativeDocument` (cursor/limit honored; pages also scan the text layer of
  the same pages). No reader: `503 native_reader_unavailable` (never a fake success).
- `src/agent/artifacts.ts` `readReviewed` / `releaseHeld`: release is claimed only after the security decision; the
  owner-allowed continuation releases the reviewed representation once (`claimArtifactRelease` + `recordArtifactDelivery`).
- `src/agent/collaboration.ts` files.read: MessageGuard via `Hub.checkCollaborationText` on every released text. Flagged in a
  peer activation reading a sealed result: `Store.createArtifactSecurityHold` (owner inbox decision), `202` held receipt.
  Flagged elsewhere (owner turn, request input): `409 collaboration_security_review_required`, nothing released.
  Owner route `POST /api/agent-collaboration/holds/:id {choice, expectedRevision, submissionId}`.
- `src/hub.ts`: the reply/request activation settle also settles its holds (`settleArtifactRead`) and
  `resumeArtifactReview` queues the one continuation (`resumeArtifactRead` with the `artifactRead` gate) and dispatches it.
- `src/store.ts`: `artifactHoldByContinuation`, `artifactReaderBinding`, `unsettledArtifactHolds` (read-only lookups).
- `src/security-allow.ts`: hold representation view `raw`, optional `readArguments.view` (raw reads can be held).
- `host/omo-bridge/agent-collaboration.ts`: only `200` on the download GET carries bytes; `202` is the JSON receipt.
- `src/main.ts`: passes the packaged reader build to AgentCollaboration.

## Tests
- Unit `test/unit/agent-collaboration-read.test.ts` (9 guards): 9 pass after; 9 fail on base src (`fail-before.log`).
- Mutation `test/mutation/agent-collaboration-read.test.ts`: seed 2561181019, 9 created, 9 killed, 0 survivors (`mutation.json`).
- Contract `test/contract/agent-collaboration-read-engine.contract.test.ts` (real engine): pass after; fails before
  (`f3-fail-before.log`: text view answered `collaboration_http_503`). Receipts: `f3-receipts.jsonl`.
- Regression: typecheck clean; unit agent-collaboration-* + hub + security-check 440 pass; all
  `test/contract/agent-collaboration-*.contract.test.ts` pass (`regression-*.log`).

## Known limits
- Raster-only PDF pages (no text layer) are released as images without OCR scanning.
- Owner-turn flagged reads are refused rather than held: the owner-turn settle has no artifact-read wiring.
