# zigmini Android design system

Extracted from the shipped app (`app/src/main/kotlin/dev/zigmini/app/ui/Theme.kt`, the screen files beside it, `Images.kt`). This is the
contract for every screen change: use the tokens and primitives below, extend this file first when something new is needed,
and keep the current look. No redesign.

## 1. Atmosphere

A chat with the Mac's web zig in a light or a dark theme: four pages under one frame (the chat, the inbox, the work
status and More), glass buttons, and cards that sit on a slightly deeper surface. Dense but calm; status is shown with
small colored chips, never with dialogs. The head of the chat is one quiet row without boxes: the model, New session, and
at its end a dot with a word that say how the connection is.

## 2. Color (`ZigColors`, Theme.kt)

The app has a light and a dark palette (work 52664c6d) with the values of `web/theme.css`. `ZigColors` is an immutable
class with one instance for each theme, `ZigColors.Light` and `ZigColors.Dark`. `ZigTheme(choice, lowSpec)` provides the
one the user's theme choice picks (`ThemeChoice.Light`, `Dark`, or `System`, which follows the device) through `LocalZig`,
and a composable reads a colour as `Zig.text`. A new choice shows at once; the activity is not created again. `ZigTheme`
also gives Material's own parts (dialogs, menus, text buttons, text fields) a `lightColorScheme` or a `darkColorScheme` in
the palette, gives the window behind the screen the page colour, puts dark or light icons on the system bars and takes away the
veil that Android lays behind the three buttons of its navigation bar. The
window theme `Theme.Zigmini` (`res/values`, `res/values-night`) says the same before the first
frame is drawn. `MainActivity` tells the system the choice (`nightModeOf`), so from Android 12 the start screen has the chosen theme;
before that it follows the device. The activity takes `uiMode` itself, so a change of theme does not create it again.

The theme choice and the low-spec switch (section 5, Buttons) belong to the device, not to a gateway.
`AppModel.setThemeChoice` and `AppModel.setLowSpec` keep them in the app's own preferences (`GatewayStore.KEY_THEME` as
`system`, `light` or `dark`, and `GatewayStore.KEY_LOW_SPEC`), `UiState.themeChoice` and `UiState.lowSpec` hold them, and
a gateway switch keeps both. A stored word the app does not know reads as `System`. The theme is chosen on the language
screen of the More page, and the low-spec switch stands in the list of that page (section 5, More list). The hand that
holds the phone (section 7, The two hands) is kept in the same way: `AppModel.setHand`, `GatewayStore.KEY_HAND` as `left` or
`right`, `UiState.hand`.

| Token | Web | Light | Dark | Usage |
|---|---|---|---|---|
| `bg` | `--page` | `#FCFCFD` | `#313338` | The page: screen background, header |
| `input` | `--field` | `#FFFFFF` | `#383A40` | Composer, text fields (Material `surfaceVariant`) |
| `pop` | `--pop` | `#FFFFFF` | `#383A40` | What floats over the page: memo panel, slash menu, help bubble, dialogs (Material `surface`) |
| `card` | `--card` | `#2A2C35` 3.1% | `#000000` 10.2% | Cards, inbox items |
| `deep` | `--bar` | `#2A2C35` 4.3% | `#000000` 12.2% | A block a step deeper than its ground: code and detail blocks, image placeholders, a table's header |
| `chip` | `--chip` | `#2A2C35` 7.8% | `#FFFFFF` 10.2% | A chip on the page |
| `bubble` | `--bubble` | `#2A2C35` 7.8% | `#FFFFFF` 12.2% | A message bubble on the page |
| `bubbleLine` | `--bubble-line` | `#8F1F2D` 55% | `#9C86F5` 80% | The 1dp line around my message, in the colours of the web's logo: 3.3:1 and 3.5:1 on the page, quieter than the words |
| `track` | `--track` | `#2A2C35` 9% | `#FFFFFF` 12.2% | The track of a progress or usage bar |
| `hover` | `--hover` | `#2A2C35` 7.1% | `#FFFFFF` 9% | The active row of a list menu, a selected diagram node |
| `strong` | `--ink-strong` | `#1F2128` | `#F2F3F5` | Headings |
| `text` | `--ink` | `#3A3D47` | `#DBDEE1` | Body text |
| `muted` | `--ink-soft` | `#4B4E5C` | `#C0C5CD` | Secondary text, timestamps, tags, notes |
| `icon` | `--icon` | `#686D7C` | `#A9AEB8` | Icons that are no words |
| `onFill` | `--on-fill` | `#FFFFFF` | `#FFFFFF` | Text and icons on a fill (`accent`, `okFill`, `danger`); the knob of a switch |
| `line` | `--line` | `#1F2128` 12.2% | `#FFFFFF` 11% | Divider lines |
| `neutral` | `--line-strong` | `#1F2128` 20% | `#FFFFFF` 18.8% | Borders, resolved card stripe |
| `accent` | `--accent` | `#5538D1` | `#6649E0` | A fill: the Z of the pairing screen, a switch that is on, a progress bar |
| `accentInk` | `--accent-ink` | `#5538D1` | `#C2B6FB` | Links, text links (원문 보기, 전체 보기), a picked diagram node |
| `accentWash` | `--accent-wash` | `#6D4AE0` 10.2% | `#9C86F5` 18% | The chosen row of a list, the 전달 중 chip |
| `focus` | `--focus` | `#5538D1` | `#A89CF7` | The line around what has the keyboard's focus |
| `ok` | `--ok` | `#4F9D7C` | `#62B08E` | A state dot |
| `okFill` | `--ok-fill` | `#2F6B53` | `#3E7F66` | A fill under `onFill`: the user's avatar |
| `okInk` | `--ok-ink` | `#2F6B53` | `#A3D3BD` | Positive words: connected, signed in, saved |
| `okWash` | `--ok-wash` | `#4F9D7C` 12.2% | `#62B08E` 14.9% | The ground of a positive chip |
| `warn` | `--warn` | `#96732F` | `#D3B67C` | A mark: pairing code, open card stripe, changed diagram node |
| `warnInk` | `--warn-ink` | `#4C4229` | `#EAE0C9` | Words that need attention, inline code |
| `warnWash` | `--warn-wash` | `#FAF7EF` | `#3A3932` | The ground of an attention chip (확인 필요) |
| `warnLine` | `--warn-line` | `#E8DFC9` | `#565142` | The edge of an attention notice |
| `danger` | `--danger` | `#B4474F` | `#B4474F` | A fill under `onFill`: the count badge |
| `dangerInk` | `--danger-ink` | `#9A3239` | `#F2B3B5` | Error and notice text, the disconnected chip, the words of a Danger button |
| `dangerWash` | `--danger-wash` | `#B4474F` 9% | `#B4474F` 22% | The ground of a negative chip |
| `dangerLine` | `--danger-line` | `#B4474F` 40% | `#D98A8F` 45.1% | The edge of a destructive confirmation and of a Danger button |
| `claude` | `--claude` | `#D97757` | `#AD5030` | Subscription usage: Claude |
| `chatgpt` | `--chatgpt` | `#10A37F` | `#0A7A5E` | Subscription usage: ChatGPT |
| `pace` | `--pace` | `#8A8F9D` | `#A9AEB8` | Subscription usage: the even-pace mark |
| `switchOff` | `--switch-off` | `#7D8290` | `#6A6E79` | The track of a switch that is off |

Rules:

- A colour with an alpha stays one: it tints what it lies on. `card`, `deep`, `chip`, `bubble`, `track` and `hover` lie
  on the page; `card`, `deep` and `hover` also lie on `pop`. A chip and a bubble lie on the page only. What floats over
  the messages (a menu, a panel, a bubble of help) is the opaque `pop`, never `card`.
- An `-Ink` is for words and icons, a `-Wash` is the tinted ground under the ink of the same meaning, a `-Line` its
  edge. `ok`, `warn`, `danger` and `accent` are marks and fills: words in their meaning take `okInk`, `warnInk`,
  `dangerInk` and `accentInk`. `LookContrastTest` holds both palettes to WCAG AA: every ink keeps 4.5:1 on every surface
  above and on the wash of its meaning, `onFill` keeps 4.5:1 on `accent`, `okFill` and `danger`, and `icon` and `warn`
  keep 3:1. The `ok` dot stands on `bg`, `input` or `pop`; on a tinted surface it is under 3:1 in the light theme.
- What cannot read a CompositionLocal (a draw lambda, a text builder such as `markdownLite`, a plain function) takes the
  palette or the colour as a value, and a `remember` that keeps a colour has the palette in its keys, so a new theme
  shows at once. `rememberTyped` and `rememberInline` do that for the text of a message.
- `Color.Black.copy(alpha = 0.6..0.65)` only as the scrim behind an overlay icon on a photo, and `Color.White` only for
  what stands on that scrim. Never add a literal color in a screen; add a token here first.

### The work status drawing (`ZigColors.Status`)

The drawing of the work status screen (`ui/WorkStatus.kt`, `ui/ParticleHub.kt`, its figures in `ui/ZigCrew.kt` and
`ui/ZigFigure.kt`) keeps the look it was approved with in both themes. It reads `ZigColors.Status`: the dark palette with the values the app had before it got a light theme
(`bg` `#313338`, `input` `#383A40`, `card` `#2B2D31`, `deep` `#1E1F22`, `hover` `#404249`, `text` `#DBDEE1`, `muted`
`#949BA4`, `neutral` `#4E5058`, `accent` `#5865F2`, `accentInk` `#A3ACFF`, `ok` `#23A55A`, `warn` `#F0B232`, `danger`
`#DA373C`, `dangerInk` `#F38B8D`). `WorkStatusPanel` provides it to the drawing alone; the heading above the drawing and
the caption below it are in the theme. The figures have the colours of the brand (BI), the same as on the web: `ZigInk` (Zig `#A99CFF`,
the bolt `#FFD02E`, eyes and mouth `#1E1838`; without a connection `#ACA9BD` and the bolt `#9C9EB0`) and `SLOT_HUES`, one colour for
each slot from the first to the sixth: `#4FD18B` `#4FB8FF` `#FF93B5` `#7FE0D8` `#FF8A7A` `#E0B8FF`.

### Send mode colors (`ZigSend` object, Theme.kt)

Ultra send and Swarm send (improvement 696) carry the moving glass of the approved send button mockup (work 270511de:
big waves, the deeper violet, a little see-through, a bent rim). These tokens are for `ui/SendModes.kt` and
`ui/RadialSkills.kt` only; no other screen uses them. The buttons and the tags keep these colours in the light and in the dark theme. The colours of the water
are in the layer table of `ui/SendModeWaves.kt` (`WAVE_LAYERS`), the one file that owns the waves.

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
| `ZigSend.ultraTagFill` | `#280C74` | Under the Ultra tag on a light page, where its light name would not read: the dense violet of its button |
| `ZigSend.swarmTagLine`, `swarmTagFill`, `swarmTagText` | `#6D1620`, `#1A0507`, `#FF9D97` | The Swarm tag: outline, fill, icon and name |
| `ZigSend.plainFill(ultra, dark, pressed)` | Ultra `#4326B5`, pressed `#2B1580` on a light page and `#371D9B` on a dark one. Swarm `#8F1F2D`, pressed `#62111B` and `#781824` | The one fill of a low-spec skill button (`.send-mode` under `data-lite` in `web/theme.css`) |
| `ZigSend.plainLine(ultra, dark)` | Ultra `#2F1890` on a light page, `#7E64E8` on a dark one. Swarm `#6B1420`, `#C4525E` | The 1dp line inside the edge of a low-spec skill button |
| `ZigSend.plainText` | `#FFFFFF` | Label and icon of a low-spec skill button |
| `ZigSend.shadow` | `#000000` | The soft shadow under a skill button: 4dp down with a blur of 4dp at 24% |
| `ZigSend.band(dark)` | `#282C3C` at 7% on a light page, `#FFFFFF` at 7% on a dark one | The band of the arc that the radial skill buttons stand on |
| `WAVE_LAYERS` (`ui/SendModeWaves.kt`) | Ultra: `#683AE8` 62% to `#5026C4` 18%, `#14044A` 74% to `#100240` 52%, `#882ED6` 48% to `#6822C0` 12%, pressed `#8054F0` 20% to `#6E46E6` 4%. Swarm: `#BA0E20` 58% to `#8C0816` 34%, `#280208` 84% to `#180004` 64%, `#CE2628` 28% to `#B0101E` 10%, pressed `#D63C38` 10% to `#CE1426` 3% | The four layers of water, each from its surface down |

The glass is clear at the rim and dense behind the words. The messages behind a button show through the clear part, and
the water moves over the dense part, so `SendModeLookTest` computes the label's worst contrast from the drawing's own
rules (glass, dense middle, every layer of water at every moment of the clock, glow, soft ring in each of its colours, highlight spot) over white, black,
and `bg`, `deep` and `accent` of both themes. It must stay at 4.5:1 or more. A low-spec button is opaque: the same test
holds its label to 4.5:1 on its fill, at rest and under a finger.

## 3. Typography (Pretendard, or the font picked on the gateway; `FontFamily.Monospace` for code, details and command names)

The app's font is Pretendard. `ZigTheme` takes the font that the operator picked on the gateway as its `font` and uses
Pretendard without one. `ui/Fonts.kt` is the one place that builds a font family, and only `ZigTheme` gives it to the text
styles. A text sets its size and weight and inherits the font; a `TextStyle` built from scratch takes `LocalTextStyle.current.fontFamily`. Never name
a font in a screen, except `FontFamily.Monospace` and the sample of the Font choice.

