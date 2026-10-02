# Existing Zigmini web UI contract

## 1. Scope
Preserve the current chat UI, memo image controls and web presence reporting.
Import the previously accepted confirmation inbox without redesigning it.

## 2. Tokens
Use the existing `style.css` variables: `--bg-chat`, `--bg-card`, `--bg-input`,
`--bg-hover`, `--text`, `--muted`, `--accent`, `--ok`, `--warn`, `--danger`,
and `--border`. The font stack remains Pretendard/Noto Sans KR/system.

## 3. Layout
The chat retains its bounded scroll area. The memo remains an anchored,
resizable panel inside `messages-wrap`, constrained to the available width
and height. Text owns the remaining panel height; image controls do not
overlap the composer or resize handle.

## 4. Typography and spacing
Keep existing 12px panel labels, 14px memo text, 8/12px control spacing,
4px control radii and 8px panel radius. Korean labels must remain readable
at phone, tablet and desktop widths without clipping.

## 5. Components and states
Reuse `text-btn` buttons and the existing memo panel/textarea.
The image section has an add button, a 0/2 through 2/2 count, up to two
previews, and an explicit remove button per preview. Adding/saving disables
conflicting image actions. A third image is rejected with a visible reason.
Error text uses a live status region; retained images remain visible on failure.
The accepted inbox retains its header badge, independently scrolling panel,
decision revision and delivery states, keyboard focus containment and
responsive full-width phone layout. Memo and inbox controls coexist.
Every inbox item shows its question and choices inside the panel: a live or
resumable item as the answer form (option buttons carry their description as
12px `small` text), any other item under a 12px muted "원래 선택지" label as
read-only outlined tags (13px muted text, 12px description, the 1px #4e5058
4px-radius tag outline) that are never buttons. 원문 보기 stays a secondary
link; it is not required to read the question.

The 작업 상태 list (`web/workstatus.js`) shows the gateway's sessions and works in
gateway order (running first): in the sidebar between the conversation list and
the profile block, and as a full chat-area pane toggled by the head Zig avatar
(a native button; Esc or a second tap returns to the chat; the only way in on
phone widths where the sidebar is hidden). At most 9 rows; the rest is an
explicit, always-visible "+N개 더 있음" line. A row is an 8px state dot, a
one-line 13px title (14px in the pane) and an 11px meta line: a text state chip
(진행 중 / 입력 대기 / 대기 중 / 확인 중 / 쉬는 중 / 완료 / 실패 / 취소됨, never
color alone; tints follow the inbox chips, running uses `--ok` with #4fd18b
text), 세션 or 작업 · owner conversation, and a relative time. Before this
connection's snapshot, or while disconnected, the list says it is checking.

## 6. Motion and interaction
Existing Zig liveness motion is unchanged: connected idle cycle 2000ms,
busy cycle 1000ms, transform-only, with reduced-motion handling.
Memo image controls do not introduce decorative motion. File selection
uses the native picker; preview links open the authenticated original.

## 7. Accessibility
Use native buttons, named file input, descriptive image alternatives and
image-specific remove labels. Keyboard focus remains visible. Closing or
reopening the memo must not lose saved text or image references.

## 8. Verification and retained debt
Exercise empty/one/two/full/uploading/error/remove/reopen/remote-update states
at narrow and wide sizes. Preserve the existing theme and unrelated controls.
Existing broad application-script size is outside this feature; extract only
the memo concern into its own module as it is touched.
