package dev.zigmini.app

import dev.zigmini.core.MAIN_CONV
import dev.zigmini.core.ModelInfo

/**
 * The thinking levels to choose from beside the model: those of the main chat's model, in the engine's order. None in another
 * conversation (an agent has its level in its own editor), and none where there is no choice: fewer than two levels, or a
 * gateway that does not send them.
 */
internal fun offeredThinkingLevels(info: ModelInfo?, conv: String): List<String> =
    info?.thinkingLevels?.takeIf { conv == MAIN_CONV && it.size >= 2 }.orEmpty()

/**
 * The level to tell about after the model changed from [before] to [after]: the new model cannot use the level that was in use,
 * so the engine took another one. Null when nobody has to be told: the model or the level is the same, or the new model can use
 * the old level too, so somebody chose the other one.
 */
internal fun replacedThinkingLevel(before: ModelInfo?, after: ModelInfo): String? {
    val old = before?.thinkingLevel ?: return null
    if (before.current == after.current || old in after.thinkingLevels) return null
    return after.thinkingLevel?.takeIf { it != old }
}
