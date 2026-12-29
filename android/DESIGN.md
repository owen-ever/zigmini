# zigmini Android design system

Extracted from the shipped app (`app/src/main/kotlin/dev/zigmini/app/ui/Theme.kt`, `Screens.kt`, `Images.kt`). This is the
contract for every screen change: use the tokens and primitives below, extend this file first when something new is needed,
and keep the current look. No redesign.

## 1. Atmosphere

A dark Discord-style chat with the Mac's web zig: one conversation, the mascot in the header, pill buttons, and
cards that sit on a slightly darker surface. Dense but calm; status is shown with small colored chips, never with dialogs.
The signature is the Zig mascot in the header. It stands still; the pill beside it says how the connection is.

## 2. Color (`Zig` object, Theme.kt)

| Token | Hex | Usage |
|---|---|---|
| `Zig.bg` | `#313338` | Screen background, header |
| `Zig.card` | `#2B2D31` | Cards, memo panel, slash menu, inbox items (Material `surface`) |
| `Zig.input` | `#383A40` | Composer, text fields, quiet pill buttons (Material `surfaceVariant`) |
| `Zig.deep` | `#1E1F22` | Divider lines, code/detail blocks, image placeholders, status boxes |
| `Zig.highlight` | `#404249` | The active row of a list menu (web `.slash-item.active`) |
| `Zig.text` | `#DBDEE1` | Body text |
| `Zig.muted` | `#949BA4` | Secondary text, timestamps, tags, notes |
| `Zig.accent` | `#5865F2` | Primary action (send, open inbox from a card, selected choice) |
| `Zig.botName` | `#A3ACFF` | zigmini's name, text links (원문 보기, 전체 보기) |
| `Zig.ok` | `#23A55A` | Positive: connected chip, approve, 예, user avatar, TTS on, copied |
| `Zig.warn` | `#F0B232` | Attention: pairing code, open card stripe, 확인 필요 chip, inline code, STT busy |
| `Zig.danger` | `#DA373C` | Destructive/negative: deny, 아니오, 중단, recording, badge, disconnected chip |
| `Zig.neutral` | `#4E5058` | Borders, neutral pill buttons, resolved card stripe |
| `Zig.errorText` | `#F38B8D` | Error/notice text |

Rules: `Color.White` only as text on a filled pill/chip/avatar and `Color.Black.copy(alpha = 0.6..0.65)` only as the scrim
behind an overlay icon on a photo. Disabled pills are the same color at `alpha = 0.4` (PillButton). Never add a literal
color in a screen; add a token here first.

### Send mode colors (`ZigSend` object, Theme.kt)

Ultra send and Swarm send (improvement 696) carry the moving glass of the approved send button mockup (work 270511de:
big waves, the deeper violet, a little see-through, a bent rim). These tokens are for `ui/SendModes.kt` only; no other
screen uses them. The colours of the water are in the layer table of `ui/SendModeWaves.kt` (`WAVE_LAYERS`), the one
file that owns the waves.

| Token | Hex | Usage |
|---|---|---|
| `ZigSend.rainbow` | `#FF3D6E` `#FF9A3D` `#FFE14D` `#4DFFA1` `#3DC8FF` `#8A6BFF` `#FF5CE1`, closed with the first | The turning ring of Ultra send |
| `ZigSend.rainbowSoft` | `#FFB3DC` `#FFF5AD` `#FFFFB3` `#B3FFF9` `#B3FFFF` `#E6CDFF` `#FFC8FF`, closed with the first | The soft ring of Ultra send: a band of 4dp along the rim, blurred by 4dp, at 55%, 40 degrees ahead of the ring |
| `ZigSend.ultraMat` | `#6832F0` at 32%, `#4C1CCE` at 38% | The clear glass of Ultra send, top to bottom |
| `ZigSend.ultraCore` | `#38149A` at 90%, `#280C74` at 92% | The dense middle of Ultra send behind its icon and name |
| `ZigSend.ultraText`, `ZigSend.light` | `#FFFFFF` | Label and icon of Ultra send; its highlight spot (12%), top highlight (50% to 0) and inner line (30%) |
| `ZigSend.swarmMat` | `#BE162A` at 34%, `#7A0816` at 42% | The clear glass of Swarm send, top to bottom |
| `ZigSend.swarmCore` | `#32050C` at 84%, `#1A0206` at 89% | The dense middle of Swarm send behind its icon and name |
| `ZigSend.swarmGlow` | `#E2162A`, up to 68% | The red glow from below, over the water |
| `ZigSend.swarmText` | `#FFE6E3` | Label and icon of Swarm send |
| `ZigSend.swarmLine`, `ZigSend.swarmSheen` | `#FF6E68` at 34%, `#FFB0A8` | Inner line; top highlight (62% to 0) and highlight spot |
| `ZigSend.ultraTagLine`, `ultraTagIcon`, `ultraTagName` | `#8F7FD6`, `#FFC2EA`, `#FF9DB5` `#FFE08A` `#8DFFC4` `#8FDCFF` `#C9B8FF` | The Ultra tag: outline, icon, gradient of the name |
| `ZigSend.swarmTagLine`, `swarmTagFill`, `swarmTagText` | `#6D1620`, `#1A0507`, `#FF9D97` | The Swarm tag: outline, fill, icon and name |
| `ZigSend.shadow` | `#000000` | The mockup's two soft shadows under a pill: 14dp down with a blur of 17dp at 34% (Swarm 50%), and 2dp down with a blur of 3dp at 22% (Swarm 30%) |
| `WAVE_LAYERS` (`ui/SendModeWaves.kt`) | Ultra: `#683AE8` 62% to `#5026C4` 18%, `#14044A` 74% to `#100240` 52%, `#882ED6` 48% to `#6822C0` 12%, pressed `#8054F0` 20% to `#6E46E6` 4%. Swarm: `#BA0E20` 58% to `#8C0816` 34%, `#280208` 84% to `#180004` 64%, `#CE2628` 28% to `#B0101E` 10%, pressed `#D63C38` 10% to `#CE1426` 3% | The four layers of water, each from its surface down |