- Default: Pretendard 1.3.9 (`res/font/pretendard_variable.ttf`, unmodified; its licence is `assets/licenses/Pretendard-OFL.txt`). It lies uncompressed in the app file (`noCompress` in `app/build.gradle.kts`), so Android maps it instead of unpacking it into memory.
- A letter that the picked font lacks comes from Pretendard, then from the phone's fonts. Android 8 and 9 have no way to
  name a second font, so there the phone's fonts fill in at once.
- A variable font uses its own weight range; Android emboldens a font with one weight.
- Text never waits for a font: it stays in the font before it while a file loads, and a file that Android cannot open
  leaves the default.

| Role | Size | Weight | Line height |
|---|---|---|---|
| Pairing code | 44sp | ExtraBold, letterSpacing 8sp | - |
| Page title without a way back (확인함, 작업 현황, 더보기, the first screen, the screen of a gateway that cannot be reached) | 22sp | ExtraBold, letterSpacing -0.3sp, `strong` | 29sp |
| Title of a screen of More and of a work's detail | 19sp | ExtraBold, letterSpacing -0.3sp, `strong` | 25sp |
| Provider name | 17sp | ExtraBold | 22sp |
| The question of a card | 16sp | ExtraBold, letterSpacing -0.3sp, `strong` | 24sp |
| Field of the composer and of the memo | 16sp | Normal | 22sp |
| Item title (inbox), title of a security check and of a tool proposal | 15sp | Bold, `strong` | 22sp |
| Row name of a screen of More | 15sp | SemiBold, `strong` | 20sp |
| Large button of the enrollment | 15sp | Bold on Main, SemiBold else | 21sp |
| Answer text | 15sp | Normal, `strong` | 23sp |
| My message in its bubble (a heading only Bold; code and table cells as in an answer) | 15sp | Medium, `strong` | 21sp |
| Name in the head of a reply, word of a tool button, button of a notice | 13sp | Bold | 19sp |
| Group name on a screen of More | 13sp | ExtraBold, `muted` | 19sp |
| Name of a choice | 13sp | ExtraBold, in the ink of its button | 19sp |
| Notice, row of the clip's menu | 13sp | SemiBold (menu row Medium) | 17sp to 19sp |
| Name of a radial skill button | 12sp, at most 15dp and 44dp wide | Bold | 16sp |
| Step row: its word 12sp Bold, its text 13sp | | | 19sp |
| Button label (PillButton, push-to-talk) | 13sp | SemiBold, Bold on a Main button | 18sp |
| Secondary text, notes, system lines, code/detail blocks | 13sp | Normal | 19sp |
| Head of a chat card, the work of an inbox item, state chip | 12sp | Bold | 17sp |
| Link (원문 보기, 확인함과 연결, 전체 보기, 권한 관리) | 12sp | SemiBold, `accentInk` (`muted` in a card's head) | 17sp |
| Quiet line (time, day line, message tag, "Read", counts, state of a card, facts, notes, hints) | 12sp | Normal, `muted` (day line SemiBold, system line Medium) | 17sp |
| Meta (menu description, provider header) | 12sp | Normal / Bold for group headers | - |
| Row state, hint under a group | 12sp | Normal, `muted` | 17sp / 18sp |
| Chip of a screen of More | 12sp | Bold | 17sp |
| Tags | 11sp | SemiBold (send mode tag) / Normal (outline tags) | - |

## 4. Spacing, shape, size

The messages keep 18dp of the page at each side and 16dp between two messages; the rows of one reply stand 10dp apart. The
words of a reply begin 32dp from the edge of the page (the 2dp line and 12dp more), where the cards of the chat begin too.
The composer's card has a 16dp margin at the sides and 8dp under it, 12dp inner padding, and its tools stand 8dp apart.

A screen of More and the first screen have 18dp at every edge and 20dp between groups (`MorePageColumn`); the waiting screen and
the screen of a gateway that cannot be reached keep 24dp and stand in the middle.

The inbox page keeps 18dp at its sides (as the More page), 18dp above its first item, 28dp under its last and 12dp between
two items. A card (inbox item, chat card, security check) has 13dp inside above and below, 14dp at the sides and 9dp between
its parts. A block inside a card (a detail, a quoted message, a lost answer, a migration item, the grant sheet) is `deep`
with 12x8dp padding. A choice is a full-width button whose glass is at least 48dp high with 12x7dp padding, 8dp from the
next. A link is 44dp high for a finger; in the head of a card it takes only the height of its words, and the rest lies over
the room around the row. A card in the chat that is no part of a message (a security check) stands 32dp from the left edge
and 18dp from the right, in line with the words of an answer.

Corner radii: 4dp outline tags, 6dp message tags, 8dp code blocks, copy buttons, tables, diagrams, reference tags, document
chips, thumbnails, state chips, the chips of the screens of More and chat images, 9dp text buttons, fields and the blocks
inside a card, 10dp step rows, 11dp the ground
of a pressed row, 12dp cards, notices, the sign-in panel and the fields of the screens of More
(`MoreFieldShape`), 13dp tool buttons, 14dp message bubbles, the memo panel, the clip's menu and the radial skill buttons, 18dp the
composer card, `CircleShape` badges, switches, scroll and overlay icon buttons. Borders are always `1.dp, Zig.neutral`, except a
button, which has the rim of its material, and the send mode tags and skill buttons, which have their own lines. Dividers are a
1dp `Zig.line` line.

Fixed sizes: the glass of a text button 36dp high in a touch height of at least 44dp (30dp in a notice), tool button and
scroll button 44dp, switch 44x26dp with a 20dp knob, thumbnail 64dp with a 22dp remove mark in a 44dp press, the save mark of
a picture 34dp in a 44dp press, the clip's menu 280dp wide with rows of at least 44dp, the agent's picture in a head 26dp, row of
a list 60dp, gateway row 64dp, choice row 56dp with a 22dp round mark, large button of the enrollment 48dp, info button 44dp press
around a 16dp icon, memo text field filling the chat area, chat image max width 280dp (220dp for user photos), slash menu max height
280dp with its command name capped at 200dp, model picker max width 200dp, table column max width 220dp, skill button
60dp with a 20dp icon, the send button 54dp while it says Plain.

## 5. Components (in the screen files of `ui/` unless noted)

- **Buttons** (`ui/Buttons.kt`, work 52664c6d): the app has one button, in the two approved materials, with the values
  of `web/theme.css`. `ButtonKind` says what a button is for: `Plain` (close, attach, a choice), `Main` (the way on: send,
  save, and the chosen one of several), `Stop` (stop, and the confirmation of a removal) and `Danger` (a Plain with the
  danger ink and the danger line: it only opens such a confirmation, or says no).
  - *Liquid*, the default: a tint under a gloss (from the upper edge to clear at 55%, and a fainter one up from the
    lower edge), a 1dp rim inside the edge, a highlight under the upper edge, a glow inside the edge and a soft shadow
    below. A press keeps a denser tint and rim under a shade at the upper edge. Switched off, the words fade to 42% by
    their colour, the glass is fainter and the shadow goes. The material is painted once into a layer of its own (`zigGlass`),
    so a frame of the skill buttons lays a picture down for each button and draws none of its lines again.
  - *Low-spec*, with the device's low-spec switch on (`LocalLowSpec`, from `UiState.lowSpec`): one opaque colour with a
    1dp line inside the edge, at rest, pressed and switched off.

  Both only draw behind the button (`Modifier.zigGlass(look, corner)`), so a button has the same size and the same place
  in either. Nothing is blurred (a soft edge is a few lines that get fainter), nothing uses a `RenderEffect` and nothing
  moves: a press changes the colours at once and there is no ripple. The keyboard's focus is a 2dp `focus` line 2dp
  outside the button. `buttonLook(kind, dark, lowSpec, pressed, enabled)` is the one table of both materials.
  `LookGuardTest` holds it to the stylesheet's values. `LookContrastTest` holds the words to 4.5:1: of the low-spec
  button in every state, and of the liquid one at rest on `bg`, `input`, `pop`, `card` and `deep`. The words of a pressed
  liquid Main or Stop on a light page are at 4.2:1 to 4.8:1 for the moment of the press, as in the approved mockup.
- **GlassButton** (`kind, onClick, modifier, enabled, corner, padding, height, content`): the button itself. The content
  stands in a row on the glass and takes the ink of the look as its content colour. The glass is at least `height` high.
  The button is at least 44dp high and wide for a finger, with the glass in its middle, and fills a place that is wider.
  The defaults are those of a text button: 9dp corners (`ButtonCorner.Text`), 16x9dp padding and 36dp. A 44dp tool
  button has 13dp corners (`ButtonCorner.Tool`); a chip has 8dp.
- **PillButton** (`label, kind, enabled, modifier, singleLine, description, trailing, onClick`): the text button, a
  GlassButton with a 13sp label on an 18sp line, Bold on `Main` and SemiBold otherwise. `singleLine` keeps the label on
  one line with an ellipsis. An optional description stands under the label in the ink of the button (a question
  option's explanation), and `trailing` after it. A screen writes `PillButton(label, ButtonKind.Main) { ... }`.
- **Chat head** (`ChatHeader`, `HeaderLayout`, `ui/ChatScreen.kt`, work 52664c6d): one row of at least 56dp with 16dp at
  each side and no box around anything. From the left: the model (a `Picker` with an `ok` dot, `icon` grey while a switch
  runs; tag `model-picker`, its list shows the models by provider), a 1x18dp
  `neutral` line with 14dp at each side, and New session (a 15dp rotate icon and its 13sp SemiBold label; tag
  `new-session`, it opens the dialog). At the right end the connection: a 7dp dot and a 12sp SemiBold word, `ok` with
  `okInk` or `danger` with `dangerInk` (tag `connection-status`). A tap on it opens the gateway screen of More and a long
  press the app version screen. Each of the three is at least 44dp high. Beside the rail a 1dp `line` divides the head
  from the messages. On a phone no line does: there the messages fade into `bg` over the 24dp under the head, or under the
  notice box when one stands there (`Modifier.fadesUnderHead`, improvement 914). The page covers them fully at the head and
  leaves slowly at both ends (`fadeCover`), so neither end shows as a line. The fade is paint over the list alone, the same in
  both themes and in the low-spec look: it never changes with a scroll, takes no press and says nothing to TalkBack, and the
  memo, the menus and the radial skill buttons lie above it. The chat begins 16dp under the head, and so does whatever it goes to (up, down, a
  card from the inbox). With the 8dp or more above every row nothing stands in the fade there, and at the start of the chat
  only that free ground does. Section 7 has the rule for a narrow width.
- **pressable** (`Modifier.pressable(corner, enabled, onClick)`, `ui/Common.kt`): a press without a box. The `hover`
  ground shows behind the element while a finger is on it, at once and without a ripple, and the 2dp `focus` line stands
  around it while it has the keyboard's focus. The model and New session of the chat's head (8dp corners), the rows of
  the More list (11dp) and the back arrow of its screens (13dp) are pressed this way.
- **Page bar and rail** (`PageBar`, `PageRail`, `PageItem`, `ui/Frame.kt`): the four pages, each a 20dp icon over its
  12sp name (딸깍 / 확인함 / 작업 / 더보기). The chosen one stands on the Main button material with its ink and a Bold
  name; the others have `icon` icons and `muted` SemiBold names, and the `hover` ground while pressed. The bar is one
  rounded bar (30dp corners, `input` with a 1dp `line` and a soft shadow, 4dp inside, 14dp from each side of the screen)
  with four equal items of at least 52dp and 26dp corners. The rail is 76dp wide with a 1dp `line` at its right edge,
  8x18dp padding and 12dp between its 60dp-wide items of at least 54dp and 14dp corners. Both lay out their items with
  `PageItems`, which has one mark in the Main material (`PageMark`) under the chosen item. It glides to the next one,
  sideways in the bar and up or down in the rail (section 6). The inbox item shows the count
  as a CountBadge over the corner of its icon.
- **More list and its screens** (`ui/More.kt`): the More page is a 22sp ExtraBold heading, a 1dp `line`, and a scrolling
  list in three groups (연결 / 설정 / 도움) with 13sp ExtraBold muted group names. A row is at least 60dp: a 20dp icon,
  the 15sp SemiBold name on one line over a 12sp muted line that says the present state (for the accounts also a 12sp
  Bold `dangerInk` line that says who must sign in), and a chevron. The whole row is the press. Two rows are switches
  instead (음성 답변, 저사양 모드). The row of the hand (쓰는 손) holds a large `WordSwitch` under its two lines, 8dp below
  them: 왼손 at the left and 오른손 at the right; its icon stands beside the name. Tags: `more-hand`, `hand-left`,
  `hand-right`. A 1dp `line` stands between the rows of a group. A screen of More (`SubPage`) has a
  head of at least 56dp with a 44dp back arrow and its 19sp ExtraBold title on one line, a 1dp `line`, and the screen
  under it.
  A screen of More is one flat page made of the parts of `ui/More.kt`: `MorePageColumn` (one scroll, 18dp edges, 20dp between
  groups), `MoreGroup` (a 13sp ExtraBold muted name that is a heading, then rows with a 1dp `line` between them),
  `MoreValueRow` (a name over a value), `MoreChoiceRow` (one of several choices: the whole row is the press,
  `Role.RadioButton`, selected for the chosen one; a 22dp round mark at its end, `accent` with an `onFill` dot when chosen and
  a 1.5dp `neutral` ring otherwise; it fades to 50% while it cannot be used), `MoreChip` (a state in a word: 12sp Bold in the
  ink of its meaning on the wash of that meaning, 8dp corners, 9x4dp padding), `MoreHint` (a 12sp muted line under a group)
  and `MoreLabelButton` (a GlassButton with a 16dp icon before its label; `large` is the 48dp button of the enrollment with
  13dp corners). No row has a box around it. `TitleHead` is the head of a page without a way back (the More list, the first
  screen).
- **Language screen** (`LanguagePage`): 언어 (한국어, English as choice rows; under them what the choice changes and its info
  button), 알림 (확인함 알림만, 모든 답장 알림; under them 저장 중 / 불러오는 중, or the failure in `dangerInk` with 다시 시도), 음성 (one read-only
  row: 맥의 음성 over its state, a `chip` 보기만 where a switch would be, and where it is changed under it) and 화면 테마
  (`ThemeChoiceControl`: 밝게, 어둡게, 기기 설정 따르기). 폰트 (the Font choice below) stands directly under the theme. The voice
  answers switch stands in the More list only. A gateway on Windows has no voice: there the group 음성 is left out of this screen
  and of the gateway screen, with its title and its hint (bug 1072). Tags: `language-page`, `setting-language`, `language-<wire>`,
  `setting-language-summary`, `setting-language-info`, `notification-settings`, `notification-<wire>`, `notification-retry`,
  `language-voice`, `language-voice-state`, `language-voice-hint`, `theme-settings`, `theme-<wire>`.
- **Font choice** (`FontChoice`, `ui/FontSettings.kt`, work 2818469f): the last group of the language screen. One choice row
  (`MoreChoiceRow`) per font, "Pretendard (기본)" first, then the fonts of the gateway by name; the chosen row is the font in
  use. A press picks nothing: it opens a sample directly under its row, inside the group, with a 1dp `line` edge, the corners
  of `MoreFieldShape` and 14dp padding. The sample is one 15sp/22sp sentence in that font, regular and Bold in `strong`, over a
  Main button 이 폰트 쓰기, which the font in use does not have. While the font loads the box says so in `muted`; a font that
  cannot be shown is a `dangerInk` line with 다시 시도. Under the group: what the choice changes with its info button, and that
  fonts are added and deleted in the web settings on the computer. Without a connection the rows and buttons are switched
  off; a gateway without the fonts route has no such group. Unlike the theme, the font belongs to the gateway: the web and
  every app follow it. Tags: `setting-font`, `font-default`, `font-<id>`, `font-sample`, `font-sample-text`, `font-use`,
  `font-loading`, `font-failed`, `font-retry`, `setting-font-summary`, `setting-font-info`, `font-web-note`.
- **Security screen** (`SecurityPage`): the group 검사 with two switch rows (`SettingSwitch`: the 15sp name with its info
  button after it, the 12sp summary under them, a ZigSwitch at the end), under it 저장 중 or the failure with 다시 시도, then the
  allowed values and the baseline terms (`SecurityAllowedPanel`, `ui/SecurityHolds.kt`). The info button is a 16dp `info`
  icon in a 44dp press; after a name it takes only 28x20dp of room, so the summary stands 3dp under the name as in the
  mockup, and its dialog is Material's. Formal verification is a group of the same rows when the gateway offers it (still
  hidden, bug 377).
- **Icons** (`ZigIcons`, `ui/Icons.kt`): the Lucide icons the mockups name, as stroke vectors on a 24 view box (stroke 2,
  round caps and joins), drawn in the colour the caller gives. Lucide 1.96.0, ISC (`THIRD_PARTY_NOTICES.md`).
- **ZigSwitch** (`checked, onCheckedChange, modifier, enabled`): the mockup's switch: a 44x26dp track, `accent` while on
  and `switchOff` while off, with a 20dp `onFill` knob, in a 44dp touch height. It says on or off like any switch
  (`Role.Switch`), fades to 50% while it cannot be used and shows the focus like a button. The knob glides to the other end
  and the track takes its colour on the way (section 6, Motion). A `checked` of null is a value that is not known yet: the
  switch shows off, and the value that is read then stands at once. The setting switches of the security screen and the two
  switches of the More list use it.
- **WordSwitch** (`name, words, modifier, large`): one of a few words in a frame on `deep` with a `neutral` line and 9dp corners;
  the chosen word stands on `input` with 7dp corners and a `neutral` line. That ground is one mark under the words: it glides
  to the next chosen word and gets its width on the way (section 6, Motion). Each word is a radio button for TalkBack, which
  hears `name` with it. The small one is 28dp high with 12sp words (사용 / 남음 over the usage), the `large` one 44dp with 13sp
  words (왼손 / 오른손).
- **OutlineTag**: 11sp muted text in a 1dp neutral 4dp-rounded outline: the source of a slash menu entry (스킬 / 명령 / 템플릿).
- **ChoiceTag**: a choice that can only be read: 13sp muted label and optional 12sp description in a 1dp `neutral` outline
  with 8dp corners and 8x2dp padding. Never a button; used for 원래 선택지.
- **State chip** (`decision-status`): 12sp Bold on the wash of its meaning with 8dp corners: 보내는 중 and 전달 중 are
  `accentInk` on `accentWash`, 확인 필요 is `warnInk` on `warnWash`. `inboxChipOf` is its rule.
- **Chip of a screen of More** (`MoreChip`): `okInk` on `okWash` (사용 중, 로그인됨), `dangerInk` on `dangerWash` (다시 로그인 필요),
  `accentInk` on `accentWash` (고정됨), `text` on `chip` (보기만, 로그인 안 됨).
- **App version screen**: long-press the connection of the chat's head, online or offline, to open the app version
  screen of More (its row of the More list opens it too). Under the head two `MoreValueRow`s
  divided by a line show 버전 이름 and 버전 코드 of the installed build. The back arrow and system Back lead to the list of More; the chat keeps its draft and scroll
  position. No server request, new color, or transition animation. The connection exposes the 앱 버전 보기
  accessibility long-click action. Tags: `connection-status`, `app-version`, `app-version-name`,
  `app-version-code`, `app-version-close` (the back arrow).
- **Gateway screen** (`GatewayPage`, `ui/Pairing.kt`): three groups and the voice.
  - 연결할 곳: one row of 64dp for each enrolled gateway (`GatewayLabel`: the agent's picture at 24dp where the mockup has an
    icon, the name over its connection line and its address). A press on the picture and the words switches to that gateway
    (tag `select-<id>`); the gateway in use has the chip 사용 중 and no press. 삭제 (Danger) turns into 삭제 확인 (Stop) in its
    place.
  - 새로 등록: QR로 등록 (large Main button with the `qr-code` icon), the hint, the address and the enrollment text as fields with
    12dp corners, 등록 (large Plain button, usable by `enrollReady`). The first screen of a phone without a gateway
    (`PairingScreen`) shows the same two groups under a `TitleHead`, without the page bar and without a way back; its notice
    stands under the scroll.
  - QR로 등록 has the phone ask for the camera and opens the scanner only once it is allowed, so the scanner's own words for a broken camera are left
    for one. What is in the way otherwise (`cameraHelpOf`, improvement 1064) stands in the place of the hint, in a box on `deep` with 12dp corners and 14dp
    inside: 카메라를 쓸 수 없습니다 (15sp SemiBold), why, and under it 카메라 허용하기 while the phone still asks or 폰의 설정 열기 when it does not;
    a phone without a camera has neither. The words of the hint come last, over 카메라 없이 등록하기, which goes to the field for the enrollment text. The
    box goes when the camera is allowed, and the scanner opens when that happened on the way of one of its buttons.
  - 버전: 게이트웨이 버전 over `current`, or "`current` · 새 버전 `latest`" while the gateway names a newer one, with 업데이트 at the end of
    the row (`gatewayUpdateOffer`: none for an install the gateway cannot update; 업데이트 중 and switched off while one runs;
    switched off with the line of the waiting questions and 확인함 열기 while inbox questions wait). The button opens the same
    confirmation as the chat's notice; the line of a running update or of a failed one stands under the row (`liveRegion =
    Polite`). The second row is 앱 버전 as `versionName (versionCode)`.
  - 음성: the read-only row of the language screen, and here also the bar and the step of a running install and the reason of
    the last failure.
  Tags: `gateway-page`, `gateway-<id>`, `gateway-avatar-<id>`, `select-<id>`, `remove-<id>`, `confirm-remove-<id>`, `scan`,
  `camera-help`, `camera-ask`, `camera-settings`, `camera-manual`, `server`, `token`, `enroll`, `pairing-message`, `gateways-version`, `gateways-gateway-version`, `gateways-app-version`,
  `gateway-update`, `gateway-update-confirm-text`, `gateway-update-confirm`, `gateway-update-cancel`,
  `gateway-update-questions`, `gateway-update-open-inbox`, `gateway-update-line`, `voice-status`, `voice-status-state`,
  `voice-install-progress`, `voice-status-stage`, `voice-status-failure`, `voice-status-hint`, `close-gateways` (the back
  arrow).
- **Waiting and unreachable screens**: the wait for the computer is centred on the flat page: the hint (15sp), the number
  (44sp ExtraBold `strong`, the largest thing on the screen), the time left (12sp muted), 취소. The screen of a gateway that
  cannot be reached has a 22sp ExtraBold title, the reason (15sp muted), the gateway picker below, 다시 시도 (Main) and, under it,
  이 기기 다시 등록하기 (Plain, tag `gateway-unreachable-enroll`), which opens the gateway screen of More. Both
  stand there on every failure and for every gateway, because nothing else on this screen leads to the enrollment. Back leads
  from the gateway screen to this one, and the saved enrollment changes only when a new one is complete. One centred hint (12sp
  muted, tag `gateway-unreachable-hint`) under the buttons says so, and when to enroll again, in the same words for every failure.
- **Gateway picker** (`StatusGatewayPicker`, the work page and the unreachable screen, improvement 959): a `Picker` with the
  gateway in use, so ten gateways take the room of two. The dot is `ok` with 연결됨, `icon` with 연결하는 중… (also right after a
  switch) and `danger` with 연결 끊김. Its list is 320dp wide and at most 305dp high, five rows and a half, so a longer list
  scrolls in itself. On the unreachable screen the row stands in the middle of a place as wide as the list, and the list
  opens in the middle of the page. Each of its rows is a `GatewayLabel` with the chip 사용 중 for the gateway in use
  and says "selected". Neither the row nor the list takes a press while the app is `busy`. On the work page (`WorkGateways`,
  improvement 953) the picker also stands for a single gateway, what the computer of the gateway in use uses stands under the row, at
  most 444dp wide, and each row of the list has the same for its own computer under its name. There the list is at most 418dp high,
  with a 1dp `line` between two rows. Tags `status-gateways` (the row), `status-resources` (the values under it),
  `status-gateway-<id>` (in the list).
- **Resource meters** (`ResourceMeters`, `ui/ResourceMeters.kt`, improvement 953): CPU, RAM, 디스크 and 엔진 beside each other,
  10dp apart, in columns of 0.7 : 1 : 1.12 : 1. Each has its name (12sp `muted`) over its value (12sp SemiBold `strong`) and a
  bar 4dp high with round ends, `accentInk` on `track`, as long as the share in use and never shorter than 2%. A value always
  stands with its whole ("15.6/24GB"); the engine is measured against the memory of its computer. Where the room is under
  270dp for text of the normal size the four take two lines, 8dp apart. A value that was not read is "-" with an empty bar.
  Before the first answer the names and the empty bars stand alone. A gateway older than the route says 업데이트하면 보입니다 and one
  that does not answer 연결할 수 없음 (12sp `muted`). Under the picker these words keep the height of the values, so no answer moves
  the page. A row of the open list keeps the height it opened with; in a list that opens with the words they stand 38dp in,
  under the name, and the row is lower. A screen reader hears sentences instead of the bars ("RAM 24GB 가운데 15.6GB 사용"). The
  app asks every gateway by itself every 15 seconds while the work page shows and the app is in front, and at once when the
  connection of the gateway in use changes; when the page is left the values are forgotten.
- **Accounts notice** (`ui/AccountsSettings.kt`, plan web-onboarding-login todo 9): the `dangerInk` line under the "Model
  accounts" row of the More page, never a row in the chat header (work c9818246 removed that row: it took screen
  space while chat still worked). An account that must sign in again shows "Sign in again: <names>" (known providers by their
  model picker label); else a gateway whose status says not ready shows "Sign in to a model account". None for an older
  gateway, an unknown state or an engine without account commands.
- **Model accounts screen**: the More page lists a "Model accounts" row, the first of its settings (tag
  `settings-accounts`; its line says how many accounts each provider has, and the notice text stands under it while a
  sign-in is needed; left out when the gateway has no accounts routes).
  The row opens a screen of More under the shared head (the back arrow has the tag `accounts-close`). Its sections are divided
  by 1dp lines and have no cards. A provider the phone signs in to: a 10dp dot (`claude`, `chatgpt`, or `icon` for another
  provider; `providerDot`), its short label at 17sp ExtraBold over the gateway's name, its state chip, and at the end of that
  line (under it where the line has no room) 로그인 (Main) or 계정 추가 (Plain, with the `plus` icon). Each account: 계정 N in the
  provider's order at 15sp SemiBold with the chips 고정됨 and 다시 로그인 필요, its name under them at 12sp muted, then 다시 로그인 (Main
  when needed), 시험 (짧은 요청 1회 사용) on an account the gateway marks `canTest` (improvement 903; the web's own label, whatever
  the provider), 고정 / 고정 해제 and, last, 제거 (Danger) on an account the gateway marks `canRemove` (improvement 913). 제거 opens the web's
  question under those buttons (`RemovalConfirm`, the box of the security lists: the consequence in `warnInk` at 12sp, 제거 in the Stop
  material, 그대로 두기, which has the focus); before the last usable account it adds the web's warning. While it runs neither button takes
  a press. Its end is one 13sp line: 제거했습니다 in `okInk` under the provider's accounts, or the reason in `dangerInk` in the row of
  the account (under the accounts when that row is gone too). How a test went is one 13sp line under those buttons: 시험하는 중… in `muted` while no
  button takes a press, then the outcome in `okInk` or, for a failed or refused test, in `dangerInk`. A running sign-in stays the one card of the screen (12dp corners, `card`, 12dp padding): one
  thing to answer. "다른 제공자 (N)" is a row with the line "API 키와 다른 로그인 방식" and a chevron that points down while the others
  show; they are two groups, API 키 and 다른 로그인 방식, with rows divided by lines. The two help lines stand at the end of the
  screen. Every limit is a visible 12sp muted help line, and the reason stands on each row without a phone method. A key field
  is masked; a key and a pasted value use a plain `remember` (never saved state) and leave the field when sent. No dialog:
  the providers and the key field unfold in place (section 6).
  Tags: `accounts-screen`, `accounts-close`, `accounts-help-manage`, `account-provider-<id>`, `account-state-<id>`,
  `account-row-<id>-<name>`, `account-again-<id>-<name>`, `account-test-<id>-<name>`, `account-test-state-<id>-<name>`, `account-remove-<id>-<name>`,
  `account-remove-consequence`, `account-remove-confirm`, `account-remove-keep`, `account-removal-<id>-<name>`, `account-sign-in-<id>`, `account-login`, `account-login-open`,
  `account-login-field`, `account-login-submit`, `account-login-cancel`, `accounts-other-toggle`, `accounts-help-key-link`,
  `account-key-<id>`, `account-key-open-<id>`, `account-key-field`, `account-key-save`, `account-help-<id>`.
- **CountBadge**: 12sp Bold `onFill` on a `danger` circle, min 20dp; `99+` cap (`badgeText`, `Pages.kt`). It stands over
  the corner of the inbox item's icon in the bar and in the rail.
- **Text field**: `OutlinedTextField` with `fieldColors()` (input background, `focus` border while it has the focus, neutral border),
  with 12dp corners (`MoreFieldShape`) on the screens of More and the first screen.
- **Agent's picture** (`AgentAvatar`): 26dp (`HEAD_PICTURE`) in every head of a reply, on a phone too (improvement 937), 24dp on a gateway row. There is
  no one-letter avatar. Without an icon of the gateway it is Zig of the BI (improvement 933): `zigmini_profile` at every size, with its
  mouth and no ground of its own. The bolt is `zig_bolt`, `#F5B700` in values and `#FFD02E` in values-night, by the theme of the app, not
  of the device. The main view of `web/zigmini-profile.svg` is the same drawing.
- **App icon** (`ic_launcher`): Zig on the deep violet of the BI (`#4F3AA0` to `#322566`), cut by the lower edge. `ic_launcher_monochrome` is the
  same shape in one colour, for the themed icons of Android 13. The start screen of Android 12 and later shows the app icon.
- **Notification icons:** the small icon is `ic_notify_zig`, and `ic_notify_zig_call`, Zig as an exclamation mark, for a question. The system takes
  only the shape, so the eyes are holes; the body is wider than elsewhere, to read at 16dp. The large icon is the gateway's own icon, else Zig.
- **Day line** (`rowPlaces`, `dayLabel`, `DayLine`): above the first row of each day, in the device's time zone: "Today · December
  29", "Yesterday · December 28", else the date with its weekday, and with its year when that is not this year. As on the web, the
  words (12sp SemiBold `muted`) stand in the middle of a 1dp `neutral` line (improvement 901). A line of the gateway and a text that
  waits can begin a day too; an older waiting text brings no earlier day back (`waitingDays`). The words are asked again with every
  new row and when the user comes back to the app, without a timer. It is a heading for TalkBack. Tag: `day-line`.
- **My message** (`MineRow`, `Bubble`): at the right, no name and no picture. Its references, photos and documents stand
  above the bubble (`bubble` with a 1dp `bubbleLine` inside its edge, 14dp corners, 16x11dp padding, at most 560dp wide). On the side
  of the hand they all keep 38dp from the edge, the middle of the scroll buttons, and at the other side 18dp (`mineRoom`). The bubble
  has 20dp inside at the side of the hand, so its words keep beside a button. So for the right hand everything of mine ends at that
  line, and for the left hand it still ends 18dp from the right edge and a long one begins at the line. Under the bubble one line: the
  time, the tags (voice, send mode) and, for the newest one, "· Read". It ends with the words for the right hand and with the bubble
  for the left one, and keeps beside a button like the words. TalkBack hears the user's name with that line and finds the reference
  action there. Tags: `my-bubble`, `reference-message-<key>`, `reference-action-<seq>`, `read-<key>`.
  Its words are Markdown from the renderer of the answers (`typed` in `ui/Markdown.kt`, `ui/Theme.kt` and `ui/Tables.kt`), the same
  while they wait and when they are stored. The user typed them by hand, so only the marks of these go: a heading, a `- ` bullet,
  bold and code in a line, a closed code block with one word at most behind its marks, a `> ` quote, a table no row of which is
  longer than its head, a link to an http(s) address, and a picture whose address begins with `http://`, `https://` or `/`. All else stays as typed, with every blank line; the table of both clients
  is `core/src/test/resources/typed-message.json`. The bubble is as wide as its words need: a code block does not wrap and scrolls
  sideways in its box, and so does a table. A selection of all the words copies the text as typed (`ui/TypedMessage.kt`), and a part
  copies the words of that part.
- **Reply** (`ReplyRow`): the rows of the agent that follow each other (a notice, an answer, a question card) are one reply
  under one head: the agent's picture (26dp, tag `bot-avatar`), the name (`strong`), the time and a tag. A new day, a message of mine, a line of the gateway or a held
  message begins the next reply. A later row of the same minute has no head; TalkBack still finds the agent's name and the reference action in
  the gap above it. The thin `neutral` line at the left has one piece for each message that is one of its own: an answer that
  can be referred to (`ChatItem.reference()`) and a card. Behind it the line stops for 18dp, and the gap above the next row is
  18dp high instead of 10dp (`RowPlace.apart`, improvement 918). A notice goes with the message behind it, as on the web.
  Inside a reply a row has a head again when its time is not the time in the head above (hour and minute as they show, improvement 936,
  `RowPlace.head`), also between a notice and its answer. The line runs on beside such a head and breaks only behind a finished message. In the
  conversation of a work a step has a head only where it starts a reply. An answer keeps the time it began with when it is done, so no head
  comes or goes with its end.
- **Step row** (`StepRow`): the notice the agent sends before longer work, as one row on `deep` with 10dp corners: the info
  icon, the word "Note" in bold, then its text. Tag: `precomment-<key>`.
- **System line**: a line of the gateway between the messages: the info icon and 12sp text in `muted`, in `dangerInk` for
  an error, whose words also say that it is one.
- **Message tag**: 12sp `text` on `chip` with 6dp corners. The tag of a text that did not arrive is `warnInk` on `warnWash`
  with a `warnLine` edge.
- **Unconfirmed text** (`ui/OutboxRows.kt`, bug 717): a message of mine after the stored ones. While it goes out its bubble
  is at 72%; "Not delivered" and "Delivery unknown" are attention tags and add "Send again" (Main) and "Remove" (Plain) under
  the bubble. Tags as before.
- **Notices** (`ChatNotices`): what needs the user stands above the messages, under the head, in one box (`warnWash`,
  1dp `warnLine`, 12dp corners): a new version of the gateway (download icon,
  "Update" and a quiet close; a row "Open the inbox" while questions wait), an update that runs (without a button; it goes when
  the update ends, and only a failed one or a refused request leaves its reason, with a quiet close), a new session that is held
  (without a button), a new version of the app (phone icon, its hint as a second line, "Download"). Each row is at
  least 44dp: a 16dp `warn` icon, 13sp SemiBold `warnInk` words, one small plain button with its word in `accentInk`. Two
  rows stand under each other with a `warnLine` line between them. The open memo leaves the new app version out. The new
  version is said in the language of the screen. Tags as before, and `notices` for the box.
- **Card** (`Modifier.decisionCard()`, ui/Cards.kt): the one surface around one thing to answer. No side stripe: an open
  card says "답변 필요" in its head, and a card that takes no answer any more steps back to 80% (the web's
  `.approval.resolved`).
- **ActionCard** (ui/Cards.kt): head, detail, form or the choices as they were, then quiet lines, then the requests. The
  head is "답변 필요 · <title>" in `accentInk` while the decision is unresolved and takes an answer, and the title alone
  otherwise (also for a card without a decision, as on the web). While the decision is unresolved the head ends in the link
  "확인함과 연결 ↗" (`card-open-inbox`), which opens the inbox at that item. The quiet lines are "<deadline> · <kind>" and the
  state of the decision (`card-state`, a polite live region) with the recorded answer ("내 답변: …") after it on the same
  line where both fit, so an answered card says its outcome in one quiet line. Sending, a replaced question (with the link
  새 질문 보기), an ended request, an unknown decision (with 다시 시도) and a conflict keep their texts. Tags:
  `action-<actionId>`, `card-state`, `card-replacement`, `card-retry`, `card-gate`, `resolved`, `card-open-inbox`.
- **Choice** (`ChoiceButton`): a full-width GlassButton with its name and description at the left. The chosen one is
  `Main` and has the check icon at its end; the others are `Plain` and keep the place of
  the mark, so a pick moves no word. TalkBack hears "selected". The lock between a choice and a typed answer is unchanged.
  예/아니오 and a migration item's 허용/허용 안 함 stand side by side in two equal halves.
- **Link** (`CardLink`): words without a box, the `hover` ground under a finger and the `focus` line around it.
- **Composer** (`ui/Composer.kt`): one card on `input` with a 1dp `neutral` edge, 18dp corners and a soft shadow. From the
  top: the Mac documents, the reference count with its tags, and the photo thumbnails; the field without a box (16sp, up to
  five lines, 45dp for one line with the gaps that belong to it); a line that says what the tools do (recording,
  recognising, uploading; it holds "Cancel" while recording); the tools. Tools: the memo button with its note icon and its
  word, the clip, and at the end the microphone, the stop square while an answer is written, and send as an arrow on the Main
  material. The microphone is the Stop material while it records and switched off while the recording is recognised; the
  three say their names to TalkBack. In a narrow width the memo button loses its word; every tool is a 44dp press. Tags:
  `input`, `memo-open`, `attach-open`, `ptt`, `ptt-cancel`, `interrupt`, `send`, `send-images`,
  `composer-status`. For the left hand the row of the tools is its mirror image (section 7, The two hands).
- **Clip menu** (`ClipMenu`): a panel that floats above the clip (`pop`, 1dp `neutral`, 14dp corners, 280dp wide). It begins at
  the left edge of the clip, or for the left hand ends at its right edge, and stays inside the window. Rows of
  at least 44dp with an icon, a name and a short note: "Attach photos" (the photo picker; "Up to 4"), "Attach a file of the
  computer"
  (opens the list that typing @ opens; dimmed while no file can be attached, and a press then says why in a toast: Windows, a
  gateway that takes no files, or a connection that is still being made; nothing about it stands in the composer itself),
  "Refer to a message" (says "Swipe a message to the left."; a press only closes the menu), "Pick a skill or command" (puts the lone "/" in an empty draft, which
  opens the slash menu; switched off while the draft has words or references). A press outside or Back closes it. Tags:
  `attach-menu`, `attach`, `attach-file`, `attach-ref`, `attach-bookmark`, `attach-command`.
- **Memo panel**: fills the chat area, `pop` with a 1dp `neutral` edge and 14dp corners. Head: the title over "Saved
  automatically", then Close, the clip with the photo count, Copy; a 1dp `line` under it; the photos; the field without a
  box. Behaviour and tags as before.
- **SlashMenu**: a list of `/name` (monospace 13sp text), one-line description (12sp muted, ellipsis), source
  OutlineTag; the active row on `hover`; a 12sp muted note for loading / failure (with a 다시 시도 button) / no match.
- **PhotoTile**: 104dp wide and 64dp high, 8dp corners; its remove mark is the X icon on a 22dp scrim in a 44dp press at the
  corner of the tile. That press ends 8dp beside the middle of the photo, so only the ✕ removes (bug 899). The tile is not higher:
  an unfolded phone with its keyboard open leaves the text of the memo two lines.
  In the composer a press on the photo itself does nothing. Its photos stand in one row, 6dp apart (tag `attachments`). Four are
  434dp wide, so on a phone the row scrolls sideways, and a photo that is added past its end comes into sight. At a side where more photos
  lie the row fades into the card over 24dp: at a width of 390dp only 4dp of the next one stand in sight. They do not wrap: a
  second row would push the tools off a short screen.
  In the memo (improvement 897) the whole photo is a press that saves it, named "Save photo", under the press of the ✕. The
  download icon on the same 22dp scrim stands at the bottom start, away from the ✕; it is "…" while the photo is saved. A photo
  that is being uploaded or is not loaded has no such mark and saves nothing. Tag: `memo-image-save`.
- **Picker** (`ui/Picker.kt`, the model of the chat head and the gateway of the work page): what is in use in one row without
  a box, at least 44dp high: a 7dp dot, the name in 13sp SemiBold, an optional state in 12sp muted and a 14dp chevron, 8dp
  apart. A long name is cut, the state never is. A press opens a Material 3 `DropdownMenu` in its defaults on `pop`; a press
  beside it and Back close it. A screen reader hears a drop-down list. The models have 12sp Bold muted provider headers.
- **Scroll buttons**: two round 44dp buttons, 6dp apart, 16dp from the right edge (for the left hand from the left edge) and 8dp
  above the composer, in the plain
  button material over a ground of `input` at 40%, so the message shows through a button and is not cut off by it; the low-spec look is
  opaque. My own words and the time under them end beside the buttons (My message above); an answer runs under them. Up holds the
  list at the message while an answer comes, down to the end follows it again, and so does sending a text (bug 894). The user's own
  hand lets go on the first step up, however near the end is, and follows again on the way down within 40dp of the end (bug 895, the
  web's rule). What counts is where the list went: a diagram that scrolls inside a message, a table pushed sideways, the keyboard
  and a chat that got shorter decide nothing.
- **Chat images**: the save mark is the download icon on a 34dp scrim in a 44dp press, named "Save to Photos".
- **Mac documents** (`ui/HostDocuments.kt`): a chip on `card` with a 1dp `neutral` edge, 8dp corners and 8dp padding, in the
  composer and in a sent message.
- **Radial skill buttons** (`ui/RadialSkills.kt` for their places and their way, `ui/SendModes.kt` for their material; improvement
  924, after the approved mockup): a press on the send button doesn't send yet. The button turns into "Plain" where it stands (54dp,
  14dp corners, the main button material, the arrow over the word), and "Swarm" and "Ultra" (60dp, 14dp corners, a 20dp icon over the
  word) open on an arc around it. A press on one of the three sends. Two quick presses on the same place are the plain send: the
  second one counts from the first frame on, and only one text goes out however many presses follow.
  The arc has a radius of 124dp from the middle of the send button: Swarm at 102 degrees, Ultra at 138 (90 is straight up), on a pale
  band 76dp wide (`ZigSend.band`). One mode alone takes Swarm's place. For the left hand the places are mirrored (`handX`). Where the
  screen has less than 155dp over the send button (`arcFits`), as with an open keyboard on a phone on its side, the two stand in a row
  beside it, 124dp and 200dp away, past the stop button.
  Nothing is dimmed. The menu lies over the whole app as one layer (`ShowOverApp`), so a press anywhere else, and Back, only close it:
  what lies there takes no press, the keyboard stays open, and the text and its caret stay. It is no window of its own, because a
  window takes the keyboard from the field. The stop button works while the menu is open. The menu closes too when the draft is
  emptied, another page opens or its offer ends. The two scroll buttons stand 6dp above Swarm meanwhile; where the messages are too
  low for that they fade out until the menu closes.
  The word on a button grows with the text size of the device up to 15dp, as far as the button has room.
  The inside of Swarm and Ultra is the approved moving glass (work 270511de), from the bottom up; 1 px of the mockup is 1 dp:
  1. Android 13 and newer only (`ui/SendModeGlass.kt`, chosen by `sendGlassOf(sdk)`): the chat behind the button,
     blurred by 1.5dp, with 1.7 times the colour, and bent at the rim like the web's lens (`lensMap` of
     `web/sendmode.js`: a 6dp edge, displacement 46dp, along the button's 14dp corners). The chat is recorded into
     a graphics layer while a button is present, on the page colour of the theme, `Zig.bg` (it has no background of its
     own, and a clear recording would show
     the untouched messages through the bent copy), and drawn again inside the button, in a layer of its own with a
     `RuntimeShader` render effect. That layer is as large as the button, without a margin, and cut to it. No library is
     added. Older versions leave this part out and show the messages through the glass as they are.
  2. The clear glass over the whole button (`ultraMat`, `swarmMat`).
  3. The dense middle behind the icon and the name (`ultraCore`, `swarmCore`): 5dp in from the edge, with 9dp corners and an edge
     blurred by 4dp like the mockup's `blur(4px)` (`coreAlphaAt`: half at the edge and a smooth fall to each side, no step to see).
  4. The water (`ui/SendModeWaves.kt`) as one group at 80%, full inside 66% of half the button and down to 40%
     at the rim. Each wave is one picture: its whole surface with its colours, one period wider than the button,
     painted once into a layer of its own and then only moved. No picture is one period that repeats, because
     the joint shows as a faint line. The 80% and the soft edge belong to the group's one layer; no single wave has a
     clip or a mask. The pictures begin 3dp below the top of the button, so the surfaces stand as high in it as in the mockup's.
  5. The light: Ultra has a 2dp rainbow ring and a soft ring (`ringSoftAlpha`: a band of 4dp along the rim,
     blurred by 4dp, at 55%, in the brighter rainbow, 40 degrees ahead). Both start at the top like the mockup's conic
     gradient; a sweep gradient starts at the right, so it is turned back by 90 degrees. The soft ring is its turning
     colours cut down to a picture of its band, inside the ring's own offscreen layer; the ring is one stroke along the
     outline. Swarm has a red glow from below. Both have a soft highlight spot near the top left, a light top edge
     and a thin line along the edge, which the ring of Ultra covers.
  Under a button lies one soft shadow (`skillShadeAlpha`), outside the glass only, because the clear glass would show it. The soft
  pictures (dense middle, band of the soft ring, shadow) are painted once for the whole app from `softEdge`, one pixel for each dp, and
  work on every Android version the app supports.
  `ui/SendModeWaves.kt` is the only owner of the water: its layer table, its clock, the switch that stops it and its
  drawing. Another way to produce the waves replaces that file only.
  The menu opens while core `offeredModes` offers a mode and the send button itself would send: the draft holds words and
  does not start with "/", neither the slash menu nor the Mac file sheet is open, the memo is closed, no session change
  and no upload runs, attached documents are ready, and the conversation's commands list the skill, each mode on its
  own. Else the press sends at once, as it always did. A gateway that did not answer `sendModes` in its snapshot would drop the mode,
  so it gets none and is not asked for the commands. The commands are asked for when a draft first holds words; a list that could not
  be read offers nothing and is asked for again with the next draft.
  Swarm and Ultra send the draft through the send button's own send, with the mode beside the unchanged text (`input.text`
  `mode`); main then starts a new work with it. A send that is not taken keeps the draft. A refusal of the gateway
  (`invalid_send_mode`, `send_mode_unavailable`) is an `error` event and shows like any other send error: the chat's
  error line, and a held document submission is released with its code. A long press shows the mode's help above the
  buttons in a bubble that floats (`pop`, 1dp `neutral`, 6dp corners, 10dp padding, 13sp `text`, at most 280dp
  wide, and 440dp over the row); a tap on it, the same long press or a send puts it away. Tags: `send-modes`, `send-modes-close`,
  `send-modes-stop`, `send-mode-plain`, `send-mode-swarm`, `send-mode-ultra`, `send-mode-help`.
  With the low-spec switch on, Swarm and Ultra are the low-spec material of `web/theme.css` in the same shape and place: one plain
  fill (`ZigSend.plainFill`) with a 1dp line inside its edge (`ZigSend.plainLine`) under a white icon and name. They have no
  lens, glass, water, ring or shadow. The menu comes and goes at once, a button shows a press by its darker fill and the keyboard's
  focus by the `focus` line, and nothing asks for a frame (`SendModeScreenTest`).
