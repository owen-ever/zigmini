package dev.zigmini.app.ui

/** Which answer way of one question is turned off: [choices] by a typed answer, [text] by a picked choice. */
internal data class QuestionInputLock(val choices: Boolean, val text: Boolean)

/**
 * A picked choice turns off the typed answer and a non-blank typed answer turns off the choices; a picked choice wins in a
 * restored draft. A question without choices keeps its typed answer. Same rule as web/decisions.js questionInputLock.
 */
internal fun questionInputLock(hasOptions: Boolean, selected: List<String>, text: String?): QuestionInputLock {
    if (!hasOptions) return QuestionInputLock(choices = false, text = false)
    val picked = selected.isNotEmpty()
    return QuestionInputLock(choices = !picked && !text.isNullOrBlank(), text = picked)
}