The glass is clear at the rim and dense behind the words. The messages behind a pill show through the clear part, and
the water moves over the dense part, so `SendModeLookTest` computes the label's worst contrast from the drawing's own
rules (glass, dense middle, every layer of water at every moment of the clock, glow, soft ring in each of its colours, highlight spot) over white, black,
`bg`, `deep` and `accent`. It must stay at 4.5:1 or more.

## 3. Typography (Pretendard, or the font picked on the gateway; `FontFamily.Monospace` for code, details and command names)

`ui/Fonts.kt` is the one place that builds a font family, and only `ZigTheme` gives it to the text styles. A text sets its
size and weight and inherits the font; a `TextStyle` built from scratch takes `LocalTextStyle.current.fontFamily`. Never name
a font in a screen, except `FontFamily.Monospace` and the font sample of the settings.

- Default: Pretendard 1.3.9 (`res/font/pretendard_variable.ttf`, unmodified; its licence is `assets/licenses/Pretendard-OFL.txt`).
- A letter that the picked font lacks comes from Pretendard, then from the phone's fonts. Android 8 and 9 have no way to
  name a second font, so there the phone's fonts fill in at once.
- A variable font uses its own weight range; Android emboldens a font with one weight.
- Text never waits for a font: it stays in the font before it while a file loads, and a file that Android cannot open
  leaves the default.

| Role | Size | Weight | Line height |
|---|---|---|---|
| Pairing code | 44sp | ExtraBold, letterSpacing 8sp | - |
| Screen title (등록, 확인함) | 20sp | Bold | - |
| Item title (inbox) | 16sp | Bold | - |
| Message body, names, hints on the pairing screen | 15sp | Normal / SemiBold for names | 22sp body |
| Pill label, question header, PTT label, link buttons | 14sp | SemiBold | - |
| Secondary text, notes, system lines, code/detail blocks | 13sp | Normal | 19sp |
| Meta (time, counters, menu description, provider header) | 12sp | Normal / Bold for group headers | - |
| Tags and status chips | 11sp | SemiBold (chips) / Normal (outline tags) | - |

## 4. Spacing, shape, size

4dp grid: `2, 4, 6, 8, 10, 12, 16, 24, 48`. Screen edge padding 12dp (header, message rows, composer, inbox list,
overlays); 24dp on the pairing screen. Card inner padding 12dp, overlay panel inner padding 10dp, composer inner 6dp.
Gaps: 6dp inside a row of controls, 8dp between pills, 10dp between inbox items.

Corner radii: 4dp tags and code blocks, 6dp pills, cards, thumbnails and menu rows, 8dp composer, memo panel, slash menu
and chat images, 10dp status chips, `CircleShape` avatars, badges, nav and overlay icon buttons and send mode pills. Borders
are always `1.dp, Zig.neutral`, except the send mode tags and pills, which have their own lines. Dividers are a 1dp
`Zig.deep` line.

Fixed sizes: avatar column 36dp (face image 30dp), nav button 40dp, thumbnail 64dp with a 22dp remove button, overlay
icon button 34dp, memo text field filling the chat area, chat image max width 280dp (220dp for user photos), slash menu max height
280dp with its command name capped at 200dp, model picker max width 200dp, table column max width 220dp, send mode pill
44dp high in a 48dp touch row with an 18dp icon.

## 5. Components (Screens.kt unless noted)

