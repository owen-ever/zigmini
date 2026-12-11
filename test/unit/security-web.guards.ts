import { deepStrictEqual, strictEqual, ok } from "node:assert/strict";
import { join } from "node:path";
import type * as Security from "../../web/security-inbox.js";
import type { AllowScope, Fetcher, HeldDetail } from "../../web/security-inbox.js";
import type { AllowedValue } from "../../src/security-allow.ts";
import type { SecurityBaselineTerm } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export type Modules = typeof Security;
export function held(patch: Partial<HeldDetail> = {}): HeldDetail {
	const value = ["synthetic", "canonical", "value"].join("-");
	return {
		id: "hold-1", decisionId: "hold-1", revision: 1, conv: "main", source: "message",
		createdAt: "2026-10-23T00:00:00.000Z", originalDecisionId: null, submissionId: null,
		status: "pending", remembered: false, allowlistRevision: 0, errorCode: null,
		draft: ["synthetic", "draft"].join(" "),
		occurrences: [{ kind: "fixture", label: "fixture", value: value.slice(0, 5), canonicalValue: value, text: 0, line: 1, column: 1 }],
		...patch,
	};
}
type WireRequest = {
	readonly path: string; readonly init: RequestInit;
	readonly resolve: (body: unknown, status?: number) => void; readonly reject: () => void;
};
export function wire() {
	const requests: WireRequest[] = [];
	const listeners: ((request: WireRequest) => void)[] = [];
	const watchers: ((request: WireRequest) => void)[] = [];
	const queued: WireRequest[] = [];
	const fetcher: Fetcher = (path, init) => {
		const gate = Promise.withResolvers<Response>();
		const request: WireRequest = {
			path, init,
			resolve: (body, status = 200) => gate.resolve(Response.json(body, { status })),
			reject: () => gate.reject(new TypeError("synthetic_transport")),
		};
		requests.push(request);
		for (const watcher of watchers) watcher(request);
		const listener = listeners.shift();
		if (listener) listener(request); else queued.push(request);
		return gate.promise;
	};
	return {
		fetcher, requests,
		next: () => {
			const gate = Promise.withResolvers<WireRequest>();
			const request = queued.shift();
			if (request) gate.resolve(request); else listeners.push(gate.resolve);
			return gate.promise;
		},
		/** Resolves with the next request without consuming it: a race partner for "no request may follow". */
		arrival: () => new Promise<WireRequest>((resolve) => { watchers.push(resolve); }),
	};
}
async function fixture(m: Modules, changed = () => {}) {
	const network = wire();
	const controller = m.createSecurityInbox(network.fetcher, changed);
	const next = network.next();
	const connected = controller.connect();
	(await next).resolve({ held: [] });
	await connected;
	controller.supported(true);
	controller.merge(held());
	return { ...network, controller };
}
/** A remembered value as the list returns it; scopes stay absent unless given, like rows saved before repository scopes existed. */
export function allowedValue(id: string, value: string, scopes?: AllowScope[]): AllowedValue {
	return {
		id, value, kind: "fixture", label: "fixture", approvedAt: "2026-10-23T00:00:00.000Z",
		approvedBy: { client: "web", deviceId: null }, heldId: "hold-1", ...(scopes ? { scopes } : {}),
	};
}
const ALLOWED_ONE = allowedValue("allowed-1", held().occurrences?.[0]?.canonicalValue ?? "");
const ALLOWED_REPO = allowedValue("allowed-2", ["synthetic", "repository", "value"].join("-"), ["transport", "repo"]);
/** A connected allowed-values controller holding revision 4 with the given rows (one transport-only value by default). */
async function settings(m: Modules, changed = () => {}, values: AllowedValue[] = [ALLOWED_ONE]) {
	const network = wire();
	const controller = m.createAllowedValues(network.fetcher, changed);
	const next = network.next();
	const done = controller.connect();
	strictEqual(network.requests.length, 1, "allowed_connect_read_missing");
	(await next).resolve({ revision: 4, values });
	await done;
	strictEqual(controller.state.ready, true, "allowed_list_not_applied");
	return { ...network, controller };
}
/** Synthetic automatic items, assembled at run time like every other test value. */
export const BASELINE_AUTO = { home: ["", "Users", "zorblax"].join("/"), user: "zorblax" };
export function baselineTerm(id: string, ...parts: string[]): SecurityBaselineTerm {
	return { id, value: parts.join("-"), addedAt: "2026-10-31T00:00:00.000Z" };
}
export function baselineList(revision: number, terms: SecurityBaselineTerm[], patch: Record<string, unknown> = {}) {
	return { revision, baselineId: "baseline-1", terms, auto: BASELINE_AUTO, exportedAt: "2026-10-31T01:02:03.000Z", exportError: null, ...patch };
}
const TERM_ONE = baselineTerm("term-1", "synthetic", "term", "one");
const TERM_TWO = baselineTerm("term-2", "synthetic", "term", "two");
/** A connected baseline controller holding revision 4 with one term; fails fast when a read is missing or not applied. */
async function baseline(m: Modules, changed = () => {}) {
	const network = wire();
	const controller = m.createSecurityBaseline(network.fetcher, changed);
	const next = network.next();
	const done = controller.connect();
	strictEqual(network.requests.length, 1, "baseline_connect_read_missing");
	(await next).resolve(baselineList(4, [TERM_ONE]));
	await done;
	strictEqual(controller.state.ready, true, "baseline_list_not_applied");
	return { ...network, controller };
}
/** The re-read a write issues, or null when the write settled without one: a fast failure instead of a hang. */
function rereadOf(f: ReturnType<typeof wire>, done: Promise<boolean>): Promise<WireRequest | null> {
	return Promise.race([done.then(() => null), f.next()]);
}
/** A write the controller must refuse: the request count is checked before awaiting, so a broken lock fails instead of hanging. */
function refused(f: ReturnType<typeof wire>, write: () => Promise<boolean>): Promise<boolean> {
	const before: number = f.requests.length;
	const result = write();
	strictEqual(f.requests.length, before, "refused_write_sent");
	return result;
}
/** A write that must settle without issuing another request; an unexpected request fails fast instead of hanging. */
async function settledWithoutRequest(f: ReturnType<typeof wire>, done: Promise<boolean>): Promise<boolean> {
	const outcome = await Promise.race([done.then((result) => ({ result })), f.arrival().then(() => null)]);
	ok(outcome, "unexpected_request_after_write");
	return outcome.result;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "allowed-values-start-idle-with-nothing-remembered-for-the-repository", run: (m) => {
		// Before a connection every flag is off and no value exists, let alone a repository-allowed one.
		deepStrictEqual(m.createAllowedValues(wire().fetcher).state,
			{ revision: -1, values: [], online: false, busy: false, loading: false, error: "", notice: "", ready: false });
	} },
	{ name: "unconnected-inbox-never-offers-or-dispatches-held-choices", run: async (m) => {
		// Given: a cached hold exists before the first connection opens.
		const f = wire();
		const controller = m.createSecurityInbox(f.fetcher);
		controller.merge(held());
		controller.supported(true);
		// When: either surface reads controls or attempts a held action.
		strictEqual(controller.view("hold-1").approve, false);
		strictEqual(controller.view("hold-1").cancel, false);
		strictEqual(controller.view("hold-1").check, false);
		await controller.detail("hold-1");
		await controller.decide("hold-1", true);
		await controller.decide("hold-1", false);
		// Then: no network request can leave an unconnected controller.
		strictEqual(f.requests.length, 0);
	} },
	{ name: "reconnect-keeps-approval-support-disabled-until-a-current-list-arrives", run: async (m) => {
		// Given: endpoint discovery previously established approval support.
		const f = wire();
		let available = false;
		const controller = m.createAllowedValues(f.fetcher, () => {
			available = controller.state.online && controller.state.ready;
		});
		const first = f.next();
		const connected = controller.connect();
		(await first).resolve({ revision: 1, values: [] });
		await connected;
		strictEqual(available, true);
		controller.disconnect();
		strictEqual(available, false);
		// When: a new connection has not yet confirmed its endpoint.
		const next = f.next();
		const reconnecting = controller.connect();
		const request = await next;
		try {
			// Then: old readiness cannot authorize approval on the new connection.
			strictEqual(available, false);
		} finally {
			request.resolve({ revision: 2, values: [] });
			await reconnecting;
		}
		strictEqual(available, true);
	} },
	{ name: "cancelled-draft-remains-unrestored-until-the-surface-consumes-it", run: async (m) => {
		// Given: a message draft was held before any surface restored it.
		const f = await fixture(m);
		const draft = f.controller.entries.get("hold-1")?.draft;
		// When: cancellation makes the original draft recoverable.
		f.controller.merge(held({ revision: 2, status: "cancelled", draft: undefined }));
		const entry = f.controller.entries.get("hold-1");
		ok(entry);
		// Then: the surface can consume that draft exactly once.
		strictEqual(entry.restored, false);
		strictEqual(entry.draft, draft);
		strictEqual(m.canRestoreHeld(entry.held, { conv: "main", text: "", images: 0, references: 0 }), true);
		entry.restored = true;
		f.controller.merge(held({ revision: 3, status: "cancelled", draft: undefined }));
		strictEqual(f.controller.entries.get("hold-1")?.restored, true);
	} },
	{ name: "settings-event-revision-rejects-a-list-between-cached-and-wanted", run: async (m) => {
		// Given: revision 4 is cached when a revision 6 event arrives.
		let changed = () => {};
		const f = await settings(m, () => changed());
		const settled = Promise.withResolvers<void>();
		changed = () => { if (!f.controller.state.loading) settled.resolve(); };
		const next = f.next();
		// When: the event's list read returns only revision 5.
		f.controller.updated(6);
		(await next).resolve({ revision: 5, values: [] });
		await settled.promise;
		// Then: the stale list cannot replace cached values or enable deletion.
		strictEqual(f.controller.state.revision, 4);
		strictEqual(f.controller.state.values.length, 1);
		ok(f.controller.state.error);
		await f.controller.remove();
		strictEqual(f.requests.length, 2);
	} },
	{ name: "hide-rejects-pending-missing-and-busy-terminal-holds", run: async (m) => {
		// Given: a pending hold must remain visible until its dispatch has settled.
		const f = await fixture(m);
		// When: either surface attempts to hide a pending or unknown hold.
		strictEqual(f.controller.view("hold-1").hide, false);
		strictEqual(f.controller.hide("hold-1"), false);
		strictEqual(f.controller.hide("missing-hold"), false);
		strictEqual(f.controller.hidden.size, 0);
		f.controller.merge(held({ id: "processing-hold", status: "processing" }));
		strictEqual(f.controller.view("processing-hold").hide, false);
		strictEqual(f.controller.hide("processing-hold"), false);
		const next = f.next();
		const sending = f.controller.decide("hold-1", true);
		f.controller.merge(held({ revision: 3, status: "sent", remembered: true }));
		const request = await next;
		try {
			// Then: even a terminal event cannot hide an in-flight dispatch.
			strictEqual(f.controller.view("hold-1").hide, false);
			strictEqual(f.controller.hide("hold-1"), false);
			strictEqual(f.controller.hidden.size, 0);
		} finally {
			request.resolve(held({ revision: 3, status: "sent", remembered: true }));
			await sending;
		}
		strictEqual(f.controller.hide("hold-1"), true);
	} },
	{ name: "settings-refresh-locks-deletes-until-the-current-list-arrives", run: async (m) => {
		// Given: settings already contain a confirmed allowed value.
		const f = await settings(m);
		const next = f.next();
		// When: a new list read is in flight.
		const refreshing = f.controller.refresh();
		const request = await next;
		try {
			// Then: neither individual deletion nor clear can use the old revision.
			strictEqual(f.controller.state.loading, true);
			await f.controller.remove("allowed-1");
			await f.controller.remove();
			strictEqual(f.requests.length, 2);
			strictEqual(f.controller.state.values.length, 1);
		} finally {
			request.resolve({ revision: 5, values: [] });
			await refreshing;
		}
		strictEqual(f.controller.state.loading, false);
		strictEqual(f.controller.state.revision, 5);
	} },
	{ name: "failed-detail-read-cannot-revoke-a-live-terminal-receipt", run: async (m) => {
		for (const status of ["sent", "cancelled", "failed", "unconfirmed"] as const) {
			for (const failure of ["http", "transport"] as const) {
				// Given: a detail read started before a confirmed terminal event arrived.
				const f = await fixture(m);
				const next = f.next();
				const checking = f.controller.detail("hold-1");
				f.controller.merge(held({ revision: 3, status, remembered: true }));
				// When: the older read fails after the confirmed event.
				const request = await next;
				if (failure === "http") request.resolve({ error: "held_unavailable" }, 503);
				else request.reject();
				await checking;
				// Then: the confirmed receipt and remembered result remain authoritative.
				strictEqual(f.controller.view("hold-1").status, status);
				strictEqual(f.controller.view("hold-1").remembered, true);
				strictEqual(f.controller.view("hold-1").hide, true);
				strictEqual(f.controller.hide("hold-1"), true);
			}
		}
	} },
	{ name: "approval-locks-both-callers-and-sends-explicit-consent", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const sending = f.controller.decide("hold-1", true);
		strictEqual(f.controller.view("hold-1").status, "processing");
		strictEqual(f.controller.view("hold-1").cancel, false);
		await f.controller.decide("hold-1", false);
		const request = await next;
		const body = JSON.parse(String(request.init.body));
		deepStrictEqual(body, { send: true, remember: true, expectedRevision: 1, submissionId: body.submissionId });
		ok(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.submissionId));
		strictEqual(request.path, `${m.HELD_PATH}/hold-1`);
		strictEqual(f.requests.length, 2);
		request.resolve(held({ revision: 3, status: "sent", remembered: true }));
		await sending;
		strictEqual(f.controller.view("hold-1").status, "sent");
		strictEqual(f.controller.view("hold-1").remembered, true);
	} },
	{ name: "cancel-never-registers-or-answers-original-question", run: async (m) => {
		const f = await fixture(m);
		f.controller.merge(held({ revision: 2, source: "answer", originalDecisionId: "original" }));
		const next = f.next();
		const done = f.controller.decide("hold-1", false);
		const request = await next;
		const body = JSON.parse(String(request.init.body));
		deepStrictEqual(body, { send: false, expectedRevision: 2, submissionId: body.submissionId });
		ok(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.submissionId));
		strictEqual(request.path, `${m.HELD_PATH}/hold-1`);
		request.resolve(held({ revision: 3, status: "cancelled" }));
		await done;
		strictEqual(f.controller.view("hold-1").remembered, false);
	} },
	{ name: "higher-event-wins-over-late-http", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const done = f.controller.decide("hold-1", true);
		f.controller.merge(held({ revision: 4, status: "sent", remembered: true }));
		(await next).resolve(held({ revision: 2, status: "processing" }), 202);
		await done;
		strictEqual(f.controller.view("hold-1").status, "sent");
		strictEqual(f.controller.view("hold-1").remembered, true);
	} },
	{ name: "transport-loss-stays-locked-until-explicit-pending-get", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const done = f.controller.decide("hold-1", true);
		const first = await next;
		first.reject();
		await done;
		strictEqual(f.controller.view("hold-1").status, "unconfirmed");
		strictEqual(f.controller.view("hold-1").remembered, null);
		strictEqual(f.controller.view("hold-1").check, true);
		// An equal-revision live update is not the explicit status receipt.
		f.controller.merge(held());
		strictEqual(f.controller.view("hold-1").status, "unconfirmed");
		strictEqual(f.controller.view("hold-1").remembered, null);
		strictEqual(f.controller.view("hold-1").approve, false);
		strictEqual(f.controller.view("hold-1").cancel, false);
		strictEqual(f.controller.view("hold-1").check, true);
		await f.controller.decide("hold-1", true);
		strictEqual(f.requests.length, 2);
		const detail = f.next();
		const checking = f.controller.detail("hold-1");
		(await detail).resolve(held());
		await checking;
		strictEqual(f.controller.view("hold-1").approve, true);
		strictEqual(f.controller.view("hold-1").cancel, false);
		const retry = f.next();
		const retried = f.controller.decide("hold-1", true);
		const request = await retry;
		deepStrictEqual(JSON.parse(String(request.init.body)), JSON.parse(String(first.init.body)));
		request.resolve(held({ revision: 3, status: "sent", remembered: true }));
		await retried;
	} },
	{ name: "missing-receipt-and-404-never-prove-cancellation", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const done = f.controller.detail("hold-1");
		(await next).resolve({ error: "held_not_found" }, 404);
		await done;
		strictEqual(f.controller.view("hold-1").status, "unconfirmed");
		strictEqual(f.controller.view("hold-1").approve, false);
		strictEqual(f.controller.view("hold-1").hide, false);
		const retry = f.next();
		const before = f.requests.length;
		const checked = f.controller.detail("hold-1");
		strictEqual(f.requests.length, before + 1);
		(await retry).resolve(held());
		await checked;
		strictEqual(f.controller.view("hold-1").approve, true);
	} },
	{ name: "capability-and-full-canonical-detail-gate-approval", run: async (m) => {
		const f = await fixture(m);
		f.controller.supported(false);
		strictEqual(f.controller.view("hold-1").approve, false);
		f.controller.merge(held({ id: "opaque", decisionId: "opaque", occurrences: undefined, draft: undefined }));
		f.controller.supported(true);
		strictEqual(f.controller.view("opaque").approve, false);
		strictEqual(f.controller.view("opaque").cancel, true);
		f.controller.merge(held({ id: "opaque", decisionId: "opaque" }));
		strictEqual(f.controller.view("opaque").approve, true);
		strictEqual(f.controller.entries.get("opaque")?.draft, held().draft);
		f.controller.merge(held({ id: "empty-value", occurrences: [{
			kind: "fixture", label: "fixture", value: "cut", canonicalValue: "", text: 0, line: 1, column: 1,
		}] }));
		strictEqual(f.controller.view("empty-value").approve, false);
	} },
	{ name: "equal-opaque-state-retains-detail-and-lower-revision-is-ignored", run: async (m) => {
		const f = await fixture(m);
		f.controller.merge(held({ occurrences: undefined }));
		ok(m.completeDetail(f.controller.entries.get("hold-1")?.held ?? held({ occurrences: [] })));
		const original = f.controller.entries.get("hold-1")?.held.occurrences;
		f.controller.merge(held({ occurrences: held().occurrences?.map((item) => ({ ...item, canonicalValue: "different-complete-value" })) }));
		deepStrictEqual(f.controller.entries.get("hold-1")?.held.occurrences, original);
		f.controller.merge(held({ revision: 3, status: "processing", occurrences: undefined }));
		strictEqual(f.controller.merge(held({ revision: 2, status: "pending" })), false);
		strictEqual(f.controller.view("hold-1").status, "processing");
		const { occurrences, draft, ...opaque } = held({ revision: 4, status: "processing" });
		f.controller.merge({ ...opaque, occurrences, draft });
		f.controller.merge({ ...opaque, revision: 5 });
		deepStrictEqual(f.controller.entries.get("hold-1")?.held.occurrences, occurrences);
		f.controller.merge({ ...opaque, revision: 6, status: "sent" });
		strictEqual(f.controller.entries.get("hold-1")?.held.occurrences, undefined);
	} },
	{ name: "reconnect-cannot-apply-old-generation-response", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const old = f.controller.detail("hold-1");
		const request = await next;
		f.controller.disconnect();
		const current = f.next();
		const connected = f.controller.connect();
		(await current).resolve({ held: [held({ revision: 4, status: "cancelled" })] });
		await connected;
		request.resolve(held({ revision: 5, status: "sent", remembered: true }));
		await old;
		strictEqual(f.controller.view("hold-1").status, "cancelled");
	} },
	// Work 63902443 (bug 607 sweep): a detail read lost in transport leaves a pending hold uncertain; one from before a reconnect does not.
	{ name: "transport-loss-of-a-current-detail-read-marks-a-pending-hold-uncertain-and-an-old-one-does-not", run: async (m) => {
		const current = await fixture(m);
		const next = current.next();
		const checking = current.controller.detail("hold-1");
		(await next).reject();
		await checking;
		strictEqual(current.controller.view("hold-1").status, "unconfirmed");
		const old = await fixture(m);
		const first = old.next();
		const stale = old.controller.detail("hold-1");
		const request = await first;
		old.controller.disconnect();
		const list = old.next();
		const connected = old.controller.connect();
		(await list).resolve({ held: [held()] });
		await connected;
		request.reject();
		await stale;
		strictEqual(old.controller.view("hold-1").status, "pending");
	} },
	{ name: "hidden-terminal-survives-reconnect-and-new-events-survive-snapshot", run: async (m) => {
		const f = await fixture(m);
		f.controller.merge(held({ revision: 3, status: "failed", remembered: true }));
		strictEqual(f.controller.hide("hold-1"), true);
		const next = f.next();
		const done = f.controller.refresh();
		f.controller.merge(held({ revision: 4, status: "unconfirmed", remembered: true }));
		(await next).resolve({ held: [held()] });
		await done;
		strictEqual(f.controller.view("hold-1").status, "unconfirmed");
		ok(f.controller.hidden.has("hold-1"));
		strictEqual(f.controller.view("hold-1").approve, false);
	} },
	{ name: "draft-restore-never-overwrites-newer-input-attachments-or-references", run: (m) => {
		const cancelled = held({ status: "cancelled" });
		const composer = { conv: "main", text: "", images: 0, references: 0 };
		strictEqual(m.canRestoreHeld(cancelled, composer), true);
		for (const patch of [{ text: "new draft" }, { images: 1 }, { references: 1 }, { conv: "other" }]) {
			strictEqual(m.canRestoreHeld(cancelled, { ...composer, ...patch }), false);
		}
		strictEqual(m.canRestoreHeld(held({ source: "answer", status: "cancelled" }), composer), false);
		strictEqual(m.canRestoreHeld(held({ status: "unconfirmed" }), composer), false);
	} },
	{ name: "settings-delete-uses-cas-and-reloads-actual-metadata", run: async (m) => {
		const f = await settings(m);
		strictEqual(f.controller.state.values[0]?.approvedBy.client, "web");
		strictEqual(f.controller.state.values[0]?.value, held().occurrences?.[0]?.canonicalValue);
		const next = f.next();
		const done = f.controller.remove("allowed-1");
		strictEqual(f.controller.state.busy, true);
		await f.controller.remove();
		const request = await next;
		strictEqual(request.path, `${m.ALLOWED_PATH}/allowed-1`);
		strictEqual(request.init.method, "DELETE");
		deepStrictEqual(JSON.parse(String(request.init.body)), { expectedRevision: 4 });
		const reread = f.next();
		request.resolve({ revision: 5, removed: 1 });
		(await reread).resolve({ revision: 5, values: [] });
		await done;
		strictEqual(f.controller.state.values.length, 0);
		strictEqual(f.controller.state.busy, false);
	} },
	{ name: "settings-clear-unknown-never-auto-retries-or-shows-empty-success", run: async (m) => {
		for (const transportFailure of [true, false]) {
			const f = await settings(m);
			const next = f.next();
			const done = f.controller.remove();
			const request = await next;
			strictEqual(request.path, m.ALLOWED_PATH);
			const outcome = Promise.race([done.then(() => null), f.next()]);
			if (transportFailure) request.reject();
			else request.resolve({ revision: 5, removed: 1 }, 503);
			const unexpectedRead = await outcome;
			if (unexpectedRead) unexpectedRead.resolve({ revision: 5, values: [] });
			await done;
			strictEqual(unexpectedRead, null);
			ok(f.controller.state.error);
			strictEqual(f.controller.state.values.length, 1);
			await f.controller.remove();
			strictEqual(f.requests.length, 2);
		}
	} },
	{ name: "settings-live-revision-outranks-stale-http-and-reconnect-drops-old-read", run: async (m) => {
		const observed = Promise.withResolvers<void>();
		let changed = () => {};
		const f = await settings(m, () => changed());
		let displayedLoading = f.controller.state.loading;
		changed = () => {
			displayedLoading = f.controller.state.loading;
			if (f.controller.state.revision === 6 && !f.controller.state.loading) observed.resolve();
		};
		const oldNext = f.next();
		const oldRead = f.controller.refresh();
		const request = await oldNext;
		const updated = f.next();
		f.controller.updated(6);
		const fresh = await updated;
		fresh.resolve({ revision: 6, values: [] });
		await observed.promise;
		request.resolve({ revision: 7, values: [{ id: "stale" }] });
		await oldRead;
		strictEqual(f.controller.state.revision, 6);
		const abandoned = f.next();
		const old = f.controller.refresh();
		const abandonedRequest = await abandoned;
		strictEqual(displayedLoading, true);
		f.controller.disconnect();
		// Disconnect must render an idle state before any reconnect can hide it.
		strictEqual(f.controller.state.loading, false);
		strictEqual(displayedLoading, false);
		const reconnect = f.next();
		const connected = f.controller.connect();
		(await reconnect).resolve({ revision: 7, values: [] });
		await connected;
		abandonedRequest.resolve({ revision: 8, values: [{ id: "wrong-generation" }] });
		await old;
		strictEqual(f.controller.state.revision, 7);
		strictEqual(f.controller.state.values.length, 0);
		const olderNext = f.next();
		const olderRead = f.controller.refresh();
		const olderRequest = await olderNext;
		const newestNext = f.next();
		const newestRead = f.controller.refresh();
		const newestRequest = await newestNext;
		try {
			olderRequest.resolve({ revision: 8, values: [] });
			await olderRead;
			strictEqual(f.controller.state.loading, true);
			strictEqual(displayedLoading, true);
		} finally {
			newestRequest.resolve({ revision: 9, values: [] });
			await newestRead;
		}
	} },
	{ name: "settings-errors-retain-list-and-offline-writes-send-nothing", run: async (m) => {
		for (const body of [{ revision: 6.5, values: [] }, { revision: 6, values: {} }]) {
			const malformed = await settings(m);
			const next = malformed.next();
			const read = malformed.controller.refresh();
			(await next).resolve(body);
			await read;
			strictEqual(malformed.controller.state.revision, 4);
			strictEqual(malformed.controller.state.values.length, 1);
			ok(malformed.controller.state.error);
		}
		const f = await settings(m);
		const next = f.next();
		const done = f.controller.refresh();
		(await next).resolve({ error: "allowlist_persist_failed" }, 503);
		await done;
		strictEqual(f.controller.state.values.length, 1);
		ok(f.controller.state.error);
		f.controller.disconnect();
		strictEqual(f.controller.state.busy, false);
		await f.controller.remove();
		strictEqual(f.requests.length, 2);
	} },
	{ name: "live-terminal-survives-http-transport-failure", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const done = f.controller.decide("hold-1", true);
		f.controller.merge(held({ revision: 3, status: "sent", remembered: true }));
		(await next).reject();
		await done;
		strictEqual(f.controller.view("hold-1").status, "sent");
		strictEqual(f.controller.view("hold-1").remembered, true);
		strictEqual(f.controller.entries.get("hold-1")?.busy, false);
	} },
	{ name: "missing-live-hold-recovers-terminal-through-dedicated-detail", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const done = f.controller.refresh();
		const detail = f.next();
		(await next).resolve({ held: [] });
		const request = await detail;
		strictEqual(request.path, `${m.HELD_PATH}/hold-1`);
		request.resolve(held({ revision: 3, status: "cancelled" }));
		await done;
		strictEqual(f.controller.view("hold-1").status, "cancelled");
		strictEqual(f.controller.view("hold-1").approve, false);
	} },
	{ name: "conflict-applies-latest-state-without-a-second-dispatch", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const done = f.controller.decide("hold-1", true);
		(await next).resolve({ error: "held_conflict", held: held({ revision: 3, status: "cancelled" }) }, 409);
		await done;
		await f.controller.decide("hold-1", true);
		strictEqual(f.controller.view("hold-1").status, "cancelled");
		strictEqual(f.requests.length, 2);
	} },
	{ name: "processing-response-keeps-controls-locked-without-local-success", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const done = f.controller.decide("hold-1", true);
		(await next).resolve(held({ revision: 2, status: "processing", remembered: true }), 202);
		await done;
		strictEqual(f.controller.view("hold-1").status, "processing");
		strictEqual(f.controller.view("hold-1").approve, false);
		strictEqual(f.controller.view("hold-1").cancel, false);
		strictEqual(f.controller.view("hold-1").remembered, true);
	} },
	{ name: "failed-dispatch-keeps-remembered-result-separate", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const done = f.controller.decide("hold-1", true);
		(await next).resolve({ error: "dispatch_failed", held: held({
			revision: 3, status: "failed", remembered: true, errorCode: "dispatch_failed",
		}) }, 502);
		await done;
		strictEqual(f.controller.view("hold-1").status, "failed");
		strictEqual(f.controller.view("hold-1").remembered, true);
		strictEqual(f.controller.view("hold-1").approve, false);
	} },
	{ name: "new-allowed-endpoint-and-canonical-detail-enable-approval-without-capability-field", run: async (m) => {
		const f = wire();
		const security = m.createSecurityInbox(f.fetcher);
		const values = m.createAllowedValues(f.fetcher, () => security.supported(values.state.online && values.state.ready));
		const live = f.next();
		const connected = security.connect();
		(await live).resolve({ held: [held()] });
		await connected;
		strictEqual(security.view("hold-1").approve, false);
		const list = f.next();
		const ready = values.connect();
		const request = await list;
		strictEqual(request.path, m.ALLOWED_PATH);
		request.resolve({ revision: 0, values: [] });
		await ready;
		strictEqual(security.view("hold-1").approve, true);
		values.disconnect();
		strictEqual(security.view("hold-1").approve, false);
	} },
	{ name: "old-server-without-allowed-endpoint-never-sends-remember-approval", run: async (m) => {
		const f = wire();
		const security = m.createSecurityInbox(f.fetcher);
		const values = m.createAllowedValues(f.fetcher, () => security.supported(values.state.online && values.state.ready));
		const live = f.next();
		const connected = security.connect();
		(await live).resolve({ held: [held()] });
		await connected;
		const list = f.next();
		const ready = values.connect();
		(await list).resolve({ error: "not_found" }, 404);
		await ready;
		await security.decide("hold-1", true);
		strictEqual(security.view("hold-1").approve, false);
		strictEqual(f.requests.length, 2);
		ok(values.state.error);
	} },
	{ name: "status-check-and-disconnect-preserve-the-state-table", run: async (m) => {
		for (const status of ["pending", "processing", "sent", "cancelled", "failed", "unconfirmed"] as const) {
			const f = await fixture(m);
			f.controller.merge(held({ revision: 2, status }));
			strictEqual(f.controller.view("hold-1").check, ["processing", "unconfirmed"].includes(status));
			f.controller.disconnect();
			strictEqual(f.controller.view("hold-1").check, false);
			strictEqual(f.controller.view("hold-1").status, status === "processing" ? "unconfirmed" : status);
			if (status === "pending") {
				const next = f.next();
				const reconnected = f.controller.connect();
				(await next).resolve({ held: [held({ revision: 2 })] });
				await reconnected;
				strictEqual(f.controller.view("hold-1").approve, false);
				f.controller.supported(true);
				strictEqual(f.controller.view("hold-1").approve, true);
			}
		}
	} },
	{ name: "confirmed-terminal-event-survives-disconnect-before-http-finishes", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const sending = f.controller.decide("hold-1", true);
		f.controller.merge(held({ revision: 4, status: "sent", remembered: true }));
		f.controller.disconnect();
		(await next).reject();
		await sending;
		strictEqual(f.controller.view("hold-1").status, "sent");
		strictEqual(f.controller.view("hold-1").remembered, true);
	} },
	{ name: "malformed-or-mismatched-http-state-cannot-unlock-an-uncertain-request", run: async (m) => {
		const listFixture = await fixture(m);
		const listRequest = listFixture.next();
		const refreshed = listFixture.controller.refresh();
		(await listRequest).resolve({ held: [held(), { ...held(), id: 17 }] });
		await refreshed;
		deepStrictEqual([...listFixture.controller.entries.keys()], ["hold-1"]);
		for (const operation of ["detail", "send"]) {
			for (const body of [
				held({ id: "another-hold", revision: 3, status: "sent" }),
				held({ revision: 2.5, status: "sent" }),
				held({ revision: 0, status: "sent" }),
				{ ...held({ revision: 3 }), status: "future-state" },
				{ ...held({ revision: 3, status: "sent" }), remembered: undefined },
				{ id: "hold-1", revision: 3 },
			]) {
				const f = await fixture(m);
				const next = f.next();
				const done = operation === "detail" ? f.controller.detail("hold-1") : f.controller.decide("hold-1", true);
				(await next).resolve(body);
				await done;
				strictEqual(f.controller.view("hold-1").status, "unconfirmed");
				strictEqual(f.controller.entries.has("another-hold"), false);
				strictEqual(f.controller.entries.get("hold-1")?.held.revision, 1);
			}
		}
	} },
	{ name: "missing-live-item-renders-uncertainty-before-detail-completes", run: async (m) => {
		let render = () => {};
		const f = await fixture(m, () => render());
		let displayed = f.controller.view("hold-1").status;
		render = () => { displayed = f.controller.view("hold-1").status; };
		const list = f.next();
		const refreshing = f.controller.refresh();
		const detail = f.next();
		(await list).resolve({ held: [] });
		const request = await detail;
		try {
			strictEqual(f.controller.view("hold-1").status, "unconfirmed");
			strictEqual(displayed, "unconfirmed");
		} finally {
			request.resolve(held({ revision: 3, status: "cancelled" }));
			await refreshing;
		}
	} },
	{ name: "failed-list-refresh-still-renders-the-current-connection", run: async (m) => {
		let render = () => {};
		const f = await fixture(m, () => render());
		let cancelVisible = f.controller.view("hold-1").cancel;
		render = () => { cancelVisible = f.controller.view("hold-1").cancel; };
		f.controller.disconnect();
		strictEqual(cancelVisible, false);
		const next = f.next();
		const connected = f.controller.connect();
		(await next).reject();
		await connected;
		strictEqual(cancelVisible, true);
	} },
	{ name: "offline-and-duplicate-detail-reads-send-nothing", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const first = f.controller.detail("hold-1");
		await f.controller.detail("hold-1");
		strictEqual(f.requests.length, 2);
		(await next).resolve(held());
		await first;
		f.controller.disconnect();
		await f.controller.detail("hold-1");
		strictEqual(f.requests.length, 2);
	} },
	{ name: "storage-error-with-last-pending-snapshot-does-not-reopen-choices", run: async (m) => {
		const f = await fixture(m);
		const next = f.next();
		const sending = f.controller.decide("hold-1", true);
		(await next).resolve({ error: "state_persist_failed", held: held() }, 503);
		await sending;
		strictEqual(f.controller.view("hold-1").status, "unconfirmed");
		strictEqual(f.controller.view("hold-1").approve, false);
		strictEqual(f.controller.view("hold-1").cancel, false);
		strictEqual(f.controller.view("hold-1").remembered, null);
	} },
	{ name: "failed-list-http-body-cannot-overwrite-current-held-state", run: async (m) => {
		// Given: a confirmed pending hold is visible on the current connection.
		const f = await fixture(m);
		const before = f.requests.length;
		const next = f.next();
		// When: the list endpoint fails while carrying an untrusted terminal-shaped body.
		const refreshing = f.controller.refresh();
		(await next).resolve({ held: [held({ revision: 3, status: "cancelled" })] }, 503);
		await refreshing;
		// Then: a failed list response cannot replace the confirmed pending state.
		strictEqual(f.controller.view("hold-1").status, "pending");
		strictEqual(f.controller.view("hold-1").approve, true);
		strictEqual(f.requests.length, before + 1);
	} },
	{ name: "allowed-values-start-offline-and-offline-operations-send-nothing", run: async (m) => {
		// Given: settings have not connected to the endpoint.
		const f = wire();
		const controller = m.createAllowedValues(f.fetcher);
		// Then: public state and operations remain offline without dispatching requests.
		strictEqual(controller.state.online, false);
		strictEqual(controller.state.ready, false);
		await controller.refresh();
		await controller.remove();
		strictEqual(f.requests.length, 0);
	} },
	{ name: "equal-pending-snapshot-cannot-replace-the-original-draft", run: async (m) => {
		// Given: the controller retained the draft captured with the original hold.
		const f = await fixture(m);
		const original = f.controller.entries.get("hold-1")?.draft;
		// When: an equal-revision pending snapshot carries a different draft.
		f.controller.merge(held({ draft: "replacement draft" }));
		// Then: only the original recoverable draft remains authoritative.
		strictEqual(f.controller.entries.get("hold-1")?.draft, original);
	} },
	{ name: "stale-list-error-cannot-poison-a-newer-successful-read", run: async (m) => {
		const f = await settings(m);
		const older = f.next();
		const oldRead = f.controller.refresh();
		const oldRequest = await older;
		const newer = f.next();
		const freshRead = f.controller.refresh();
		(await newer).resolve({ revision: 5, values: [] });
		await freshRead;
		oldRequest.reject();
		await oldRead;
		strictEqual(f.controller.state.revision, 5);
		strictEqual(f.controller.state.error, "");
	} },
	{ name: "baseline-starts-idle-and-sends-nothing-before-a-connection", run: async (m) => {
		// Given: a baseline controller that has never connected.
		const f = wire();
		const controller = m.createSecurityBaseline(f.fetcher);
		deepStrictEqual(controller.state, {
			revision: -1, terms: [], auto: null, exportedAt: null, exportError: null,
			online: false, busy: false, loading: false, error: "", notice: "", ready: false,
		});
		// When: reads and writes are attempted offline.
		const read = controller.refresh();
		strictEqual(f.requests.length, 0, "offline_read_sent");
		await read;
		strictEqual(await refused(f, () => controller.add(TERM_TWO.value)), false);
		strictEqual(await refused(f, () => controller.remove(TERM_ONE.id)), false);
		strictEqual(controller.state.notice, "");
		strictEqual(await refused(f, () => controller.add("   ")), false);
		// Then: nothing reaches the network, and only the empty input leaves a notice.
		strictEqual(f.requests.length, 0);
		ok(controller.state.notice);
		strictEqual(controller.state.busy, false);
	} },
	{ name: "baseline-connect-reads-the-list-and-applies-every-field", run: async (m) => {
		const f = wire();
		const seen: boolean[] = [];
		const controller = m.createSecurityBaseline(f.fetcher, () => { seen.push(controller.state.loading); });
		const next = f.next();
		const connected = controller.connect();
		strictEqual(f.requests.length, 1);
		const request = await next;
		strictEqual(request.path, m.BASELINE_PATH);
		strictEqual(request.init.cache, "no-store");
		strictEqual(request.init.method, undefined);
		strictEqual(controller.state.online, true);
		strictEqual(controller.state.loading, true);
		strictEqual(controller.state.ready, false);
		request.resolve(baselineList(4, [TERM_ONE], { exportError: "write_failed" }));
		await connected;
		deepStrictEqual(seen, [true, false]);
		strictEqual(controller.state.revision, 4);
		deepStrictEqual(controller.state.terms, [TERM_ONE]);
		deepStrictEqual(controller.state.auto, BASELINE_AUTO);
		strictEqual(controller.state.exportedAt, "2026-10-31T01:02:03.000Z");
		strictEqual(controller.state.exportError, "write_failed");
		strictEqual(controller.state.ready, true);
		strictEqual(controller.state.loading, false);
		strictEqual(controller.state.error, "");
		strictEqual(controller.state.notice, "");
	} },
	{ name: "baseline-add-uses-cas-trims-reads-once-and-resolves-true", run: async (m) => {
		const f = await baseline(m);
		const next = f.next();
		const done = f.controller.add(`  ${TERM_TWO.value}  `);
		strictEqual(f.requests.length, 2);
		strictEqual(f.controller.state.busy, true);
		// A second write during the first sends nothing.
		strictEqual(await refused(f, () => f.controller.add(TERM_TWO.value)), false);
		strictEqual(await refused(f, () => f.controller.remove(TERM_ONE.id)), false);
		strictEqual(f.requests.length, 2);
		const request = await next;
		strictEqual(request.path, m.BASELINE_PATH);
		strictEqual(request.init.method, "POST");
		deepStrictEqual(request.init.headers, { "content-type": "application/json" });
		deepStrictEqual(JSON.parse(String(request.init.body)), { value: TERM_TWO.value, expectedRevision: 4 });
		const reread = rereadOf(f, done);
		request.resolve({ revision: 5, term: TERM_TWO });
		const read = await reread;
		ok(read, "add_without_reread");
		strictEqual(read.path, m.BASELINE_PATH);
		strictEqual(read.init.method, undefined);
		read.resolve(baselineList(5, [TERM_ONE, TERM_TWO]));
		strictEqual(await done, true);
		strictEqual(f.controller.state.revision, 5);
		deepStrictEqual(f.controller.state.terms, [TERM_ONE, TERM_TWO]);
		strictEqual(f.controller.state.busy, false);
		strictEqual(f.controller.state.error, "");
		strictEqual(f.controller.state.notice, "");
		strictEqual(f.requests.length, 3);
	} },
	{ name: "baseline-remove-uses-cas-encodes-the-id-and-reads-once", run: async (m) => {
		const f = await baseline(m);
		const next = f.next();
		const done = f.controller.remove("term/1");
		strictEqual(f.requests.length, 2);
		const request = await next;
		strictEqual(request.path, `${m.BASELINE_PATH}/term%2F1`);
		strictEqual(request.init.method, "DELETE");
		deepStrictEqual(JSON.parse(String(request.init.body)), { expectedRevision: 4 });
		const reread = rereadOf(f, done);
		request.resolve({ revision: 5, removed: 1 });
		const read = await reread;
		ok(read, "remove_without_reread");
		read.resolve(baselineList(5, []));
		strictEqual(await done, true);
		strictEqual(f.controller.state.terms.length, 0);
		strictEqual(f.controller.state.revision, 5);
		strictEqual(f.controller.state.notice, "");
		strictEqual(f.requests.length, 3);
	} },
	{ name: "baseline-conflict-and-missing-term-re-read-the-newest-list-and-never-retry", run: async (m) => {
		const f = await baseline(m);
		const next = f.next();
		const done = f.controller.add(TERM_TWO.value);
		const request = await next;
		const reread = rereadOf(f, done);
		request.resolve({ error: "baseline_conflict", revision: 6 }, 409);
		const read = await reread;
		ok(read, "conflict_without_reread");
		strictEqual(read.init.method, undefined);
		strictEqual(read.path, m.BASELINE_PATH);
		const other = baselineTerm("term-9", "synthetic", "term", "nine");
		read.resolve(baselineList(6, [TERM_ONE, other]));
		// Then: the newest list replaces the shown one, the write is not retried, and the next write is possible.
		strictEqual(await done, false);
		strictEqual(f.controller.state.revision, 6);
		deepStrictEqual(f.controller.state.terms, [TERM_ONE, other]);
		ok(f.controller.state.notice);
		strictEqual(f.controller.state.error, "");
		strictEqual(f.controller.state.busy, false);
		strictEqual(f.requests.filter((r) => r.init.method === "POST").length, 1);
		const retry = f.next();
		const retried = f.controller.add(TERM_TWO.value);
		strictEqual(f.requests.length, 4);
		const second = await retry;
		deepStrictEqual(JSON.parse(String(second.init.body)), { value: TERM_TWO.value, expectedRevision: 6 });
		const after = rereadOf(f, retried);
		second.resolve({ revision: 7, term: TERM_TWO });
		const afterRead = await after;
		ok(afterRead, "retry_without_reread");
		afterRead.resolve(baselineList(7, [TERM_ONE, other, TERM_TWO]));
		strictEqual(await retried, true);
		strictEqual(f.controller.state.notice, "");
		// A term already removed elsewhere re-reads as well.
		const gone = f.next();
		const removing = f.controller.remove(other.id);
		const deletion = await gone;
		const afterGone = rereadOf(f, removing);
		deletion.resolve({ error: "term_not_found" }, 404);
		const goneRead = await afterGone;
		ok(goneRead, "missing_term_without_reread");
		goneRead.resolve(baselineList(8, [TERM_ONE, TERM_TWO]));
		strictEqual(await removing, false);
		strictEqual(f.controller.state.revision, 8);
		deepStrictEqual(f.controller.state.terms, [TERM_ONE, TERM_TWO]);
		ok(f.controller.state.notice);
		strictEqual(f.controller.state.error, "");
	} },
	{ name: "baseline-rejections-keep-the-list-send-no-read-and-leave-writes-open", run: async (m) => {
		const f = await baseline(m);
		strictEqual(await refused(f, () => f.controller.add("   ")), false);
		strictEqual(f.requests.length, 1);
		ok(f.controller.state.notice);
		const next = f.next();
		const loop = f.controller.add(["loop", "value"].join("-"));
		strictEqual(f.requests.length, 2);
		(await next).resolve({ error: "term_invalid", reason: "loopback" }, 400);
		strictEqual(await settledWithoutRequest(f, loop), false);
		// Then: the server's reason is shown as given, nothing is re-read, and the list stays.
		strictEqual(f.requests.length, 2);
		ok(f.controller.state.notice.includes("loopback"));
		strictEqual(f.controller.state.error, "");
		strictEqual(f.controller.state.busy, false);
		deepStrictEqual(f.controller.state.terms, [TERM_ONE]);
		const dupNext = f.next();
		const dup = f.controller.add(TERM_ONE.value);
		(await dupNext).resolve({ error: "term_duplicate" }, 400);
		strictEqual(await settledWithoutRequest(f, dup), false);
		strictEqual(f.controller.state.notice, "이미 기준에 있는 값입니다.");
		strictEqual(f.requests.length, 3);
		// A corrected value still goes out against the same revision.
		const okNext = f.next();
		const fixed = f.controller.add(TERM_TWO.value);
		strictEqual(f.requests.length, 4);
		const accepted = await okNext;
		deepStrictEqual(JSON.parse(String(accepted.init.body)), { value: TERM_TWO.value, expectedRevision: 4 });
		const reread = rereadOf(f, fixed);
		accepted.resolve({ revision: 5, term: TERM_TWO });
		const read = await reread;
		ok(read, "accepted_without_reread");
		read.resolve(baselineList(5, [TERM_ONE, TERM_TWO]));
		strictEqual(await fixed, true);
		strictEqual(f.controller.state.notice, "");
	} },
	{ name: "baseline-unconfirmed-writes-and-failed-reads-block-writes-until-a-read-succeeds", run: async (m) => {
		for (const transportFailure of [true, false]) {
			const f = await baseline(m);
			const next = f.next();
			const done = f.controller.add(TERM_TWO.value);
			const request = await next;
			if (transportFailure) request.reject();
			else request.resolve({ error: "baseline_persist_failed" }, 503);
			strictEqual(await settledWithoutRequest(f, done), false);
			// Then: no re-read, an unconfirmed error, and every write is refused until a read succeeds.
			strictEqual(f.requests.length, 2);
			ok(f.controller.state.error);
			strictEqual(f.controller.state.busy, false);
			deepStrictEqual(f.controller.state.terms, [TERM_ONE]);
			strictEqual(await refused(f, () => f.controller.add(TERM_TWO.value)), false);
			strictEqual(await refused(f, () => f.controller.remove(TERM_ONE.id)), false);
			strictEqual(f.requests.length, 2);
			const reread = f.next();
			const read = f.controller.refresh();
			strictEqual(f.requests.length, 3);
			// A read in flight refuses writes too.
			strictEqual(await refused(f, () => f.controller.add(TERM_TWO.value)), false);
			strictEqual(f.requests.length, 3);
			(await reread).resolve(baselineList(4, [TERM_ONE]));
			await read;
			strictEqual(f.controller.state.error, "");
			const retry = f.next();
			const retried = f.controller.add(TERM_TWO.value);
			strictEqual(f.requests.length, 4);
			const second = await retry;
			strictEqual(second.init.method, "POST");
			const after = rereadOf(f, retried);
			second.resolve({ revision: 5, term: TERM_TWO });
			const afterRead = await after;
			ok(afterRead, "retry_without_reread");
			afterRead.resolve(baselineList(5, [TERM_ONE, TERM_TWO]));
			strictEqual(await retried, true);
		}
		// Failed, malformed and transport-broken reads keep the shown list and block writes.
		const reads: [unknown, number][] = [
			[{ revision: 9, terms: [] }, 503], [{ revision: 6.5, terms: [] }, 200], [{ revision: 6, terms: {} }, 200], [{ error: "not_found" }, 404],
		];
		for (const [body, status] of reads) {
			const f = await baseline(m);
			const next = f.next();
			const read = f.controller.refresh();
			(await next).resolve(body, status);
			await read;
			strictEqual(f.controller.state.revision, 4);
			deepStrictEqual(f.controller.state.terms, [TERM_ONE]);
			strictEqual(f.controller.state.ready, true);
			strictEqual(f.controller.state.loading, false);
			ok(f.controller.state.error);
			strictEqual(await refused(f, () => f.controller.add(TERM_TWO.value)), false);
			strictEqual(f.requests.length, 2);
		}
		const f = await baseline(m);
		const next = f.next();
		const read = f.controller.refresh();
		(await next).reject();
		await read;
		ok(f.controller.state.error);
		strictEqual(f.controller.state.loading, false);
		strictEqual(f.controller.state.revision, 4);
	} },
	{ name: "baseline-revision-gating-rejects-older-lists-and-reads-only-on-higher-events", run: async (m) => {
		let changed = () => {};
		const f = await baseline(m, () => changed());
		// Equal or lower live revisions never read.
		f.controller.updated(4);
		f.controller.updated(3);
		strictEqual(f.requests.length, 1);
		const settled = Promise.withResolvers<void>();
		changed = () => { if (!f.controller.state.loading) settled.resolve(); };
		const next = f.next();
		f.controller.updated(6);
		strictEqual(f.requests.length, 2);
		(await next).resolve(baselineList(5, []));
		await settled.promise;
		// A list between the cached and the wanted revision is rejected and blocks writes.
		strictEqual(f.controller.state.revision, 4);
		deepStrictEqual(f.controller.state.terms, [TERM_ONE]);
		ok(f.controller.state.error);
		strictEqual(await refused(f, () => f.controller.add(TERM_TWO.value)), false);
		strictEqual(f.requests.length, 2);
		changed = () => {};
		const again = f.next();
		const read = f.controller.refresh();
		(await again).resolve(baselineList(6, []));
		await read;
		strictEqual(f.controller.state.revision, 6);
		strictEqual(f.controller.state.terms.length, 0);
		strictEqual(f.controller.state.error, "");
		f.controller.updated(6);
		strictEqual(f.requests.length, 3);
		// An equal revision is accepted again: the comparison is at-or-above, not strictly above.
		const equal = f.next();
		const reread = f.controller.refresh();
		(await equal).resolve(baselineList(6, [TERM_ONE]));
		await reread;
		deepStrictEqual(f.controller.state.terms, [TERM_ONE]);
		strictEqual(f.controller.state.error, "");
		// A write's reported revision outranks an older re-read.
		const g = await baseline(m);
		const post = g.next();
		const done = g.controller.add(TERM_TWO.value);
		const request = await post;
		const stale = rereadOf(g, done);
		request.resolve({ revision: 5, term: TERM_TWO });
		const staleRead = await stale;
		ok(staleRead, "add_without_reread");
		staleRead.resolve(baselineList(4, [TERM_ONE, TERM_TWO]));
		strictEqual(await done, true);
		strictEqual(g.controller.state.revision, 4);
		deepStrictEqual(g.controller.state.terms, [TERM_ONE]);
		ok(g.controller.state.error);
	} },
	{ name: "baseline-live-generation-outranks-stale-reads-and-writes", run: async (m) => {
		const observed = Promise.withResolvers<void>();
		let changed = () => {};
		const f = await baseline(m, () => changed());
		let displayedLoading = f.controller.state.loading;
		changed = () => {
			displayedLoading = f.controller.state.loading;
			if (f.controller.state.revision === 6 && !f.controller.state.loading) observed.resolve();
		};
		const oldNext = f.next();
		const oldRead = f.controller.refresh();
		const request = await oldNext;
		const updated = f.next();
		f.controller.updated(6);
		strictEqual(f.requests.length, 3);
		const fresh = await updated;
		fresh.resolve(baselineList(6, []));
		await observed.promise;
		request.resolve(baselineList(7, [baselineTerm("stale", "stale", "term")]));
		await oldRead;
		strictEqual(f.controller.state.revision, 6);
		strictEqual(f.controller.state.terms.length, 0);
		// A read in flight at disconnect: the idle state renders at once, and its late answer is dropped.
		const abandoned = f.next();
		const old = f.controller.refresh();
		const abandonedRequest = await abandoned;
		strictEqual(displayedLoading, true);
		f.controller.disconnect();
		strictEqual(f.controller.state.online, false);
		strictEqual(f.controller.state.loading, false);
		strictEqual(f.controller.state.busy, false);
		strictEqual(f.controller.state.ready, false);
		strictEqual(displayedLoading, false);
		const idle = f.controller.refresh();
		strictEqual(f.requests.length, 4, "offline_read_sent");
		await idle;
		strictEqual(await refused(f, () => f.controller.add(TERM_TWO.value)), false);
		strictEqual(f.requests.length, 4);
		const reconnect = f.next();
		const connected = f.controller.connect();
		strictEqual(f.requests.length, 5);
		(await reconnect).resolve(baselineList(7, []));
		await connected;
		abandonedRequest.resolve(baselineList(8, [baselineTerm("wrong", "wrong", "generation")]));
		await old;
		strictEqual(f.controller.state.revision, 7);
		strictEqual(f.controller.state.terms.length, 0);
		strictEqual(f.controller.state.ready, true);
		// Two reads in one generation: the older answer neither applies nor ends the newer read's loading state,
		// whether it arrives whole or broken.
		for (const broken of [false, true]) {
			const olderNext = f.next();
			const olderRead = f.controller.refresh();
			const olderRequest = await olderNext;
			const newestNext = f.next();
			const newestRead = f.controller.refresh();
			const newestRequest = await newestNext;
			if (broken) olderRequest.reject();
			else olderRequest.resolve(baselineList(8, [baselineTerm("older", "older", "answer")]));
			await olderRead;
			strictEqual(f.controller.state.loading, true);
			strictEqual(displayedLoading, true);
			strictEqual(f.controller.state.revision, 7);
			strictEqual(f.controller.state.error, "");
			newestRequest.resolve(baselineList(7, []));
			await newestRead;
			strictEqual(f.controller.state.loading, false);
			strictEqual(f.controller.state.error, "");
		}
		// A write in flight at disconnect: its late answer neither applies, re-reads, errors nor resolves true.
		for (const broken of [false, true]) {
			const postNext = f.next();
			const stalePost = f.controller.add(TERM_TWO.value);
			const postRequest = await postNext;
			f.controller.disconnect();
			strictEqual(f.controller.state.busy, false);
			const again = f.next();
			const reconnected = f.controller.connect();
			(await again).resolve(baselineList(7, []));
			await reconnected;
			const before: number = f.requests.length;
			if (broken) postRequest.reject();
			else postRequest.resolve({ revision: 10, term: TERM_TWO });
			strictEqual(await settledWithoutRequest(f, stalePost), false);
			strictEqual(f.requests.length, before);
			strictEqual(f.controller.state.error, "");
			strictEqual(f.controller.state.notice, "");
			strictEqual(f.controller.state.revision, 7);
			strictEqual(f.controller.state.busy, false);
			strictEqual(f.controller.state.ready, true);
		}
	} },
	{ name: "scope-toggle-sends-the-exact-patch-and-round-trips-through-one-re-read", run: async (m) => {
		// Given: a connected list at revision 4 with a transport-only value and a repository-allowed value.
		const f = await settings(m, () => {}, [ALLOWED_ONE, ALLOWED_REPO]);
		strictEqual(m.repoAllowed(f.controller.state.values[0]!), false);
		strictEqual(m.repoAllowed(f.controller.state.values[1]!), true);
		// When: the transport-only value is switched on.
		const patch = f.next();
		const on = f.controller.setScope(ALLOWED_ONE.id, true);
		strictEqual(f.requests.length, 2, "patch_not_sent");
		const request = await patch;
		strictEqual(f.controller.state.busy, true);
		strictEqual(request.path, `/api/settings/security-check/allowed-values/${ALLOWED_ONE.id}`);
		strictEqual(request.init.method, "PATCH");
		deepStrictEqual(JSON.parse(String(request.init.body)), { expectedRevision: 4, scopes: ["transport", "repo"] });
		// Then: the applied write re-reads once, and the newer list replaces the shown one without a notice.
		const applied = { ...ALLOWED_ONE, scopes: ["transport", "repo"] as AllowScope[] };
		const reread = rereadOf(f, on);
		request.resolve({ revision: 5, value: applied });
		const read = await reread;
		ok(read, "patch_without_reread");
		strictEqual(read.path, "/api/settings/security-check/allowed-values");
		read.resolve({ revision: 5, values: [applied, ALLOWED_REPO] });
		strictEqual(await on, true);
		strictEqual(f.controller.state.revision, 5);
		strictEqual(m.repoAllowed(f.controller.state.values[0]!), true);
		strictEqual(f.controller.state.busy, false);
		strictEqual(f.controller.state.notice, "");
		strictEqual(f.controller.state.error, "");
		strictEqual(f.requests.length, 3);
		// And: switching the repository-allowed value off writes the transport default alone against the new revision.
		const patchOff = f.next();
		const off = f.controller.setScope(ALLOWED_REPO.id, false);
		strictEqual(f.requests.length, 4, "patch_off_not_sent");
		const offRequest = await patchOff;
		strictEqual(offRequest.path, `/api/settings/security-check/allowed-values/${ALLOWED_REPO.id}`);
		strictEqual(offRequest.init.method, "PATCH");
		deepStrictEqual(JSON.parse(String(offRequest.init.body)), { expectedRevision: 5, scopes: ["transport"] });
		const offReread = rereadOf(f, off);
		offRequest.resolve({ revision: 6, value: { ...ALLOWED_REPO, scopes: ["transport"] } });
		const offRead = await offReread;
		ok(offRead, "patch_off_without_reread");
		// A re-read older than the write's revision is rejected and blocks the next write until a current list arrives.
		offRead.resolve({ revision: 5, values: [applied, ALLOWED_REPO] });
		strictEqual(await off, true);
		strictEqual(f.controller.state.revision, 5);
		strictEqual(m.repoAllowed(f.controller.state.values[1]!), true);
		ok(f.controller.state.error, "stale_reread_applied");
		strictEqual(await refused(f, () => f.controller.setScope(ALLOWED_REPO.id, false)), false);
		strictEqual(f.requests.length, 5);
	} },
	{ name: "scope-toggle-refuses-locked-lists-and-never-retries-a-rejected-or-stale-write", run: async (m) => {
		// A read in flight, a write in flight and a disconnected list refuse without sending anything.
		const f = await settings(m);
		const reading = f.next();
		const refresh = f.controller.refresh();
		const readRequest = await reading;
		strictEqual(f.controller.state.loading, true);
		strictEqual(await refused(f, () => f.controller.setScope(ALLOWED_ONE.id, true)), false);
		readRequest.resolve({ revision: 4, values: [ALLOWED_ONE] });
		await refresh;
		const writing = f.next();
		const first = f.controller.setScope(ALLOWED_ONE.id, true);
		strictEqual(f.requests.length, 3, "patch_not_sent");
		const writeRequest = await writing;
		strictEqual(f.controller.state.busy, true);
		strictEqual(await refused(f, () => f.controller.setScope(ALLOWED_ONE.id, true)), false);
		// 400: the server's refusal is shown as a notice, nothing is re-read, and the list stays writable.
		writeRequest.resolve({ error: "scopes_invalid" }, 400);
		strictEqual(await settledWithoutRequest(f, first), false);
		ok(f.controller.state.notice.includes("scopes_invalid"), "rejection_reason_hidden");
		strictEqual(f.controller.state.error, "");
		strictEqual(f.controller.state.busy, false);
		strictEqual(f.controller.state.revision, 4);
		strictEqual(f.requests.length, 3);
		f.controller.disconnect();
		strictEqual(await refused(f, () => f.controller.setScope(ALLOWED_ONE.id, true)), false);
		strictEqual(f.requests.length, 3);
		// 409 and 404: the newest list is re-read once, the write is not retried, and the conflict is shown as a notice.
		for (const [body, status] of [[{ error: "allowlist_conflict", revision: 7 }, 409], [{ error: "allowlist_not_found" }, 404]] as const) {
			const g = await settings(m);
			const patch = g.next();
			const done = g.controller.setScope(ALLOWED_ONE.id, true);
			strictEqual(g.requests.length, 2, `stale_${status}_patch_not_sent`);
			const request = await patch;
			const reread = rereadOf(g, done);
			request.resolve(body, status);
			const read = await reread;
			ok(read, `stale_${status}_without_reread`);
			read.resolve({ revision: 7, values: [] });
			strictEqual(await settledWithoutRequest(g, done), false);
			strictEqual(g.controller.state.revision, 7);
			strictEqual(g.controller.state.values.length, 0);
			ok(g.controller.state.notice, `stale_${status}_without_notice`);
			strictEqual(g.controller.state.error, "");
			strictEqual(g.controller.state.busy, false);
			strictEqual(g.requests.length, 3);
		}
		// A failed or broken write leaves an unconfirmed error that blocks writes until a read succeeds; nothing is re-read.
		for (const failure of ["http", "transport"] as const) {
			const g = await settings(m);
			const patch = g.next();
			const done = g.controller.setScope(ALLOWED_ONE.id, true);
			strictEqual(g.requests.length, 2, `${failure}_patch_not_sent`);
			const request = await patch;
			if (failure === "http") request.resolve({ error: "allowlist_persist_failed" }, 503); else request.reject();
			strictEqual(await settledWithoutRequest(g, done), false);
			ok(g.controller.state.error, `${failure}_failure_without_error`);
			strictEqual(g.controller.state.notice, "");
			strictEqual(g.controller.state.busy, false);
			strictEqual(g.controller.state.revision, 4);
			strictEqual(await refused(g, () => g.controller.setScope(ALLOWED_ONE.id, true)), false);
			strictEqual(g.requests.length, 2);
		}
	} },
	{ name: "scope-toggle-live-generation-drops-a-late-answer-from-before-a-disconnect", run: async (m) => {
		for (const broken of [false, true]) {
			// Given: a PATCH is in flight when the socket drops and reconnects with the same list.
			const f = await settings(m);
			const patch = f.next();
			const stale = f.controller.setScope(ALLOWED_ONE.id, true);
			strictEqual(f.requests.length, 2, "patch_not_sent");
			const request = await patch;
			f.controller.disconnect();
			strictEqual(f.controller.state.busy, false);
			strictEqual(f.controller.state.online, false);
			strictEqual(f.controller.state.ready, false);
			// An offline read sends nothing.
			const offline = f.controller.refresh();
			strictEqual(f.requests.length, 2, "offline_read_sent");
			await offline;
			const again = f.next();
			const reconnected = f.controller.connect();
			(await again).resolve({ revision: 4, values: [ALLOWED_ONE] });
			await reconnected;
			const before: number = f.requests.length;
			// When: the old generation's answer finally arrives, whole or broken.
			if (broken) request.reject();
			else request.resolve({ revision: 9, value: { ...ALLOWED_ONE, scopes: ["transport", "repo"] } });
			// Then: it neither applies, re-reads, errors, notices nor resolves true.
			strictEqual(await settledWithoutRequest(f, stale), false);
			strictEqual(f.requests.length, before);
			strictEqual(f.controller.state.error, "");
			strictEqual(f.controller.state.notice, "");
			strictEqual(f.controller.state.revision, 4);
			strictEqual(f.controller.state.busy, false);
			strictEqual(f.controller.state.ready, true);
			strictEqual(m.repoAllowed(f.controller.state.values[0]!), false);
		}
	} },
	{ name: "repo-scope-defaults-to-transport-only-and-blocks-the-automatic-items", run: (m) => {
		// The default: a row without scopes, or with the transport scope alone, is not repository-allowed; the toggle writes exact scope lists.
		strictEqual(m.repoAllowed(allowedValue("a", "x")), false);
		strictEqual(m.repoAllowed(allowedValue("a", "x", ["transport"])), false);
		strictEqual(m.repoAllowed(allowedValue("a", "x", ["transport", "repo"])), true);
		deepStrictEqual(m.scopesFor(false), ["transport"]);
		deepStrictEqual(m.scopesFor(true), ["transport", "repo"]);
		// The judgment: the home path and the account name stay blocked however they are cased, padded or composed; other values may switch.
		const token = ["synthetic", "token"].join("-");
		strictEqual(m.repoScopeBlock(token, BASELINE_AUTO), "");
		// The message carries the case's index, never the value: a mutation receipt records it and must stay free of path-like text.
		for (const [index, value] of [BASELINE_AUTO.home, BASELINE_AUTO.user, ` ${BASELINE_AUTO.user} `, BASELINE_AUTO.user.toUpperCase(), BASELINE_AUTO.home.toUpperCase()].entries()) {
			ok(m.repoScopeBlock(value, BASELINE_AUTO), `automatic_value_unblocked:${index}`);
		}
		const accented = { home: BASELINE_AUTO.home, user: "z\u00f6rblax" };
		ok(m.repoScopeBlock("zo\u0308rblax", accented), "decomposed_account_name_unblocked");
		strictEqual(m.repoScopeBlock(token, accented), "");
		// Unread automatic items fail closed.
		ok(m.repoScopeBlock(token, null), "unread_automatic_items_unblocked");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/security-inbox.js", anchor: "export function completeDetail" },
	{ file: "web/security-inbox.js", anchor: "export function canRestoreHeld" },
	{ file: "web/security-inbox.js", anchor: "export function heldView" },
	{ file: "web/security-inbox.js", anchor: "export function createSecurityInbox" },
	{ file: "web/security-inbox.js", anchor: "export function createAllowedValues" },
	{ file: "web/security-inbox.js", anchor: "export function createSecurityBaseline" },
	{ file: "web/security-inbox.js", anchor: "export function repoAllowed" },
	{ file: "web/security-inbox.js", anchor: "export function scopesFor" },
	{ file: "web/security-inbox.js", anchor: "export function repoScopeBlock" },
];
// Bug 308: the guards read Korean texts, so the tree's own i18n module (the one security-inbox.js imports) is set to Korean.
export const load = async (_src: string, root: string): Promise<Modules> => {
	(await import(join(root, "web/i18n.js")) as { setLanguage: (lang: string) => boolean }).setLanguage("ko");
	return await import(join(root, "web/security-inbox.js"));
};
