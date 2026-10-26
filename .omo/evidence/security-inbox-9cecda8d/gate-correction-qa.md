# Gate correction QA

The parent exercised the corrected source through the actual isolated gateway,
native host and fake provider. No production process, real phone or live
provider was used. The QA command enabled
`ZGW_SECURITY_QA_RECEIPT_FAILURE=1` in the existing fixture.

The fixture installed a SQLite trigger before starting its owned gateway. Only
receipt-bearing hold updates failed. A normal control restart removed the
trigger while that gateway was stopped and counted the pending marker rows
before recovery. No other process opened a running gateway's database.

Aside CLI was sufficient for this delta. The parent opened one owned tab,
typed in the real composer, clicked the actual buttons and read each new
snapshot. The natural viewport was 1440 x 900 CSS pixels with device scale 2.
No viewport, media, user-tab, cookie or browser-setting change was required.

| Action | Observed result | Local artifact |
| --- | --- | --- |
| Submit a quoted path followed by an independently quoted address on the same line | Two complete canonical values, no intervening explanation, provider count 0 | `gate-quoted-values.png` |
| Submit an unquoted path followed by an independently quoted address on another line | The same two separate exact values; second hold has its own identity | `gate-receipt-failed.png` shows this second card still pending |
| Approve the first hold with the receipt-write trigger active | `failed/state_persist_failed`, remembered=true, two exact allowed values, provider count 0; original restored to the empty composer | `gate-receipt-failed.png` |
| Cancel the other hold | cancelled, no new registration or provider request; first hold's restored composer remains intact | Live snapshot and `gate-after-restart.png` |
| Restart the isolated gateway and remove the trigger while stopped | Pending marker rows 0, provider count still 0, first hold remains failed, both exact allowed values persist | `gate-after-restart.png` |
| Send the remembered address alone in a new message | No additional hold; one completed turn and provider count 1 | `gate-independent-reuse.png` |
| Send the remembered path alone in a new message | No additional hold; another completed turn and provider count 2 | `gate-independent-reuse.png` |
| Submit and approve a new, not-yet-allowed value after the trigger is removed | pending -> sent, remembered=true, exactly one new provider call (total 3) | `gate-normal-approval.png` |

The parent read all five actual PNGs. The failed state has no sent claim or
approval controls; the successful positive control shows delivery and
remembering in green. Values and controls remain readable. The new backend
unit regression separately checks the real Hub and Store before recovery,
after recovery and after a Store reopen; its final expected counts are all 0.

The original 19-row web/Android QA remains applicable to unchanged client
source. These rows add the precise storage-failure and canonical-boundary
scenarios missed by the first review; they do not relabel the earlier QA.

`gate-correction-qa.json` records the observed counts and statuses without raw
fixture values. The owned tab count was confirmed as 0, the observation socket
was closed, and normal shutdown was requested for the owned fixture. The final
cleanup receipt is recorded in `verification.md`.
