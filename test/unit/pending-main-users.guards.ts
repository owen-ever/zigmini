import { deepStrictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import type * as StoreModule from "../../src/store.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 99 (Store.pendingMainUsers). They take the module as a parameter so the mutation run can
// execute them against a mutated copy of src/. Every case checks explicit seqs and the pre-bug-99 query as the oracle.

export type Modules = typeof StoreModule;

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: "src/store.ts", anchor: "pendingMainUsers(conv: string)" }];

/** SQL-level mutants of the query text; the shared operators only see the TypeScript around it. */
export const SQL_FLIP: MutationOperator = {
	name: "sql-flip",
	pattern: /NOT IN|IS NOT NULL|'main\.user\.pending'|'main\.user\.dispatched'|'message\.user'|ORDER BY message\.seq|conv = \?1/g,
	replace: (m) => ({
		"NOT IN": "IN", "IS NOT NULL": "IS NULL", "'main.user.pending'": "'main.user.dispatched'", "'main.user.dispatched'": "'main.user.pending'",
		"'message.user'": "'message.final'", "ORDER BY message.seq": "ORDER BY message.seq DESC", "conv = ?1": "conv <> ?1",
	})[m]!,
};

/** The query before bug 99: correct, but a correlated json_extract scan per user message. */
export const LEGACY_QUERY = `
	SELECT message.* FROM events AS message
	JOIN events AS intent ON intent.conv = message.conv AND intent.type = 'main.user.pending'
		AND json_extract(intent.data, '$.message_seq') = message.seq
	WHERE message.conv = ? AND message.type = 'message.user'
		AND NOT EXISTS (
			SELECT 1 FROM events AS dispatched
			WHERE dispatched.conv = message.conv AND dispatched.type = 'main.user.dispatched'
				AND json_extract(dispatched.data, '$.message_seq') = message.seq
		)
	ORDER BY message.seq`;

export function legacyPending(dir: string, conv: string): number[] {
	const db = new Database(join(dir, "gateway.sqlite"), { readonly: true });
	try {
		return db.query<{ seq: number }, [string]>(LEGACY_QUERY).all(conv).map((row) => row.seq);
	} finally {
		db.close();
	}
}

type Store = InstanceType<Modules["Store"]>;

function withStore(m: Modules, body: (store: Store, dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-pending-guard-"));
	const store = new m.Store(dir);
	try {
		store.createConversation("main", "main");
		store.createConversation("other", "other");
		body(store, dir);
	} finally {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

function bothQueriesGive(store: Store, dir: string, conv: string, expected: readonly number[]): void {
	const seqs = store.pendingMainUsers(conv).map((event) => event.seq);
	deepStrictEqual(seqs, expected, `pendingMainUsers(${conv})`);
	deepStrictEqual(legacyPending(dir, conv), expected, `legacy query (${conv})`);
}

const accept = (store: Store, conv: string, text: string) => store.acceptMainUser(conv, { text }).seq;
const dispatch = (store: Store, conv: string, seq: unknown) => store.appendEvent(conv, "main.user.dispatched", { message_seq: seq, input_seq: 1 });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "no-pending-gives-nothing", run: (m) => withStore(m, (store, dir) => {
		bothQueriesGive(store, dir, "main", []);
		store.appendEvent("main", "message.user", { text: "plain, never pending" });
		const a = accept(store, "main", "a");
		dispatch(store, "main", a);
		bothQueriesGive(store, dir, "main", []);
	}) },
	{ name: "several-pending-in-seq-order-skip-dispatched", run: (m) => withStore(m, (store, dir) => {
		const seqs = ["a", "b", "c", "d", "e"].map((text) => accept(store, "main", text));
		store.appendEvent("main", "message.final", { text: "between" });
		dispatch(store, "main", seqs[1]);
		dispatch(store, "main", seqs[3]);
		bothQueriesGive(store, dir, "main", [seqs[0]!, seqs[2]!, seqs[4]!]);
		dispatch(store, "main", seqs[0]);
		bothQueriesGive(store, dir, "main", [seqs[2]!, seqs[4]!]);
	}) },
	{ name: "null-or-missing-message-seq-never-hides-or-adds", run: (m) => withStore(m, (store, dir) => {
		const a = accept(store, "main", "a");
		const b = accept(store, "main", "b");
		dispatch(store, "main", null);
		store.appendEvent("main", "main.user.dispatched", { input_seq: 3 });
		store.appendEvent("main", "main.user.pending", {});
		store.appendEvent("main", "main.user.pending", { message_seq: null });
		bothQueriesGive(store, dir, "main", [a, b]);
		dispatch(store, "main", b);
		bothQueriesGive(store, dir, "main", [a]);
	}) },
	{ name: "conversations-stay-separate-even-with-stray-intents", run: (m) => withStore(m, (store, dir) => {
		const mainA = accept(store, "main", "main a");
		const otherA = accept(store, "other", "other a");
		const mainB = accept(store, "main", "main b");
		const plain = store.appendEvent("main", "message.user", { text: "no intent here" }).seq;
		// Intents recorded under the wrong conversation must not count for the message's conversation.
		store.appendEvent("other", "main.user.pending", { message_seq: plain });
		dispatch(store, "other", mainA);
		dispatch(store, "main", otherA);
		bothQueriesGive(store, dir, "main", [mainA, mainB]);
		bothQueriesGive(store, dir, "other", [otherA]);
		bothQueriesGive(store, dir, "nobody", []);
	}) },
	{ name: "a-duplicated-pending-intent-still-yields-the-message-once", run: (m) => withStore(m, (store, dir) => {
		const a = accept(store, "main", "a");
		const b = accept(store, "main", "b");
		store.appendEvent("main", "main.user.pending", { message_seq: a });
		deepStrictEqual(store.pendingMainUsers("main").map((event) => event.seq), [a, b]);
		deepStrictEqual(legacyPending(dir, "main"), [a, a, b], "the old join repeated the message once per intent");
	}) },
	{ name: "events-come-back-whole-with-parsed-data", run: (m) => withStore(m, (store) => {
		const message = store.acceptMainUser("main", { text: "hello", images: ["a.png"], references: [{ seq: 1, role: "user", text: "x" }] });
		const [event] = store.pendingMainUsers("main");
		deepStrictEqual(event, { seq: message.seq, conv: "main", type: "message.user", data: message.data, ts: message.ts });
	}) },
	{ name: "reopened-store-keeps-pending-until-dispatched", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-pending-guard-"));
		try {
			const first = new m.Store(dir);
			first.createConversation("main", "main");
			const a = accept(first, "main", "a");
			const b = accept(first, "main", "b");
			dispatch(first, "main", a);
			first.close();
			const second = new m.Store(dir);
			try {
				bothQueriesGive(second, dir, "main", [b]);
				dispatch(second, "main", b);
				bothQueriesGive(second, dir, "main", []);
			} finally {
				second.close();
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "store.ts")) as Modules;