- **PillButton** (`label, color, enabled, singleLine, description, trailing`): the only button. Rounded 6dp, 12x6dp
  padding, white 14sp SemiBold label; an optional description sits under the label at 12sp white 85% (a question
  option's explanation). Color says the role: accent primary, ok positive, danger negative, neutral quiet,
  input for header toggles. Disabled = 40% alpha.
- **OutlineTag**: 11sp muted text in a 1dp neutral 4dp-rounded outline; message kind (음성, 권한 요청), inbox kind/state,
  slash menu source (스킬 / 명령 / 템플릿).
- **ChoiceTag**: a choice that can only be read: 13sp muted label and optional 12sp muted description in the same
  1dp neutral 4dp-rounded outline with 8x2dp padding. Never a button; used for an inbox item's 원래 선택지.
- **Status chip**: 11sp SemiBold white text on `ok`/`danger`/`accent`/`warn`, 10dp radius, 8x2dp padding.
- **App version screen**: long-press the header connection chip, online or offline, to replace the chat with a local
  version screen. A normal tap does nothing. Reuse the 20sp screen title, neutral 닫기 PillButton, 1dp deep divider
  and a card with 12dp edge/inner padding and 8dp gaps. Show the installed build's versionName and versionCode with
  12sp muted labels and 15sp text values. Close and system Back restore the prior chat draft and scroll position;
  no server request, extra settings, new color, or transition animation. The chip exposes the 앱 버전 보기
  accessibility long-click action. Tags: `connection-status`, `app-version`, `app-version-name`,
  `app-version-code`, `app-version-close`.
- **Connection screen versions** (improvement 114): a normal tap on the connection chip opens the gateway connection
  screen; above its 닫기 button a card in the same style shows 앱 버전 as `versionName (versionCode)` and 게이트웨이 버전
  (`current` of `/api/update/status`, or 알 수 없음). The long-press version screen stays. Tags: `gateways-version`,
  `gateways-app-version`, `gateways-gateway-version`.
- **Accounts notice** (`ui/AccountsSettings.kt`, plan web-onboarding-login todo 9): the description line of the "Model
  accounts" entry on the connection screen, never a row in the chat header (work c9818246 removed that row: it took screen
  space while chat still worked). An account that must sign in again shows "Sign in again: <names>" (known providers by their
  model picker label); else a gateway whose status says not ready shows "Sign in to a model account". None for an older
  gateway, an unknown state or an engine without account commands.
- **Model accounts screen**: the connection screen lists a full-width "Model accounts" PillButton between the manual and the
  security settings (tag `settings-accounts`; accent with the notice text as its description while a sign-in is needed,
  neutral otherwise; left out when the gateway has no accounts routes). The button opens a full screen
  built like the app version screen: 20sp title, neutral Close pill, 1dp deep divider, then a scrolling column with 12dp
  padding and 8dp gaps. One `card` per provider the phone can sign in to: short label (15sp SemiBold) over the gateway's
  name (12sp muted), a status chip (`ok` signed in, `warn` needs sign-in, OutlineTag for not signed in), one row per account
  with a "Sign in again" pill (accent when needed), and "Sign in" or "Add account". A running sign-in shows inside its card
  as a `deep` 4dp box: the step list, an accent "Open the sign-in page" pill, the engine's prompt as it is, a paste field,
  Send and Cancel. "Other providers (N)" (input pill with a ▼/▲ glyph) unfolds API key rows and the other sign-in methods as
  6dp `card` rows.
  Every limit is a visible 12sp muted help line: the Mac-only actions under the title, the link rule above the key rows, and
  the reason on each row without a phone method. A key field is masked; a key and a pasted value use a plain `remember`
  (never saved state) and leave the field when sent. No dialog, no new color, no animation.
  Tags: `accounts-screen`, `accounts-close`, `accounts-help-manage`, `account-provider-<id>`, `account-state-<id>`,
  `account-row-<id>-<name>`, `account-again-<id>-<name>`, `account-sign-in-<id>`, `account-login`, `account-login-open`,
  `account-login-field`, `account-login-submit`, `account-login-cancel`, `accounts-other-toggle`, `accounts-help-key-link`,
  `account-key-<id>`, `account-key-open-<id>`, `account-key-field`, `account-key-save`, `account-help-<id>`.
- **Font choice** (`ui/FontSettings.kt`, work 2818469f): directly under the language choice, in the same look: title, 12sp
  muted summary, info button, then one full-width PillButton per font, "Pretendard (default)" first. The font in use is
  `accent`, says "In use" as its description and is `selected` for a screen reader; the font being looked at is `neutral`;
  the others are `input`. A tap picks nothing: it opens a `deep` 4dp box with a 15sp/22sp sample in that font, regular and
  Bold, over an accent "Use this font" pill, which the font in use does not have. The box says when the font is loading, and
  a font that cannot be shown has an `errorText` line and a "Try again" pill. A 12sp muted line says that fonts are added and deleted
  in the web settings. Left out when the gateway has no fonts route. Tags: `setting-font`, `font-default`, `font-<id>`,
  `font-sample`, `font-sample-text`, `font-use`, `font-loading`, `font-failed`, `font-retry`, `font-web-note`.
- **CountBadge**: 12sp Bold white on `danger` circle, min 20dp; `99+` cap.
- **Avatar**: 36dp circle, one-letter label; `ok` for the user, `accent` for zigmini.
- **HeadAvatar**: the 30dp mascot in the middle of its 36dp column, see Motion.
- **Text field**: `OutlinedTextField` with `fieldColors()` (input background, accent focus border, neutral border).
- **MessageRow**: avatar + name/time/tag line + body; 12x6dp padding.
- **Unconfirmed text** (`ui/OutboxRows.kt`, bug 717): a sent text the gateway has not confirmed is a user MessageRow after
  the stored messages, with its state as the OutlineTag: Sending, Not delivered or Delivery unknown. The last two add
  "Send again" (accent) and "Remove" (neutral) pills 4dp under the text. The row leaves when the stored message or the
  receipt arrives; until then the phone keeps it, and it is back in the same state after the app was closed. Tags: `outbox-<id>`, `outbox-resend-<id>`, `outbox-discard-<id>`.
