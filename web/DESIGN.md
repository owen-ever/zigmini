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
The message viewport reserves a 64px right gutter outside its scroll area.
The existing 34px navigation buttons and their 20px right offset occupy this
gutter, with 10px clearance. All message kinds share this boundary, including
system notices. The message list remains the only vertical scroll owner.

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
below 1280px, 200px at 900px and below). The profile block is split in two halves. The left half shows the owner's nickname (double-click edits it:
Enter or leaving saves, Esc cancels); the gateway keeps it (`GET/PUT /api/profile`, `profile.updated`) and the
same name labels the user's chat messages, their avatar letter and the 작업 상태 user card. The right half shows the
agent's (gateway main) name with the Zig icon and the same editing (`agentName` in the same API; the gateway stores the default "지그" or "Zig" of its language once at first start, and the
name is never translated afterwards (bug 271); at most
20 display-width units, Hangul/CJK 2 and ASCII 1; a name too wide stays red and is not saved). The main session reads
the name at the start of each turn, and the 작업 상태 hub shows it when WebGL is unavailable. The conversation list keeps at least 140px; the 작업 상태 drawing shrinks before it does.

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
Security confirmation reuses the same inbox item, text buttons and inline delete
confirmation. Chat and inbox share the held identity. Pending, processing, sent,
cancelled, failed and unconfirmed states have text labels; only confirmed sent
uses `--ok`. Canonical values preserve whitespace and wrap at narrow widths.
Allowed values remain inside the existing security settings section. The list
uses 12px metadata, 8px spacing, 4px radii and existing border/muted tokens.
Loading, offline, empty, error, retry and busy states use live status regions.
Delete confirmation focuses the keep action and explains future-check effects.
Real desktop/mobile and light/dark QA is assigned to the integration lead.

Exercise empty/one/two/full/uploading/error/remove/reopen/remote-update states
at narrow and wide sizes. Preserve the existing theme and unrelated controls.
Existing broad application-script size is outside this feature; extract only
the memo concern into its own module as it is touched.

## 9. Message references (backlog 28, web)
A right-click on a stored message of the open conversation adds it at once as a tag in the reference tray above the
image tray (`web/reference.js`). Sources are the user's own messages (text, images or both; an image-only message reads
`[이미지 N장]`) and finished zigmini replies; a reply becomes a source only when its final text arrives (`message.final`).
Streaming, thinking-only, empty, system, progress and question/permission rows are never sources. The identity of a
source is its stored event seq (`data-ref-seq` on the row); nothing is copied into the draft. Each source row carries a
참조 button at the right of its head row (the `msg-tag` outline, shown on hover/focus-within and always where there is no
hover) as the keyboard route; the context-menu key on it does the same as a right-click.
At phone widths (640px and below), the reference button stays visible and both it and the remove control have
at least a 44px square hit area.
A tag is one 13px chip with the 1px #4e5058 4px-radius tag outline: the 11px muted role label (나 / zigmini), the text on
one clipped line (240px, ellipsis) with the full text as the chip's title, and a 참조 빼기 `icon-btn`. Chips are focusable
(Delete or Backspace removes; focus moves to the next chip, else the input) and keep the #a3acff focus ring. At most
four distinct messages; the same message again, a fifth, or a change during an image upload is refused with a 12px
muted note in the tray's live status region, which the next change clears.
Sending adds `data.references` (the seqs) beside `data.text`, which stays the user's typed text; a send with only
references is allowed; a web command (`/tts on` …) typed with references goes out as text instead of running locally.
Tags clear only when the socket accepted the send or another conversation is opened; an offline send leaves the draft
and the tags. The gateway forwards the tagged sources' images with the new attachments and admits at most four in one
message, so a send whose distinct referenced image names plus new attachments exceed four is refused before any upload
with the same kind of note, keeping the draft and tags. While attached images upload, the snapshot of conversation and
references taken at the start is what goes out, the chips are locked, and a failed upload keeps them.
File selection, paste and drop cannot add attachments during upload, so the attachment set cannot outgrow the
combined-image preflight while an upload response is pending.
A sent message shows the references it carried above its text as quotes: the 1px dashed #4e5058 4px-radius box,
12px muted, bold role label, one clipped line with the full text
as the title; reference text is set as DOM text only, never HTML. No new tokens or motion; autocomplete, IME, autocopy,
마지막 보냄 includes the reference count, including a reference-only send. ArrowUp still recalls typed text only,
as it already does for image-only messages.

## 10. Inline chat diagrams (180)
Only complete top-level, unindented triple-backtick `zigmini-diagram` fences
become diagrams. Invalid and unfinished fences retain the existing source view.
The figure uses `--bg-card`, `--bg-input`, `--border`, `--text` and `--muted`.
Native node text inherits the message font and stays selectable. Nodes use
8px/12px padding, a 4px radius and a 1px border; the figure uses an 8px radius.
Top-to-bottom levels use intrinsic max-content columns, 24px column gaps and
48px row gaps. A 24px right gutter carries edges that skip a level; their
horizontal segments stay in the row gaps, never through intermediate labels.
Labels never scale down or truncate, including at enlarged text.
The diagram viewport alone owns horizontal and vertical diagram scrolling,
bounded to the message width and 24rem height. The transcript retains normal
scroll chaining. At phone widths up to 640px, the figure leaves 48px on its right
for the existing transcript navigation buttons, keeping its source and scroll
controls clear without changing those buttons or other message layouts.
The viewport is a named keyboard-focusable region with a visible
text-colour focus outline. A native details/summary source foldout follows it,
with a 44px minimum summary target and selectable complete fence source.
The title and a native text list describe every directed edge for assistive
technology; SVG connectors are inert and hidden from it. Disconnected nodes
remain visible. No animation, network, remote fonts, new settings or exports.
Source foldouts retain their local open state across streaming updates.
Desktop/phone light/dark, enlarged text, source/copy and reference QA belong
to the parent integration lane; local unit checks do not claim visual approval.
