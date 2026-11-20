# Task 6 documentation handoff

CONFIRMED: `web/slash.js:72-89` contains the pure IME-confirm state. `web/app.js:2772-2816` connects it to the real input listeners. This follow-up made no product or test changes.

For the following writer, update the existing keyboard/slash-menu sections of `docs/manual.md` and `docs/manual.ko.md` together. The implementation scope is bug 298 only. CHANGELOG Unreleased and patch note 298 should say fixed, awaiting deployment; do not reserve a release version.

English behavior summary:

When the slash menu is open, Enter or Tab that confirms an IME composition does not select a command or send the message. A separate Enter or Tab selects the highlighted command once. Arrow keys, Escape, Shift+Enter, pointer selection, the file picker and message recall keep their existing behavior.

Korean behavior summary:

슬래시 메뉴가 열려 있을 때 한글 조합을 확정하는 Enter나 Tab은 명령을 선택하거나 메시지를 보내지 않습니다. 다음 별도 Enter나 Tab은 강조된 명령을 한 번 선택합니다. 화살표, Escape, Shift+Enter, 마우스 선택, 파일 선택기와 이전 메시지 불러오기는 기존대로 동작합니다.

Do not describe this as a new policy for normal messages. A plain message with no slash-menu ownership still uses the existing send path. Do not claim a timer, an IME timeout, live Safari testing, a new light theme, model-policy changes, or a successful real model response.

Evidence: `actual-dom-events.json`, `actual-surface-matrix.json`, `task-6-happy.json`, `task-6-failure.json`, `followup-cleanup.json`. Earlier default-startup failure and observation gaps remain in `task-6-blocked.json`, `recovery-cleanup.json` and `history/`.

No documentation, CHANGELOG, release note, commit, push, merge or deployment was performed by this producer.