- **ActionCard**: card with a 4dp stripe (`warn` open, `neutral` resolved), title, monospace detail block on `deep`,
  deadline line, answer controls, `CardGateNote`.
- **Composer**: `input` surface, 8dp radius; optional attachment strip of 64dp thumbnails, input row (쪽지 pill, field,
  전송), control row (📎, PTT bar, 취소/중단).
- **Overlay panel** (MemoPanel, SlashMenu): MemoPanel fills the chat area and, while open, hides the composer and the
  "새 앱 버전" row (닫기 pill or Back closes it); SlashMenu is anchored to the bottom of the chat area;
  `card` background, 1dp neutral border, 8dp radius, 12dp outer margin, 10dp (memo) / 4dp (menu) inner padding.
- **SlashMenu**: a list of `/name` (monospace 13sp text), one-line description (12sp muted, ellipsis), source
  OutlineTag; the active row on `highlight`; a 12sp muted note for loading / failure (with a 다시 시도 pill) / no match.
- **PhotoTile**: 64dp 6dp-rounded thumbnail with a 22dp ✕ button top-right on a 65% black circle; a pending upload shows
  "올리는 중" on a 60% black scrim instead of the button. Used by the composer attachments and the memo photos.
- **DropdownMenu** (model picker): Material 3 defaults with 12sp Bold muted provider headers.
- **NavButton**: 40dp circle, `input` at 92% alpha, neutral border, ▲/▼ glyph.
- **Send mode pills** (`ui/SendModes.kt`, improvement 696, after the approved send button mockup): "Ultra send" above
  "Swarm send", right-aligned over the bottom end of the chat area, their right edge on the send button's (18dp from the
  screen edge: the composer's 12dp margin and 6dp inner padding). Each is a 44dp-high pill with a full radius inside a
  48dp touch row, 10dp apart as seen and 8dp above the composer block: an 18dp icon (the mockup's bolt for Ultra, a
  centre with six points for Swarm), 10dp, the name at 14sp SemiBold on one line. A phone has no shortcuts, so the
  pills show none.
  The inside of a pill is the approved moving glass (work 270511de), from the bottom up; 1 px of the mockup is 1 dp:
  1. Android 13 and newer only (`ui/SendModeGlass.kt`, chosen by `sendGlassOf(sdk)`): the messages behind the pill,
     blurred by 1.5dp, with 1.7 times the colour, and bent at the rim like the web's lens (`lensMap` of
     `web/sendmode.js`: a 6dp edge, displacement 46dp). The message area is recorded into a graphics layer while a pill
     is present, on the page colour `Zig.bg` (the area has no background of its own, and a clear recording would show
     the untouched messages through the bent copy), and drawn again inside the pill, in a layer of its own with a
     `RuntimeShader` render effect. That layer is as large as the pill, without a margin, and cut to it. No library is
     added. Older versions leave this part out and show the messages through the glass as they are.
  2. The clear glass over the whole pill (`ultraMat`, `swarmMat`).
  3. The dense middle behind the icon and the name (`ultraCore`, `swarmCore`): 7dp in from the sides and 6dp from the
     top and the bottom, with 8dp corners and an edge blurred by 4dp like the mockup's `blur(4px)` (`coreAlphaAt`: half
     at the edge and a smooth fall to each side, no step to see). The mockup's middle has round ends (16dp); with them
     the corners of the name's box at the largest text size lie outside it, and under the soft ring of Ultra send the
     name drops to 3.2:1 over a white message (4.1:1 with 12dp corners). 8dp corners keep 4.5:1. The middle is a small
     picture painted once, pixel by pixel, from that one rule and drawn straight onto the glass, without a layer: its
     two ends as they are and its one middle column stretched, so a pill that widens paints nothing again.
  4. The water (`ui/SendModeWaves.kt`) as one group at 80%, full inside 66% of the pill's half size and down to 40%
     at the rim. Each wave is one picture: its whole surface with its colours, one period wider than the pill at its
     widest, painted once into a layer of its own and then only moved. No picture is one period that repeats, because
     the joint shows as a faint line. The 80% and the soft edge belong to the group's one layer; no single wave has a
     clip or a mask.
  5. The light: Ultra send has a 2dp rainbow ring and a soft ring (`ringSoftAlpha`: a band of 4dp along the rim,
     blurred by 4dp, at 55%, in the brighter rainbow, 40 degrees ahead). Both start at the top like the mockup's conic
     gradient; a sweep gradient starts at the right, so it is turned back by 90 degrees. The soft ring is its turning
     colours cut down to a picture of its band, inside the ring's own offscreen layer; the ring is one stroke along the
     outline. Swarm send has a red glow from below. Both have a soft highlight spot near the top left, a light top edge
     and a thin line along the edge, which the ring of Ultra send covers.
  Under a pill lie the mockup's two shadows (`pillShadeAlpha`), as one picture that is drawn outside the pill only, as a
  CSS shadow is. The picture has a layer of its own that reaches as far as the shadow does (`shadeRoom`): on
  Android 8 it ended in a grey box at the edge of the pill's own layer. The three soft pictures (dense middle, band of the soft ring, shadow) are painted once for each pill
  from `softEdge`, one pixel for each dp (one for every 2dp of the shadow), and work on every Android version the app supports.
  `ui/SendModeWaves.kt` is the only owner of the water: its layer table, its clock, the switch that stops it and its
  drawing. Another way to produce the waves replaces that file only.
  They show while core `offeredModes` offers a mode and the send button itself would send: the draft holds words and
  does not start with "/", neither the slash menu nor the Mac file sheet is open, the memo is closed, no session change
  and no upload runs, attached documents are ready, and the conversation's commands list the skill, each mode on its
  own. A gateway that did not answer `sendModes` in its snapshot would drop the mode, so it gets none and is not asked
  for the commands. The commands are asked for when a draft first holds words; a list that could not be read offers
  nothing and is asked for again with the next draft. A chat area shorter than the stack (54dp per pill) shows none, so
  the pills never reach the header or a row of the composer block.
  A tap sends the draft through the send button's own send, with the mode beside the unchanged text (`input.text`
  `mode`); main then starts a new work with it. A send that is not taken keeps the draft. A refusal of the gateway
  (`invalid_send_mode`, `send_mode_unavailable`) is an `error` event and shows like any other send error: the chat's
  error line, and a held document submission is released with its code. A long press shows the mode's help above the
  pills in the work status bubble style (`card`, 1dp `neutral`, 6dp corners, 10dp padding, 13sp `text`, at most 280dp
  wide); a tap on it, the same long press or a send puts it away. Tags: `send-modes`, `send-mode-ultra`,
  `send-mode-swarm`, `send-mode-help`.
