# Todo 16 attempt 5: F15 (upgrade lockout) recovery

## Cause (confirmed)
- One refusal code for every failure; the message blamed an edit/plant even for a file from before the change with no record.
- rotateSession opened the session first (src/hub.ts rotateSession -> ensureSession), so the refused file was refused again: no way out.

## Fix
- Two codes with honest messages (AGENT_SESSION_IDENTITY_MESSAGES): agent_session_identity_unrecorded (no identity record for this file)
  and agent_session_identity_mismatch (the recorded file now names another identity). Both tell the operator to start a new session file
  (rotate); the old file is kept.
- rotateSession retires a refused or unrecorded file without opening it (unrecordedAgentFile, identityRefused marker, retireRefusedAgentFile
  on the existing finishRetirement path); a mismatch found by the rotation's own open is retired through its catch. The new file gets a
  fresh id chosen by the Hub, so a forged file never gains an identity through recovery. An admitted open clears the marker.
- Never retired: a genuine file, a new file not created yet, main/work conversations; other open failures are rethrown.

## Evidence
- Fail-first (attempt-4 tree): verifier H1 rotation refused with the tamper message (logs/ff-a4-units.log).
- Fixed: t16 units 21/0 incl. the recovery guard (unrecorded retired with 0 opens of the old file; mismatch retired through its refused
  open; genuine/new/main not retired; agent_authority_unsupported rethrown): logs-t16d/units-t16.log.