- **Send mode tag**: in the head of a message that was sent with a mode, after the voice tag: the button's icon at 12dp
  and "Ultra" or "Swarm" at 11sp SemiBold in a 4dp-rounded 1dp outline with 4dp side padding (Ultra: `ultraTagLine`
  outline and a gradient name, on a light page over `ultraTagFill`, because the light name does not read on a light
  ground; Swarm: `swarmTagFill` with a `swarmTagLine` outline). The mode is read from the message's
  stored `mode` field only (core `sendModeOf`), so history shows it too. A skill command the user typed is no mode
  send: it stays as typed and gets no tag. Tags: `send-mode-tag-ultra`, `send-mode-tag-swarm`.
- **Inbox page** (ui/InboxScreen.kt): one of the four pages, so it has no back arrow; the bar, the rail, Back and Escape
  lead away. Its head is the title (a heading, `inbox-title`, which takes the focus when the page opens) over the counts
  as a quiet line, then a 1dp `line`. Connecting, offline, loading and a failed list are one quiet line under the head
  (`dangerInk` for offline and a failure, the failure with a Plain 다시 시도); the security checks have such a line of their
  own. An empty list says so in two quiet lines at the start of the list. 더 보기 is a full-width Plain button after the
  last item.
  A list that stands at its top stays there when a question comes in or goes, so the newest one is seen; a list that was
  scrolled keeps the place of the card it shows.
