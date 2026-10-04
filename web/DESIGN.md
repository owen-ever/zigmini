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
Every item except one in transit (전달 중) has a neutral 삭제 button before 원문 보기. It opens an inline
confirmation inside the item (no dialog), focused on 그대로 두기: a danger 삭제 for an answered or ended item, and
for a question that still waits a danger-outlined box saying the asker is told it was cancelled and may continue
without an answer or stop, with a danger 질문 취소하고 삭제.

There is no left rail (removed 2026-10-04 at the user's request); the sidebar is 512px wide (240 + the
former 72px rail, widened by 200px on 2026-10-04 for the 작업 상태 drawing; 312px while the 확인함 panel is open
below 1280px, 200px at 900px and below). The profile block shows the owner's nickname (double-click edits it:
Enter or leaving saves, Esc cancels); the gateway keeps it (`GET/PUT /api/profile`, `profile.updated`) and the
same name labels the user's chat messages, their avatar letter and the 작업 상태 user card. The conversation list keeps at least 140px; the 작업 상태 drawing shrinks before it does.

The 작업 상태 region (`web/workstatus.js`, after the user's reference reel) is drawn ONLY inside the
sidebar section between the conversation list and the profile block; nothing overlays or leaves it. A head
row (title + one hide/show chevron button at the right: hiding slides the rest down behind the profile block in
220ms, or at once with reduced motion, until only the head row is left and the conversation list takes the freed
height; a hidden drawing does not move; the choice is kept in `localStorage` `zgw.workStatus.folded`; the phone's
full-screen view always shows everything and has no fold button), one fixed 488x400 SVG drawing on a dark
space canvas (the user's card "<nickname> / 사용자" with a 3x3 dot grid on top, fixed and never a slot; the Zig
hub (r 62) is the main session, drawn by `web/workstatus-gl.js` as a WebGL particle formation of the profile icon with
two orbit rings and faint stars, shown by motion only (see 6); without WebGL the SVG hub with its dashed ring stays,
SIX fixed work slots in three rows left/right of the hub, 148x92 glass cards with glowing hue frames, dotted
curved links and coloured ports), then a caption pill (latest change: title · state · relative time) and a dashed "+N 대기" tag for
started works waiting for a slot. The gateway owns the slots (shared with the app): a work keeps its slot
until it has finished and the user clicks it (Enter/Space on focus), which empties the slot; a new work
takes the lowest empty slot in start order. Unfinished cards never clear. An empty slot is a dashed box
reading "빈 칸". A work waiting between turns on its sub-tasks (gateway `waitingFor: "children"`) reads
"하위 작업 대기"; the gateway already holds its short running/unknown flips as that one state. A card shows its title on two lines, the state and the relative time (finished: "· 눌러
비우기"); hovering or focusing it shows the full title in a tooltip kept inside the region.
Cards carry a per-work hue frame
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
ring turns slowly while anything runs. Added 2026-10-04 (user): the hub shoots a small glowing dot along
the link of every RUNNING card (never finished or empty slots) and a ripple opens where it lands; one shot
per card every 2.4s, several running cards taking turns (card k of n offset by k/n of the period), drawn
with SVG SMIL. Added 2026-10-04 (user): when main publishes a work's report to the user (the work's
`reported` event seq rises; observations never count), a warm #ffcf5c diamond travels from that work's card
into the hub (1s, warm hub flash). When the user sends main a message (a live `message.user` event of the
`main` conversation), a light #e3e8ff chevron runs down the feed line from the user card into Zig (0.8s,
light hub flash). The drawing keeps one <svg> whose layers are redrawn, so these signals survive updates. A report of a work waiting for a slot rises into the hub from below the drawing, where
"+N 대기" sits. A first render never replays reports. A change of the main session pulses the hub only.
Particle hub (user, 2026-10-04, confirmed in the design preview `test/preview/work-status-server.ts`): about 3200
particles sampled from `zigmini-profile.svg` gather into the icon (1.8s, only for a viewer). While main works they
shimmer and the two orbit rings turn clearly (bright arcs travel with them); when main is idle every particle and
ring stands completely still. A signal reaching Zig makes the formation flare outward in the signal's tint and
gather again. Every signal (shot, report, user message) is a comet: its head and a seven-particle tail that shrinks
and fades, 28ms apart. Running links flow (dash offset). The render loop runs only while the region is shown, the
page is visible, the canvas is on screen and something moves; steady motion is capped at 30fps; otherwise one still
frame is drawn. three.js 0.186.1 (MIT) is vendored as a subset bundle (`web/vendor/three.points.min.js`).
prefers-reduced-motion removes all of it (the formation is drawn still).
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
