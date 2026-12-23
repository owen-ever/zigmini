import { deepStrictEqual, strictEqual, ok, rejects, throws } from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Check from "../../src/security-check.ts";
import type * as Storage from "../../src/store.ts";
import type * as Allow from "../../src/security-allow.ts";
import type * as Decisions from "../../src/decisions.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { SAMPLES } from "./security-check.guards.ts";

export interface Modules { readonly check: typeof Check; readonly storage: typeof Storage; readonly allow: typeof Allow; readonly decisions: typeof Decisions }
export const APPROVER = { client: "android", deviceId: ["fixture", "device"].join("-") } as const;

export async function fixture(m: Modules, run: (f: {
	store: Storage.Store; guard: Check.MessageGuard; dir: string;
	hold: (text?: string, send?: Check.HeldSend, context?: Check.HeldContext) => Check.HeldMessage;
	terminal: (id: string) => Promise<Check.HeldState>;
}) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "security-inbox-backend-"));
	const store = new m.storage.Store(dir);
	const observers = new Map<string, (state: Check.HeldState) => void>();
	const guard = new m.check.MessageGuard(m.check.defaultChecker(), null, () => {}, { store, state: (state) => {
		if (!["pending", "processing"].includes(state.status)) observers.get(state.id)?.(state);
	} });
	const terminal = (id: string) => new Promise<Check.HeldState>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("fixture_receipt_timeout")), 1000);
		observers.set(id, (state) => { clearTimeout(timer); resolve(state); });
	});
	const received: Check.HeldSend = async (receipt) => {
		const message = store.appendEvent("fixture", "message.user", { text: "fixture" });
		const input = store.appendEvent("fixture", "main.input", { origin: "user", input_ref: { message_seq: message.seq }, session_path: "fixture-session", handoff: null });
		receipt({ kind: "message", conv: "fixture", messageSeq: message.seq });
		store.ackMainInput(input);
	};
	const hold = (text = SAMPLES.ip, send: Check.HeldSend = received, context: Check.HeldContext = {}) =>
		guard.hold("fixture", "message", guard.check([text])!, send, text, context);
	try { await run({ store, guard, dir, hold, terminal }); }
	finally { guard.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); }
}

