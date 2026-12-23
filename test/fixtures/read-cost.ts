import { dlopen, FFIType, ptr } from "bun:ffi";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Bug 702: how much work a lookup does, counted instead of timed. SQLite counts the steps of its own program for every statement
 * (SQLITE_STMTSTATUS_VM_STEP); bun:sqlite does not hand that number out, so the statement runs once more on a second connection
 * to the same file. A lookup by key takes the same number of steps however many finished records there are. One that reads a
 * whole table, a whole conversation or a whole work takes more steps with every record, whatever its query plan says.
 * macOS only: the count needs the system library, the one bun:sqlite itself uses there.
 */
export const COUNTS_STEPS = process.platform === "darwin";

export type Bound = string | number | bigint | boolean | null | undefined;
export interface Call { readonly sql: string; readonly args: readonly Bound[]; readonly one: boolean }
interface Statement { all(...args: unknown[]): unknown[]; get(...args: unknown[]): unknown; run(...args: unknown[]): unknown; values(...args: unknown[]): unknown[] }
export interface Db { query(sql: string): Statement; exec(sql: string): void }

const READS = /^\s*(?:SELECT|WITH|UPDATE|DELETE)\b/i;
const WRITES = /^\s*(?:UPDATE|DELETE)\b/i;
const ROW = 100;

