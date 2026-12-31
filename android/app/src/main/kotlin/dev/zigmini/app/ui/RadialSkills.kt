package dev.zigmini.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.toSize
import dev.zigmini.core.SendMode
import dev.zigmini.core.strings.ScreensStrings
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random

/*
 * The radial skill buttons (work f9bcc04d, after the approved mockup): a press on the send button turns it into Plain where it
 * stands and opens Swarm and Ultra on an arc around it. The buttons used to stand over the messages for as long as a text was
 * written, and covered them.
 *
 * They lie over the whole app and not in a window of their own: a window takes the keyboard and the caret from the field, and a
 * second quick press on the send button could fall between the two windows. The app under them stays as bright as it is, but takes
 * no press. Every drawing here reads the way while it draws, so a frame of it composes nothing.
 *
 * The rule functions are written without default arguments on purpose, for a test that mutates their bytecode.
 */

/** From the upper end of the arc down: Swarm over Ultra, as the operator placed them. The order of the way, of TalkBack and of the keys is the same. */
private val SKILL_ORDER = listOf(SendMode.Swarm, SendMode.Ultra)

/** The send button (the composer's tools are 44dp) and what it becomes, dp. */
private const val SEND_DP = 44f
private const val PLAIN_DP = 54f

/** The skill buttons stand this far from the middle of the send button, on a pale band of this width; the first one a little beyond the vertical. */
private const val ARC_DP = 124f
private const val BAND_DP = 76f
private const val FIRST_ANGLE = 102f
private const val NEXT_ANGLE = 36f

/** Between two buttons that stand in a row, from middle to middle. */
private const val ROW_STEP_DP = 76f

/** The least room between a button and the edge of the screen. */
private const val EDGE_DP = 4f

/** Between the first button and what stands above it: the bubble of a long press, and the two scroll buttons. */
private const val HELP_GAP_DP = 8f
private const val NAV_GAP_DP = 6f

private fun sine(degrees: Float): Float = sin(degrees * PI.toFloat() / 180f)

/** Whether the arc has room between the top of the screen and the middle of the send button, [above] dp lower. A phone on its side with an open keyboard has less. */
internal fun arcFits(above: Float): Boolean = above >= ARC_DP * sine(FIRST_ANGLE) + SKILL_DP / 2 + EDGE_DP

/** How far to the left of the send button the skill button number [place] stands for the right hand, in dp from middle to middle: on the [arc], or in a row beside it past the stop button. */
internal fun skillAside(place: Int, arc: Boolean): Float {
    if (!arc) return ARC_DP + place * ROW_STEP_DP
    return ARC_DP * sine(FIRST_ANGLE - 90f + place * NEXT_ANGLE)
}

/** How far above the send button it stands. */
internal fun skillAbove(place: Int, arc: Boolean): Float {
    if (!arc) return 0f
    return ARC_DP * sine(FIRST_ANGLE + place * NEXT_ANGLE)
}

/**
 * The ways, linear as the mockup has them; the curves are in the functions below. The one out takes longer than the 240ms of ui/Motion.kt:
 * the second button sets out after the first and both run a little past their places, which 240ms would leave no time to see. The way back is
 * that file's. After a pick the picked one swells and fades while the send button takes its shape again.
 */
internal const val RADIAL_OPEN_MS = 320
internal const val RADIAL_PICK_MS = 340

private fun share(x: Float): Float = x.coerceIn(0f, 1f)

private fun eased(x: Float): Float {
    val left = 1f - share(x)
    return 1f - left * left * left
}

/** The second button sets out this much of the way later. */
private const val LATER = 0.15f

/** How far the button number [place] of [count] is on its own way when the menu is [shown] of its way open. */
internal fun skillWay(shown: Float, place: Int, count: Int): Float = share(shown * (1f + LATER * (count - 1)) - place * LATER)

/** How far out it is then: it starts at three tenths and runs a little past its place before it comes to rest. */
internal fun skillReach(way: Float): Float {
    val left = way - 1f
    return 0.3f + 0.7f * (1f + 2.2f * left * left * left + 1.2f * left * left)
}

/** Its size: it grows on the way, and the [picked] one swells once as it goes ([gone] of its way). */
internal fun skillScale(way: Float, picked: Boolean, gone: Float): Float {
    val grown = 0.5f + 0.5f * way
    if (!picked) return grown
    return grown * (1f + 0.14f * sin(PI.toFloat() * share(gone * 1.6f)))
}

