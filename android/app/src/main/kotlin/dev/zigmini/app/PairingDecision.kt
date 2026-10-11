package dev.zigmini.app

/**
 * Whether a pairing answer drops the saved device credential: only the gateway's own `state: "none"` (it does not know
 * this device) does, and only when there is a credential to drop. Failed status calls never get here (bug 51).
 */
internal fun clearsCredential(state: String, hasCredential: Boolean): Boolean = state == "none" && hasCredential
