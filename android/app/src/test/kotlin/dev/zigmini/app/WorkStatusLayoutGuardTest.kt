package dev.zigmini.app

import androidx.compose.ui.geometry.Offset
import dev.zigmini.app.ui.CHIP_H
import dev.zigmini.app.ui.Geo
import dev.zigmini.app.ui.HUB_R
import dev.zigmini.app.ui.SLOT_HUES
import dev.zigmini.app.ui.geometry
import dev.zigmini.app.ui.orbitPoint
import dev.zigmini.app.ui.orbitRadius
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatusItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.ClassWriter
import org.objectweb.asm.Opcodes
import org.objectweb.asm.tree.AbstractInsnNode
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.InsnList
import org.objectweb.asm.tree.InsnNode
import org.objectweb.asm.tree.IntInsnNode
import org.objectweb.asm.tree.JumpInsnNode
import org.objectweb.asm.tree.LdcInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import org.objectweb.asm.tree.MethodNode
import java.lang.reflect.InvocationTargetException
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.random.Random

/** A work-status layout: the shipped [geometry] or a code mutant of it, (drawing width in dp, slots, size of the letters) -> geometry. */
internal typealias Layout = (Float, List<WorkStatusItem?>, Float) -> Geo

internal const val PHONE_W = 366f // a 390dp phone minus the screen's 12dp padding on each side
internal const val NARROW_W = 296f // a 320dp phone
internal const val GROUND_PHONE_W = 352f // a 390dp phone as it is drawn: 11dp of the page and 8dp of the dark ground on each side
internal const val WIDE_W = 420f // the drawing's widest size (unfolded and tablets)
internal const val MIN_CORRIDOR = 16f
/** "Slightly" smaller cards: at most about 15% narrower than the previous 131dp at 390dp, so titles stay readable. */
internal const val MIN_PHONE_CARD = 112f

/** The open run, in dp, that every link keeps between the hub's inner orbit ring and the nearest card slot (empty slots too). */
internal fun hubCorridor(geo: Geo): Float {
    val ring = orbitRadius(HUB_R)
    return (geo.nodes.map { Offset(it.x, it.y) } + geo.empty).minOf { slot ->
        val dx = maxOf(slot.x - geo.cx, 0f, geo.cx - (slot.x + geo.chipW))
        val dy = maxOf(slot.y - geo.cy, 0f, geo.cy - (slot.y + geo.chipH))
        hypot(dx, dy) - ring
    }
}

/** A fresh seed per run unless the [env] variable replays one; printed so a failure can be reproduced. */
internal fun testSeed(name: String, env: String = "ZGW_TEST_SEED"): Long =
    (System.getenv(env)?.toLongOrNull() ?: System.nanoTime()).also { println("$name seed=$it (replay: $env=$it)") }

private val titleWords = listOf("로그인", "화면", "결제", "웹훅", "점검", "STT", "지연", "조사", "백업", "검증", "릴리스", "빌드", "문서", "번역")

/** One assembled condition: screen width and density, which slots hold works in which states, title lengths, orbit angle. */
internal class Scene(val screenDp: Float, val density: Float, val slots: List<WorkStatusItem?>, val spin: Float) {
    val drawingDp get() = minOf(screenDp - 38f, WIDE_W)
    override fun toString() = "screen=${screenDp}dp density=$density spin=$spin slots=" +
        slots.joinToString(",", "[", "]") { it?.let { w -> "${w.state}:${w.title.split(' ').size}w" } ?: "-" }
}

internal fun assembleScene(random: Random, k: Int, minScreen: Float = 390f): Scene {
    val screen = minScreen + random.nextFloat() * (720f - minScreen)
    val density = listOf(2f, 2.625f, 3f, 3.5f).random(random)
    val filled = (0 until 6).shuffled(random).take(random.nextInt(0, 7)).toSet()
    val slots = List(6) { i ->
        if (i !in filled) return@List null
        val words = if (random.nextInt(4) == 0) random.nextInt(6, 13) else random.nextInt(1, 3)
        WorkStatusItem(WorkItemKind.Work, "c$k-$i", "main", List(words) { titleWords.random(random) }.joinToString(" "),
            WorkItemState.values().random(random), "2026-10-09T00:00:00Z")
    }
    return Scene(screen, density, slots, random.nextFloat() * 2f * PI.toFloat())
}

