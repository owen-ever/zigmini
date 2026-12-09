# Todo 23 attempt 3 - QA-T23-A
- A final collaboration request never leaves a pending 294 card behind: its card closes with it, so a later allow is refused (409) and resumes
  nothing (Stop guard, verifier E3: allowed 409, card closed, nothing resumed).
- Card closing is scoped to the ended request's own cards (collaboration_request_id); revoke-all keeps closing the agent's cards first.
- The final-reply wake is one Hub rule over the Store hook; no route or service needs its own wiring, so a new path that ends a request cannot
  forget to tell the requester.
- No engine patch or manifest change: re-derive 16 patches, 83 files, 0 unlisted, manifest 06dbcc48789d80367a73ae18aa36ea7bb770fb3422456c649e44207a9ddb0880.
