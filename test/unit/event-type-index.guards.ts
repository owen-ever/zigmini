import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { MAIN, type Modules, world } from "./decision-reconcile.guards.ts";

// Mutation guard tests for bug 445: a decision refresh looked events up by type with no usable index, so each lookup read
// the whole events table on the gateway's only thread (a production database of about 350 MB stalled every HTTP and
// WebSocket answer for seconds). The guards record the SQL the decision paths really run and ask SQLite for each plan.

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS events_type ON events", lines: 1 },
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS decision_operation_decision ON events", lines: 2 },
];

type Store = InstanceType<Modules["store"]["Store"]>;
type Statement = { all(...args: unknown[]): unknown[] };
type Db = { query(sql: string): Statement };

/** Runs `run` and returns every distinct SQL text it sent to the store's database, with SQLite's plan for each. */
function plans(store: Store, run: () => void): { sql: string; plan: string }[] {
	const db = Reflect.get(store, "db") as Db;
	const original = db.query;
	const seen = new Set<string>();
	db.query = (sql: string) => { seen.add(sql); return original.call(db, sql); };
	try { run(); } finally { db.query = original; }
	return [...seen].filter((sql) => /^\s*(SELECT|WITH)/i.test(sql)).map((sql) => {
		const params = Array<null>((sql.match(/\?/g) ?? []).length).fill(null);
		const rows = original.call(db, `EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[];
		return { sql: sql.replace(/\s+/g, " ").trim(), plan: rows.map((row) => row.detail).join(" | ") };
	});
}

/** The plans that read the whole events table: `SCAN events` or a scan of an alias of it. */
function eventScans(found: readonly { sql: string; plan: string }[]): string[] {
	return found.filter(({ sql, plan }) => {
		const names = ["events", ...[...sql.matchAll(/\b(?:FROM|JOIN) events (?:AS )?(\w+)/gi)].map((m) => m[1]!)];
		return plan.split(" | ").some((step) => names.some((name) => step === `SCAN ${name}` || step.startsWith(`SCAN ${name} `)));
	}).map(({ sql, plan }) => `${plan} :: ${sql}`);
}

/** Main and work decisions of every kind a refresh revisits: answered permissions, a resumed question, an open question. */
function crowded(m: Modules) {
	const t = world(m);
	const a = t.work("A");
	const mainPermission = t.permission("main-perm", null, "Allow once", null, true);
	const workPermission = t.permission("a-perm", a, "Deny", { choice: "Deny", reply: "reject" });
	const resumed = t.resumed("a-resume", a);
	t.decision("main-question", null, { method: "question" });
	return { t, a, mainPermission, workPermission, resumed };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a decision refresh and the main settle reconcile never read the whole events table", run: (m) => {
		const { t, workPermission } = crowded(m);
		try {
			const found = plans(t.store, () => {
				workPermission.reply();
				t.service.refresh();
				t.store.reconcileMainDecisionHistory("main", MAIN, t.store.ledgerUserTexts(MAIN));
				t.store.reconcileDecisionReceipts();
			});
			ok(found.some(({ sql }) => sql.includes("type = 'decision.native.asked'")), "the native permission lookup ran");
			ok(found.some(({ sql }) => sql.includes("'$.decisionId'")), "the latest decision operation lookup ran");
			deepStrictEqual(eventScans(found), []);
			deepStrictEqual([t.store.getDecision(workPermission.asked.id)?.status, t.store.getDecision(workPermission.asked.id)?.reason],
				["delivered", "native_permission_receipt"]);
			deepStrictEqual(t.errors, []);
		} finally {
			t.cleanup();
		}
	} },
	{ name: "the latest operation of a decision is found by its decision id key, newest first", run: (m) => {
		const { t, resumed } = crowded(m);
		try {
			let latest: ReturnType<Store["latestDecisionOperation"]> = null;
			let missing: ReturnType<Store["latestDecisionOperation"]> = null;
			const found = plans(t.store, () => {
				latest = t.store.latestDecisionOperation(resumed.asked.id);
				missing = t.store.latestDecisionOperation("no-such-decision");
			});
			const lookup = found.find(({ sql }) => sql.includes("'$.decisionId'"));
			ok(lookup, "the lookup ran");
			ok(lookup.plan.includes("<expr>=?"), `keyed by decision id: ${lookup.plan}`);
			strictEqual((latest as ReturnType<Store["latestDecisionOperation"]>)?.data.decisionId, resumed.asked.id);
			strictEqual((latest as ReturnType<Store["latestDecisionOperation"]>)?.data.request.mode, "resume");
			strictEqual(missing, null);
		} finally {
			t.cleanup();
		}
	} },
	{ name: "native permission evidence is matched by type without reading other events", run: (m) => {
		const { t, mainPermission } = crowded(m);
		try {
			const key = (mainPermission.asked.payload as { nativePermission: unknown }).nativePermission;
			let asked = false, other = true;
			const found = plans(t.store, () => {
				asked = t.store.hasNativePermissionAsked("conv:main", MAIN, key);
				other = t.store.hasNativePermissionAsked("conv:main", "/sessions/other.jsonl", key);
			});
			strictEqual(asked, true);
			strictEqual(other, false);
			deepStrictEqual(eventScans(found), []);
		} finally {
			t.cleanup();
		}
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
});