- **Send mode tag**: in the head of a message that was sent with a mode, after the voice tag: the pill's icon at 12dp
  and "Ultra" or "Swarm" at 11sp SemiBold in a 4dp-rounded 1dp outline with 4dp side padding (Ultra: `ultraTagLine`
  outline and a gradient name; Swarm: `swarmTagFill` with a `swarmTagLine` outline). The mode is read from the message's
  stored `mode` field only (core `sendModeOf`), so history shows it too. A skill command the user typed is no mode
  send: it stays as typed and gets no tag. Tags: `send-mode-tag-ultra`, `send-mode-tag-swarm`.
- **Inbox item**: card with tag row, work label (`botName` 13sp SemiBold), title, folded detail, times, reason, form,
  failure line, action row. The question and its choices always read inside the item: a live or resumable item shows
  the form (question header 14sp SemiBold, option pills with descriptions), every other item shows 원래 선택지 (12sp
  muted SemiBold label, the same question headers, ChoiceTags). 원문 보기 is a secondary link, never the way to see
  the question.
- **Inbox delete**: a neutral 삭제 pill under every item except one in transit (전달 중). It opens an inline
  confirmation, never a dialog: "확인함에서 지웁니다. 질문과 답변 기록은 남습니다." with a danger 삭제 for an answered or ended
  item, and for a question that still waits a danger-outlined box saying the asker is told it was cancelled and may go
  on without an answer or stop, with 질문 취소하고 삭제. 그대로 두기 closes it. No swipe gesture.
- **Notice line**: 13sp `errorText` text across the width, tap to dismiss.
- **Links in texts** (`ui/LinkedText.kt`, found by `inline` in `ui/Theme.kt`, the address rules in core `Links.kt`): web
  addresses in the user's messages, in answers and their tables, in short notices, in question cards and in the manual are
  `botName` and underlined. On a filled option pill a link keeps the pill's white, because `botName` is not readable there. A
  tap on the letters opens the address in the phone's browser through Compose's `UriHandler`, like a tapped chat image. Only
  `http`, `https` and `www.` addresses become links; code, file paths, a permission card's command and other schemes stay text.
  A link to a section of the same text (`[text](#section)`) shows only its words, because the app has no jump to a section.
  The tap is only watched, as in a diagram, so a long press, a drag, the left swipe and a tap that stops a moving list work on
  a link as on any other text. TalkBack finds the link inside its message.
- **MarkdownTable** (`ui/Tables.kt`, recognised by `ui/Markdown.kt`): a Markdown table inside a zigmini answer. A table is a
  header row with at least one `|`, a delimiter row with the same number of cells (`---`, `:--`, `:-:` or `--:` per column,
  outer pipes optional) and the pipe rows after it until a blank line, a line without a pipe or a code fence; `\|` is a
  literal pipe, a short row is padded and a long row cut to the header's cells. Pipes in ordinary text, inside a fenced
  block, a header without its delimiter row or a delimiter with another cell count stay text, exactly as before. Every
  cell is its own selectable message-body text (15sp / 22sp, inline bold and code work) with 8x4dp padding, aligned as its
  column says; the header row is SemiBold on `deep`; cell lines are 1dp `neutral` inside a 1dp `neutral` 4dp-rounded
  frame. A column is as wide as its widest cell up to the 220dp cap, longer content wraps inside the cell, and all cells
  of a row share the row's height (the table draws the grid, so a short cell never breaks a line). The table keeps its
  content width: wider than the message body it scrolls sideways inside the answer, 6dp above and below, and never
  widens the chat list, which stays the only vertical scroller; a long press still selects and auto-copies across cells
  and the text around the table. Tags: `md-table` (the scrolling viewport), `md-table-grid`, `md-table-header`,
  `md-table-cell`. The streaming cursor is not table input: it follows the last text block or appears below a final table.