private fun work(id: String) = WorkStatusItem(WorkItemKind.Work, id, "main", "작업", WorkItemState.Running, "2026-10-09T00:00:00Z")

/** Mutation guard 1: the corridor around the hub and the card size band, at the narrow, phone and wide drawing widths. */
internal fun guardCorridor(scaled: Layout) {
    val layout = { width: Float, slots: List<WorkStatusItem?> -> scaled(width, slots, 1f) }
    val full = List(6) { work("w$it") }
    val phone = layout(PHONE_W, full)
    assertTrue("390dp: links keep only ${hubCorridor(phone)}dp past the ring", hubCorridor(phone) >= MIN_CORRIDOR)
    assertTrue("390dp empty slots keep the corridor", hubCorridor(layout(PHONE_W, List(6) { null })) >= MIN_CORRIDOR)
    assertTrue("390dp cards (${phone.chipW}dp) stay at least $MIN_PHONE_CARD dp", phone.chipW >= MIN_PHONE_CARD)
    assertEquals("wide screens keep the phone card size", phone.chipW, layout(WIDE_W, full).chipW, 0.01f)
    assertEquals("a card with room beside the ring gives nothing", 116f, phone.chipW, 0.01f)
    val drawn = layout(GROUND_PHONE_W, full)
    assertTrue("390dp as drawn: links keep only ${hubCorridor(drawn)}dp past the ring", hubCorridor(drawn) >= MIN_CORRIDOR)
    assertTrue("390dp as drawn: cards (${drawn.chipW}dp) stay at least $MIN_PHONE_CARD dp", drawn.chipW >= MIN_PHONE_CARD)
    assertEquals("360dp as drawn: a card gives 8dp at most", 108f, layout(322f, full).chipW, 0.01f)
    assertEquals("320dp keeps its unchanged 96dp cards", 96f, layout(NARROW_W, full).chipW, 0.01f)
}

/** How steep, in radians, a link leaves the ring to the upper, the middle and the lower row: clear of the head of a Zig that calls and of a bolt on the ground. */
private val ROW_SLOPES = listOf(-0.7f, 0f, 0.36f)