- **An answer not sent yet** (`AnswerDraft` in ui/Cards.kt), what is picked and typed on a question, is kept while Android builds the
  screen anew (a phone that folds, unfolds or turns), out of sight and on another page. A changed question starts empty.
- **Inbox item**: a card. Head: who asks (the work, the main conversation or a conversation; one line with an ellipsis)
  and the state chip at the right. Then the question as 15sp Bold text, the detail (folded to 6 lines, 전체 보기 as a
  link), the conversation context (a link that opens one block for each message), the form or 원래 선택지, a lost answer,
  the quiet list of its facts (`decision-meta`), the recorded answer as a quiet line, the requests with 원문 보기 as a
  link after them, and 삭제.
- **Facts of an item**: a list of two columns in the quiet ink, the names (SemiBold) in a column as wide as the longest
  of them: 종류, 생성, 기한 (its time, with "(지남)" once expired; "없음" for a live request without one; no row
  otherwise, `deadlineLineOf`), 상태 (the request's state, `dangerInk` once expired, and "· 필수") and 대기 이유. TalkBack
  reads a row as one.
- **Inbox delete**: a Plain 삭제 under the requests of every item except one in transit. It opens an inline confirmation
  (`Modifier.confirmBox`): a box on `input` with 12dp corners and a 1dp `neutral` line, or the `dangerLine` where deleting
  also cancels the question, with a Stop button and 그대로 두기. No dialog and no swipe.
- **Security check** (ui/SecurityHolds.kt): the same card in the chat and in the inbox: title, conversation and id, the
  values in a `deep` block (monospace, selectable), the state as a quiet line (`okInk` only for a confirmed send), the
  notes, 보내고 기억하기 (Main) over 이번 전송 취소 (Plain) at full width, then 상태 확인 and 표시 숨기기.
- **Tool cards**: a proposal is its title (15sp Bold) and its facts, each a name over its value; 이 도구 허용 (Main) and
  허용하지 않음 (Plain) share one row. A migration item is a `deep` block with its two choices. 권한 관리 is a link that
  opens the grant in a `deep` block with 권한 회수 as a Stop button.
- **Allowed values and baseline terms** (security screen of More): two groups as in the mockup: a 13sp ExtraBold muted
  name (a heading), rows divided by 1dp lines with the value in monospace 14sp SemiBold over its quiet lines and a Danger
  제거 at the end, the note, then 상태 확인 (and 전체 삭제) and the inline confirmation in the danger line.
- **Notice line** (errors): unchanged: 13sp `dangerInk` across the width above the composer, tap to dismiss.
- **Links in texts** (`ui/LinkedText.kt`, found by `inline` in `ui/Theme.kt`, the address rules in core `Links.kt`): web
  addresses in the user's messages, in answers and their tables, in short notices, in question cards and in the manual are
  `accentInk` and underlined. In the description of an option button a link keeps the ink of the button, so a button has one ink. A
  tap on the letters opens the address in the phone's browser through Compose's `UriHandler`, like a tapped chat image. Only
  `http`, `https` and `www.` addresses become links; code, file paths, a permission card's command and other schemes stay text.
  A link to a section of the same text (`[text](#section)`) shows only its words, because the app has no jump to a section; in my
  own message it stays as typed.
  The tap is only watched, as in a diagram, so a long press, a drag, the left swipe and a tap that stops a moving list work on
  a link as on any other text. TalkBack finds the link inside its message.
- **The copy of a long press** (`ui/AutoCopy.kt`, improvement 956): text on every screen is selected with a long press and a drag,
  and copied when the finger lifts. The app, each dialog (`ZigDialog`) and each popup (`ZigPopup`) stand in one
  `CopyOnSelectWindow`, so a new screen needs nothing. A selection takes every text between its two ends by their height on the
  screen, so what stands beside or over other text has a `CopyOnSelect(pane = true)` of its own: the side column, the detail of a
  work, the memo and the bubbles. A message keeps its own as before. The words of what is pressed stand in `DisableSelection`, or a long
  press would copy a button's name in place of pressing it. A field opens the phone's own menu, with Paste, and copies too; a
  masked field and a `SecretField` do not copy. A `Picker` and the list it opens stand in one `DisableSelection`, since that list is
  a window of its own with nothing to copy.
- **MarkdownTable** (`ui/Tables.kt`, recognised by `ui/Markdown.kt`): a Markdown table inside a zigmini answer. A table is a
  header row with at least one `|`, a delimiter row with the same number of cells (`---`, `:--`, `:-:` or `--:` per column,
  outer pipes optional) and the pipe rows after it until a blank line, a line without a pipe or a code fence; `\|` is a
  literal pipe, a short row is padded and a long row cut to the header's cells. Pipes in ordinary text, inside a fenced
  block, a header without its delimiter row or a delimiter with another cell count stay text, exactly as before. Every
  cell is its own selectable message-body text (15sp / 22sp, inline bold and code work) with 8x4dp padding, aligned as its
  column says; the header row is SemiBold on `deep`; cell lines are 1dp `neutral` inside a 1dp `neutral` 8dp-rounded
  frame. A column is as wide as its widest cell up to the 220dp cap, longer content wraps inside the cell, and all cells
  of a row share the row's height (the table draws the grid, so a short cell never breaks a line). The table keeps its
  content width: wider than the message body it scrolls sideways inside the answer, 6dp above and below, and never
  widens the chat list, which stays the only vertical scroller; a long press still selects and auto-copies across cells
  and the text around the table. Tags: `md-table` (the scrolling viewport), `md-table-grid`, `md-table-header`,
  `md-table-cell`. The streaming cursor is not table input: it follows the last text block or appears below a final table.
- **Copy buttons of an answer** (`ui/CopyButton.kt`, the blocks found by `ui/Markdown.kt` with `copyable`): every fenced code
  block and every quote of a zigmini answer and of my own message has the outlined copy button of the work ID (12sp SemiBold, 1dp `neutral`, 8dp
  corners, 48dp touch area) under it, at its start. There it covers no text and stays clear of the scroll buttons that float
  over the end of the chat. The code stands on `deep` with 8dp corners and 8dp padding, monospace 15sp / 22sp, and wraps as
  before; a quote looks as before. The code button copies the lines without the fence, the language and the indentation of a
  list; the quote button copies the lines without their first `>`, so numbers, lists, blank lines, an inner quote and a code
  block inside it stay as written, and an inner quote has no button of its own. While an answer is written its last block keeps
  the place of its button unseen, so nothing moves when the button comes. The question cards and the manual have no such
  buttons: an answer option is a button itself. Tags: `md-code`, `md-copy-code`, `md-copy-quote`.
- **Work page** (`ui/Frame.kt` `WorkBoard`, the drawing in `ui/WorkStatus.kt`, after the user's reference reel): the Work page
  of the frame. Its item of the bar or the rail (`status-toggle`) shows it like a tab; the chat's item or Back returns, and
  the chat keeps its scroll. The head is one row of 56dp: the name "작업 현황" (22sp / 29sp, ExtraBold, `strong`) and at its
  end one tag for each state that is a problem with its count, in the order failed, broken, not responding ("실패 2");
  a state without a work has no tag, and on a narrow screen the tags go under the name. Under a 1dp `line` the page is one
  scroll: the subscription usage, the gateway picker with what the computer uses, the drawing, and its legend (an 8dp dot in the
  card's own state colour with the states it stands for, 12sp SemiBold, 18dp between items). The drawing has its own
  height; the page around it scrolls. From 800dp the same drawing also stands in the side column beside the chat and the
  inbox, under the usage and in one scroll with it, never in two places at once.
  A "작업 상태" heading (no counters), then one drawing in the dark
  `ZigColors.Status` palette in both themes (section 2), on its `deep`, which reaches 8dp past it on every side: a fixed user block (3x3 dot grid, warm bold "나", muted "사용자") above the ZIG
  hub. The hub IS the main session and has no words. With the built-in icon it is Zig made of 2,325 dots, which takes the pose of what
  goes on (`hubState`, below). With a picture of the user's own it is that picture, gathered from dots, and says no state. In both
  its ring spins while main is Running, and stays visible but still while idle, waiting, unknown or missing.
  Other conversation sessions are absent from the board, but a running one keeps the caption from reading "지금 하고 있는 작업이 없습니다".
  The hub has a dashed ring, and 6 fixed work slots in 3 left/right rows (`card`, 4dp, corner brackets in the colour of the slot) on
  curved links with ports of the same colour on the ring. The links of the upper row leave the ring at most 0.70 radians steep and
  those of the lower row 0.36, clear of the head of a Zig that calls and of a bolt on the ground. Cards are 122dp high with 16dp between two rows and
116dp wide. With bigger letters they grow by the same measure (183dp at 1.5), in every language alike; smaller letters change nothing. Where that leaves a link less than 16dp of run beside the ring, a card gives up to 8dp of its width (112dp on a phone of 390dp).
  A card shows its mini (42x56dp, in the colour of the slot) beside a 14sp / 16sp title of up to 4 lines, and under both the state
  word (11sp / 13sp, with its dot), the relative time with the heavy-slot tag, the model and the models of the sub-tasks. The lines
  under the title keep their room, a long state takes two or three, and the title gets the lines that are left, so no text leaves the
  card or reaches the mini. A title whose longest word is wider than its line gets letters just small enough for that word, down to 11dp;
  only a word that is too wide even then, such as a path, breaks. The state follows the same idea, and a long
  heavy-slot tag leaves the first letters of the time. The two lines of the user block are 24dp each at every size of the letters. The mini takes no press of its own: a press on it is a press on the card. A waiting work with `waitingFor: "children"`
  says "하위 작업 대기" on its card and in the caption; other waiting works say "대기 중". An unresponsive work with
  `stopped: true` (bug 765: nothing of it runs any more) says "멈춤" there and keeps the unresponsive `warn` color; other
  unresponsive works say "응답 없음". A tap on a card opens the conversation of its
  work, whatever its state (TalkBack: "대화 열기"; improvement 928). Only a completed and a cancelled card can be cleared, and no
  card says so, because the words do not fit one: a broken card (bug 597) and a failed card (bug 624) stay until the work moves on.
  Empty slots have a dashed neutral outline and "빈 칸". Long-press any filled card to show its full title in an in-tree
  bubble clamped inside the drawing; tapping anywhere hides it, and another long press replaces it (same card hides it).
  The bubble of a card that can be cleared has "칸 비우기" beside "ID 복사", both in a row of their own under the title; it
  empties the slot through the gateway and opens nothing (`work-status-clear`). A gateway without work chat keeps the older
  way (`WorkStatusPanel`'s `talks` is false): completed and cancelled cards show "눌러 비우기" and a tap clears them, a tap on
  any other card opens the detail of its work (TalkBack: "상세 보기"), and the bubble has no button for it.
  Below: a caption pill (latest change: title · state · relative time,
  13sp, refreshed every 30 s) and a "+N 대기" tag from the gateway queue. Before this connection's snapshot or while offline the
  caption says it is checking. The cards of the last board stay then at 55% and say "확인 중", and Zig and the minis lose their colour.
  An empty list says no work is running. The screen scrolls when shorter than the drawing.

  The mini of a card shows its state (`miniState`):

  | State of the card | Pose |
  |---|---|
  | 진행 중 | works: the bolt darts in a zigzag |
  | 하위 작업 대기 | hands on: a small mini at each side |
  | 대기 중, also for the next instruction | waits: the bolt over its head |
  | 입력 대기 | calls: upside down, an exclamation mark with rings around its dot |
  | 완료 | smiles |
  | 고장, 실패 | hurt: the bolt is broken |
  | 취소됨 | rests with closed eyes |
  | 응답 없음, 멈춤, 확인 중, and every card without a connection | grey, the bolt on the ground |

  Zig shows the first line that holds (`hubState`): no connection, grey; a work asks, calls; a work is broken, hurt (a failed one does
  not count, because its card stays until main clears it); main works, works; a work runs or waits for its sub-tasks, hands on; nothing is
  known of main, grey; a work is open (waiting, not responding, failed, unknown), waits; else rests. The web page has the same table;
  `test/fixtures/zig-states.json` holds both to it.
- **Subscription usage** (`ui/Usage.kt`, rules in core `Usage.kt`, the web page's `web/usage.js`): above the drawing on the
  Work page (padding 12dp / 18dp, rows at most 480dp wide) and in the side column (8 / 16 / 10dp, closer rows). Head:
  "AI 구독 사용량" (15sp / 21sp, ExtraBold), the switch 사용 / 남음 (two words of 12sp SemiBold in a 28dp frame on `deep`
  with a `neutral` line and 9dp corners; the chosen word on `input` with 7dp corners), which goes under a title that leaves
  it no room (`switchBeside`). The fold button ends the first line. One row for each limit, in this order for each provider:
  the five-hour limit ("Claude · 5시간"), which an account reaches first, the weekly limit, the week of each model. The first
  and the last stand only while an account has that limit; an account without it keeps an empty place there, and no word says
  that a limit does not exist (improvement 1060). The weekly row always stands and says why an account shows no value. A row: its
  name (12sp Bold) with the side that shows, which gives way first on a narrow screen, and at its end "계정 N개 · 상세 보기 ›". Under it a place for each account
  of the provider, up to five in a line (14dp apart, 10dp from four accounts): the number on the provider's colour
  (`claude`, `chatgpt`; 16dp, 5dp corners), the percent (13sp ExtraBold), a 6dp bar on `track` with the 2x12dp `pace` mark
  where an even use would stand, and the time to the reset ("4d 19h", 12sp Bold). A press anywhere on a bar with a mark
  opens a bubble with the suggested use in percent and a line on what it means (improvement 904): the send modes' bubble
  (`pop`, 1dp `neutral` line, 6dp corners, 13sp / 19sp, at most 300dp wide) in a window of its own, 8dp under the bar, or
  over it where the screen ends, at least 8dp from the sides, with a 6dp point at the mark. A press on it or beside it, a
  swipe and Back close it. TalkBack finds the bar as a button with the same words. An account without a value says why
  ("읽지 못함", "한도 정보 없음") or has a 로그인 button that opens the model accounts; a value kept from an earlier
  read says its time. From the moment a limit resets its old value is gone and "초기화됨" stands there, with an empty bar, until a new one
  is read (`usageHasReset`, bug 1065). "상세 보기" shows the accounts of that provider in the place of the rows, divided by lines, each
  with every limit, when it resets and when it was read, under a 돌아가기 button. Words above the rows tell the other
  states: no account (with 모델 계정 열기), a failed read (with 다시 시도), reading again after that, and values kept from an
  earlier read. The first read of a gateway shows nothing: the panel unfolds once, when that read has ended (improvement 999),
  and what stands under it moves along. So a gateway without `/api/usage` has no panel and moves nothing. The words after a failed
  or refused read keep the height of a button (44dp), so reading again moves nothing until the answer unfolds. The panel folds away
  when another gateway is chosen. New values, and the page that opens again, stand there at once. The side is a choice of this
  device. The panel asks only while the screen is started and the panel is composed: when it shows, on a new connection, and then
  at most every ten minutes, and once more five seconds after a limit has reset (`usageRenewalOf`).
  Tags: `usage-panel`, `usage-title`, `usage-side-used`, `usage-side-left`, `usage-limit`, `usage-cell`,
  `usage-details-<provider>`, `usage-details`, `usage-account`, `usage-window`, `usage-back`, `usage-signin`,
  `usage-notice`, `usage-retry`, `usage-accounts`, `usage-bar`, `usage-pace-bubble`.
- **Conversation of a work** (`ui/WorkTalkPage.kt`, the state in core `WorkChat.kt` and `WorkTalks.kt`, the web page's
  `web/workchat.js`; improvements 883 and 928): a page over the Work page, only where `state.snapshot` has `workChat`. Head: a
  back arrow, the title of the work (17sp / 22sp, at most two lines) over its state (an 8dp dot in the state's colour and the word) and what it waits
  for, and at the end the button of the details (`Info`, 44dp). The rows are the chat's own parts: `ReplyRow`, `MineRow`,
  `Bubble`, `DayLine` and the question card. This list has no scroll buttons, so my messages keep the end of 18dp from the edge with
  16dp inside the bubble for both hands (`scrolls = false`). The work speaks as "지그미니(작업 ID 앞 8자)" with the product's picture; main's
  instructions carry main's name and the tag "main의 지시"; the user's own texts say how far they got ("직접 쓴 글 · 전달됨").
  One reply holds the work's words and steps until the answer that ends its turn (`joinsReply`). A step is a box of two lines
  (`deep`, the shape of the chat's steps): its icon, what it is and how it went, at its end what came out in `okInk` or
  `dangerInk`, and under them its summary; a press shows all of the output. That has its lines and indents in order (`StepOutput` with
  core `TidyOutput.kt`, improvement 1115, the web's `web/tidy.js`): JSON is laid out, all else stays to the letter, one step further in is
  16dp, for a tab too, and a long line goes on a step further in than it starts. What the work says between two steps stands in such
  a box too, 13sp / 19sp with its lists and tables. A question stands where it was asked, in the place of its own step, and
  the line at the left breaks behind it, as behind a message of the chat.
  Foot, above the field: while the work answers, a line with "지금 답만 멈추기"; for an ended work, a line on what a text does
  there, with "칸 비우기" while its slot can be cleared; for a work whose folder is gone, why nothing can be written. The field is
  the chat's composer card (`composerCard`, `ComposerField`, `ComposerPhotos`) with "사진", for an ended work "다시 열기", and
  Send, which change sides with the preferred hand. It has no send modes, memo, voice or documents. A text that did not get there
  says why under its bubble, with "다시 보내기" (the same id) and "지우기".
  The list follows its end by the chat's rule (`ui/ListFollow.kt`); while it does not, new rows show "새 글 보기". Every opening
  starts at the end (`WorkTalk.opening`); a phone that folds keeps the place. Under 800dp the detail glides over the
  conversation, and Back leads from it to the conversation and then to the Work page. From 800dp the detail stands at the right,
  364dp wide behind a 1dp `line`, without an arrow, and the head has no button for it.
  Tags: `work-talk`, `work-talk-back`, `work-talk-title`, `work-talk-details`, `work-talk-rows`, `work-talk-step`,
  `work-talk-output`, `work-talk-note`, `work-talk-new`, `work-talk-stop-answer`, `work-talk-said`, `work-talk-clear`,
  `work-talk-input`, `work-talk-picture`, `work-talk-reopen`, `work-talk-send`, `work-talk-failed`, `work-talk-retry`,
  `work-talk-discard`.
- **Detail of a work** (`ui/WorkDetail.kt`, rules in core `WorkDetail.kt`, the web page's `web/workpage.js`; improvements 564
  and 373): over the conversation or beside it, and over the Work page where the gateway shows no conversations, with a back arrow
  and "작업 상세" in its head, as a screen of More has them. While the conversation is open it also has what ends the work, under
  the reason: "작업 전체 멈추기" (Danger), which asks once in a box under it, or "칸 비우기" for a slot that can be cleared. One
  scroll with 18dp at the sides and 16dp between its parts, which lines divide: the state as a tag in its tone with
  since when, the title (18sp / 24sp, ExtraBold), and the reason in the ink of the tone; "확인함에서 조치하기" (Main, with
  the inbox icon) while the inbox holds a question about the work; the facts (담당, 맡긴 모델, 시작, 마지막 활동, 헤비슬롯
  while the work holds or waits for one, 작업 ID as text with the ID 복사 button), each a row with its name at the left
  and its value at the right; "최근 활동" with the newest reports, each with an 8dp dot in the tone of its kind and its
  time; and the other works with a problem, each a press of at least 44dp that shows that work's detail. The start, the
  last activity and the reports come from `GET /api/works/<id>`: until the answer they say "읽는 중…", after a failed
  read "알 수 없음" with 다시 시도, and a gateway without the route leaves them out and shows what the board knows.
  Tones: failed and broken `dangerWash` / `dangerInk`, not responding and waiting for input `warnWash` / `warnInk`,
  running `okWash` / `okInk`, any other state `chip` / `text`.
  Tags: `work-detail`, `work-detail-back`, `work-detail-state`, `work-detail-title`, `work-detail-reason`,
  `work-detail-inbox`, `work-detail-owner`, `work-detail-model`, `work-detail-started`, `work-detail-active`,
  `work-detail-heavy`, `work-detail-id`, `work-detail-copy-id`, `work-detail-report`, `work-detail-failed`,
  `work-detail-retry`, `work-detail-problem`, `work-detail-offline`, `work-detail-stop`, `work-detail-stop-ask`,
  `work-detail-stop-yes`, `work-detail-stop-keep`, `work-detail-clear`.

### Message references

- A stored user message (including image-only messages) or a nonempty completed bot reply can be referenced.
  Bot identity comes only from `message.final`, never a delta or `turn.completed`.
- Swipe a message from RIGHT to LEFT by at least 40.8dp. The first 8dp (the touch slop) say what the finger does, and then it does that
  until it lifts (bug 1120). More sideways than up or down, before the long-press timeout: a swipe. It takes the finger, so the list
  stands still and an arc up or down doesn't end it; a second finger does. Otherwise it's the chat's vertical scroll, as if there were no swipe.
  What a child took (selection, auto-copy, a table's sideways scroll) and a long press are no swipe. The one exception is the
  bookmark's (see there). A swipe also starts on a list that still moves: the finger stops it, and the message follows.
- There is no visible reference button (improvement 33). TalkBack has the action `참조` on the line with the name of the
  message, and the clip's menu says how to swipe. Gesture and action do the same; both work offline and are off during an upload.
  The same gesture to the right is the bookmark (see Bookmark), and each side works without the other.
- Composer references appear above the text field as full-width outline tags, separated by 4dp: `Zig.card`,
  1dp `Zig.neutral`, 8dp corners, 8dp inner padding, 13sp `Zig.text`,
  one line with the role followed by an ellipsized preview, so four tags leave room for chat and the keyboard.
  Each has a Plain `제거` PillButton with a reference-specific accessible label.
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
- Hooks: `reference-message-<key>`, `reference-action-<seq>`, `reference-remove-<seq>`,
  `composer-reference-<seq>`, `sent-reference-<seq>`, `reference-count`.
- Native Compose capture scenarios use the theme of the test device (light, unless a test asks for night) at 320x640dp and 390x844dp:
  long/multiple composer tags, sent snapshot tags and an offline retained draft. Parent runs and inspects captures;
  no visual pass is claimed before that run.

### Bookmark

- The main chat has one bookmark, which the gateway keeps for the web page and every app. Everything the user and main say there can
  have it: what can be referred to, and main's notice before longer work (bug 1105), which takes no reference (`bookmarkSeq`). Nothing
  else can. A gateway from before 1105 refuses a notice and sends no `bookmarkNotice`, and then none is offered on one
  (`offeredOn`). What shows comes only from `state.snapshot` and `bookmark.updated`; a request that fails says so in the notice
  line. A gateway that sends no `bookmark` offers none of this, and neither does the conversation of a work.
- Swipe a message from LEFT to RIGHT: the mirror of the swipe for a reference, with its distance, its 64dp of travel and its rules
  (`messageSwipeEnd`, `messageSwipeOffset`). It marks the message and takes the mark from the one before; on the marked message it
  removes it. What scrolls sideways in a message (a table, a diagram, the code in my bubble: `scrollsSideways`) leaves it that pull while it
  stands at its start, where the pull would show nothing more (`messageSwipeKeeps`, bug 1105). Once moved, it takes the pull to come back,
  and to the left it always does. It works during an upload too. TalkBack has the action `북마크`, and `북마크 지우기` on the marked message, beside `참조`.
  The clip's menu has a row of its own that says how to swipe, under the one for a reference.
- The mark (`BookmarkMark`) is a filled 14dp bookmark in `accentInk` in a 44dp press that removes it: beside the time under my message,
  at the right end of the head of a reply, and at the right end of the gap above a later row without a head. Of a notice in such a row
  it hangs over the top edge of its own box, 9dp of it inside, so that it isn't taken for that of the box above. It never lies on words, and
  no word moves when a message is marked: the press lies over the room around it and goes before what it covers (`zIndex`).
- The button to it stands above ▲, with the look of the scroll buttons and the same filled 14dp bookmark in `accentInk`, only while
  there is a bookmark. Its ground is that of ▲ and ▼, so the words behind it show through, and the colour keeps the picture from looking
  like one of their letters. Those two stay where they are.
  It goes the way of the inbox's 원문 보기: pages back until the message is loaded, here with 500 events at a time, and puts it at the top. A message that history does not have is a notice. The chat does not follow its end afterwards, however near that is.
- Hooks: `bookmark-<seq>`, `nav-bookmark`.

## 6. Motion

### What opens and closes

One rule for the app and the web page (`ui/Motion.kt`; web `--move-open`, `--move-close`): it glides open in 240 ms and shut in
180 ms, both easing out. A second press turns it back from where it stands. What is on its way out takes no press and TalkBack does
not read it. With the low-spec switch, and while Android's animations are off, everything changes at once. Frames are asked for only
on the way: progress is read while things are measured and drawn, so a frame composes nothing, and a thing that is shut leaves the
screen. What is open when it first shows stands there without a glide.

| How | Part | Used for |
|---|---|---|
| Sideways, like a curtain: only the left edge moves; column and strip stay where they are and fade into each other only in the last third before the strip | `PageSide` | The side column of the unfolded phone |
| Floats: fades in while it rises 12dp to its place | `Floating`, `Modifier.floats` | Memo panel, slash menu, Mac file sheet, the clip's menu, the bubble of a usage bar, the conversation and the detail of a work, the button to the bookmark |
| Unfolds in place: its height grows and what stands under it moves along | `Unfolding`, `Modifier.unfolds` | Other providers, key field, the conversation before a question, a long detail, the source of a diagram, the revoke confirmation of a document, the question before an account is removed, the subscription usage with the words above its rows, its number in the strip |
| Takes the place of another: the height goes from the old one's to its own | `Swapping` | The accounts of one provider, the delete confirmation of an inbox item, a tool grant, the hint of the enrollment and what is in the way of the camera |
| Goes to its new place, in 240 ms either way | `glidingMark` | The mark of the chosen page, sideways in the bar of a phone and up or down in the rail of a wide screen, the knob of a switch (`ZigSwitch`), the ground of the chosen word (`WordSwitch`) |
| Goes down below the screen in 180 ms and comes up in 240 ms | `Modifier.makesWay` | The page bar of a phone, for the keyboard |

The chat takes its new width once, when the press comes, and the column glides over it or over the free ground: its lines break one
time instead of on every frame. A chat at its end stays there, and any other one keeps the words at its top (`Modifier.keepsPlace`).
The same holds when the chat gets lower, for the keyboard, a longer draft, a photo, a reference or the line of the voice: its last line
goes along with the composer on the same frame, also in a page that Android builds anew after a fold (bug 917).
The work page and the side column keep their place too: when the usage unfolds or folds above what is on screen, the page goes along
with it on the same frame (`keptScroll`). At its start, or while some of the usage shows, the page stays and what stands under the
usage moves. What is still cut off on the way takes no press.
Pages that change, new messages and pictures that always move are no part of this rule. The model menu keeps the motion of
Material's own menu, and a dialog that of Android's windows.

The page changes at once, and only the mark in the bar or in the rail travels (improvements 912 and 939): past the items between, and from
where it is when another page comes on the way. It moves whatever changed the page, a press, a notification or a question. A bar or a rail
that comes anew (at the start or after a fold) and one that gets another size have it in place. Between items of different heights in the
rail the mark gets the height of the next one on the way (`markSize`). The mark is under the words, the
icons and the count. A word and an icon take the ink of the mark by as much as it covers their item (`markCover`), and the `hover` ground
of a pressed item gives way to it by the same measure. The name of the chosen page is Bold from the first frame.

The bar of a phone makes way for the keyboard (improvement 915). Its room follows the height of the keyboard itself (`barRoom`), so
the composer stands still until the keyboard reaches it and then goes with it, one way only. The bar in that room glides by this
rule: down as soon as the keyboard sets out, and up once the keyboard has left its place. It turns around from where it is, and
changes at once in the low-spec look and with Android's animations off. A bar on its way down takes no press and no focus
(`noFocusWhen`), and TalkBack does not read it. A bar in sight leaves the focus to its items, which take none under a finger: no `focus`
line stays on it. A floating keyboard takes no room, so the bar stays.

A switch has the same motion. The knob of a `ZigSwitch` glides to its other end, and the track takes the colour of the new state by
as much as the knob has come. The ground of the chosen word of a `WordSwitch` is one mark: its two edges go from those of the one word
to those of the next (`markEdge`), so it gets its width on the way with its corners and its line unchanged, and a word takes the
`strong` ink by as much as the mark covers it. The place is counted in items and read only where things are placed and drawn, so a new
language, font or width has the mark in place. A change on the way turns it back from where it stands. A switch that comes anew has
it in place, and so has a value that is read for the first time: the switches of the security screen show off until the gateway
answers, and its first answer stands at once. They keep the gateway's value while a change is saved, so a change that fails moves
nothing. The 50% of a switch that cannot be used comes and goes at once.

### Inline chat diagrams

`zigmini-diagram` complete fences use the version 1 or version 2 contract (`docs/zigmini-diagram.schema.json`).
Unfinished fences remain code. A complete fence that the format refuses shows a notice: `deep` box,
15sp SemiBold title, 13sp `dangerInk` reason, and the source toggle. Version 1 keeps the drawing below.
`MarkdownDiagram` uses `deep` background, `neutral` 1dp border, 8dp corners,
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
or an edge selects it: the node gets a 2dp `accentInk` border on `hover`, joined nodes a 1dp `accentInk`
border, active edges 2dp `accentInk`, and the rest 40% opacity. The same item, empty space or Escape
clears it. A selection never changes a size, a position or the scroll, and a polite live region
announces it.
Tags: `md-diagram`, `md-diagram-grid`, `md-diagram-node`, `md-diagram-left`,
`md-diagram-right`, `md-diagram-source-toggle`, `md-diagram-source`, `md-diagram-edge`,
`md-diagram-edge-label`, `md-diagram-group`, `md-diagram-status`, `md-diagram-invalid`,
`md-diagram-invalid-title`, `md-diagram-invalid-reason`.
Real emulator light/dark and 1.5 font-scale verification belongs to the parent QA lane.

Nothing moves on its own outside the exceptions below. The frame stands still: the icon of the work item took the place
of the header's mascot, which stood still also while the gateway is connected and while Zig works (user, 2026-12-26,
improvement 826). A state changes at once, but for what glides by the rule of what opens and closes (also the mark of the bar, of the
rail and of the switches); the only timed feedback is 복사됨 reverting after 1.5 s.

Approved exception (user, 2026-10-03; the figures 2026-12-30): in the work status drawing Zig and the minis live in the pose of their
state, and the rest moves for real events only: a packet travels a work link
(900 ms) and that chip's brackets pulse when its state or time changes. Main session changes only pulse the hub ring,
never send packets from the user card. The hub ring turns only while the main session
runs. The ends of the links of running works turn with it around a picture of the user's own; around the dotted Zig they stand, because
a link would cross its face. All of it follows the animator duration scale: at 0 everyone stands in the still pose of the state and
nothing flies. The low-spec switch changes nothing here: the drawing always moves (user, 2026-12-29).
A new pose comes on springs, and the dots of Zig walk to their new places in 0.7 s; one that changes on the way sets out from where its
dots are seen. The figures have one clock in `WorkStatusPanel`: 30 pictures a second, and about 10 while everyone only breathes and
blinks, with a sleep between two that asks for no frame. On a board without a card, where nothing moves at all, it sleeps until the next
board. It stands while nobody sees the drawing: scrolled out of sight, another page, the app in the background.
While a slot is running, a glowing dot travels from the hub port to that card's inner edge on the same cubic link.
Each 2400ms cycle travels for 55%, then ripples at the edge for 20%; running card k starts at k/n of the period.
One shared infinite transition drives the shots while slots run.
A new card that runs or waits for its sub-tasks gets a bolt from Zig: Zig works for 0.7 s, throws, and the bolt travels the link in
0.62 s. The mini sleeps until it comes. Several new cards get theirs 0.18 s apart. A card that is new in another state has its pose at
once, and so has every card of the first board of a connection, also after a reconnect.
Published work reports use `reported` (non-negative event sequence, absent or malformed = 0).
An increase for an existing work on the same connection sends the bolt back along that slot's link (620ms), and no packet goes the
other way at that time; an off-board work sends it straight from drawing bottom centre to hub bottom instead.
Zig keeps its pose until the bolt is back and then shows a finished work for 1.7 s; a picture of the user's own flares in a warm yellow
instead. Reports never relay to or flash the user card.
Simultaneous reports animate together. Initial snapshots, new work ids,
sessions, unchanged or decreased sequences do not trigger reports. Disconnect clears the baseline, every bolt on its way and every
pose that was kept.
Approved exception (improvement 924, the approved mockup of the radial skill buttons): the menu opens in 320 ms, 80 ms longer than the
rule above, because its second button sets out 48 ms after the first and both run a little past their places before they rest. Each
grows from half its size and fades in on the way. The send button grows from 44dp to 54dp in the same time, and its corners go from 13dp
to 14dp. The menu closes in the 180 ms of the rule. After a pick the picked button swells by 14% and fades, the others leave in 155 ms, and
the send button takes its shape again, 340 ms in all; a pick on the way goes no further out. The two scroll buttons make way together with
the send button. All of it follows the animator duration scale: at 0 the menu only appears, and the water and the ring stand still. With
the low-spec switch on, none of this exception and none of the next one applies: the menu is there or it is not, nothing inside it moves,
the scroll buttons jump, and it asks for no frame. The ring of Ultra turns once in 7 s.
Approved exception (work 270511de, the approved moving glass): the water inside a skill button moves while the button is on
screen. Three layers slide sideways by exactly one period of their surface (118, 86 and 142dp in 5.17, 3.83 and 6.67 s;
the middle one against the others) and ride up and down (2.6, 2.2 and 1.9dp in 5.17, 4.17 and 6.17 s). A fourth, brighter
layer (104dp, 4.33 s) fades in while the button is pressed (60 ms in, 260 ms out), and the press lifts the water by 6dp and
stretches it by 22% (90 ms, back in 640 ms on the settle curve). Each opening starts the water of the two buttons at two
places, by the rule of the web page (`waveStarts`): the upper button's anywhere in a minute, the lower one's 40 to 69 steps
of 1/24 s further, so every slide and every ride of a layer is at least a quarter of its round apart. The start is added
to the clock's time for the water only (`waterNanos`); it asks for no frame. One clock per button moves the water and the ring
(`rememberWaveClock`). It updates `WAVE_RATE` = 24 times a second, as the approved mockup does, and sleeps between two
updates, so it asks for one frame for each update and a lower rate costs less. The due times stay on a grid of whole
steps (`waveGridNs`): the next update is due one step after the last due time, not one step after the last frame, so 24
a second also comes out on a 60 Hz screen (an update after three frames, then after two) and on 90 Hz. The water moves
on by the real time between two updates, by 0.1 s at most after a pause, and a frame that came a step or more too late
starts the grid again at that frame. The clock stops, and asks for no frame at all, when the button is gone, when the app
is in the background (lifecycle below STARTED) or when the animator duration scale is 0; the started screen and the due
rule are those of the work status hub (`screenStarted`, `frameDue` in `ui/ParticleHub.kt`). A debug build reads another
rate when a button appears: `adb shell settings put global zigmini_wave_rate 30` (1 to 120; `settings delete global
zigmini_wave_rate` goes back). A tick of the clock paints no wave again: it moves the layer of each picture and puts
the group together again, and on Ultra send it redraws the ring's layer. The lens layer and the glass are not redrawn.
The pictures are painted once for a button and are not painted again on its way.

An accepted LIVE `message.user` socket envelope with conv `main` increments `UiState.userMessageSignal`.
On a new signal a light #E3E8FF V-shaped chevron (2dp stroke, small glow) descends from the user's bottom edge to the
hub top (800ms), then the hub core ring flashes in the same light colour (600ms). Other conversations, history pages
and snapshots never trigger it; reopening the panel establishes the current nonce without replay.

## 7. Layout

The frame (`ui/Frame.kt`, its rules in `Pages.kt`, work 52664c6d) holds four pages, `AppPage`: Chat (딸깍), Inbox (확인함),
Work (작업) and More (더보기). The width of the window decides what stands around the page:

| Width | Around the page |
|---|---|
| below 600dp | the page bar under the page; it makes way for the keyboard (section 6), so the composer keeps its room |
| from 600dp (`RAIL_MIN_DP`) | the rail of 76dp at the left, and no bar |
| from 800dp (`SIDE_MIN_DP`) | also the side column of 364dp beside the chat and the inbox, in one scroll: the usage (`UsagePanel`) above, the work status drawing below. A press on a card there opens its detail on the Work page. Folded, a strip of 72dp stands in its place |

On a plain phone the app stays upright (`Upright.kt`, improvement 927). A plain phone has no hinge, and its display is narrower
than 600dp at its short side. On its side with the keyboard open it has about 147dp left, and the header and the composer need
about 190dp (bug 926). A phone that folds turns in every posture, closed too, and so does a tablet. Android 10 and older cannot
tell of a hinge, so the app turns there. Started on its side, a plain phone shows the system's start picture on its side for less
than a second; the app draws nothing until the system has turned it. Its QR scan is `PhoneScanActivity`: the library's scan screen, upright.

At 800dp the three stand as in the unfolded mockup: rail 76, chat 360, side column 364. The work page has that drawing
itself and the More page needs none, so neither has a side column and the drawing is never on screen twice
(`sideLookOf` says which of the column, the strip or nothing stands there).

The side column folds as on the web (`ui/SideColumn.kt`). The button that folds it and the one that unfolds it are one part
(`SideButton`), so they have one size: an 18dp icon alone on a glass of 44 by 40dp with 11dp corners, in a 44dp press. The fold
button (`panel-right-close`, tag `side-fold`) always stands at the right end of the first line of the usage, in every language and
at every size of the text, and in a row of its own above the drawing on a gateway without the usage. It is one button for both, so
it stands still while the usage unfolds behind it. The button of the strip is
at the same place: 14dp from the edge of the screen, 8dp from the top (`SIDE_TOP`). Title, switch and button share the
line while they fit; else the switch goes to the left end of the next line (`switchBeside`). The strip (tag `side-strip`, 10dp at the
sides, 8dp above, 12dp between its parts) has the button that unfolds it (`panel-right-open`, tag `side-unfold`) and two numbers,
each a 52dp tile on `deep` with 12dp corners: an 18dp icon, a 12sp SemiBold `muted` name and a 12sp Bold `strong` value. 사용량 (`side-usage`) is the
weekly limit that the default agent's model draws on (core `usageSummaryOf`: the pinned account, else the one used last, else the
average; "-" without one; no tile on a gateway without the usage) on the side that the usage shows. While an account of any
provider has used all of its 5-hour limit, one 14dp `triangle-alert` in `warn` stands in the upper right corner of that tile, 3dp from
its edges (core `usageReachedOf`, improvement 1062). It is painted over the tile, so nothing moves when it comes or goes, it goes by
itself at the reset, and it has no motion. TalkBack hears after the sentence of the number which accounts they are and when they
reset. 작업 (`side-works`) is the number
of works on the board. A number unfolds the column with its part on screen. The web's third number, the items to check, is left
out: the column has no such part and the rail shows that count at the inbox. While the column is folded the drawing does not exist,
so nothing of it moves, and the chat has 652dp at a width of 800dp. The choice belongs to the device (`UiState.sideFolded`) and
stays through a restart and a fold of the phone; at first the column stands. TalkBack hears the buttons with the actions collapse
and expand, and a number as one sentence that says whose limit it is.

The frame
is inside `safeDrawingPadding()`; the bar keeps 14dp under it where the screen itself leaves less. `MainActivity`
draws the window under the system bars on every Android version, as Android 15 does by itself. Only so an older one tells the app
that the keyboard is open, and the bar gives way to it.

Navigation. `UiState.page` is the page that shows and `UiState.morePage` the screen of More that is open (`MorePage`:
Gateway, Accounts, Language, Security, Manual, Version; null is the list). Back closes the detail of a
work for the Work page (`backClosesDetail`), leaves a screen of More for its list and any other page for the chat; on the chat
it is the system's (`backFrom`). Every way to another page (the bar, the rail, Back, a notification, a question's card, the
detail of a work) closes what was open on the page that is left (`pageShown`): the screen of More, so More starts at its
list the next time (bug 902), and the conversation and the detail of a work with its read, so the Work page starts without them (improvement 916). What was
written to a work stays with that work. An app
that was only away, a phone that folds and a second press on the page that shows keep them. `UiState.talk` is the
conversation that covers the Work page, and `UiState.workDetail` the detail of the same work, or the detail alone where the
gateway shows no conversations; both also close when their work leaves the board. A page keeps its
own state while another one shows: its scroll position, the chat's draft. A tapped notification opens the inbox for a
question and the chat otherwise. A wait for the computer and a gateway that cannot be reached take the whole screen as
before; the failure screen gives way only to the gateway screen of More, where the phone is enrolled again
(`frameScreenOf`). When the connection of a gateway ends (a switch, a removal, a refused device) its inbox and its work
page close for the chat, and the screens of More that show its data close for the list. A connection that is only lost
changes no page.

The chat page is a column: head / notices / chat area (`weight(1f)`: the message list and the overlays anchored to its
bottom) / error line / composer. The slash menu and the Mac file sheet stand 6dp above the composer's card. `HeaderLayout`
keeps the head on one row. New session keeps its whole width, and so do the dot and
the chevron of the model. In a narrow width the name of the model gets shorter first, down to a model of 64dp; only then
the word of the connection gets an ellipsis. `headerConnectionMaxWidth` reserves New session, an 8dp gap and, with a
model, its 64dp and its line with the two 14dp gaps before the connection is measured. The full texts and the two
actions of the connection remain in accessibility semantics. Without a model list the model and its line reserve
nothing. The head stays fixed above the chat's sole vertical scroller. `ScreensTest` renders at 390x844dp and at
390x460dp, the room an open keyboard leaves; such a test tells `ZigApp` that the keyboard is open, because its device
shows none. The slash menu never pushes the composer: it is placed over the chat area with
`Alignment.BottomCenter`. The open memo replaces the composer, so its field keeps the height above the keyboard.
The radial skill buttons lie over the whole app and take no height either.

**The two hands** (improvement 900, `ui/Hand.kt`). What a thumb reaches for in the chat stands on the side of the hand that holds the
phone. The right hand is the default and has the places above. For the left hand they are mirrored:

- the tools under the field, from the left: send, stop, the microphone, the free room, the clip, the memo (`handX`);
- the menu of the clip (`clipMenuX`);
- the radial skill buttons with their bubble (`handX`), and the scroll buttons, which stand at `Alignment.BottomStart` then
  (`handCorner`). The scroll buttons make way for the menu as on the right. They may lie over the first letters of an
  answer, as they lie over its last ones on the right; my own words keep beside them for both hands.

Only places change. The words, the icons, the photos that wait, the memo and every other page stay as they are. My messages stay at
the right for both hands and only leave the scroll buttons their room on the side of the hand (`mineRoom`), and only in the chat, the
one list that has them. So this is not `LayoutDirection.Rtl`, which would turn those too. The rail of a wide screen stays at the
left: the buttons keep 16dp to the edge of the chat, not of the screen.

## 8. Accessibility and testing hooks

Every control carries a `testTag`; a control without words carries a `contentDescription`. The items of the bar and the
rail are tabs (`Role.Tab`, selected for the page that shows): 확인함 says its count, and the work item keeps the tag and
the name of the header's Zig it replaced (`status-toggle`, "작업 상태 보기"; its icon has the tag `head-avatar`). The
voice switch of the More page keeps the tag `tts` and is named 음성 답변. The back arrow of a screen of More is named
뒤로 and carries the tag of the Close button that screen had; the one of a work's detail is named 뒤로 too (`work-detail-back`).
A place of the usage is one sentence for TalkBack ("1번 계정, 42% 남음, 1일 18시간 뒤 초기화"); the place of an account that has
no such limit is not read. The words above the usage rows and the line of a detail that could not be read are polite live
regions. Status text that changes on its own
uses `liveRegion = Polite`; selectable choices set `semantics { selected }`. Hardware keys: Escape leaves the inbox for the chat and
closes the slash menu, Up/Down move the menu highlight, Enter/Tab pick it. Text is never below 11sp.
A choice row of a screen of More is a radio button (`Role.RadioButton`, selected for the chosen one): the theme, the language and the
notifications. Every group name of such a screen is a heading, and the info button of a setting is named "<name> 설명".
The inbox title takes the focus when the page opens. A row of facts of an inbox item and a fact of a tool card are read as one
item.
The radial skill buttons are named "Plain send", "Swarm send" and "Ultra send" (일반 전송, 스웜 전송, 울트라 전송). The `stateDescription` of
the last two says what the mode does, and their long-click action ("Show what it does") shows the same text on screen. While the menu is
open a screen reader finds only what is in it, in this order: Plain, Swarm, Ultra, stop, close; the clear layer under it is one large
"Close" button that covers the page. The Tab key goes the same way, and the keys go back to the send button when the menu closes.

## 9. Accepted debt

Sizes are dp/sp literals in the screen files rather than named constants; the scroll buttons
keep the glyphs ▲ and ▼ beside the icon of the bookmark; the slash menu height is a fixed cap instead of a fraction of the chat area; table
cells hold inline text only (no images, lists or nested blocks) and are top-aligned in their row.
