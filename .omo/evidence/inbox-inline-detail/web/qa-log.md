# Web 확인함 inline detail QA (2026-10-02)

Fixture: `bun test/fixtures/inbox-ui-server.ts` (127.0.0.1, random port, in-memory decisions, no gateway/OMO/production data).
Browser: owned headless Google Chrome via omowright `connectPipe` on a throwaway profile (removed afterwards).
Screenshots (same directory, not committed): `desktop-1440-inbox*.png`, `mobile-390-inbox-*.png`.

## Every item shows its question and choices inside the panel

Opening 확인함 lists six fixture items; DOM read after render:

| id | kind | question lines | live option buttons | read-only choice tags |
|---|---|---|---|---|
| q-live | live | 2 | 4 (MVP/전체 with descriptions, 영어/일본어) | 0 |
| q-stale | recheck (needs_review) | 2 | 0 | 4 (descriptions kept) |
| p-expired | permission (expired) | 0 (title + detail) | 0 | 4 (승인 · 항상 승인 · 거절 · 이유와 함께 거절) |
| s-resume | resume (expired ordinary) | 0 | 2 | 0 |
| c-submitted | submitted | 0 | 0 | 2 (예 · 아니오) + "내 답변: 예" |
| q-done | terminal (work completed) | 1 | 0 | 2 |

Before this change q-stale, p-expired, c-submitted and q-done rendered no question text or options at all.

## Clicking an item stays inside the inbox

Desktop and phone (390px, `position: fixed` full-screen panel): clicking the question line and a choice tag of q-stale
left `#inbox` open, `.app.inbox-open` set, conversation title unchanged, no `.approval.located` card and no new `.system`
line (which 원문 보기 would add with an empty history). `원문 보기` remains as the last, secondary button of each item.

## Submission through the existing contract

- q-live: picked MVP + 영어, pressed 답변 보내기 → one POST `/api/decisions/q-live/answer`
  `{expectedRevision: 1, submissionId: <uuid>, mode: "answer", response: {answers: {scope: {selected: ["MVP"]}, lang: {selected: ["영어"]}}}}`;
  item turned 전달 중 (revision 2) with "내 답변: MVP / 영어" and its choices now read-only. Server answer count: 1.
- s-resume: revision bumped server-side without an event (`/__qa/revise`), picked B안, pressed 답변하고 이어가기 → 409 with the
  latest decision; the item shows the conflict note, the lost draft as a reference and the three latest options unpicked.
  Server answer count still 1 (no duplicate, nothing fabricated).

## Checks

- `bunx tsc --noEmit` exit 0; `bun test test/unit` 352 pass / 0 fail (includes the new `originalChoices`/`questionTitle` test).
- No horizontal overflow on any item at 390px; CJK lines wrap at word boundaries (`word-break: keep-all`).
- Leftovers after the run: fixture process killed, browser closed, profile directory removed (`pgrep` empty).