/** How much of it shows. After a pick the others leave at once and the [picked] one last. */
internal fun skillShows(way: Float, picked: Boolean, gone: Float): Float {
    val come = share(way * 1.8f)
    if (picked) return come * (1f - share((gone - 0.45f) / 0.55f))
    return come * restShows(gone)
}

/** How much shows of what was not picked. */
internal fun restShows(gone: Float): Float = 1f - share(gone * 2.2f)

/** How much of the band shows. */
internal fun bandShows(shown: Float, gone: Float): Float = share(shown * 2f) * restShows(gone)

/** How far the send button has become Plain, and how far the two scroll buttons have made way. */
internal fun plainShows(shown: Float, gone: Float): Float = eased(shown) * (1f - eased(gone))

/** What was picked: a mode, or null for the plain send. */
internal class Pick(val mode: SendMode?)

/**
 * The state of the radial skill buttons of one chat. The chat tells it what it offers and does ([tell]), the presses and the places of
 * the tools come in here, and what is drawn reads its way out of it. [plain]: the low-spec look, where nothing moves. [top]: where the
 * free part of the screen begins, in px.
 */
@Stable
internal class RadialSkills(val plain: Boolean, private val density: Density, val top: Int) {
    var open by mutableStateOf(false)
        private set

    /** The modes on show in the order of their places. They stay as they were while the buttons leave. */
    var modes by mutableStateOf(emptyList<SendMode>())
        private set
    var hand by mutableStateOf(Hand.Right)
        private set

    /** Stops the answer that is being written; null while there is none. */
    var stop by mutableStateOf<(() -> Unit)?>(null)
        private set
    private var offered = emptyList<SendMode>()
    private var send: (SendMode?) -> Unit = {}

    private var moves by mutableStateOf(false)
    private var picked by mutableStateOf<Pick?>(null)
    private val way = Animatable(0f)
    private val end = Animatable(0f)

    /** Where the send button and the stop button stand on the screen, and where the two scroll buttons end when they are at rest. */
    var sendAt by mutableStateOf(Rect.Zero)
        private set
    var stopAt by mutableStateOf(Rect.Zero)
        private set
    private var navEnds by mutableFloatStateOf(0f)

    private val sendFocus = FocusRequester()
    val plainFocus = FocusRequester()

    /** Whether the keys are on the send button, and whether they are in the menu. */
    var sendFocused = false
        private set
    var focused = false

    /** Whether there is anything to draw. */
    val present: Boolean get() = open || (!plain && moves)
    val shown: Float get() = if (!plain) way.value else if (open) 1f else 0f
    val gone: Float get() = if (plain) 0f else end.value

    /** Whether the buttons stand on the arc, and where the first one begins, in px from the top. */
    val arc by derivedStateOf { arcFits((sendAt.center.y - top) / density.density) }
    val highest: Float get() = sendAt.center.y - (skillAbove(0, arc) + SKILL_DP / 2) * density.density

    fun isPicked(mode: SendMode?): Boolean = picked.let { it != null && it.mode == mode }

    /** What the chat [offers] now, how it is held, how it stops an answer and how it sends: with a mode, or plainly for null. With nothing on offer an open menu closes. */
    fun tell(offers: List<SendMode>, hand: Hand, stop: (() -> Unit)?, send: (SendMode?) -> Unit) {
        this.hand = hand
        this.stop = stop
        this.send = send
        offered = SKILL_ORDER.filter { it in offers }
        if (!open) return
        if (offered.isEmpty()) close() else modes = offered
    }

    /** A press on the send button opens the buttons, or sends where none is on offer. The next press on the same place is the plain send, also before the buttons have been drawn. */
    fun press() {
        if (open) pick(null)
        else if (offered.isEmpty()) send(null)
        else {
            modes = offered
            picked = null
            moves = true
            open = true
        }
    }

    /** A press on one of the buttons. Only the first one after an opening sends, however fast the next one comes. */
    fun pick(mode: SendMode?) {
        if (!open || (mode != null && mode !in modes)) return
        picked = Pick(mode)
        leave()
        send(mode)
    }

    fun close() {
        if (open) leave()
    }