/** Mutation guard 2: slot order, columns, rows, the centred hub, each link's two ends and the colour of its slot, for every scene and size of the letters. */
internal fun guardSlots(layout: Layout, scenes: List<Pair<Float, List<WorkStatusItem?>>>) {
    for ((width, slots) in scenes) for ((textScale, chipH) in listOf(0.85f to CHIP_H, 1f to CHIP_H, 1.5f to CHIP_H * 1.5f)) {
        val geo = layout(width, slots, textScale)
        val at = "width=$width letters=$textScale slots=${slots.map { it?.state }}"
        assertEquals("$at: a card grows with bigger letters only", chipH, geo.chipH, 0.01f)
        assertEquals(at, width / 2, geo.cx, 0.01f)
        assertEquals("$at: works keep their slot order", slots.filterNotNull().map { it.id }, geo.nodes.map { it.item.id })
        assertEquals("$at: free slots are drawn empty", slots.count { it == null }, geo.empty.size)
        val nodes = geo.nodes.iterator()
        val empty = geo.empty.iterator()
        val cards = slots.map { if (it != null) nodes.next().let { n -> Offset(n.x, n.y) } else empty.next() }
        for ((i, card) in cards.withIndex()) {
            val left = i % 2 == 0
            assertEquals("$at: slot $i column", if (left) 0f else width - geo.chipW, card.x, 0.01f)
            assertEquals("$at: slot $i shares its row", cards[i xor 1].y, card.y, 0.01f)
        }
        val rows = cards.filterIndexed { i, _ -> i % 2 == 0 }.map { it.y }
        assertTrue("$at: the first row ${rows.first()} sits below the user card (52dp)", rows.first() >= 52f)
        for (r in 1 until rows.size) assertEquals("$at: equal row spacing", rows[1] - rows[0], rows[r] - rows[r - 1], 0.01f)
        assertEquals("$at: 16dp between two rows", chipH + 16f, rows[1] - rows[0], 0.01f)
        assertEquals("$at: the hub is centred between the rows", (rows.first() + rows.last() + chipH) / 2, geo.cy, 0.01f)
        assertEquals("$at: the drawing ends 8dp below the last row", rows.last() + chipH + 8f, geo.height, 0.01f)
        assertTrue("$at: cards stay inside the drawing", geo.chipW > 0f && width - geo.chipW >= geo.chipW)
        for ((node, slot) in geo.nodes.zip(slots.indices.filter { slots[it] != null })) {
            val left = slot % 2 == 0
            assertEquals("$at: ${node.key} link ends at the inner card edge", if (left) node.x + geo.chipW else node.x, node.ex, 0.01f)
            assertEquals("$at: ${node.key} link ends at the card middle", node.y + chipH / 2, node.ey, 0.01f)
            val slope = ROW_SLOPES[slot / 2]
            assertEquals("$at: ${node.key} satellite on the side of its card", geo.cx + (if (left) -1 else 1) * cos(slope) * orbitRadius(HUB_R), node.sx, 0.01f)
            assertEquals("$at: ${node.key} satellite as high as its row allows", geo.cy + sin(slope) * orbitRadius(HUB_R), node.sy, 0.01f)
            assertEquals("$at: ${node.key} colour of its slot", SLOT_HUES[slot], node.hue)
            assertEquals("$at: ${node.key} satellite on the ring", orbitPoint(geo.cx, geo.cy, HUB_R, node.angle), Offset(node.sx, node.sy))
        }
    }
}

/** The fixed guard scenes plus [extra] assembled ones: full, empty and alternating boards at the narrow, phone and wide widths. */
internal fun guardScenes(random: Random, extra: Int): List<Pair<Float, List<WorkStatusItem?>>> {
    val boards = listOf(List(6) { work("f$it") }, List(6) { null }, List(6) { if (it % 3 == 0) work("a$it") else null })
    val fixed = listOf(NARROW_W, GROUND_PHONE_W, PHONE_W, 393.5f, WIDE_W).flatMap { w -> boards.map { w to it } }
    return fixed + List(extra) { k -> assembleScene(random, k, minScreen = 320f).let { it.drawingDp to it.slots } }
}

/**
 * A small in-house bytecode mutator for the layout code changed by this work: [geometry] and its default-argument bridge in
 * `WorkStatusKt`. Why not PIT: see `android/README.md`, "Build (only inside Docker)". Each mutant changes
 * one instruction (a constant, an arithmetic or comparison operator, a condition, `min`/`max`, or the returned value) and is
 * loaded in its own class loader; every other class, including [Geo], comes from the test class path.
 */