export const intent = (remember: boolean, send = true) => ({
	send, remember, expectedRevision: 1, submissionId: crypto.randomUUID(),
});
export const GUARDS: readonly Guard<Modules>[] = [
	// Bug 299: a hit that starts on the first byte of a URL or a home path is owned by the whole URL or path.
	{ name: "a-hit-at-the-first-byte-of-a-url-or-path-takes-the-whole-unit", run: (m: Modules) => {
		const url = "go https://example.com/x?a=b now";
		strictEqual(m.allow.canonicalSecurityValue(url, "email", 3, 11), "https://example.com/x?a=b");
		const path = `${SAMPLES.home} tail`;
		strictEqual(m.allow.canonicalSecurityValue(path, "email", 0, 3), SAMPLES.home);
	} },
	...(["same-line", "separate-lines"] as const).map((layout) => ({
		name: `independently-quoted-address-after-path-${layout}`,
		run: (m: Modules) => fixture(m, async ({ guard, store, hold }) => {
			const text = layout === "same-line" ? `"${SAMPLES.home}" then "${SAMPLES.ip}"` :
				`${SAMPLES.home}\nsecond "${SAMPLES.ip}"`;
			const hits = m.check.defaultChecker().runtimeOccurrences([text]);
			strictEqual(hits.find((hit) => hit.ruleId === "ipv4")?.canonicalValue, SAMPLES.ip);
			strictEqual(hits.find((hit) => hit.ruleId === "user-home-path")?.canonicalValue, SAMPLES.home);
			const held = hold(text);
			await guard.resolve(held.id, intent(true), APPROVER);
			deepStrictEqual(new Set(store.securityAllowedValues().values.map((entry) => entry.value)), new Set([SAMPLES.home, SAMPLES.ip]));
			strictEqual(guard.check([SAMPLES.ip]), null);
			strictEqual(guard.check([SAMPLES.home]), null);
			ok(guard.check([SAMPLES.email]));
		}),
	})),
	{ name: "path-end-delimiter-hit-is-not-owned-by-the-path", run: (m) => {
		const checker = new m.check.SecurityChecker([{ id: "custom", severity: "secret", pattern: "<marker>" }]);
		const text = `${SAMPLES.home}<marker>`;
		deepStrictEqual(checker.runtimeOccurrences([text]).map(({ value, canonicalValue }) => ({ value, canonicalValue })),
			[{ value: "<marker>", canonicalValue: "<marker>" }]);
	} },
	{ name: "url-end-delimiter-hit-is-not-owned-by-the-url", run: (m) => {
		const checker = new m.check.SecurityChecker([{ id: "custom", severity: "secret", pattern: "<marker>" }]);
		const text = ["https", "://fixture.invalid/path", "<marker>"].join("");
		deepStrictEqual(checker.runtimeOccurrences([text]).map(({ value, canonicalValue }) => ({ value, canonicalValue })),
			[{ value: "<marker>", canonicalValue: "<marker>" }]);
	} },
	{ name: "a-quote-at-the-hit-start-is-part-of-the-hit-not-an-enclosing-quote", run: (m) => {
		const checker = new m.check.SecurityChecker([{ id: "custom", severity: "secret", pattern: '"marker' }]);
		deepStrictEqual(checker.runtimeOccurrences(['"marker']).map(({ value, canonicalValue }) => ({ value, canonicalValue })),
			[{ value: '"marker', canonicalValue: '"marker' }]);
	} },
	{ name: "empty-quoted-units-do-not-enclose-a-later-hit", run: (m) => {
		for (const quote of ['"', "'", "`"]) {
			const text = `${quote}${quote} ${SAMPLES.ip}`;
			deepStrictEqual(m.check.defaultChecker().runtimeOccurrences([text]).map(({ value, canonicalValue }) => ({ value, canonicalValue })),
				[{ value: SAMPLES.ip, canonicalValue: SAMPLES.ip }]);
		}
	} },
	{ name: "quoted-assignment-owns-the-complete-value-around-a-nested-hit", run: (m) => {
		const value = `${SAMPLES.ip} continuation`;
		deepStrictEqual(m.check.defaultChecker().runtimeOccurrences([`note="${value}"`]).map(({ canonicalValue }) => canonicalValue), [value]);
	} },
	{ name: "unquoted-credential-expands-through-a-nondelimiter-suffix", run: (m) => {
		const value = "fixture-value'continuation";
		const text = `password=${value} tail`;
		const hits = m.check.defaultChecker().runtimeOccurrences([text]).filter(({ ruleId }) => ruleId === "credential-assignment");
		deepStrictEqual(hits.map(({ value, canonicalValue }) => ({ value, canonicalValue })),
			[{ value: "fixture-value", canonicalValue: value }]);
	} },
	{ name: "canonical-path-url-and-key-do-not-authorize-prefixes", run: async (m) => {
		const c = m.check.defaultChecker();
		const home = `${SAMPLES.home} extra`;
		strictEqual(c.runtimeOccurrences([home]).find((o) => o.kind === "home-path")?.canonicalValue, SAMPLES.home);
		for (const outside of [`${SAMPLES.ip} ${SAMPLES.home}`, `${SAMPLES.home} ${SAMPLES.ip}`, `"unfinished earlier line\n${SAMPLES.ip}`]) {
			strictEqual(c.runtimeOccurrences([outside]).find((o) => o.value === SAMPLES.ip)?.canonicalValue, SAMPLES.ip);
		}
		const url = ["https", "://", "vault", ":8765/a?key=", SAMPLES.github, "#x"].join("");
		ok(c.runtimeOccurrences([url]).every((o) => o.canonicalValue === url));
		for (const outside of [`${SAMPLES.ip}\n${url}`, `${url}\n${SAMPLES.ip}`]) {
			strictEqual(c.runtimeOccurrences([outside]).find((o) => o.value === SAMPLES.ip)?.canonicalValue, SAMPLES.ip);
		}
		const quotedUrl = `"${["https", "://", "vault", ":8765/folder name"].join("")}"`;
		ok(c.runtimeOccurrences([quotedUrl]).every((o) => o.canonicalValue === quotedUrl.slice(1, -1)));
		const numberedScheme = ["proto2", "://", SAMPLES.ip, "/segment"].join("");
		strictEqual(c.runtimeOccurrences([numberedScheme])[0]?.canonicalValue, numberedScheme);
		const nestedHeader = `Authorization: Bearer ${SAMPLES.ip} suffix`;
		ok(c.runtimeOccurrences([nestedHeader]).every((o) => o.canonicalValue === `${SAMPLES.ip} suffix`));
		const key = [SAMPLES.privateKey, "fixture-body", SAMPLES.privateKey.replace("BEGIN", "END")].join("\n");
		strictEqual(c.runtimeOccurrences([key])[0]?.canonicalValue, key);
		const afterKey = new m.check.SecurityChecker([{ id: "custom", severity: "secret", pattern: "<marker>" }]);
		deepStrictEqual(afterKey.runtimeOccurrences([key + "<marker>"]).map(({ value, canonicalValue }) => ({ value, canonicalValue })),
			[{ value: "<marker>", canonicalValue: "<marker>" }]);
		strictEqual(c.runtimeOccurrences([SAMPLES.privateKey])[0]?.canonicalValue, SAMPLES.privateKey);
		const sharedMarker = `${SAMPLES.privateKey}${SAMPLES.privateKey.replace("-----BEGIN ", "END ")} trailing`;
		strictEqual(c.runtimeOccurrences([sharedMarker])[0]?.canonicalValue, sharedMarker);
		const numberedKey = key.replaceAll("RSA", "RSA2");
		strictEqual(c.runtimeOccurrences([numberedKey])[0]?.canonicalValue, numberedKey);
		for (const outside of [`${SAMPLES.ip}\n${key}`, `${key}\n${SAMPLES.ip}`]) {
			const address = c.runtimeOccurrences([outside]).find((o) => o.kind === "internal-address");
			strictEqual(address?.canonicalValue, SAMPLES.ip);
		}
		const ssh = ["fixture-host", "ecdsa-sha2-nistp256", "A23".repeat(7).slice(0, 20), SAMPLES.email].join(" ");
		ok(c.runtimeOccurrences([ssh]).every((o) => o.canonicalValue === ssh));
		const quotedPath = `"${SAMPLES.home} ${SAMPLES.email}"`;
		ok(c.runtimeOccurrences([quotedPath]).every((o) => o.canonicalValue === quotedPath.slice(1, -1)));
		deepStrictEqual(c.occurrences([SAMPLES.ip]), [{
			kind: "internal-address", label: "Internal IP / host",
			value: SAMPLES.ip, text: 0, line: 1, column: 1,
		}]);
		for (const [text, value] of [
			[`Authorization:\nBearer ${"X".repeat(12)} tail`, `${"X".repeat(12)} tail`],
			[`Cookie:\nsid=${"X".repeat(12)}; Secure`, `sid=${"X".repeat(12)}; Secure`],
		] as const) {
			const hits = c.runtimeOccurrences([text]);
			ok(hits.length > 0);
			ok(hits.every((o) => o.canonicalValue === value));
		}
		const assignment = ["password=", "fixture-value", " tail"].join("");
		strictEqual(c.runtimeOccurrences([assignment])[0]?.canonicalValue, "fixture-value");
		strictEqual(c.runtimeOccurrences([`"prefix ${assignment}"`])[0]?.canonicalValue, "fixture-value tail");
	} },
	{ name: "remember-is-exact-deduplicated-and-runtime-only", run: (m) => fixture(m, async ({ guard, store, hold }) => {
		const held = hold(`${SAMPLES.ip} ${SAMPLES.ip}`);
		await guard.resolve(held.id, intent(true), APPROVER);
		strictEqual(store.securityAllowedValues().values.length, 1);
		strictEqual(guard.check([SAMPLES.ip]), null);
		ok(guard.check([`${SAMPLES.ip} ${SAMPLES.email}`]));
		strictEqual(m.check.defaultChecker().occurrences([SAMPLES.ip]).length, 1);
		const row = store.securityAllowedValues().values[0]!;
		deepStrictEqual([row.value, row.heldId, row.approvedBy], [SAMPLES.ip, held.id, APPROVER]);
	}) },
	{ name: "legacy-and-explicit-false-never-write-consent", run: (m) => fixture(m, async ({ guard, store, hold }) => {
		for (const request of [
			{ send: true, remember: false, expectedRevision: null, submissionId: null },
			intent(false),
		]) {
			const held = hold();
			await guard.resolve(held.id, request, APPROVER);
			strictEqual(store.securityAllowedValues().revision, 0);
			deepStrictEqual(store.securityAllowedValues().values, []);
			strictEqual(guard.detail(held.id)?.remembered, false);
			ok(guard.check([SAMPLES.ip]));
		}
	}) },
	{ name: "legacy-decide-with-storage-never-writes-consent", run: (m) => fixture(m, async ({ guard, store, hold }) => {
		const held = hold();
		strictEqual(await guard.decide(held.id, true), "sent");
		deepStrictEqual(store.securityAllowedValues(), { revision: 0, values: [] });
		strictEqual(guard.detail(held.id)?.remembered, false);
		ok(guard.check([SAMPLES.ip]));
	}) },
	{ name: "memory-only-claims-reject-changed-intent-after-resolution", run: async (m) => {
		const guard = new m.check.MessageGuard(m.check.defaultChecker(), null);
		try {
			const findings = guard.check([SAMPLES.ip]);
			ok(findings);
			const context = { key: "memory-source", snapshot: { text: SAMPLES.ip } };
			const held = guard.hold("fixture", "message", findings, async () => {}, SAMPLES.ip, context);
			strictEqual(guard.existing(context)?.id, held.id);
			strictEqual(guard.existing({ ...context, key: "another-source" }), null);
			strictEqual(held.allowlistRevision, 0);
			const request = intent(false);
			await guard.resolve(held.id, request, APPROVER);
			await rejects(guard.resolve(held.id, { ...request, remember: true }, APPROVER), { code: "held_conflict" });
			strictEqual(guard.detail(held.id)?.remembered, false);
		} finally { guard.stop(); }
	} },
	{ name: "missing-source-key-does-not-require-a-storage-read", run: (m) => fixture(m, async ({ guard, store }) => {
		const lookup = store.securityHoldByKey.bind(store);
		store.securityHoldByKey = () => { throw new Error("fixture_storage_unavailable"); };
		try { strictEqual(guard.existing({}), null); }
		finally { store.securityHoldByKey = lookup; }
	}) },
	{ name: "one-claim-wins-concurrent-approval-and-cancellation", run: (m) => fixture(m, async ({ guard, hold, terminal }) => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let sends = 0;
		const held = hold(SAMPLES.ip, async () => { sends++; entered.resolve(); await release.promise; throw new Error("synthetic-dispatch"); });
		const finished = terminal(held.id);
		const request = intent(true);
		const first = guard.resolve(held.id, request, APPROVER);
		await entered.promise;
		await rejects(guard.resolve(held.id, intent(false, false), APPROVER), { code: "held_conflict" });
		await guard.resolve(held.id, request, APPROVER);
		strictEqual(sends, 1);
		release.resolve();
		await first;
		await finished;
	}) },
	{ name: "source-key-conflict-is-checked-before-runtime-filter", run: (m) => fixture(m, async ({ guard, hold }) => {
		const context = { key: "source-attempt", snapshot: { text: SAMPLES.ip } };
		const a = hold(SAMPLES.ip, undefined, context);
		const b = hold(SAMPLES.ip, undefined, context);
		strictEqual(a.id, b.id);
		await rejects(async () => guard.existing({ ...context, snapshot: { text: "changed" } }), { code: "held_conflict" });
		await guard.resolve(a.id, intent(true), APPROVER);
		strictEqual(guard.existing(context)?.id, a.id);
	}) },
	{ name: "allowlist-delete-cas-does-not-rewrite-remembered-history", run: (m) => fixture(m, async ({ guard, store, hold }) => {
		const held = hold();
		await guard.resolve(held.id, intent(true), APPROVER);
		await rejects(async () => store.deleteSecurityAllowedValues(0), { code: "allowlist_conflict" });
		deepStrictEqual(store.deleteSecurityAllowedValues(1), { revision: 2, removed: 1 });
		deepStrictEqual(store.deleteSecurityAllowedValues(2), { revision: 2, removed: 0 });
		strictEqual(guard.detail(held.id)?.remembered, true);
		ok(guard.check([SAMPLES.ip]));
	}) },
	{ name: "generic-decision-never-contains-held-payload", run: (m) => fixture(m, async ({ store, guard, hold, dir }) => {
		const held = hold();
		const decision = store.getDecision(held.id)!;
		deepStrictEqual(decision.payload, { kind: "security-check", heldId: held.id });
		deepStrictEqual([decision.id, decision.required, decision.permission, decision.sourceSessionPath], [held.id, false, false, null]);
		ok(!JSON.stringify(store["allDecisions"]()).includes(SAMPLES.ip));
		strictEqual(guard.detail(held.id)?.occurrences?.[0]?.canonicalValue, SAMPLES.ip);
		strictEqual(statSync(dir).mode & 0o777, 0o700);
		strictEqual(statSync(join(dir, "gateway.sqlite")).mode & 0o777, 0o600);
	}) },
	{ name: "receipt-not-callback-return-proves-delivery", run: (m) => fixture(m, async ({ store, guard, hold }) => {
		const message = store.appendEvent("fixture", "message.user", { text: "fixture" });
		const input = store.appendEvent("fixture", "main.input", { origin: "user", input_ref: { message_seq: message.seq }, session_path: "fixture-session", handoff: null });
		const held = hold(SAMPLES.ip, async (receipt) => { receipt({ kind: "message", conv: "fixture", messageSeq: message.seq }); });
		await guard.resolve(held.id, intent(false), APPROVER);
		strictEqual(guard.detail(held.id)?.status, "processing");
		store.ackMainInput(input);
		strictEqual(guard.detail(held.id)?.status, "sent");
		strictEqual(guard.detail(held.id)?.occurrences, undefined);
	}) },
	{ name: "unknown-held-identity-does-not-claim-or-dispatch", run: (m) => fixture(m, async ({ guard, store }) => {
		strictEqual(await guard.resolve("missing", intent(true), APPROVER), null);
		// Work 63902443 (bug 607 sweep): an unknown id has no detail either.
		strictEqual(guard.detail("missing"), null);
		throws(() => store.claimSecurityHold("missing", intent(true)), { code: "held_conflict" });
		deepStrictEqual(store["db"].query("SELECT data FROM security_holds").all(), []);
		deepStrictEqual(store.securityAllowedValues(), { revision: 0, values: [] });
	}) },
	{ name: "stopped-guard-unsubscribes-from-late-receipts", run: (m) => fixture(m, async ({ store, guard, hold }) => {
		const message = store.appendEvent("fixture", "message.user", { text: "fixture" });
		const input = store.appendEvent("fixture", "main.input", { origin: "user", input_ref: { message_seq: message.seq }, session_path: "fixture-session", handoff: null });
		const held = hold(SAMPLES.ip, async (receipt) => { receipt({ kind: "message", conv: "fixture", messageSeq: message.seq }); });
		const request = intent(false);
		await guard.resolve(held.id, request, APPROVER);
		guard.stop();
		store.ackMainInput(input);
		strictEqual(store.securityHold(held.id)?.state.status, "processing");
		// Work 63902443 (bug 607 sweep): a repeated answer reconciles the stored receipts first, so it reports the delivery.
		strictEqual((await guard.resolve(held.id, request, APPROVER))?.status, "sent");
	}) },
	{ name: "definite-dispatch-failure-is-not-uncertain-delivery", run: (m) => fixture(m, async ({ guard, hold, terminal }) => {
		const held = hold(SAMPLES.ip, async () => { throw new m.allow.SecurityRuntimeError("dispatch_failed"); });
		const completed = terminal(held.id);
		await guard.resolve(held.id, intent(true), APPROVER);
		deepStrictEqual(
			(({ status, errorCode, remembered }) => ({ status, errorCode, remembered }))(await completed),
			{ status: "failed", errorCode: "dispatch_failed", remembered: true },
		);
		const uncertain = hold(SAMPLES.email, async () => { throw new m.allow.SecurityRuntimeError("dispatch_unknown"); });
		const unknown = terminal(uncertain.id);
		await guard.resolve(uncertain.id, intent(false), APPROVER);
		strictEqual((await unknown).status, "unconfirmed");
	}) },
	{ name: "receipt-timeout-storage-failure-remains-unconfirmed-not-successful", run: (m) => fixture(m, async ({ store }) => {
		const guard = new m.check.MessageGuard(m.check.defaultChecker(), null, () => {}, { store, receiptTimeoutMs: 0 });
		const update = store.updateSecurityHold.bind(store);
		let deadline: ReturnType<typeof setTimeout> | undefined;
		try {
			const held = guard.hold("fixture", "message", guard.check([SAMPLES.ip])!, async () => {});
			store.updateSecurityHold = (id, change, receipt, request) => {
				if (change.status === "unconfirmed") throw new Error("synthetic-store-unavailable");
				return update(id, change, receipt, request);
			};
			const request = { send: true, remember: false, expectedRevision: null, submissionId: null };
			const result = guard.resolve(held.id, request, APPROVER);
			const bounded = Promise.race([result, new Promise<never>((_resolve, reject) => {
				deadline = setTimeout(() => reject(new Error("receipt_failure_signal_missing")), 1000);
			})]);
			await rejects(bounded, { code: "state_persist_failed" });
			// Work 63902443 (bug 607 sweep): the released waiter is dropped too, as on every other end of a legacy wait.
			strictEqual(guard["waiters"].size, 0);
			store.updateSecurityHold = update;
			await rejects(guard.resolve(held.id, request, APPROVER), { code: "state_persist_failed" });
		} finally {
			if (deadline !== undefined) clearTimeout(deadline);
			store.updateSecurityHold = update;
			guard.stop();
		}
	}) },
	{ name: "stopping-clears-originals-and-cancels-the-receipt-timer", run: (m) => fixture(m, async ({ store }) => {
		const guard = new m.check.MessageGuard(m.check.defaultChecker(), null, () => {}, { store, receiptTimeoutMs: 0 });
		try {
			const held = guard.hold("fixture", "message", guard.check([SAMPLES.ip])!, async () => {});
			await guard.resolve(held.id, intent(false), APPROVER);
			guard.stop();
			deepStrictEqual(guard.list(), []);
			// Timer cancellation is under test. This signal is queued after the due receipt timer.
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
			strictEqual(store.securityHold(held.id)?.state.status, "processing");
		} finally { guard.stop(); }
	}) },
	{ name: "repeat-persistence-error-carries-the-current-durable-failure", run: (m) => fixture(m, async ({ guard, store, hold }) => {
		const held = hold();
		const reserve = store.reserveSecurityDispatch.bind(store);
		store.reserveSecurityDispatch = () => { throw new Error("synthetic-store-unavailable"); };
		const request = intent(true);
		const expected = (error: unknown) => {
			ok(error instanceof m.allow.SecurityRuntimeError);
			strictEqual(error.code, "allowlist_persist_failed");
			strictEqual(error.held?.status, "failed");
			strictEqual(error.held?.revision, store.securityHold(held.id)?.state.revision);
			return true;
		};
		try {
			await rejects(guard.resolve(held.id, request, APPROVER), expected);
			await rejects(guard.resolve(held.id, request, APPROVER), expected);
		} finally { store.reserveSecurityDispatch = reserve; }
	}) },
	{ name: "receipt-link-persistence-error-stays-a-storage-failure", run: (m) => fixture(m, async ({ store, guard, hold, terminal }) => {
		const update = store.updateSecurityHold.bind(store);
		const held = hold(SAMPLES.ip, async (receipt) => { receipt({ kind: "message", conv: "fixture", messageSeq: 1 }); });
		const completed = terminal(held.id);
		store.updateSecurityHold = (id, change, receipt, request) => {
			if (receipt) throw new Error("synthetic-store-unavailable");
			return update(id, change, receipt, request);
		};
		try {
			await guard.resolve(held.id, intent(true), APPROVER);
			const result = await completed;
			deepStrictEqual([result.status, result.errorCode, result.remembered], ["failed", "state_persist_failed", true]);
		} finally { store.updateSecurityHold = update; }
	}) },
	{ name: "stale-revisions-and-reused-submissions-cannot-claim-another-hold", run: (m) => fixture(m, async ({ store, guard, hold }) => {
		const first = hold();
		const second = hold(SAMPLES.email);
		await rejects(guard.resolve(first.id, { ...intent(true), expectedRevision: 2 }, APPROVER), { code: "held_conflict" });
		const request = intent(true);
		await guard.resolve(first.id, request, APPROVER);
		await rejects(guard.resolve(second.id, request, APPROVER), { code: "held_conflict" });
		strictEqual(store.securityHold(second.id)?.state.status, "pending");
		const memory = new m.check.MessageGuard(m.check.defaultChecker(), null);
		try {
			const held = memory.hold("fixture", "message", memory.check([SAMPLES.ip])!, async () => {});
			await rejects(memory.resolve(held.id, { ...intent(false), expectedRevision: 2 }, APPROVER), { code: "held_conflict" });
			strictEqual(memory.detail(held.id)?.status, "pending");
			const sent = await memory.resolve(held.id, { send: true, remember: false, expectedRevision: null, submissionId: null }, APPROVER);
			strictEqual(sent?.status, "sent");
			strictEqual(sent?.revision, 3);
		} finally { memory.stop(); }
	}) },
	{ name: "claim-storage-error-is-recorded-before-callback-admission", run: (m) => fixture(m, async ({ store, guard, hold }) => {
		let sent = 0;
		const held = hold(SAMPLES.ip, async () => { sent++; });
		const claim = store.claimSecurityHold.bind(store);
		store.claimSecurityHold = () => { throw new Error("synthetic-store-unavailable"); };
		try {
			await rejects(guard.resolve(held.id, intent(true), APPROVER), { code: "state_persist_failed" });
			strictEqual(sent, 0);
			strictEqual(store.securityHold(held.id)?.state.status, "failed");
		} finally { store.claimSecurityHold = claim; }
	}) },
	{ name: "restart-reconciles-receipts-once-through-reentrant-observers", run: (m) => fixture(m, async ({ store, guard, hold }) => {
		const inputs: ReturnType<Storage.Store["appendEvent"]>[] = [];
		const ids: string[] = [];
		for (const value of [SAMPLES.ip, SAMPLES.email]) {
			const held = hold(value, async (receipt) => {
				const message = store.appendEvent("fixture", "message.user", { text: "fixture" });
				inputs.push(store.appendEvent("fixture", "main.input", {
					origin: "user", input_ref: { message_seq: message.seq }, session_path: "fixture-session", handoff: null,
				}));
				receipt({ kind: "message", conv: "fixture", messageSeq: message.seq });
			});
			ids.push(held.id);
			await guard.resolve(held.id, intent(false), APPROVER);
		}
		guard.stop();
		for (const input of inputs) store.ackMainInput(input);
		const published: string[] = [];
		const restarted = new m.check.MessageGuard(m.check.defaultChecker(), null, () => {}, {
			store, state: (state) => {
				published.push(state.id);
				store.notifySecurityReceipts();
			},
		});
		try {
			deepStrictEqual(published, ids);
			deepStrictEqual(ids.map((id) => store.securityHold(id)?.state.status), ["sent", "sent"]);
		} finally { restarted.stop(); }
	}) },
	{ name: "terminal-legacy-resolution-releases-its-waiter", run: (m) => fixture(m, async ({ guard, hold }) => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const held = hold(SAMPLES.ip, async () => {
			entered.resolve();
			await release.promise;
			throw new Error("synthetic-dispatch-unknown");
		});
		const resolved = guard.resolve(held.id, { send: true, remember: false, expectedRevision: null, submissionId: null }, APPROVER);
		try {
			await entered.promise;
			strictEqual(guard["waiters"].size, 1);
			release.resolve();
			await resolved;
			strictEqual(guard["waiters"].size, 0);
		} finally { release.resolve(); }
	}) },
	// Work 63902443 (bug 607 sweep): a dispatch that cannot record its own failure still releases and drops the legacy waiter.
	{ name: "a-dispatch-whose-failure-cannot-be-stored-releases-its-waiter", run: (m) => fixture(m, async ({ store, guard, hold }) => {
		const update = store.updateSecurityHold.bind(store);
		const held = hold(SAMPLES.ip, async () => { throw new Error("synthetic-dispatch-unknown"); });
		store.updateSecurityHold = (id, change, receipt, request) => {
			if (change.status === "unconfirmed") throw new Error("synthetic-store-unavailable");
			return update(id, change, receipt, request);
		};
		try {
			await rejects(guard.resolve(held.id, { send: true, remember: false, expectedRevision: null, submissionId: null }, APPROVER), { code: "state_persist_failed" });
			strictEqual(guard["waiters"].size, 0);
		} finally { store.updateSecurityHold = update; }
	}) },
	// Work 63902443 (bug 607 sweep): the claim and the dispatch reservation each publish the hold's new state.
	{ name: "a-claim-and-its-reservation-are-each-published", run: (m) => fixture(m, async ({ store }) => {
		const states: Check.HeldState[] = [];
		const guard = new m.check.MessageGuard(m.check.defaultChecker(), null, () => {}, { store, state: (state) => { states.push(state); } });
		try {
			const dropped = guard.hold("fixture", "message", guard.check([SAMPLES.ip])!, async () => {});
			await guard.resolve(dropped.id, intent(false, false), APPROVER);
			const kept = guard.hold("fixture", "message", guard.check([SAMPLES.email])!, async () => {});
			await guard.resolve(kept.id, intent(true), APPROVER);
			deepStrictEqual(states.map((state) => [state.id === dropped.id ? "dropped" : "kept", state.status, state.revision, state.remembered]), [
				["dropped", "pending", 1, false], ["dropped", "cancelled", 2, false],
				["kept", "pending", 1, false], ["kept", "processing", 2, false], ["kept", "processing", 3, true],
			]);
		} finally { guard.stop(); }
	}) },
	{ name: "dispatch-reservation-requires-a-claimed-unreserved-hold", run: (m) => fixture(m, async ({ store, hold }) => {
		const held = hold();
		throws(() => store.reserveSecurityDispatch(held.id, held.occurrences, APPROVER), { code: "held_conflict" });
		store.claimSecurityHold(held.id, intent(true));
		store.reserveSecurityDispatch(held.id, held.occurrences, APPROVER);
		const before = store.securityAllowedValues();
		throws(() => store.reserveSecurityDispatch(held.id, held.occurrences, APPROVER), { code: "held_conflict" });
		deepStrictEqual(store.securityAllowedValues(), before);
	}) },
	{ name: "committed-terminal-state-never-exposes-a-retained-memory-payload", run: (m) => fixture(m, async ({ store, guard, hold }) => {
		const held = hold();
		// A committed result may precede in-memory cleanup when its following read failed.
		store.updateSecurityHold(held.id, { status: "failed", errorCode: "state_persist_failed" });
		deepStrictEqual(guard.list(), []);
		strictEqual(guard.detail(held.id)?.occurrences, undefined);
	}) },
	{ name: "new-hold-publishes-opaque-state-and-refreshes-inbox-once", run: (m) => fixture(m, async ({ store }) => {
		const states: Check.HeldState[] = [];
		let refreshed = 0;
		const guard = new m.check.MessageGuard(m.check.defaultChecker(), null, () => {}, {
			store, state: (state) => { states.push(state); }, decisionUpdated: () => { refreshed++; },
		});
		try {
			const held = guard.hold("fixture", "message", guard.check([SAMPLES.ip])!, async () => {});
			deepStrictEqual(states.map((state) => [state.id, state.status]), [[held.id, "pending"]]);
			strictEqual(refreshed, 1);
			ok(!JSON.stringify(states).includes(SAMPLES.ip));
		} finally { guard.stop(); }
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/security-allow.ts", anchor: "export function canonicalSecurityValue" },
	{ file: "src/security-check.ts", anchor: "export class MessageGuard" },
	{ file: "src/store.ts", anchor: "claimSecurityHold(" },
	{ file: "src/store.ts", anchor: "reserveSecurityDispatch(" },
	{ file: "src/store.ts", anchor: "deleteSecurityAllowedValues(" },
];
export const load = async (src: string): Promise<Modules> => ({
	check: await import(join(src, "security-check.ts")),
	storage: await import(join(src, "store.ts")),
	allow: await import(join(src, "security-allow.ts")),
	decisions: await import(join(src, "decisions.ts")),
});
