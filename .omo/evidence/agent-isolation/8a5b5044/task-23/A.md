# Todo 23 QA-T23-A (authority and isolation)

- Sender grant not copied to the recipient: a continuation always admits under the recipient's own binding and authority. The 294 outcome is
  re-read against the asking execution's own stored binding (session, lifecycle, authority epoch, policy revision of that agent), never the
  sender's; acceptAgentRequest under a stage continuation re-checks the stage with the continuation's own current binding (assertAgentStage
  actor) and checkAgentAccess of that agent (T23-Q2 send guard; T23-H stage on the real engine).
- Final publish uses the executing agent's own authority: commitAgentResult refuses when its authority epoch differs from the one the
  execution started with (T23-D3); the result grant is created for the requester with the requester's own epoch (unchanged).
- Grandchild or other-request results cannot be slipped in: the stage continuation is keyed by the stage (binding stageContinuationId must
  name it; T23-Q2 "admitted only under a binding that names its stage": input_source_mismatch otherwise); commitAgentResult still requires
  artifacts of the same request produced by the same activation (existing); an owner-turn continuation is admitted only while the binding that
  staged it is current and only by a fresh input of the same session and lifecycle (T23-Q2 admission table: 7 binding variants refused).
- Bridge contract: stageContinuationId is accepted only as a reserved peer input, never beside a read continuation, and stays writable
  (T23-Q2 bridge guard; the same rule refuses an owner input with a reservation and a peer or read input without one).
- No engine patch and no manifest change: candidate manifest re-derive (g-rederive) 16 patches, 83 files original+patched verified,
  0 unlisted, manifest sha256 06dbcc48789d80367a73ae18aa36ea7bb770fb3422456c649e44207a9ddb0880 (same as todo 22).