    private fun leave() {
        open = false
        returnKeys()
    }

    /** The keys go back to where the menu opened from, if they are in it. */
    private fun returnKeys() {
        if (focused) sendFocus.requestFocus()
    }

    /** Goes the way that [open] and the pick ask for, from where it is. */
    suspend fun move() {
        if (plain) return
        if (open) {
            if (end.value > 0f) {
                end.snapTo(0f)
                way.snapTo(0f)
            }
            way.animateTo(1f, tween(RADIAL_OPEN_MS, easing = LinearEasing))
            return
        }
        // A pick on the way out goes no further: the picked button stays under the finger, and the others leave from where they are.
        if (picked == null) way.animateTo(0f, tween(glideMillis(opens = false, plain = false), easing = LinearEasing))
        else end.animateTo(1f, tween(RADIAL_PICK_MS, easing = LinearEasing))
        moves = false
        way.snapTo(0f)
        end.snapTo(0f)
    }

    /** Tells where the send button is, and gives the keys back to it. */
    fun sendButton(): Modifier = Modifier.focusRequester(sendFocus).onFocusChanged { sendFocused = it.isFocused }.onGloballyPositioned { sendAt = it.onScreen() }

    fun stopButton(): Modifier = Modifier.onGloballyPositioned { stopAt = it.onScreen() }

    /**
     * The two scroll buttons, with [under] free under them, stand where the arc opens: while it is open they stand above its first
     * button. Where the messages are too low for that they are away meanwhile.
     */
    fun scrollButtons(under: Dp): Modifier = Modifier.onGloballyPositioned { navEnds = it.onScreen().bottom }.layout { measurable, constraints ->
        val placeable = measurable.measure(constraints)
        val room = constraints.maxHeight - placeable.height
        layout(placeable.width, placeable.height) {
            placeable.placeWithLayer(0, 0) {
                val made = plainShows(shown, gone)
                val lift = navEnds - under.toPx() - (highest - NAV_GAP_DP.dp.toPx())
                if (lift > room) alpha = 1f - made else translationY = -lift.coerceAtLeast(0f) * made
            }
        }
    }

    private fun LayoutCoordinates.onScreen() = Rect(positionInRoot(), size.toSize())
}

/**
 * What the chat shows over the whole app: over the bars, the side column and the edges the system keeps free too. The app draws it, apart
 * from the chat, so the chat hands over the menu itself and no piece of screen: such a piece kept the values of the moment it was made,
 * and the menu did not learn that an answer had begun.
 */
@Stable
internal class OverApp {
    var radial by mutableStateOf<RadialSkills?>(null)
    var backdrop by mutableStateOf<SendModeBackdrop?>(null)
}

internal val LocalOverApp = staticCompositionLocalOf<OverApp> { error("ZigApp provides it") }

/** Shows [radial] over the whole app for as long as this stays. */
@Composable
internal fun ShowOverApp(radial: RadialSkills, backdrop: SendModeBackdrop?) {
    val over = LocalOverApp.current
    DisposableEffect(over, radial, backdrop) {
        over.radial = radial
        over.backdrop = backdrop
        onDispose { over.radial = null }
    }
}

/** The place of what the chat shows over the app. */
@Composable
internal fun OverAppPlace(over: OverApp) {
    over.radial?.let { RadialSkillButtons(it, over.backdrop) }
}

private enum class Part { Around, Plain, Skill, Stop, Help }

/**
 * The buttons over the app. The stop button works while they are open. A press anywhere else, and Back, only close the menu. What lies
 * under it takes no press, and TalkBack does not read it, because a clear layer that closes the menu lies over all of it.
 */
