package dev.zigmini.core

/** Every letter and digit, and the ASCII signs except quotes, angle brackets, the backtick and `*`. */
private const val ADDRESS_CHAR = """[!#-)+-;=?-_a-~\p{L}\p{M}\p{N}]"""

/**
 * A web address written in a text: `http://`, `https://` or, as on the web page, `www.`, and then everything up to a space, the
 * `**` of bold or a sign no address has. No other kind of address matches. [webAddress] takes the end of the sentence off it.
 */
const val WEB_ADDRESS =
    """(?:https?://|(?<![A-Za-z0-9._/\\@\-])www\.)(?=[A-Za-z0-9])$ADDRESS_CHAR+(?:\*(?!\*)$ADDRESS_CHAR*)*"""

/** The pairs of brackets inside the address of a Markdown link, each with what follows it. */
private const val BRACKET_PAIRS = """(?:\([^\s()<>]*\)[^\s()<>]*){0,8}"""

/** The `[text]` of a Markdown link and the http(s) address behind it. */
private const val LINK_TEXT = """(?<!!)\[(?!\s*])([^\[\]]*(?:\[[^\[\]]*][^\[\]]*){0,4})]"""
private const val LINK_ADDRESS = """https?://(?=[A-Za-z0-9])[^\s()<>]+$BRACKET_PAIRS"""

/**
 * `[text](address)`, optionally with a "title"; group 1 is the text, group 2 the http(s) address. Group 2 is empty for a link to a
 * section of the same text (`#section`). An image is not a link.
 */
const val MARKDOWN_LINK =
    """$LINK_TEXT\((?:($LINK_ADDRESS)|#[^\s()<>]*$BRACKET_PAIRS)(?:\s+"[^"]*")?\)"""

/**
 * The link of a text the user typed, with the groups of [MARKDOWN_LINK]. A section or a "title" would vanish from the words, and
 * the user typed both by hand, so such a link is none here.
 */
const val TYPED_LINK = """$LINK_TEXT\(($LINK_ADDRESS)\)"""

private const val SENTENCE_END = ".,:;!?'*_~([{"
private val BRACKETS = mapOf(')' to '(', ']' to '[', '}' to '{')

/** A Korean particle that is the whole last Korean word, and no value or word of the address behind `=`, `_` and the like. */
private val PARTICLE = Regex(
    "(?<![가-힣=_+#%&?\\-])" +
        "(?:은|는|이|가|을|를|의|도|만|와|과|나|이나|랑|이랑|에|에서|에게|로|으로|부터|까지|하고|처럼|보다|고|이고|라고|이라고|라는|이라는|야|이야|인데|예요|이에요|입니다)" +
        "(?:는|도|만|의|요|부터)?$",
)

/**
 * The address at the start of [written], one [WEB_ADDRESS] match, without what the sentence put right behind it: punctuation, a
 * closing bracket that the address did not open, or a Korean particle (`https://a.com/에서`). Other Korean stays, as on the web
 * page: `/wiki/한국` is an address, and the last syllable of `/wiki/나이` only looks like a particle.
 */
tailrec fun webAddress(written: String): String {
    val last = written.last()
    val opening = BRACKETS[last]
    val sentence = when {
        last in SENTENCE_END -> 1
        opening != null && written.count { it == last } > written.count { it == opening } -> 1
        else -> PARTICLE.find(written)?.value?.length ?: return written
    }
    return webAddress(written.dropLast(sentence))
}

/** What to open for [address]: `www.` gets a scheme as on the web page, and Android finds a browser only for a lower-case scheme. */
fun webUrl(address: String): String =
    if (address.startsWith("www.", ignoreCase = true)) "http://$address"
    else address.substringBefore("://").lowercase() + "://" + address.substringAfter("://")