export function stepCounter(file: string) {
	const { symbols: s } = dlopen("/usr/lib/libsqlite3.dylib", {
		sqlite3_open_v2: { args: [FFIType.ptr, FFIType.ptr, FFIType.i32, FFIType.ptr], returns: FFIType.i32 },
		sqlite3_prepare_v2: { args: [FFIType.ptr, FFIType.ptr, FFIType.i32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		sqlite3_bind_text: { args: [FFIType.ptr, FFIType.i32, FFIType.ptr, FFIType.i32, FFIType.i64], returns: FFIType.i32 },
		sqlite3_bind_int64: { args: [FFIType.ptr, FFIType.i32, FFIType.i64], returns: FFIType.i32 },
		sqlite3_bind_null: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
		sqlite3_step: { args: [FFIType.ptr], returns: FFIType.i32 },
		sqlite3_stmt_status: { args: [FFIType.ptr, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
		sqlite3_finalize: { args: [FFIType.ptr], returns: FFIType.i32 },
		sqlite3_close_v2: { args: [FFIType.ptr], returns: FFIType.i32 },
	});
	const text = (value: string) => Buffer.from(`${value}\0`);
	const open = new BigUint64Array(1), name = text(file);
	if (s.sqlite3_open_v2(ptr(name), ptr(open), 2, null) !== 0) throw new Error("step_counter_open");
	const db = Number(open[0]) as never;
	/** Steps of one run; null when SQLite cannot prepare the text. */
	const run = ({ sql, args, one }: Call): number | null => {
		const slot = new BigUint64Array(1), source = text(sql);
		if (s.sqlite3_prepare_v2(db, ptr(source), -1, ptr(slot), null) !== 0) return null;
		const statement = Number(slot[0]) as never;
		args.forEach((value, i) => {
			if (value === null || value === undefined || typeof value === "object" || Number.isNaN(Number(value)) && typeof value !== "string") s.sqlite3_bind_null(statement, i + 1);
			else if (typeof value === "string") { const bytes = text(value); s.sqlite3_bind_text(statement, i + 1, ptr(bytes), bytes.length - 1, -1n); }
			else s.sqlite3_bind_int64(statement, i + 1, BigInt(Math.trunc(Number(value))));
		});
		while (s.sqlite3_step(statement) === ROW) if (one) break;
		const steps = s.sqlite3_stmt_status(statement, 4, 0);
		s.sqlite3_finalize(statement);
		return steps;
	};
	const plain = (sql: string) => run({ sql, args: [], one: false });
	return {
		count(call: Call): number | null {
			if (!WRITES.test(call.sql)) return run(call);
			plain("BEGIN IMMEDIATE");
			try { return run(call); } finally { plain("ROLLBACK"); }
		},
		close(): void { s.sqlite3_close_v2(db); },
	};
}

/** Every reading statement `run` sends to `db`, with its values. */
export function recordCalls(db: Db, run: () => void): Call[] {
	const calls: Call[] = [];
	const original = db.query;
	db.query = (sql: string) => {
		const statement = original.call(db, sql);
		if (!READS.test(sql)) return statement;
		return new Proxy(statement, { get: (target, key) => {
			const value = Reflect.get(target, key) as unknown;
			if (typeof value !== "function") return value;
			if (key !== "all" && key !== "get" && key !== "run" && key !== "values") return value.bind(target);
			return (...args: unknown[]) => { calls.push({ sql, args: args.flat() as Bound[], one: key === "get" }); return value.apply(target, args); };
		} });
	};
	try { run(); } finally { db.query = original; }
	return calls;
}

export interface SourceStatement { readonly where: string; readonly sql: string }

/**
 * Every SELECT, WITH, UPDATE and DELETE text of the product source, so that a new lookup is measured without being listed here.
 * A `${name}` that is a string constant is filled in, from `values` when the source builds it; a `${list.map(() => "?")...}` becomes one
 * placeholder, a column function `*`, and a parameter of the method around it every text its callers pass.
 */
export function sourceStatements(src: string, values: Readonly<Record<string, string>> = {}): { readonly statements: readonly SourceStatement[]; readonly unresolved: readonly string[] } {
	const statements: SourceStatement[] = [], unresolved: string[] = [];
	const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? files(join(dir, entry.name)) : entry.name.endsWith(".ts") ? [join(dir, entry.name)] : []);
	const shared = new Map<string, string>(Object.entries(values)), local = new Map<string, Map<string, string>>();
	const texts = files(src).sort().map((file) => [relative(src, file), readFileSync(file, "utf8")] as const);
	for (const [file, text] of texts) {
		const own = new Map<string, string>();
		for (const m of text.matchAll(/^\s*(export )?(?:const|static readonly) (\w+) = (["'`])((?:\\.|(?!\3)[\s\S])*)\3;/gm)) {
			own.set(m[2]!, m[4]!);
			if (m[1] && !(m[2]! in values)) shared.set(m[2]!, m[4]!);
		}
		local.set(file, own);
	}
	for (const [file, text] of texts) {
		for (const m of text.matchAll(/(["`])(\s*(?:SELECT|WITH|UPDATE|DELETE)\b(?:\\.|\$\{(?:[^{}`]|\{[^{}]*\})*\}|(?!\1)[\s\S])*)\1/g)) {
			if (!/\b(?:FROM|SET)\b/.test(m[2]!)) continue;
			const fill = (start: string): string => {
				let sql = start;
				for (let depth = 0; depth < 4 && sql.includes("${"); depth++) {
					sql = sql.replace(/\$\{((?:[^{}]|\{[^{}]*\})*)\}/g, (whole, name: string) => local.get(file)!.get(name.trim()) ?? shared.get(name.trim()) ??
						(name.includes('"?"') ? "?" : /^\w*[cC]olumns\((?:"\w+")?\)$/.test(name) ? `${/"(\w+)"/.exec(name)?.[1] ?? ""}*`.replace(/^(\w+)\*$/, "$1.*") : whole));
				}
				return sql;
			};
			const where = `${file}:${text.slice(0, m.index).split("\n").length}`;
			const own = fill(m[2]!), open = /\$\{(\w+)\}/.exec(own)?.[1];
			const method = open && [...text.slice(0, m.index).matchAll(/\n\t(?:private |async )*(\w+)\((\w+): string/g)].at(-1);
			const passed = method && method[2] === open
				? [...new Set([...text.matchAll(new RegExp(`\\b${method[1]}\\((["'\`])((?:(?!\\1)[\\s\\S])*)\\1`, "g"))].map((call) => call[2]!))] : [];
			for (const sql of passed.length > 0 ? passed.map((given) => fill(own.replaceAll(`\${${open}}`, () => given))) : [own]) {
				if (sql.includes("${")) unresolved.push(where);
				else statements.push({ where, sql: sql.replaceAll("\\\\", "\\") });
			}
		}
	}
	return { statements, unresolved };
}

/** What a finished row of a table looks like; the other columns get a value of their own per row. */
const FINISHED: Readonly<Record<string, Readonly<Record<string, Bound>>>> = {
	work_items: { status: "completed" }, work_commands: { delivery: "accepted" }, work_updates: { kind: "progress" },
	decisions: { status: "closed", binding_state: "closed", permission: 1, required: 1 }, reply_notifications: { data: null, cancelled: 0 },
	reminders: { fired_at: "2026-01-01" }, omo_entries: { type: "custom_message", custom_type: "zgw.work_update", role: "user", applied_at: "2026-01-01" },
	attachments: { state: "discarded" }, attachment_grants: { revoked_at: "2026-01-01" }, security_holds: {}, conversations: { hidden: 0 },
};
const FINAL_STATE: Readonly<Record<string, string>> = { agent_requests: "completed", agent_activations: "rejected", agent_artifacts: "trashed", agent_artifact_stages: "cancelled" };
/** Tables whose size is set by the user or by the installation, not by time; main_user_open holds open messages only. */
const BOUNDED = new Set(["conversations", "devices", "memo", "settings", "pairing_guard", "enroll_tokens", "omo_ledger", "scheduled_runs",
	"main_user_open", "security_baseline_terms", "security_allowed_values", "security_allow_revision", "agent_lifecycle", "attachment_recipient_epochs", "attachment_read_leases"]);
/** Columns that hold the same few owners however long the gateway runs, so their finished rows pile up under one value. */
const CROWDED = /^(?:agent_id|owner_principal|recipient_id|device_id|requester_agent)$/;
export const MAIN = "main", OTHER = "other", WORK = "work-1", SESSION = "/sessions/main.jsonl", TYPE = "message.user";
const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString();

function jsonOf(paths: readonly string[], n: number, fixed: Readonly<Record<string, Bound>> = {}): string {
	const out: Record<string, unknown> = {};
	for (const path of paths) {
		const keys = path.split(".");
		let node = out;
		for (const key of keys.slice(0, -1)) node = (typeof node[key] === "object" && node[key] !== null ? node[key] : (node[key] = {})) as Record<string, unknown>;
		const last = keys.at(-1)!;
		if (typeof node[last] === "object") continue;
		node[last] = path in fixed ? fixed[path] : /seqs$/i.test(last) ? [n] : /(?:seq|revision|epoch|ordinal|bytes)$/i.test(last) ? n : `${last}-${n}`;
	}
	return JSON.stringify(out);
}

/** Adds the finished rows `from`..`to` of every table that grows with use. */
export function grow(db: Db, statements: readonly SourceStatement[], src: string, from: number, to: number): void {
	const paths = [...new Set(statements.flatMap(({ sql }) => [...sql.matchAll(/'\$\.([\w.]+)'/g)].map((m) => m[1]!)))].sort((a, b) => b.length - a.length);
	const types = [...new Set([...statements.flatMap(({ sql }) => [...sql.matchAll(/'([a-z_]+(?:\.[a-z_]+)+)'/g)].map((m) => m[1]!)),
		...["store.ts", "hub.ts", "work.ts"].flatMap((file) => [...readFileSync(join(src, file), "utf8").matchAll(/(?:appendEvent|emit)\([^,\n]+, "([a-z_]+(?:\.[a-z_]+)+)"/g)].map((m) => m[1]!))])].sort().reverse(); // A message is accepted (main.user.pending) before it is dispatched.
	const tables = db.query("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL").all() as { name: string; sql: string }[];
	db.exec("PRAGMA foreign_keys=OFF; PRAGMA ignore_check_constraints=ON; BEGIN");
	for (const { name, sql } of tables) {
		if (BOUNDED.has(name)) continue;
		const own = [...sql.matchAll(/'\$\.([\w.]+)'/g)].map((m) => m[1]!);
		const all = [...new Set([...own, ...paths])].sort((a, b) => b.length - a.length);
		const final = FINAL_STATE[name];
		const columns = (db.query(`PRAGMA table_xinfo(${name})`).all() as { name: string; type: string; hidden: number }[]).filter((column) => column.hidden === 0);
		const insert = db.query(`INSERT OR IGNORE INTO ${name} (${columns.map((column) => column.name).join(",")}) VALUES (${columns.map(() => "?").join(",")})`);
		const rows = name === "events" ? types.length : 1;
		for (let i = from * rows; i < to * rows; i++) insert.run(...columns.map(({ name: column, type }): Bound => {
			const fixed = FINISHED[name]?.[column];
			if (fixed !== undefined) return fixed;
			if (name === "events" && column === "type") return types[i % types.length]!;
			if (/^(?:conv|conv_id|owner_conv|target_conv)$/.test(column)) return MAIN;
			if (CROWDED.test(column)) return column;
			if (column === "work_id") return i % 2 === 0 ? WORK : `work-${i}`;
			if (/session_path$/.test(column)) return SESSION;
			if (column === "scope") return `conv:${MAIN}`;
			if (/^(?:ts|.*_at|at)$/.test(column)) return at(i);
			if (/^(?:data|details|payload|answer|.*json|.*_keys)$/.test(column)) return jsonOf(all, Math.floor(i / rows), final ? { state: final, quiesced: 1, revoked: 1 } : { state: "closed", revoked: 1 });
			return /INT/i.test(type) ? i + 1 : `${column}-${i}`;
		}));
	}
	db.exec("COMMIT; PRAGMA ignore_check_constraints=OFF; PRAGMA foreign_keys=ON");
}

/** Values for the placeholders of a statement: the crowded conversation, work and type, a cursor at an old record, and keys that match nothing. */
export function valuesFor(sql: string, newestSeq: number, conv: string): Bound[] {
	const value = (before: string, after: string): Bound => {
		if (/^\s*IS NULL/i.test(after)) return conv === MAIN ? "given" : null;
		if (/(?:conv|conv_id|owner_conv|target_conv|requester_conv)\s*(?:=|IS)\s*$/i.test(before)) return conv;
		if (/\btype\s*(?:=|IN\s*\()\s*$/i.test(before)) return TYPE;
		if (/work_id\s*(?:=|IS)\s*$/i.test(before)) return WORK;
		if (/session_path\s*(?:=|IS)\s*$/i.test(before)) return SESSION;
		if (/scope\s*(?:=|IS)\s*$/i.test(before)) return `conv:${conv}`;
		const owner = /(\w+)\s*=\s*$/.exec(before)?.[1];
		if (owner !== undefined && CROWDED.test(owner)) return owner;
		if (/\b(?:seq|ord|rowid)\s*>=?\s*$/i.test(before)) return 1;
		if (/\b(?:seq|ord|rowid)\s*<=?\s*$/i.test(before)) return newestSeq + 1;
		if (/_at\s*[<>]=?\s*$/i.test(before)) return at(10 ** 6);
		if (/LIMIT\s*$/i.test(before)) return 20;
		if (/OFFSET\s*$/i.test(before)) return 0;
		return "no-such-key";
	};
	const marks = [...sql.matchAll(/\?(\d+)?/g)];
	const values: Bound[] = [];
	marks.forEach((mark, i) => {
		const slot = mark[1] ? Number(mark[1]) - 1 : i;
		values[slot] ??= value(sql.slice(Math.max(0, mark.index - 60), mark.index), sql.slice(mark.index + mark[0].length, mark.index + mark[0].length + 12));
	});
	return values;
}
