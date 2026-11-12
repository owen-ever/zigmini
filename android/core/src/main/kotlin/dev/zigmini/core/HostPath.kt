package dev.zigmini.core

/** An '@' query read as a path under the gateway home: the folders to walk, then a name prefix inside the last one. */
data class HostPath(val segments: List<String>, val prefix: String) {
    /** Hidden entries are listed only when the prefix itself asks for them. */
    val showHidden: Boolean get() = prefix.startsWith('.')
}

/** `Documents/pro` -> folders [Documents], prefix "pro". A leading `~` is home and empty segments are ignored. */
fun hostPath(query: String): HostPath {
    val parts = query.split('/')
    val folders = parts.dropLast(1).filter { it.isNotEmpty() }
    val segments = if (folders.firstOrNull() == "~") folders.drop(1) else folders
    val prefix = parts.last()
    return HostPath(segments, if (parts.size == 1 && prefix == "~") "" else prefix)
}

/** The server's query is a substring match; the menu shows only names that start with the typed prefix. */
fun hostPrefixMatches(name: String, prefix: String): Boolean = name.startsWith(prefix, ignoreCase = true)

fun hostPrefixFilter(entries: List<HostEntry>, prefix: String): List<HostEntry> = entries.filter { hostPrefixMatches(it.name, prefix) }

/** The query after picking [folder]: the typed folders stay as written and the prefix becomes `folder/`. */
fun hostFolderQuery(query: String, folder: String): String = query.substring(0, query.lastIndexOf('/') + 1) + folder + "/"

fun replaceHostQuery(text: String, span: HostQuery, query: String): String = text.replaceRange(span.start + 1, span.end, query)
