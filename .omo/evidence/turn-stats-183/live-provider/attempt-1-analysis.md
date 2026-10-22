# First subscription attempt

Preserved receipt: `attempt-1.json`.
Monitor `mon_5HV04A8J2PAH17X7` ended with exit 1. The actual assistant ended with
`stopReason=error`, finite category `authentication`, no content blocks and
reported output usage 0. The probe then reached its 120-second missing-statistics
timeout. This is not a TPS success or evidence of a zero-valued statistic.

The first probe version retained the SDK budget event only on complete success.
Therefore this receipt does not establish the SDK query count or exact
authentication subcategory. One of the three allowed attempts is conservatively
consumed; the two remaining attempts were not automatically executed.

Offline inspection through the existing native in-memory credential helper
found one OAuth-token slot, an unexpired stored expiration and no current rate
block. These local metadata checks do not establish that the provider accepts
the token. No credential value was printed or written back. No token refresh,
login, quota reset, account mutation or provider request was performed during
this inspection. The exact external authentication cause remains unconfirmed.

The probe now retains an observed SDK budget event even if later checks fail,
records finite authentication subcategories, and rejects an error assistant
without claiming transport success. The first receipt stays unchanged.

Cleanup completed in finally; a process-name check found no remaining
`check-turn-stats`, owned inbox or contract process. The immutable candidate
was not modified. Other final checks continue independently.
