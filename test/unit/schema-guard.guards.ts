import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type * as GuardModule from "../../src/engine/schema-guard.ts";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { BRIDGE_PLIST, context, fakeSystem, GATEWAY_PLIST } from "./cli-launchd.guards.ts";
import { makeStore, withTemp } from "./thread-gateway-schema.guards.ts";

// Mutation guard tests for plan Todo 12 (bug 73 prevention, src/engine/schema-guard.ts and the start path in
// src/cli/launchd.ts). They take the modules as parameters so the mutation run can execute them against a mutated copy
// of src/. Every store is a fixture SQLite file in a temp folder; no real agent folder or OMO is opened.

export interface Modules { readonly guard: typeof GuardModule; readonly launchd: typeof LaunchdModule }

export const GUARD_FILE = "src/engine/schema-guard.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["function readerFloor(", "export function opensStore(", "export function readStoreSchema(", "export function guardMode(", "export function bunInstallDir(",
		"export function globalEngineVersion(", "export function compareVersions(", "export function tooNewMessage(",
		"export function checkSchema(", "export function guardStart(", "export function readGuardState(",
		"export function healthOmo(", "export function pendingNotice(", "export function globalEngineWarning(",
		"export function updateSchemaNotice(", "export function storeIncompatibility(", "export function attemptRefusal(", "export function unreadableReason("].map((anchor) => ({ file: GUARD_FILE, anchor })),
	...["export function servicesToStart(", "export function reportSchema(", "export function schemaRefused("]
		.map((anchor) => ({ file: "src/cli/launchd.ts", anchor })),
];

export const AT = "2026-10-15T00:00:00.000Z";
const now = () => new Date(AT);

export function message(schema: number, global: string): string {
	return `The shared folder schema is ${schema}, which this gateway engine cannot read (global OMO installed now: ${global}; who raised the schema was not checked). ` +
		"Get a matching version with `zigmini update`, or use an agent folder only for this gateway (`zigmini setup --agent-dir`)";
}

/** Bug 724: the message of a refusal because the engine's support cannot be read. */
export function unknownMessage(reason: string): string {
	return `Could not read which shared folder schema this gateway engine supports (${reason}), so it is unknown whether the engine can read the shared folder. ` +
		"Get another version with `zigmini update`, or run `zigmini setup` if the engine is not installed";
}

export function globalOmo(dir: string, version: unknown): string {
	const pkg = join(dir, "bun", "install", "global", "node_modules", "omo-ai");
	mkdirSync(pkg, { recursive: true });
	writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "omo-ai", version }));
	return join(dir, "bun");
}

function tempCopies(): number {
	return readdirSync(tmpdir()).filter((name) => name.startsWith("zgw-thread-gateway-")).length;
}

/** Bytes and mtimes of every file next to the store: reading must not change, add or remove any of them. */
function snapshot(agentDir: string): string {
	const dir = join(agentDir, "gateway");
	return JSON.stringify(readdirSync(dir).sort().map((name) => {
		const file = join(dir, name);
		return [name, statSync(file).mtimeMs, Bun.hash(readFileSync(file)).toString()];
	}));
}

function input(m: Modules, dir: string, mode: GuardModule.GuardMode, supported: () => number) {
	return { agentDir: join(dir, "agent"), run: join(dir, "run"), mode, supported, bunInstall: globalOmo(dir, "5.2.0"), now };
}