internal object LayoutMutator : CodeMutator(
    LAYOUT_TARGET, { it == "geometry" || it.startsWith("geometry$") },
    mapOf(
        Regex(".*@FCMP[LG]#.*") to "FCMPL and FCMPG differ only when an operand is NaN; layout sizes are finite",
        Regex("geometry\\\$default@BIPUSH#0:8to9") to "the default-argument mask only ever carries bit 8 (maxChipW), so mask & 9 equals mask & 8",
    ),
) {
    /** [bytes] as `WorkStatusKt` in a child-first loader for that one class; the layout is called through the default-argument bridge. */
    fun layoutOf(bytes: ByteArray): Layout {
        val bridge = load(bytes).declaredMethods.single { it.name.startsWith("geometry") && it.name.endsWith("\$default") }
        bridge.isAccessible = true
        return { width, slots, textScale ->
            try {
                bridge.invoke(null, width, slots, textScale, 0f, 8, null) as Geo
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

private const val LAYOUT_TARGET = "dev.zigmini.app.ui.WorkStatusKt"

/** The mutator behind [LayoutMutator], for the methods of one [target] class that [methods] selects by name. */
internal open class CodeMutator(
    private val target: String, private val methods: (String) -> Boolean, private val equivalent: Map<Regex, String>,
) {
    class Mutant(val id: String, val method: String, val index: Int, val reason: String?, val replace: (InsnList, AbstractInsnNode) -> Unit) {
        override fun toString() = id
    }

    private fun next(insn: AbstractInsnNode): AbstractInsnNode? {
        var at = insn.next
        while (at != null && at.opcode < 0) at = at.next
        return if (at is JumpInsnNode && at.opcode == Opcodes.GOTO) next(at.label) else at
    }

    /**
     * Why a constant mutant is equivalent, if it is: the constant only feeds a debugger-only inline marker local (named
     * `$i$...`, never read), or it is `true` (1) stored to a boolean local and turned into another non-zero value.
     */
    private fun equivalentStore(method: MethodNode, insn: AbstractInsnNode, from: Int, to: Int): String? {
        val store = next(insn) as? org.objectweb.asm.tree.VarInsnNode ?: return null
        if (store.opcode != Opcodes.ISTORE) return null
        var label = store.next
        while (label != null && label !is org.objectweb.asm.tree.LabelNode) label = label.next
        val local = method.localVariables.orEmpty().firstOrNull { it.index == store.`var` && it.start == label } ?: return null
        return when {
            local.name.startsWith("\$i\$") -> "dead store to the inline marker ${local.name.substringBefore('\\')}, never read"
            local.desc == "Z" && from != 0 && to != 0 -> "boolean ${local.name.substringBefore('\\')} stays true (only tested against zero)"
            else -> null
        }
    }

    /**
     * Why a constant mutant is equivalent, if it is: the first instruction run after the constant (following `goto`s) is
     * IFEQ or IFNE, and both values are non-zero. That branch only asks whether the value is zero. Kotlin compiles
     * `if (x !in a..b)` this way: `iconst_1`/`iconst_0`, `goto`, `ifne` (bug 55). Other readers are not covered, for
     * example `ireturn` from a Boolean method, where the JVM keeps only bit 0 and 2 becomes false.
     */
    private fun zeroTested(insn: AbstractInsnNode, from: Int, to: Int): String? {
        val branch = next(insn) ?: return null
        if (from == 0 || to == 0 || (branch.opcode != Opcodes.IFEQ && branch.opcode != Opcodes.IFNE)) return null
        return "non-zero $from and $to take the same ${names[branch.opcode]} branch"
    }

    val original: ByteArray by lazy { CodeMutator::class.java.classLoader!!.getResourceAsStream(target.replace('.', '/') + ".class")!!.readBytes() }

    private fun read(bytes: ByteArray) = ClassNode().also { ClassReader(bytes).accept(it, 0) }

    private fun targets(node: ClassNode) = node.methods.filter { methods(it.name) }

    private val swaps = mapOf(
        Opcodes.FADD to Opcodes.FSUB, Opcodes.FSUB to Opcodes.FADD, Opcodes.FMUL to Opcodes.FDIV, Opcodes.FDIV to Opcodes.FMUL,
        Opcodes.IADD to Opcodes.ISUB, Opcodes.ISUB to Opcodes.IADD, Opcodes.IMUL to Opcodes.IDIV, Opcodes.IDIV to Opcodes.IMUL,
        Opcodes.IREM to Opcodes.IDIV, Opcodes.FCMPL to Opcodes.FCMPG, Opcodes.FCMPG to Opcodes.FCMPL,
    )
    private val negations = mapOf(
        Opcodes.IFEQ to Opcodes.IFNE, Opcodes.IFNE to Opcodes.IFEQ, Opcodes.IFLT to Opcodes.IFGE, Opcodes.IFGE to Opcodes.IFLT,
        Opcodes.IFGT to Opcodes.IFLE, Opcodes.IFLE to Opcodes.IFGT, Opcodes.IF_ICMPEQ to Opcodes.IF_ICMPNE, Opcodes.IF_ICMPNE to Opcodes.IF_ICMPEQ,
        Opcodes.IF_ICMPLT to Opcodes.IF_ICMPGE, Opcodes.IF_ICMPGE to Opcodes.IF_ICMPLT, Opcodes.IF_ICMPGT to Opcodes.IF_ICMPLE,
        Opcodes.IF_ICMPLE to Opcodes.IF_ICMPGT, Opcodes.IFNULL to Opcodes.IFNONNULL, Opcodes.IFNONNULL to Opcodes.IFNULL,
    )
    private val boundaries = mapOf(
        Opcodes.IFLT to Opcodes.IFLE, Opcodes.IFLE to Opcodes.IFLT, Opcodes.IFGT to Opcodes.IFGE, Opcodes.IFGE to Opcodes.IFGT,
        Opcodes.IF_ICMPLT to Opcodes.IF_ICMPLE, Opcodes.IF_ICMPLE to Opcodes.IF_ICMPLT, Opcodes.IF_ICMPGT to Opcodes.IF_ICMPGE,
        Opcodes.IF_ICMPGE to Opcodes.IF_ICMPGT,
    )
    private val names = Opcodes::class.java.fields.filter { it.type == Int::class.javaPrimitiveType && it.name.matches(Regex("[A-Z0-9_]+")) && !it.name.startsWith("ACC_") && !it.name.startsWith("T_") && !it.name.startsWith("H_") && !it.name.startsWith("F_") && !it.name.startsWith("V") && !it.name.startsWith("ASM") && !it.name.startsWith("SOURCE") }
        .associate { it.getInt(null) to it.name }

    private fun pushInt(value: Int): AbstractInsnNode = when (value) {
        in -1..5 -> InsnNode(Opcodes.ICONST_0 + value)
        in Byte.MIN_VALUE..Byte.MAX_VALUE -> IntInsnNode(Opcodes.BIPUSH, value)
        in Short.MIN_VALUE..Short.MAX_VALUE -> IntInsnNode(Opcodes.SIPUSH, value)
        else -> LdcInsnNode(value)
    }

    private fun intValue(insn: AbstractInsnNode): Int? = when {
        insn.opcode in Opcodes.ICONST_M1..Opcodes.ICONST_5 -> insn.opcode - Opcodes.ICONST_0
        insn is IntInsnNode && insn.opcode != Opcodes.NEWARRAY -> insn.operand
        insn is LdcInsnNode && insn.cst is Int -> insn.cst as Int
        else -> null
    }

    private fun floatValue(insn: AbstractInsnNode): Float? = when {
        insn.opcode in Opcodes.FCONST_0..Opcodes.FCONST_2 -> (insn.opcode - Opcodes.FCONST_0).toFloat()
        insn is LdcInsnNode && insn.cst is Float -> insn.cst as Float
        else -> null
    }

    /** Every mutant of the target methods, with a stable id "method@OPCODE#n:operator" (n counts that opcode in the method). */
    fun all(): List<Mutant> = targets(read(original)).flatMap { method ->
        val seen = mutableMapOf<Int, Int>()
        method.instructions.toArray().withIndex().flatMap { (index, insn) ->
            if (insn.opcode < 0) return@flatMap emptyList<Mutant>()
            val n = seen.merge(insn.opcode, 1, Int::plus)!! - 1
            val site = "${method.name}@${names[insn.opcode] ?: insn.opcode}#$n"
            fun mutant(operator: String, reason: String? = null, replace: (InsnList, AbstractInsnNode) -> Unit) =
                Mutant("$site:$operator", method.name + method.desc, index, reason, replace)
            val ints = intValue(insn)
            val floats = floatValue(insn)
            buildList {
                if (ints != null) {
                    for (to in listOf(ints + 1, ints - 1)) {
                        add(mutant("${ints}to$to", equivalentStore(method, insn, ints, to) ?: zeroTested(insn, ints, to)) { list, at -> list.set(at, pushInt(to)) })
                    }
                }
                if (floats != null) {
                    val variants = if (floats == 0f) listOf(1f) else listOf(0f, -floats, floats * 2, floats / 2)
                    for (v in variants) add(mutant("${floats}to$v") { list, at -> list.set(at, LdcInsnNode(v)) })
                }
                swaps[insn.opcode]?.let { to -> add(mutant("to${names[to]}") { list, at -> list.set(at, InsnNode(to)) }) }
                if (insn is JumpInsnNode) {
                    negations[insn.opcode]?.let { to -> add(mutant("negate") { list, at -> list.set(at, JumpInsnNode(to, (at as JumpInsnNode).label)) }) }
                    boundaries[insn.opcode]?.let { to -> add(mutant("boundary") { list, at -> list.set(at, JumpInsnNode(to, (at as JumpInsnNode).label)) }) }
                }
                if (insn is MethodInsnNode && insn.owner == "java/lang/Math" && (insn.name == "min" || insn.name == "max")) {
                    val to = if (insn.name == "min") "max" else "min"
                    add(mutant("to$to") { list, at -> list.set(at, MethodInsnNode(Opcodes.INVOKESTATIC, insn.owner, to, insn.desc, false)) })
                }
                if (insn.opcode == Opcodes.ARETURN) {
                    add(mutant("returnNull") { list, at -> list.insertBefore(at, InsnNode(Opcodes.POP)); list.insertBefore(at, InsnNode(Opcodes.ACONST_NULL)) })
                }
            }
        }
    }

    fun excludedReason(mutant: Mutant): String? = mutant.reason ?: equivalent.entries.firstOrNull { it.key.matches(mutant.id) }?.value

    fun bytesOf(mutant: Mutant): ByteArray {
        val node = read(original)
        val method: MethodNode = targets(node).single { it.name + it.desc == mutant.method }
        mutant.replace(method.instructions, method.instructions[mutant.index])
        return ClassWriter(ClassWriter.COMPUTE_MAXS).also { node.accept(it) }.toByteArray()
    }

    /** [bytes] as the [target] class in a child-first loader for that one class; every other class comes from the test class path. */
    fun load(bytes: ByteArray): Class<*> {
        val loader = object : ClassLoader(CodeMutator::class.java.classLoader) {
            override fun loadClass(name: String, resolve: Boolean): Class<*> =
                if (name != target) super.loadClass(name, resolve)
                else synchronized(this) { findLoadedClass(name) ?: defineClass(name, bytes, 0, bytes.size) }
        }
        return loader.loadClass(target)
    }
}

class WorkStatusLayoutGuardTest {
    @Test
    fun cardsLeaveAClearCorridorAroundTheHubOnThePhone() {
        guardCorridor { width, slots, textScale -> geometry(width, slots, textScale) }
        val previous = geometry(PHONE_W, List(6) { work("w$it") }, 1f, maxChipW = 132f)
        assertTrue("the previous 132dp cards left only ${hubCorridor(previous)}dp", hubCorridor(previous) < MIN_CORRIDOR)
    }

    @Test
    fun slotsAndLinksHoldForAssembledBoardsAtAnyOrbitAngle() {
        val seed = testSeed("assembledLayouts")
        val random = Random(seed)
        guardSlots({ width, slots, textScale -> geometry(width, slots, textScale) }, guardScenes(random, extra = 40))
        repeat(20) { k ->
            val scene = assembleScene(random, k)
            val geo = geometry(scene.drawingDp, scene.slots, 1f)
            assertTrue("seed=$seed $scene corridor ${hubCorridor(geo)}", hubCorridor(geo) >= MIN_CORRIDOR)
            for (node in geo.orbiting(scene.spin).nodes) {
                assertEquals("seed=$seed $scene", orbitRadius(HUB_R), hypot(node.sx - geo.cx, node.sy - geo.cy), 0.01f)
                assertEquals("seed=$seed $scene", Offset(node.ex, node.ey), node.at(1f))
            }
        }
    }
}
