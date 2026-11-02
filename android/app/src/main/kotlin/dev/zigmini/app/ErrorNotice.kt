package dev.zigmini.app

import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.ErrorNoticeStrings

/*
 * Rules for the notice a failed REST request leaves (patch 50). The chat itself runs on the socket, so a REST failure
 * says nothing about later requests: the notice names the failed action, tells a proxy error from the gateway's own,
 * counts repeats of the same text, and clears once a later request succeeds or the socket opens again. Notices set
 * elsewhere (limits, pairing, permissions, user actions) never match the stored error text, so they stay until dismissed.
 */

/** The notice text for an HTTP error; a 5xx whose body was not JSON ("http_<status>") came from a proxy in between. */
internal fun noticeHttpText(action: String?, status: Int, error: String, lang: UiLanguage = UiLanguage.EN): String {
    val what = if (status >= 500 && error == "http_$status") {
        I18n.t(ErrorNoticeStrings, "error.proxy", lang, "status" to status.toString())
    } else {
        I18n.t(ErrorNoticeStrings, "error.gateway", lang, "status" to status.toString(), "error" to error)
    }
    return if (action == null) what else I18n.t(ErrorNoticeStrings, "error.action", lang, "action" to action, "what" to what)
}

/** Repeat count for a new error notice: the same text as the error notice still shown counts up, anything else starts at 1. */
internal fun noticeRepeatCount(shownError: String?, shownCount: Int, text: String): Int =
    if (shownError == text) shownCount + 1 else 1

/** A later success clears the notice only while it is still the REST error notice, not one set since by another path. */
internal fun noticeClearsOnRecovery(notice: String?, errorNotice: String?): Boolean =
    notice != null && notice == errorNotice