function saved(state: string, mode: string, extra: Record<string, unknown> = {}) {
	return { state, store: 8, supported: 7, globalVersion: "5.2.0", message: message(8, "5.2.0"), mode, at: AT, slot: null, engine: null, ...extra } as GuardModule.SavedGuard;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "fixture stores at schema 6, 7 and 8 are read from a copy and the original is not changed",
		run: (m) => withTemp((dir) => {
			const before = tempCopies();
			for (const version of [6, 7, 8]) {
				const agent = join(dir, `v${version}`);
				makeStore(agent, version);
				const original = snapshot(agent);
				deepStrictEqual(m.guard.readStoreSchema(agent), { state: "ok", version });
				strictEqual(snapshot(agent), original, `store ${version} unchanged`);
			}
			const open = makeStore(join(dir, "wal"), 6, 8)!;
			try {
				const original = snapshot(join(dir, "wal"));
				deepStrictEqual(m.guard.readStoreSchema(join(dir, "wal")), { state: "ok", version: 8 });
				strictEqual(snapshot(join(dir, "wal")), original, "WAL store unchanged");
			} finally {
				open.close();
			}
			deepStrictEqual(m.guard.readStoreSchema(join(dir, "none")), { state: "missing" });
			mkdirSync(join(dir, "bad", "gateway"), { recursive: true });
			writeFileSync(join(dir, "bad", "gateway", "gateway.sqlite"), "not a database ".repeat(300));
			const bad = m.guard.readStoreSchema(join(dir, "bad"));
			ok(bad.state === "unreadable" && /not a database/.test(bad.reason), JSON.stringify(bad));
			strictEqual(tempCopies(), before, "temp copies removed");
		}),
	},
	{
		name: "check compares store and engine with the store-equals-engine boundary allowed",
		run: (m) => {
			const check = m.guard.checkSchema;
			deepStrictEqual(check({ state: "ok", version: 6 }, 7, null), { state: "ok", store: 6, supported: 7, globalVersion: null, message: null });
			deepStrictEqual(check({ state: "ok", version: 7 }, 7, "5.1.30"), { state: "ok", store: 7, supported: 7, globalVersion: "5.1.30", message: null });
			deepStrictEqual(check({ state: "ok", version: 8 }, 7, "5.2.0"),
				{ state: "too_new", store: 8, supported: 7, globalVersion: "5.2.0", message: message(8, "5.2.0") });
			deepStrictEqual(check({ state: "missing" }, 7, null), { state: "missing", store: null, supported: 7, globalVersion: null, message: null });
			deepStrictEqual(check({ state: "unreadable", reason: "x" }, 7, null), { state: "unknown", store: null, supported: 7, globalVersion: null, message: null });
			deepStrictEqual(check({ state: "ok", version: 9 }, null, null), { state: "unknown", store: 9, supported: null, globalVersion: null, message: null });
			deepStrictEqual(check({ state: "ok", version: 0 }, 0, null).state, "ok");
		},
	},
	{
		name: "the too-new message names the global OMO and both ways out",
		run: (m) => {
			strictEqual(m.guard.tooNewMessage(8, "5.2.0"), message(8, "5.2.0"));
			strictEqual(m.guard.tooNewMessage(9, null), message(9, "version unknown"));
		},
	},
	{
		name: "only ZGW_SCHEMA_GUARD=warn selects warn mode, and the Bun root follows BUN_INSTALL then HOME",
		run: (m) => {
			strictEqual(m.guard.guardMode({ ZGW_SCHEMA_GUARD: "warn" }), "warn");
			for (const value of [undefined, "", "WARN", "off", "enforce"]) strictEqual(m.guard.guardMode({ ZGW_SCHEMA_GUARD: value }), "enforce", String(value));
			strictEqual(m.guard.bunInstallDir({ BUN_INSTALL: "/x/bun", HOME: "/h" }), "/x/bun");
			strictEqual(m.guard.bunInstallDir({ BUN_INSTALL: "", HOME: "/h" }), "/h/.bun");
		},
	},
	{
		name: "the global OMO version comes from the Bun global package.json and is null otherwise",
		run: (m) => withTemp((dir) => {
			strictEqual(m.guard.globalEngineVersion(globalOmo(join(dir, "a"), "5.2.0")), "5.2.0");
			strictEqual(m.guard.globalEngineVersion(globalOmo(join(dir, "b"), 5)), null);
			strictEqual(m.guard.globalEngineVersion(join(dir, "none")), null);
			const broken = globalOmo(join(dir, "c"), "1");
			writeFileSync(join(broken, "install", "global", "node_modules", "omo-ai", "package.json"), "{");
			strictEqual(m.guard.globalEngineVersion(broken), null);
			for (const text of ["null", "5", "\"5.2.0\"", "{\"version\":null}"]) {
				writeFileSync(join(broken, "install", "global", "node_modules", "omo-ai", "package.json"), text);
				strictEqual(m.guard.globalEngineVersion(broken), null, text);
			}
		}),
	},
	{
		name: "versions compare by major, minor and patch, and a release beats its prerelease",
		run: (m) => {
			const cases: [string, string, number][] = [
				["5.1.31", "5.1.30", 1], ["5.1.30", "5.1.31", -1], ["5.1.30", "5.1.30", 0], ["5.2.0", "5.1.99", 1],
				["6.0.0", "5.9.9", 1], ["5.9.9", "6.0.0", -1], ["5.1.30", "5.1.30-beta.1", 1], ["5.1.30-beta.1", "5.1.30", -1],
				["5.1.30-beta.1", "5.1.30-beta.2", -1], ["5.1.30-beta.2", "5.1.30-beta.1", 1], ["5.1", "5.1.0", 0], ["5.1.0", "5.1", 0],
				["5.x.0", "5.0.0", 0], ["5.0.0", "5.x.0", 0], ["5.1.30.1", "5.1.30", 0], ["5.1.32", "5.1.30", 1],
			];
			for (const [a, b, expected] of cases) strictEqual(m.guard.compareVersions(a, b), expected, `${a} vs ${b}`);
		},
	},
	{
		name: "doctor warns only for a global OMO newer than the pinned engine",
		run: (m) => {
			strictEqual(m.guard.globalEngineWarning("5.2.0", "5.1.30"),
				"[경고] 전역 OMO 5.2.0 버전이 게이트웨이 엔진 고정 버전 5.1.30 버전보다 새 버전입니다. 같은 에이전트 폴더를 쓰면 공유 스키마를 올려 게이트웨이 브리지가 멈출 수 있습니다");
			strictEqual(m.guard.globalEngineWarning("5.1.30", "5.1.30"), null);
			strictEqual(m.guard.globalEngineWarning("5.1.29", "5.1.30"), null);
			strictEqual(m.guard.globalEngineWarning(null, "5.1.30"), null);
		},
	},
	{
		name: "enforce mode refuses a too-new store and records why in run/schema-guard.json (0600)",
		run: (m) => withTemp((dir) => {
			makeStore(join(dir, "agent"), 8);
			const nested = m.guard.guardStart({ ...input(m, dir, "enforce", () => 7), run: join(dir, "home", "run") });
			strictEqual(m.guard.readGuardState(join(dir, "home", "run"))?.at, AT, `missing parents are created: ${nested.refuse}`);
			const result = m.guard.guardStart(input(m, dir, "enforce", () => 7));
			strictEqual(result.refuse, true);
			strictEqual(result.log, `schema guard: 저장소 스키마 8 > 엔진 지원 7, 브리지를 띄우지 않습니다. ${message(8, "5.2.0")}`);
			const file = join(dir, "run", "schema-guard.json");
			deepStrictEqual(JSON.parse(readFileSync(file, "utf8")), saved("too_new", "enforce"));
			strictEqual(statSync(file).mode & 0o777, 0o600);
			deepStrictEqual(m.guard.readGuardState(join(dir, "run")), saved("too_new", "enforce"));
		}),
	},
	{
		name: "warn mode starts the bridge, logs the warning and removes a stale record",
		run: (m) => withTemp((dir) => {
			makeStore(join(dir, "agent"), 8);
			mkdirSync(join(dir, "run"));
			writeFileSync(join(dir, "run", "schema-guard.json"), JSON.stringify(saved("too_new", "enforce")));
			const result = m.guard.guardStart(input(m, dir, "warn", () => 7));
			strictEqual(result.refuse, false);
			strictEqual(result.log, `schema guard: 저장소 스키마 8 > 엔진 지원 7, 경고만 합니다(ZGW_SCHEMA_GUARD=warn). ${message(8, "5.2.0")}`);
			strictEqual(existsSync(join(dir, "run", "schema-guard.json")), false);
		}),
	},
	{
		name: "a supported or missing store starts quietly and clears a stale record",
		run: (m) => withTemp((dir) => {
			makeStore(join(dir, "agent"), 7);
			mkdirSync(join(dir, "run"));
			writeFileSync(join(dir, "run", "schema-guard.json"), JSON.stringify(saved("too_new", "enforce")));
			const result = m.guard.guardStart(input(m, dir, "enforce", () => 7));
			deepStrictEqual([result.refuse, result.log, result.check.state], [false, null, "ok"]);
			strictEqual(existsSync(join(dir, "run", "schema-guard.json")), false);
			const missing = m.guard.guardStart({ ...input(m, dir, "enforce", () => 7), agentDir: join(dir, "none") });
			deepStrictEqual([missing.refuse, missing.log, missing.check.state], [false, null, "missing"]);
			strictEqual(existsSync(join(dir, "run", "schema-guard.json")), false);
		}),
	},
	{
		name: "bug 724: enforce mode refuses an engine whose support cannot be read, and the record, health, notice and update name the cause",
		run: (m) => withTemp((dir) => {
			makeStore(join(dir, "agent"), 8);
			const unknown = () => { throw new Error(`ENOENT: ${join(homedir(), "omo/current")}`); };
			const reason = "ENOENT: ~/omo/current";
			const origin = { slot: "b", engine: "5.1.164-zgw" };
			const result = m.guard.guardStart({ ...input(m, dir, "enforce", unknown), origin });
			deepStrictEqual([result.refuse, result.check.state], [true, "unknown"]);
			strictEqual(result.log, `schema guard: 엔진이 지원하는 스키마를 읽지 못해 브리지를 띄우지 않습니다. ${unknownMessage(reason)}`);
			const record = m.guard.readGuardState(join(dir, "run"));
			deepStrictEqual(record, saved("unknown", "enforce", { ...origin, supported: null, message: unknownMessage(reason) }));
			strictEqual(m.guard.healthOmo("disconnected", record), "schema_too_new", "the one refusal value every client knows");
			deepStrictEqual(m.guard.pendingNotice(record, "disconnected", null),
				{ key: AT, title: "Engine check failed: the bridge was stopped", note: unknownMessage(reason) });
			strictEqual(m.guard.pendingNotice(record, "disconnected", AT), null);
			strictEqual(m.guard.attemptRefusal(record, { ...origin, since: AT }), `The bridge refused to start with engine 5.1.164-zgw. ${unknownMessage(reason)}`);
			mkdirSync(join(dir, "bad", "gateway"), { recursive: true });
			writeFileSync(join(dir, "bad", "gateway", "gateway.sqlite"), "not a database ".repeat(300));
			strictEqual(m.guard.guardStart({ ...input(m, dir, "enforce", unknown), agentDir: join(dir, "bad") }).refuse, true, "a store that cannot be read exists too");
		}),
	},
	{
		name: "bug 724: an engine whose support cannot be read starts in warn mode, with an override and without a store",
		run: (m) => withTemp((dir) => {
			makeStore(join(dir, "agent"), 8);
			const unknown = () => { throw new Error("schema_check_not_found:x"); };
			for (const allowed of [input(m, dir, "warn", unknown), { ...input(m, dir, "enforce", unknown), override: true }]) {
				mkdirSync(join(dir, "run"), { recursive: true });
				writeFileSync(join(dir, "run", "schema-guard.json"), JSON.stringify(saved("too_new", "enforce")));
				const result = m.guard.guardStart(allowed);
				deepStrictEqual([result.refuse, result.check.state, result.check.message], [false, "unknown", null]);
				strictEqual(result.log, "schema guard: 스키마를 확인하지 못해 검사 없이 시작합니다(schema_check_not_found:x)");
				strictEqual(existsSync(join(dir, "run", "schema-guard.json")), false);
			}
			const missing = m.guard.guardStart({ ...input(m, dir, "enforce", unknown), agentDir: join(dir, "none") });
			deepStrictEqual([missing.refuse, missing.log, missing.check.state], [false, null, "missing"]);
			strictEqual(m.guard.guardStart({ ...input(m, dir, "enforce", () => 7), override: true }).refuse, true, "an override does not lift a known conflict");
		}),
	},
	{
		name: "an unreadable store starts without the check and says why",
		run: (m) => withTemp((dir) => {
			mkdirSync(join(dir, "bad", "gateway"), { recursive: true });
			writeFileSync(join(dir, "bad", "gateway", "gateway.sqlite"), "not a database ".repeat(300));
			const bad = m.guard.guardStart({ ...input(m, dir, "enforce", () => 7), agentDir: join(dir, "bad") });
			strictEqual(bad.refuse, false);
			ok(bad.log !== null && /^schema guard: 스키마를 확인하지 못해 검사 없이 시작합니다\(.*not a database.*\)$/.test(bad.log), String(bad.log));
		}),
	},
	{
		name: "only a well-formed too_new record is read back",
		run: (m) => withTemp((dir) => {
			const write = (value: string) => writeFileSync(join(dir, "schema-guard.json"), value);
			strictEqual(m.guard.readGuardState(dir), null);
			write(JSON.stringify(saved("too_new", "enforce")));
			deepStrictEqual(m.guard.readGuardState(dir), saved("too_new", "enforce"));
			write(JSON.stringify(saved("ok", "enforce")));
			strictEqual(m.guard.readGuardState(dir), null);
			write(JSON.stringify(saved("too_new", "enforce", { message: null })));
			strictEqual(m.guard.readGuardState(dir), null);
			write(JSON.stringify(saved("too_new", "enforce", { at: 5 })));
			strictEqual(m.guard.readGuardState(dir), null);
			for (const text of ["null", "5", "\"too_new\""]) {
				write(text);
				strictEqual(m.guard.readGuardState(dir), null, text);
			}
			write("{");
			strictEqual(m.guard.readGuardState(dir), null);
		}),
	},
	{
		name: "health shows schema_too_new only for an enforced refusal while the bridge is not ready",
		run: (m) => {
			strictEqual(m.guard.healthOmo("disconnected", saved("too_new", "enforce")), "schema_too_new");
			strictEqual(m.guard.healthOmo("connecting", saved("too_new", "enforce")), "schema_too_new");
			strictEqual(m.guard.healthOmo("ready", saved("too_new", "enforce")), "ready");
			strictEqual(m.guard.healthOmo("disconnected", saved("too_new", "warn")), "disconnected");
			strictEqual(m.guard.healthOmo("disconnected", null), "disconnected");
		},
	},
	{
		name: "one notice is sent per refusal and none while the bridge is ready",
		run: (m) => {
			const record = saved("too_new", "enforce");
			deepStrictEqual(m.guard.pendingNotice(record, "disconnected", null),
				{ key: AT, title: "Engine schema conflict: the bridge was stopped", note: message(8, "5.2.0") });
			strictEqual(m.guard.pendingNotice(record, "disconnected", AT), null);
			deepStrictEqual(m.guard.pendingNotice(record, "disconnected", "2026-10-14T00:00:00.000Z")?.key, AT);
			strictEqual(m.guard.pendingNotice(record, "ready", null), null);
			strictEqual(m.guard.pendingNotice(null, "disconnected", null), null);
		},
	},
	{
		name: "an update that raises the shared schema needs confirmation and says whether the other OMO follows",
		run: (m) => {
			const notice = m.guard.updateSchemaNotice;
			deepStrictEqual(notice({ store: { state: "ok", version: 7 }, next: 8, other: { version: "5.1.30", supported: 7 } }), { confirm: true,
				lines: ["이 업데이트는 공유 스키마를 7→8로 올립니다.", "같은 폴더를 쓰는 다른 OMO 5.1.30 버전은 8 스키마를 지원하지 않습니다."] });
			deepStrictEqual(notice({ store: { state: "ok", version: 7 }, next: 8, other: { version: "5.2.0", supported: 8 } }).lines[1],
				"같은 폴더를 쓰는 다른 OMO 5.2.0 버전은 8 스키마를 지원합니다.");
			deepStrictEqual(notice({ store: { state: "ok", version: 7 }, next: 8, other: { version: "5.3.0", supported: 9 } }).lines[1],
				"같은 폴더를 쓰는 다른 OMO 5.3.0 버전은 8 스키마를 지원합니다.");
			deepStrictEqual(notice({ store: { state: "ok", version: 7 }, next: 8, other: { version: "x", supported: null } }).lines[1],
				"같은 폴더를 쓰는 다른 OMO x 버전은 8 스키마를 지원하는지 알 수 없습니다.");
			deepStrictEqual(notice({ store: { state: "ok", version: 7 }, next: 8, other: null }), { confirm: true, lines: ["이 업데이트는 공유 스키마를 7→8로 올립니다."] });
			deepStrictEqual(notice({ store: { state: "ok", version: 8 }, next: 8, other: null }), { confirm: false, lines: [] });
			deepStrictEqual(notice({ store: { state: "missing" }, next: 8, other: null }), { confirm: false, lines: [] });
		},
	},
	{
		name: "the reader floor of a store is read by the engine's rule: only a plain positive integer in gateway_meta counts",
		run: (m) => withTemp((dir) => {
			const read = (name: string, sql: string) => {
				const agent = join(dir, name);
				makeStore(agent, 24);
				const db = new Database(join(agent, m.guard.STORE));
				try { db.run(sql); } finally { db.close(); }
				return m.guard.readStoreSchema(agent);
			};
			const meta = (value: string) => `CREATE TABLE gateway_meta (key TEXT PRIMARY KEY, value); INSERT INTO gateway_meta VALUES ('reader_floor', ${value})`;
			deepStrictEqual(read("text", meta("'14'")), { state: "ok", version: 24, floor: 14 });
			deepStrictEqual(read("number", meta("22")), { state: "ok", version: 24, floor: 22 });
			for (const [name, value] of [["empty", "''"], ["space", "' 14'"], ["negative", "-1"], ["zero", "'0'"], ["exponent", "'1e1'"], ["null", "NULL"]] as const) {
				deepStrictEqual(read(name, meta(value)), { state: "ok", version: 24 }, name);
			}
			deepStrictEqual(read("no-row", "CREATE TABLE gateway_meta (key TEXT PRIMARY KEY, value)"), { state: "ok", version: 24 });
			deepStrictEqual(read("other-table", "CREATE TABLE other (key TEXT)"), { state: "ok", version: 24 });
		}),
	},
	{
		name: "a newer store whose floor the engine meets is opened, and engines up to schema 14 do not read the floor",
		run: (m) => {
			const store = (version: number, floor?: number) => ({ state: "ok" as const, version, ...(floor === undefined ? {} : { floor }) });
			for (const [reading, supported, opens] of [
				[store(24, 14), 22, true], [store(24, 22), 22, true], [store(16, 15), 15, true], [store(22), 22, true],
				[store(24, 23), 22, false], [store(24), 22, false], [store(22, 14), 14, false], [store(15, 1), 14, false],
			] as const) {
				const label = JSON.stringify([reading, supported]);
				strictEqual(m.guard.opensStore(reading, supported), opens, label);
				strictEqual(m.guard.storeIncompatibility(reading, supported) === null, opens, label);
				strictEqual(m.guard.checkSchema(reading, supported, null).state, opens ? "ok" : "too_new", label);
			}
		},
	},
	{
		name: "only a readable store newer than the engine support is a known incompatibility",
		run: (m) => {
			const found = m.guard.storeIncompatibility;
			deepStrictEqual(found({ state: "ok", version: 10 }, 7), { store: 10, supported: 7 });
			deepStrictEqual(found({ state: "ok", version: 8 }, 7), { store: 8, supported: 7 });
			strictEqual(found({ state: "ok", version: 10 }, 10), null);
			strictEqual(found({ state: "ok", version: 7 }, 10), null);
			strictEqual(found({ state: "ok", version: 10 }, null), null);
			strictEqual(found({ state: "missing" }, 7), null);
			strictEqual(found({ state: "unreadable", reason: "x" }, 7), null);
		},
	},
	{
		name: "a refusal records its slot and engine and only the current attempt's refusal is reported",
		run: (m) => withTemp((dir) => {
			makeStore(join(dir, "agent"), 8);
			m.guard.guardStart({ ...input(m, dir, "enforce", () => 7), origin: { slot: "b", engine: "5.1.44-zgw" } });
			const record = m.guard.readGuardState(join(dir, "run"));
			deepStrictEqual(record, saved("too_new", "enforce", { slot: "b", engine: "5.1.44-zgw" }));
			const attempt = { slot: "b", engine: "5.1.44-zgw", since: AT };
			const cause = m.guard.attemptRefusal(record, attempt);
			// Bug 242: the whole notice the web and app show, like the schema guard log line above.
			strictEqual(cause, `저장소 스키마 8 > 엔진 5.1.44-zgw 지원 7로 브리지가 시작을 거부했습니다. ${message(8, "5.2.0")}`);
			ok(m.guard.attemptRefusal(record, { ...attempt, since: "2026-10-14T23:59:59.999Z" }) !== null, "a refusal after the start time is current");
			for (const other of [{ slot: "a" }, { engine: "5.1.35-zgw.8" }, { engine: null }, { since: "2026-10-15T00:00:00.001Z" }, { since: "not a time" }]) {
				strictEqual(m.guard.attemptRefusal(record, { ...attempt, ...other }), null, JSON.stringify(other));
			}
			strictEqual(m.guard.attemptRefusal(saved("too_new", "enforce"), attempt), null, "a common record without slot and engine is stale");
			strictEqual(m.guard.attemptRefusal(saved("too_new", "warn", { slot: "b", engine: "5.1.44-zgw" }), attempt), null);
			strictEqual(m.guard.attemptRefusal(null, attempt), null);
			ok(m.guard.attemptRefusal(saved("too_new", "enforce", { slot: "a", engine: null }), { slot: "a", engine: null, since: AT }) !== null, "an unpinned engine matches null");
		}),
	},
	{
		name: "zigmini start with a refused guard registers the gateway alone and exits 1 without waiting",
		run: async (m) => {
			const fake = fakeSystem();
			const refused = { check: { state: "too_new" as const, store: 8, supported: 7, globalVersion: "5.2.0", message: "M" }, refuse: true, log: "LOG" };
			let seen: unknown = null;
			const code = await m.launchd.startCommand({ ...fake.deps, schemaGuard: (env, paths) => { seen = [env.ZIGMINI_HOME, paths.run]; return refused; } }, context());
			strictEqual(code, 1);
			deepStrictEqual(seen, [context().env.ZIGMINI_HOME, context().paths.run]);
			strictEqual(fake.files.has(GATEWAY_PLIST), true);
			strictEqual(fake.files.has(BRIDGE_PLIST), false);
			strictEqual(fake.healthCalls, 0);
			strictEqual(fake.stderr, `LOG\n브리지를 시작하지 않았습니다. 게이트웨이 health(http://127.0.0.1:${context().paths.ports.web}/api/health)가 omo=schema_too_new를 보입니다.\n`);
		},
	},
	{
		name: "zigmini start with a passing or warning guard starts both services",
		run: async (m) => {
			const warn = fakeSystem();
			const warned = { check: { state: "too_new" as const, store: 8, supported: 7, globalVersion: null, message: "M" }, refuse: false, log: "WARN" };
			strictEqual(await m.launchd.startCommand({ ...warn.deps, schemaGuard: () => warned }, context()), 0);
			deepStrictEqual([warn.files.has(GATEWAY_PLIST), warn.files.has(BRIDGE_PLIST), warn.stderr], [true, true, "WARN\n"]);
			const quiet = fakeSystem();
			const passed = { check: { state: "ok" as const, store: 7, supported: 7, globalVersion: null, message: null }, refuse: false, log: null };
			strictEqual(await m.launchd.startCommand({ ...quiet.deps, schemaGuard: () => passed }, context()), 0);
			deepStrictEqual([quiet.files.has(BRIDGE_PLIST), quiet.stderr], [true, ""]);
			deepStrictEqual(m.launchd.servicesToStart(undefined), ["bridge", "gateway"]);
			deepStrictEqual(m.launchd.servicesToStart(passed), ["bridge", "gateway"]);
		},
	},
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	guard: await import(join(src, "engine", "schema-guard.ts")),
	launchd: await import(join(src, "cli", "launchd.ts")),
}) as Modules;