@Composable
private fun RadialSkillButtons(radial: RadialSkills, backdrop: SendModeBackdrop?) {
    if (!radial.present) return
    LaunchedEffect(radial, radial.open) { radial.move() }
    BackHandler(enabled = radial.open, onBack = radial::close)
    // A menu that the keys opened has them; one that a finger opened leaves them, and the keyboard, to the field.
    LaunchedEffect(radial) { if (radial.sendFocused) radial.plainFocus.requestFocus() }
    var help by remember(radial, radial.open) { mutableStateOf<SendMode?>(null) }
    // Each opening starts the water of the two buttons at two new places.
    val (firstWater, nextWater) = remember(radial) { waveStarts(Random) }
    val title = tr(ScreensStrings, "screens.sendMode.title")
    Layout(
        content = {
            Around(radial, Modifier.layoutId(Part.Around))
            PlainSend(radial, Modifier.layoutId(Part.Plain).semantics { traversalIndex = 0f })
            radial.modes.forEachIndexed { place, mode ->
                key(mode) {
                    SkillButton(radial, mode, place, if (place == 0) firstWater else nextWater, backdrop, Modifier.layoutId(Part.Skill).semantics { traversalIndex = 1f + place }) {
                        help = if (help == mode) null else mode
                    }
                }
            }
            radial.stop?.let { stop ->
                // The band lies over the tools. On the ground of the composer the stop button looks as it does without it.
                ToolButton(
                    ButtonKind.Stop, ZigIcons.Square, sx("screens.composer.interrupt"), "send-modes-stop",
                    Modifier.layoutId(Part.Stop).semantics { traversalIndex = 3f }.background(Zig.input, RoundedCornerShape(ButtonCorner.Tool)), iconSize = 14.dp, onClick = stop,
                )
            }
            help?.let { SendModeHelp(it, Modifier.layoutId(Part.Help)) { help = null } }
        },
        modifier = Modifier.fillMaxSize()
            .onFocusChanged { radial.focused = it.hasFocus }
            .focusProperties { onExit = { if (radial.open) cancelFocusChange() } }.focusGroup()
            .semantics { paneTitle = title; isTraversalGroup = true }.testTag("send-modes"),
    ) { measurables, constraints ->
        val loose = Constraints(maxWidth = constraints.maxWidth, maxHeight = constraints.maxHeight)
        fun part(part: Part) = measurables.firstOrNull { it.layoutId == part }
        val around = part(Part.Around)?.measure(constraints)
        val plain = part(Part.Plain)?.measure(loose)
        val skills = measurables.filter { it.layoutId == Part.Skill }.map { it.measure(loose) }
        val stopping = part(Part.Stop)?.measure(loose)
        val send = radial.sendAt
        val x = send.center.x.roundToInt()
        val y = send.center.y.roundToInt()
        val above = radial.highest.roundToInt() - HELP_GAP_DP.dp.roundToPx()
        val margin = 16.dp.roundToPx()
        val bubble = part(Part.Help)?.measure(
            Constraints(
                maxWidth = min((if (radial.arc) 280 else 440).dp.roundToPx(), constraints.maxWidth - 2 * margin).coerceAtLeast(0),
                maxHeight = (above - radial.top - EDGE_DP.dp.roundToPx()).coerceAtLeast(0),
            ),
        )
        layout(constraints.maxWidth, constraints.maxHeight) {
            around?.place(0, 0)
            // Plain and the stop button come before the others for the keys and lie over them: on their way out these pass close by.
            plain?.place(x - plain.width / 2, y - plain.height / 2, zIndex = 1f)
            skills.forEachIndexed { place, skill ->
                val left = -skillAside(place, radial.arc).dp.roundToPx() - skill.width / 2
                skill.place(x + handX(radial.hand, left, skill.width, 0), y - skillAbove(place, radial.arc).dp.roundToPx() - skill.height / 2)
            }
            // A stop button that has just come tells its place after the frame that brings it.
            if (radial.stopAt != Rect.Zero) stopping?.place(radial.stopAt.left.roundToInt(), radial.stopAt.top.roundToInt(), zIndex = 1f)
            // It ends at the edge of the composer's card, on the side of the hand.
            if (bubble != null) {
                val across = handX(radial.hand, constraints.maxWidth - margin - bubble.width, bubble.width, constraints.maxWidth)
                bubble.place(across + bubbleShift(radial.hand, send, constraints.maxWidth, margin), above - bubble.height, zIndex = 2f)
            }
        }
    }
}

/** On a wide screen the composer ends before the screen does: this far the bubble moves in from the margin to stay over the buttons. */
private fun Density.bubbleShift(hand: Hand, send: Rect, width: Int, margin: Int): Int {
    val card = 12.dp.roundToPx()
    if (hand.left) return (send.left.roundToInt() - card - margin).coerceAtLeast(0)
    return (send.right.roundToInt() + card - (width - margin)).coerceAtMost(0)
}

