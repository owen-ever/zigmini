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

The 작업 상태 region (`web/workstatus.js`, after the user's reference reel) is drawn ONLY inside the
sidebar section between the conversation list and the profile block; nothing overlays or leaves it. A head
row (title + two corner-bracket HUD counters 진행 중 / 완료), one fixed 224x206 SVG drawing on a darker
`#1a1b1e` canvas (a MAIN publisher block with a 3x3 dot grid, a small ZIG/gateway hub with a dashed ring,
up to 9 work chips alternating left/right with curved links and coloured ports), then a caption pill
(latest change: title · state · relative time) and a dashed "+N" tag. Chips carry a per-work hue frame
(#a3acff, --warn, #4fd18b, #00a8fc, --text) and a state dot + monospace state word (never colour alone).
The drawing keeps its aspect ratio, so updates never resize the region or shift the page. Before this
connection's snapshot or while disconnected the drawing dims and the caption says it is checking. At
640px and below (sidebar hidden) the head Zig switches the screen to this region alone, scaled to the
width; its own Zig button, Esc or browser Back return to the chat. Desktop Zig click focuses the region.

## 6. Motion and interaction
Existing Zig liveness motion is unchanged: connected idle cycle 2000ms,
busy cycle 1000ms, transform-only, with reduced-motion handling.
Approved exception (user, 2026-10-03): the 작업 상태 drawing may move for real events only — a
packet travels a link (0.9s) and the chip frame pulses when that item's state/time changes, and the hub
ring turns slowly while anything runs. prefers-reduced-motion removes all of it.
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