- **Copy buttons of an answer** (`ui/CopyButton.kt`, the blocks found by `ui/Markdown.kt` with `copyable`): every fenced code
  block and every quote of a zigmini answer has the outlined copy button of the work ID (12sp SemiBold, 1dp `neutral`, 6dp
  corners, 48dp touch area) under it, at its start. There it covers no text and stays clear of the scroll buttons that float
  over the end of the chat. The code stands on `deep` with 4dp corners and 8dp padding, monospace 15sp / 22sp, and wraps as
  before; a quote looks as before. The code button copies the lines without the fence, the language and the indentation of a
  list; the quote button copies the lines without their first `>`, so numbers, lists, blank lines, an inner quote and a code
  block inside it stay as written, and an inner quote has no button of its own. While an answer is written its last block keeps
  the place of its button unseen, so nothing moves when the button comes. The question cards and the manual have no such
  buttons: an answer option is a button itself. Tags: `md-code`, `md-copy-code`, `md-copy-quote`.
- **Work status screen** (`ui/WorkStatus.kt`, after the user's reference reel): tapping the header's Zig swaps the
  chat area (messages, overlays, notice, composer) for this screen, like a tab; the header stays, a second tap or Back
  returns and the message list keeps its scroll. A "작업 상태" heading (no counters), then one drawing on `deep`: a fixed user block (3x3 dot grid, warm bold "나", muted "사용자") above the ZIG
  hub. The hub IS the main session; its fixed labels remain "ZIG" and "gateway". Main state is shown only by motion:
  its ring spins while main is Running, and stays visible but still while idle, waiting, unknown or missing.
  Other conversation sessions are absent from the board, but a running one keeps the caption from reading "지금 하고 있는 작업이 없습니다".
  The hub has a dashed ring, and 6 fixed work slots in 3 left/right rows (`card`, 4dp, corner brackets in a per-work hue from
  botName / warn / ok / accent / text) on curved links with hue ports on the hub. Cards are 96dp high with 116dp row spacing.
  A card shows a 14sp title (up to 2 lines), an 11sp state word and relative time. A waiting work with `waitingFor: "children"`
  says "하위 작업 대기" on its card and in the caption; other waiting works say "대기 중". An unresponsive work with
  `stopped: true` (bug 765: nothing of it runs any more) says "멈춤" there and keeps the unresponsive `warn` color; other
  unresponsive works say "응답 없음". Completed and cancelled cards
  show "눌러 비우기"; tapping them clears their slot through the gateway. Other cards cannot be cleared: a broken card
  (bug 597) and a failed card (bug 624) stay until the work moves on.
  Empty slots have a dashed neutral outline and "빈 칸". Long-press any filled card to show its full title in an in-tree
  bubble clamped inside the drawing; tapping anywhere hides it, and another long press replaces it (same card hides it).
  Below: a caption pill (latest change: title · state · relative time,
  13sp, refreshed every 30 s) and a "+N 대기" tag from the gateway queue. Before this connection's snapshot or while offline the drawing dims and the
  caption says it is checking; an empty list says no work is running. The screen scrolls when shorter than the drawing.

### Message references

- A stored user message (including image-only messages) or a nonempty completed bot reply can be referenced.
  Bot identity comes only from `message.final`, never a delta or `turn.completed`.
- Swipe a message from RIGHT to LEFT by at least 48dp, before the long-press timeout. The observer never consumes
  pointer input. Child-consumed gestures, long presses and vertical drags cancel reference recognition, so selection,
  auto-copy, table horizontal scroll and the chat's vertical scroll retain ownership.
- Each eligible message also has a visible neutral `참조` PillButton in its header. Its accessible label includes the
  role and preview. Gesture and button use the same action; both remain available offline and disabled during upload.
- Composer references appear above the text field as full-width outline tags, separated by 4dp: `Zig.card`,
  1dp `Zig.neutral`, 4dp corners, 8dp inner padding, role/meta 12sp `Zig.muted`, preview 13sp `Zig.text`,
  one line with the role followed by an ellipsized preview, so four tags leave room for chat and the keyboard.
  Each has a neutral `제거` PillButton with a reference-specific accessible label.
  The composer tag list scrolls within a maximum 144dp height. Its count stays outside the scroll area,
  preserving the full text field and voice controls when the keyboard reduces the chat height.
  Show `참조 N/4` above them. Image-only previews say `[이미지 N장]`. Dedupe by event seq; a fifth reference
  reports the limit through the existing notice line. No new colors, theme or motion.
- Sent user rows render the server's snapshots above the user's body as the same read-only tags, without remove controls.
  Preview includes the image count when present; server snapshots, not a fabricated optimistic acknowledgement, own history.
- References belong to the current conversation and never change typed draft text. References alone can be sent;
  slash-prefixed drafts with references are ordinary text and do not open the local command picker.
  Offline/enqueue failure retains references and draft; successful client enqueue clears only the sent references.
  During image upload, add/remove are disabled and the conversation/references are snapshotted.
- Hooks: `reference-message-<key>`, `reference-add-<seq>`, `reference-remove-<seq>`,
  `composer-reference-<seq>`, `sent-reference-<seq>`, `reference-count`.
- Native Compose capture scenarios use the existing dark theme at 320x640dp and 390x844dp:
  long/multiple composer tags, sent snapshot tags and an offline retained draft. Parent runs and inspects captures;
  no visual pass is claimed before that run.

## 6. Motion

### Inline chat diagrams

`zigmini-diagram` complete fences use the version 1 or version 2 contract (`docs/zigmini-diagram.schema.json`).
Unfinished fences remain code. A complete fence that the format refuses shows a notice: `deep` box,
15sp SemiBold title, 13sp `errorText` reason, and the source toggle. Version 1 keeps the drawing below.
`MarkdownDiagram` uses `deep` background, `neutral` 1dp border, 4dp corners,
12dp padding, 24dp node gaps and 48dp level gaps. Native selectable labels use 15sp/22sp text;
nodes wrap at the smaller of 220dp and the visible diagram width minus its 24dp padding,
and grow vertically with font scale. Edges use `muted`, 1dp strokes and 6dp arrowheads.
Adjacent-level edges turn in the 48dp inter-level gap. Edges that skip levels use a reserved
48dp right gutter, outside every node box, then enter from above the destination level.
Title uses 15sp SemiBold. No animation, image engine, HTML or network, and no font of its own: labels take the font of the
app's other text.

The diagram viewport alone owns horizontal scroll and, above 360dp content height, vertical
scroll. The diagram column reserves 48dp at its end for the existing floating chat navigation,
including enlarged text; labels, source and diagram controls cannot extend into those buttons.
The chat remains the outer vertical scroller. Horizontal navigation is discoverable
with a position label and separate previous/next rows of native pill controls below the drawing.
Controls never overlay labels and keep their font size. Scroll semantics support accessibility;
focusable viewports support arrow keys. The diagram description lists directed edges.
The source toggle sits below navigation and opens native selectable 13sp/19sp monospace source,
with its own bounded 240dp viewport. Local foldout/scroll state is keyed by the original fence.
Version 2 uses the logical grid shared with the web: one lane of columns per group, a label row
under a level that a labeled edge leaves, 24dp between columns, 48dp between rows or 72dp with
groups. Group boxes are `bg` with a 1dp `neutral` line and 6dp corners; the group name is 12sp Bold
`muted` in a 32dp strip above the first member row. Edge labels are 13sp `muted` text in their own
cell. A changed node has a `warn` border and a 3dp `warn` bar on its left. Returning edges are
dashed and use the right gutter; both-ways edges have two arrowheads. A tap or Enter/Space on a node
or an edge selects it: the node gets a 2dp `accent` border on `highlight`, joined nodes a `botName`
border, active edges 2dp `botName`, and the rest 40% opacity. The same item, empty space or Escape
clears it. A selection never changes a size, a position or the scroll, and a polite live region
announces it.
Tags: `md-diagram`, `md-diagram-grid`, `md-diagram-node`, `md-diagram-left`,
`md-diagram-right`, `md-diagram-source-toggle`, `md-diagram-source`, `md-diagram-edge`,
`md-diagram-edge-label`, `md-diagram-group`, `md-diagram-status`, `md-diagram-invalid`,
`md-diagram-invalid-title`, `md-diagram-invalid-reason`.
Real emulator light/dark and 1.5 font-scale verification belongs to the parent QA lane.

Nothing moves on its own outside the exceptions below. The header's mascot stands still, also while the gateway is
connected and while Zig works (user, 2026-12-26, improvement 826). States switch instantly; the only timed feedback is
복사됨 reverting after 1.5 s.

Approved exception (user, 2026-10-03): the work status drawing moves for real events only: a packet travels a work link
(900 ms) and that chip's brackets pulse when its state or time changes. Main session changes only pulse the hub ring,
never send packets from the user card. The hub ring turns (12 s) only while the main session
runs. All of it follows the animator duration scale (0 = no movement).
While a slot is running, a glowing dot travels from the hub port to that card's inner edge on the same cubic link.
Each 2400ms cycle travels for 55%, then ripples at the edge for 20%; running card k starts at k/n of the period.
One shared infinite transition drives shots while slots run and the hub ring while main runs; no idle animation frame loop is kept.
Published work reports use `reported` (non-negative event sequence, absent or malformed = 0).
An increase for an existing work on the same connection sends a warm yellow (#FFCF5C) diamond inward on that slot's
reverse cubic (1000ms); an off-board work sends it straight from drawing bottom centre to hub bottom instead.
The hub flashes its core ring (600ms); reports never relay to or flash the user card.
Simultaneous reports animate together. Initial snapshots, new work ids,
sessions, unchanged or decreased sequences do not trigger reports. Disconnect clears the baseline and active reports.
Approved exception (improvement 696, the approved send button mockup): the send mode pills move when they come and go.
A pill rises from behind the send button (Swarm 46dp, Ultra 98dp and 45 ms later) while it grows from a drop of 0.55 at
its right edge and fades in over its first 90 ms. 90 ms into the rise it widens from a 44dp circle to its full width,
and its name fades in from 230 ms. The rise and the widening take 420 ms each on the mockup's settle curve, which runs a
little past the end and comes to rest. One progress drives all of a pill, so one that turns back never jumps; the way
back takes 180 ms. The ring of Ultra send turns once in 7 s. The two scroll buttons move above the pills in 240 ms. All
of it follows the animator duration scale: at 0 the pills only appear, the water and the ring stand still and the
scroll buttons jump.
Approved exception (work 270511de, the approved moving glass): the water inside a pill moves while the pill is on
screen. Three layers slide sideways by exactly one period of their surface (118, 86 and 142dp in 5.17, 3.83 and 6.67 s;
the middle one against the others) and ride up and down (2.6, 2.2 and 1.9dp in 5.17, 4.17 and 6.17 s). A fourth, brighter
layer (104dp, 4.33 s) fades in while the pill is pressed (60 ms in, 260 ms out), and the press lifts the water by 6dp and
stretches it by 22% (90 ms, back in 640 ms on the settle curve). Each opening starts the water of the two pills at two
places, by the rule of the web page (`waveStarts`): the upper pill's anywhere in a minute, the lower pill's 40 to 69 steps
of 1/24 s further, so every slide and every ride of a layer is at least a quarter of its round apart. The start is added
to the clock's time for the water only (`waterNanos`); it asks for no frame. One clock per pill moves the water and the ring
(`rememberWaveClock`). It updates `WAVE_RATE` = 24 times a second, as the approved mockup does, and sleeps between two
updates, so it asks for one frame for each update and a lower rate costs less. The due times stay on a grid of whole
steps (`waveGridNs`): the next update is due one step after the last due time, not one step after the last frame, so 24
a second also comes out on a 60 Hz screen (an update after three frames, then after two) and on 90 Hz. The water moves
on by the real time between two updates, by 0.1 s at most after a pause, and a frame that came a step or more too late
starts the grid again at that frame. The clock stops, and asks for no frame at all, when the pill is gone, when the app
is in the background (lifecycle below STARTED) or when the animator duration scale is 0; the started screen and the due
rule are those of the work status hub (`screenStarted`, `frameDue` in `ui/ParticleHub.kt`). A debug build reads another
rate when a pill appears: `adb shell settings put global zigmini_wave_rate 30` (1 to 120; `settings delete global
zigmini_wave_rate` goes back). A tick of the clock paints no wave again: it moves the layer of each picture and puts
the group together again, and on Ultra send it redraws the ring's layer. The lens layer and the glass are not redrawn.
The pictures are painted once for the pill's widest width (its full width and the 2.8% that the settle curve runs past
it) and are not painted again while a pill widens.

An accepted LIVE `message.user` socket envelope with conv `main` increments `UiState.userMessageSignal`.
On a new signal a light #E3E8FF V-shaped chevron (2dp stroke, small glow) descends from the user's bottom edge to the
hub top (800ms), then the hub core ring flashes in the same light colour (600ms). Other conversations, history pages
and snapshots never trigger it; reopening the panel establishes the current nonce without replay.

## 7. Layout

Column shell: header / chat area (`weight(1f)`, hosts the message list and the bottom-anchored overlays) / notice /
composer, inside `safeDrawingPadding()`. The inbox replaces the chat full screen. `HeaderLayout` keeps every header control on one
row: 확인함 (tray icon and count) and 음성 답변 (speaker / muted speaker icon) are 40dp icon controls and the model name
takes the width that is left, with an ellipsis on the narrowest phones. Measure the inbox and available voice control
first, then reserve the model button's existing Material `ButtonDefaults.MinWidth` and all actual 8dp gaps before measuring the leading
avatar/status group. The status is one line with ellipsis when needed; its full text and connection/version actions
remain in accessibility semantics. The model must never collapse to zero width under large fonts or a `99+` badge.
Absent model/voice controls reserve no phantom gap. The header stays fixed above the chat's sole vertical scroller.
The Galaxy Fold cover screen and the inner
screen use the same code with no breakpoints (checked at 360dp and 416dp too); `ScreensTest` renders at 390x844dp and at
390x460dp (keyboard open). The slash menu never pushes the composer: it is placed over the chat area with
`Alignment.BottomCenter`. The open memo replaces the composer, so its field keeps the height above the keyboard.
The send mode pills are an overlay at `Alignment.BottomEnd` of the chat area and take no height either. While they stand
there the two scroll buttons sit one stack higher (54dp per pill). Where the chat area is too short for that (the keyboard is
up) they are left out until the pills go.

## 8. Accessibility and testing hooks

Every control carries a `testTag`; icon-only controls carry a `contentDescription` (확인함 says its count, the voice
toggle says 음성 답변 켜짐 / 꺼짐; the header's Zig is the
`status-toggle` button: "작업 상태 보기" / "채팅으로 돌아가기", selected while the status screen is shown); status text that changes on its own
uses `liveRegion = Polite`; selectable choices set `semantics { selected }`. Hardware keys: Escape closes the inbox and
the slash menu, Up/Down move the menu highlight, Enter/Tab pick it. Text is never below 11sp.
A send mode pill is a button whose `contentDescription` is its name; its `stateDescription` says what the mode does, and
its long-click action ("Show what it does") shows the same text on screen.

## 9. Accepted debt

Sizes are dp/sp literals in Screens.kt rather than named constants; icons are glyphs (📎 ✕ ⬇ ▲ ▼) except the drawn
back arrow; there is no light theme; the slash menu height is a fixed cap instead of a fraction of the chat area; table
cells hold inline text only (no images, lists or nested blocks) and are top-aligned in their row.