/** Where the band is seen, in degrees from the right around the clock: it fades in below the last button and out past the first one, before the edge of the screen. */
private fun bandStops(band: Color): Array<Pair<Float, Color>> {
    val clear = band.copy(alpha = 0f)
    return arrayOf(0f to clear, 158f / 360 to clear, 192f / 360 to band, 276f / 360 to band, 318f / 360 to clear, 1f to clear)
}

/** What lies around the buttons: a clear layer over the whole app, and on it the pale band of the arc. A finger that comes down here closes the menu and presses nothing below. */
@Composable
private fun Around(radial: RadialSkills, modifier: Modifier) {
    val close = sx("screens.close")
    val band = ZigSend.band(Zig.dark)
    val presses = if (!radial.open) Modifier else Modifier.pointerInput(radial) {
        awaitEachGesture {
            awaitFirstDown().consume()
            radial.close()
        }
    }.semantics {
        contentDescription = close
        role = Role.Button
        traversalIndex = 4f
        onClick { radial.close(); true }
    }
    Spacer(
        modifier.fillMaxSize().then(presses).testTag("send-modes-close").drawWithCache {
            val at = radial.sendAt.center
            val brush = Brush.sweepGradient(*bandStops(band), center = at)
            val wide = Stroke(BAND_DP.dp.toPx())
            val radius = ARC_DP.dp.toPx()
            onDrawBehind {
                if (!radial.arc) return@onDrawBehind
                val size = 0.45f + 0.55f * eased(radial.shown)
                scale(if (radial.hand.left) -size else size, size, at) { drawCircle(brush, radius, at, alpha = bandShows(radial.shown, radial.gone), style = wide) }
            }
        },
    )
}

/**
 * The send button while the menu is open, in its place: it grows from the tool of 44dp to a button of 54dp that says Plain, in the
 * same material. It takes a press from its first frame, so a second quick press on the send button sends plainly.
 */
@Composable
private fun PlainSend(radial: RadialSkills, modifier: Modifier) {
    val touch = remember { MutableInteractionSource() }
    val pressed by touch.collectIsPressedAsState()
    val focused by touch.collectIsFocusedAsState()
    val name = tr(ScreensStrings, "screens.sendMode.plain")
    val look = zigButtonLook(ButtonKind.Main, pressed)
    val ground = Zig.input
    val turned = { plainShows(radial.shown, radial.gone) }
    val side = { SEND_DP + (PLAIN_DP - SEND_DP) * turned() }
    val corner = { ButtonCorner.Tool + (SKILL_CORNER_DP.dp - ButtonCorner.Tool) * turned() }
    val presses = if (!radial.open) Modifier else Modifier
        .focusRequester(radial.plainFocus)
        .clickable(interactionSource = touch, indication = null, role = Role.Button) { radial.pick(null) }
        .semantics { contentDescription = name }
    Box(modifier.size(PLAIN_DP.dp).then(presses).testTag("send-mode-plain"), contentAlignment = Alignment.Center) {
        Spacer(
            Modifier
                .layout { measurable, _ ->
                    val px = side().dp.roundToPx()
                    val button = measurable.measure(Constraints.fixed(px, px))
                    layout(px, px) { button.place(0, 0) }
                }
                .then(if (focused) Modifier.focusRing(Zig.focus, SKILL_CORNER_DP.dp) else Modifier)
                .drawBehind { drawRoundRect(ground, cornerRadius = CornerRadius(corner().toPx())) }
                .zigGlass(look, corner),
        )
        Icon(ZigIcons.ArrowUp, contentDescription = null, tint = look.ink, modifier = Modifier.graphicsLayer { translationY = -8.dp.toPx() * turned() }.size(18.dp))
        SkillWord(tr(ScreensStrings, "screens.sendMode.plain.tag"), look.ink, Modifier.offset(y = 11.dp).graphicsLayer { alpha = share(turned() * 2f - 1f) })
    }
}

