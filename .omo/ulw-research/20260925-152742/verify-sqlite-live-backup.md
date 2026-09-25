# verify-sqlite-live-backup
Claim: a JARVIS state DB in WAL mode can be exported consistently while the gateway keeps writing, via VACUUM INTO (no stop needed, unlike the user's OpenClaw procedure).
Code: writer thread inserting continuously into WAL db; reader runs `VACUUM INTO snapN.db` 3x; each snapshot checked with pragma integrity_check.
Output: sqlite 3.53.4, python 3.14.3; writer rows at end 31419; snapshots (i,rows,integrity,bytes): [(0, 13996, 'ok', 3203072), (1, 19289, 'ok', 4411392), (2, 25236, 'ok', 5763072)]
Verdict: CONFIRMED
