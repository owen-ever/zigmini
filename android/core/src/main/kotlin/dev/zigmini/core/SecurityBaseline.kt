package dev.zigmini.core

import kotlinx.serialization.Serializable

@Serializable
data class SecurityBaselineTerm(val id: String, val value: String, val addedAt: String)

@Serializable
data class SecurityBaselinePage(val revision: Int, val terms: List<SecurityBaselineTerm>)

data class SecurityBaseline(
    val loading: Boolean = false, val busy: Boolean = false, val error: String? = null,
    val revision: Int = 0, val terms: List<SecurityBaselineTerm> = emptyList(),
) {
    fun apply(page: SecurityBaselinePage): SecurityBaseline =
        if (page.revision < revision) copy(loading = false) else copy(
            loading = false, error = null, revision = page.revision, terms = page.terms,
        )
}