/** One skill button on its way or at its [place]. A long press shows what the mode does ([onHelp]). */
@Composable
private fun SkillButton(radial: RadialSkills, mode: SendMode, place: Int, waterStart: Long, backdrop: SendModeBackdrop?, modifier: Modifier, onHelp: () -> Unit) {
    val plain = radial.plain
    val ultra = mode == SendMode.Ultra
    val clock = rememberWaveClock(!plain)
    LaunchedEffect(clock, waterStart) { clock.startWater(waterStart) }
    val touch = remember { MutableInteractionSource() }
    val pressed by touch.collectIsPressedAsState()
    val focused by touch.collectIsFocusedAsState()
    val name = tr(ScreensStrings, "screens.sendMode.${mode.code}")
    val help = tr(ScreensStrings, "screens.sendMode.${mode.code}.help")
    val way = { skillWay(radial.shown, place, radial.modes.size) }
    val shows = { skillShows(way(), radial.isPicked(mode), radial.gone) }
    val presses = if (!radial.open) Modifier else Modifier.combinedClickable(
        interactionSource = touch, indication = null, role = Role.Button,
        onLongClickLabel = tr(ScreensStrings, "screens.sendMode.showHelp"), onLongClick = onHelp, onClick = { radial.pick(mode) },
    ).semantics {
        contentDescription = name
        stateDescription = help
    }
    Box(
        modifier
            .graphicsLayer {
                // From the send button out to its place.
                val short = 1f - skillReach(way())
                translationX = short * -handX(radial.hand, -skillAside(place, radial.arc).dp.roundToPx(), 0, 0)
                translationY = short * skillAbove(place, radial.arc).dp.toPx()
                scaleX = skillScale(way(), radial.isPicked(mode), radial.gone)
                scaleY = scaleX
            }
            .size(SKILL_DP.dp).then(presses).testTag("send-mode-${mode.code}"),
    ) {
        if (!plain) Spacer(Modifier.matchParentSize().skillShade(shows))
        Box(
            Modifier.matchParentSize().then(if (focused) Modifier.focusRing(Zig.focus, SKILL_CORNER_DP.dp) else Modifier)
                .graphicsLayer { alpha = shows(); shape = SKILL_SHAPE; clip = true },
            contentAlignment = Alignment.Center,
        ) {
            if (plain) PlainSkillFace(ultra, pressed)
            else {
                // The place of the button hangs on the send button too, which moves with the keyboard and with the lines of the text.
                SkillGlass(ultra, pressed, clock, backdrop) { radial.sendAt.let { way() } }
                Spacer(Modifier.matchParentSize().indication(touch, LocalIndication.current))
            }
            val ink = when {
                plain -> ZigSend.plainText
                ultra -> ZigSend.ultraText
                else -> ZigSend.swarmText
            }
            Icon(sendModeIcon(mode), contentDescription = null, tint = ink, modifier = Modifier.offset(y = (-8).dp).size(20.dp))
            SkillWord(tr(ScreensStrings, "screens.sendMode.${mode.code}.tag"), ink, Modifier.offset(y = 12.dp))
        }
    }
}

private val SKILL_SHAPE = RoundedCornerShape(SKILL_CORNER_DP.dp)

@Composable
private fun BoxScope.PlainSkillFace(ultra: Boolean, pressed: Boolean) {
    val dark = Zig.dark
    Spacer(Modifier.matchParentSize().drawBehind { plainSkill(ZigSend.plainFill(ultra, dark, pressed), ZigSend.plainLine(ultra, dark)) })
}

/** The short name on a button may be this wide and its letters this large: more would run into the ring, or into the icon. */
private val WORD_ROOM = 44.dp
private val WORD_SIZE = 15.dp

/** The short name on a button. It grows with the text size of the device as far as the button has room for it. */
@Composable
private fun SkillWord(word: String, ink: Color, modifier: Modifier) {
    val density = LocalDensity.current
    val size = with(density) { minOf(12.sp.toDp(), WORD_SIZE) }
    val style = with(density) { LocalTextStyle.current.merge(TextStyle(fontSize = size.toSp(), lineHeight = (size * 4 / 3).toSp(), fontWeight = FontWeight.Bold)) }
    val measurer = rememberTextMeasurer()
    val fitted = remember(word, style, density) {
        val wide = measurer.measure(word, style, softWrap = false, maxLines = 1).size.width
        with(density) { style.copy(fontSize = (size * min(1f, WORD_ROOM.toPx() / wide)).toSp()) }
    }
    DisableSelection {
        Text(word, color = ink, style = fitted, maxLines = 1, softWrap = false, modifier = modifier)
    }
}
