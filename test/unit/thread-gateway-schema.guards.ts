import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 73 (host/omo-check/thread-gateway-schema.ts). They take the module as a parameter so the
// mutation run can execute them against a mutated copy. Every fixture lives in a temp directory; no real OMO or agent dir.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "host/omo-check/thread-gateway-schema.ts";
export type Schema = typeof import("../../host/omo-check/thread-gateway-schema.ts");

// readStoreSchema moved to src/engine/schema-guard.ts; test/mutation/schema-guard.test.ts mutates it there.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function verdict(", "export function warningsSinceStart(", "export function support(", "export function storeText(",
	"function supportText(", "export function doctorReport(", "export function candidateReport(", "export function hostCompatibility(",
].map((anchor) => ({ file: SCRIPT_FILE, anchor }));

// Element shapes seen in minified bundles: SQL strings with commas, template and single-quoted strings, escaped quotes,
// nested arrays, objects and calls. Each one is a single element of the migration list.
const ELEMENTS = [
	'["CREATE TABLE a (x, y)","INSERT INTO a VALUES (1, 2)"]',
	"`ALTER TABLE a ADD z, w`",
	"'it\\'s, fine'",
	'"say \\"hi, there\\""',
	"{up:[1,2],down:(3,4)}",
	"f(1,[2,3])",
	"[[\"]\"],'[',`)`]",
	'""',
];

export function workerText(count: number, list = "Q$e"): string {
	const items = Array.from({ length: count }, (_, i) => ELEMENTS[i % ELEMENTS.length]).join(",");
	return `var Ne=class extends Error{};var x=1,${list}=[${items}],y=[1,2,3];function je(e){let t=Number(e);` +
		`if(t>${list}.length)throw new Ne(t,${list}.length);return t}`;
}

export function withTemp<T>(body: (dir: string) => T): T {
	const dir = mkdtempSync(join(tmpdir(), "zgw-bug73-"));
	try {
		return body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export function makeOmo(dir: string, name: string, text: string): string {
	const omo = join(dir, name);
	const worker = join(omo, "node_modules", "omo-ai", "plugin", "extensions");
	mkdirSync(worker, { recursive: true });
	writeFileSync(join(worker, "gateway-store-worker.mjs"), `#!/usr/bin/env node\n${text}\n`);
	return omo;
}

/** Writes <agentDir>/gateway/gateway.sqlite at `version`. With `walVersion` the newer version stays only in the open WAL. */
export function makeStore(agentDir: string, version: number, walVersion?: number): Database | null {
	mkdirSync(join(agentDir, "gateway"), { recursive: true });
	const file = join(agentDir, "gateway", "gateway.sqlite");
	const db = new Database(file);
	db.exec("PRAGMA journal_mode = WAL");
	db.exec("CREATE TABLE IF NOT EXISTS t (x INTEGER)");
	db.exec(`PRAGMA user_version = ${version}`);
	db.close();
	if (walVersion === undefined) return null;
	const open = new Database(file);
	open.exec("PRAGMA wal_autocheckpoint = 0");
	open.exec("INSERT INTO t VALUES (1)");
	open.exec(`PRAGMA user_version = ${walVersion}`);
	return open;
}

function tempCopies(): number {
	return readdirSync(tmpdir()).filter((name) => name.startsWith("zgw-thread-gateway-")).length;
}

function fixture(dir: string, store: number | null, production: number, log = "") {
	const agentDir = join(dir, "agent");
	mkdirSync(agentDir, { recursive: true });
	if (store !== null) makeStore(agentDir, store);
	const real = makeOmo(dir, "5.1.30-zgw", workerText(production));
	const omoDir = join(dir, "current");
	symlinkSync(real, omoDir);
	const bridgeLog = join(dir, "bridge.log");
	writeFileSync(bridgeLog, log);
	return { agentDir, omoDir, bridgeLog };
}

const WARNING = (found: number, supported: number) =>
	`thread gateway: pending completion arms were not read: Gateway schema ${found} is newer than this binary's supported version ${supported}.`;

export const GUARDS: readonly Guard<Schema>[] = [
	{
		name: "supported schema counts migration list elements that contain commas, quotes and brackets",
		run: (m) => withTemp((dir) => {
			for (const count of [1, 6, 7, 9]) strictEqual(m.supportedSchema(makeOmo(dir, `v${count}`, workerText(count))), count);
			strictEqual(m.supportedSchema(makeOmo(dir, "empty", workerText(0))), 0);
			strictEqual(m.supportedSchema(makeOmo(dir, "spaced", "let Le=[ ];if(t>Le.length)throw new Ne(t,Le.length)")), 0);
			strictEqual(m.countElements("[a]", 0), 1);
			strictEqual(m.countElements("x[ \"a\" , b ]", 1), 2);
			// Work 63902443 (bug 607 sweep): an element that is only an empty bracket pair still counts.
			strictEqual(m.countElements("[[], {}, ()]", 0), 3);
		}),
	},
	{
		name: "supported schema fails with a named reason when the bundle has another shape",
		run: (m) => withTemp((dir) => {
			throws(() => m.supportedSchema(makeOmo(dir, "nocheck", "var Le=[1,2];")), /^Error: schema_check_not_found:/);
			throws(() => m.supportedSchema(makeOmo(dir, "nolist", "if(t>Le.length)throw new Ne(t,Le.length)")), /^Error: migration_list_not_found:Le$/);
			throws(() => m.supportedSchema(makeOmo(dir, "open", "if(t>Le.length)throw new Ne(t,Le.length);var Le=[1,[2")), /^Error: migration_list_unclosed:Le$/);
			throws(() => m.supportedSchema(makeOmo(dir, "str", "if(t>Le.length)throw new Ne(t,Le.length);var Le=[\"a")), /^Error: migration_list_unclosed_string$/);
			throws(() => m.supportedSchema(join(dir, "absent")), /ENOENT/);
		}),
	},
	{
		name: "supported schema comes from engine.json when the engine has one, and a wrong value there is never replaced by the worker's",
		run: (m) => withTemp((dir) => {
			const omo = makeOmo(dir, "built", workerText(7));
			for (const threadSchema of [22, 1]) {
				writeFileSync(join(omo, "engine.json"), JSON.stringify({ threadSchema }));
				strictEqual(m.supportedSchema(omo), threadSchema);
			}
			for (const text of ['{"threadSchema":"22"}', '{"threadSchema":0}', '{"threadSchema":2.5}', "{}", "null"]) {
				writeFileSync(join(omo, "engine.json"), text);
				throws(() => m.supportedSchema(omo), /^Error: schema_invalid:engine\.json$/);
			}
			writeFileSync(join(omo, "engine.json"), "{");
			throws(() => m.supportedSchema(omo), SyntaxError);
		}),
	},
	{
		name: "store schema is read from a temp copy including the WAL, and the copy is removed",
		run: (m) => withTemp((dir) => {
			const before = tempCopies();
			deepStrictEqual(m.readStoreSchema(join(dir, "none")), { state: "missing" });
			makeStore(join(dir, "a"), 7);
			deepStrictEqual(m.readStoreSchema(join(dir, "a")), { state: "ok", version: 7 });
			const open = makeStore(join(dir, "b"), 6, 8)!;
			try {
				deepStrictEqual(m.readStoreSchema(join(dir, "b")), { state: "ok", version: 8 });
			} finally {
				open.close();
			}
			strictEqual(tempCopies(), before);
		}),
	},
	{
		name: "an unreadable store is reported with its reason and leaves no temp copy",
		run: (m) => withTemp((dir) => {
			const before = tempCopies();
			mkdirSync(join(dir, "gateway"));
			writeFileSync(join(dir, "gateway", "gateway.sqlite"), "this is not a database, just text ".repeat(200));
			const reading = m.readStoreSchema(dir);
			strictEqual(reading.state, "unreadable");
			ok(reading.state === "unreadable" && /not a database/.test(reading.reason), JSON.stringify(reading));
			strictEqual(tempCopies(), before);
		}),
	},
	{
		name: "verdict is newer only when the store schema is above the supported schema",
		run: (m) => {
			strictEqual(m.verdict({ state: "ok", version: 6 }, 7), "ok");
			strictEqual(m.verdict({ state: "ok", version: 7 }, 7), "ok");
			strictEqual(m.verdict({ state: "ok", version: 8 }, 7), "newer");
			strictEqual(m.verdict({ state: "ok", version: 24, floor: 14 }, 22), "ok");
			strictEqual(m.verdict({ state: "ok", version: 24, floor: 23 }, 22), "newer");
			strictEqual(m.verdict({ state: "missing" }, 7), "missing");
			strictEqual(m.verdict({ state: "missing" }, null), "missing");
			strictEqual(m.verdict({ state: "ok", version: 8 }, null), "unknown");
			strictEqual(m.verdict({ state: "unreadable", reason: "x" }, 7), "unknown");
			strictEqual(m.storeText({ state: "ok", version: 7 }), "스키마 7");
			strictEqual(m.storeText({ state: "missing" }), "없음");
			strictEqual(m.storeText({ state: "unreadable", reason: "boom" }), "읽지 못함(boom)");
		},
	},
	{
		name: "bridge log warnings count only after the last bridge start",
		run: (m) => {
			const start = "omo bridge: using /x/omo/current/node_modules/.bin/omo";
			deepStrictEqual(m.warningsSinceStart(""), { count: 0, last: null });
			deepStrictEqual(m.warningsSinceStart([WARNING(7, 6), start, "ok line"].join("\n")), { count: 0, last: null });
			deepStrictEqual(m.warningsSinceStart([start, WARNING(7, 6), start, WARNING(8, 7), "x", WARNING(9, 7)].join("\n")), { count: 2, last: WARNING(9, 7) });
			deepStrictEqual(m.warningsSinceStart([WARNING(7, 6), "y"].join("\n")), { count: 1, last: WARNING(7, 6) });
		},
	},
	{
		name: "doctor warns when the store schema is newer than the production OMO, and not when older or equal",
		run: (m) => withTemp((dir) => {
			const newer = m.doctorReport(fixture(join(dir, "n"), 8, 7));
			strictEqual(newer.warn, true);
			ok(newer.lines.some((line) => line.startsWith("[경고] thread gateway 스키마  저장소 스키마 8 > 운영 OMO 5.1.30-zgw 지원 7.")), newer.lines.join("\n"));
			ok(newer.lines.includes(`(정보) 운영 OMO 5.1.30-zgw 지원 최대: 7`), newer.lines.join("\n"));
			for (const [store, label] of [[7, "e"], [6, "o"]] as const) {
				const report = m.doctorReport(fixture(join(dir, label), store, 7));
				strictEqual(report.warn, false, report.lines.join("\n"));
				ok(report.lines.includes(`[정상] thread gateway 스키마  저장소 스키마 ${store} <= 운영 OMO 지원 7`), report.lines.join("\n"));
				ok(report.lines.includes(`(정보) 저장소 ${join(dir, label, "agent", "gateway", "gateway.sqlite")}: 스키마 ${store}`), report.lines.join("\n"));
			}
		}),
	},
	{
		name: "doctor does not warn for a missing store or an unknown production OMO, and warns on bridge log lines",
		run: (m) => withTemp((dir) => {
			const missing = m.doctorReport(fixture(join(dir, "m"), null, 7));
			strictEqual(missing.warn, false);
			ok(missing.lines.includes("[정상] thread gateway 스키마  저장소 없음 (OMO가 처음 쓸 때 만듭니다)"), missing.lines.join("\n"));
			const paths = fixture(join(dir, "u"), 9, 7);
			const unknown = m.doctorReport({ ...paths, omoDir: join(dir, "u", "nothing"), bridgeLog: join(dir, "u", "no.log") });
			strictEqual(unknown.warn, false);
			ok(unknown.lines.includes("[확인 실패] thread gateway 스키마  위 (정보) 줄을 확인하세요"), unknown.lines.join("\n"));
			ok(unknown.lines.some((line) => line.startsWith("(정보) 운영 OMO nothing 지원 최대: 읽지 못함(ENOENT")), unknown.lines.join("\n"));
			ok(unknown.lines.includes(`(정보) 브리지 로그 없음: ${join(dir, "u", "no.log")}`), unknown.lines.join("\n"));
			const logged = m.doctorReport(fixture(join(dir, "l"), 7, 7, `omo bridge: using x\n${WARNING(8, 7)}\n`));
			strictEqual(logged.warn, true);
			ok(logged.lines.includes(`[경고] 브리지 로그  마지막 브리지 시작 뒤 스키마 경고 1줄. 마지막: ${WARNING(8, 7)}`), logged.lines.join("\n"));
			const quiet = m.doctorReport(fixture(join(dir, "q"), 7, 7, `${WARNING(8, 7)}\nomo bridge: using x\n`));
			strictEqual(quiet.warn, false);
			ok(quiet.lines.includes("(정보) 브리지 로그: 마지막 브리지 시작 뒤 스키마 경고 없음"), quiet.lines.join("\n"));
		}),
	},
	{
		name: "check-omo lines compare the store with the candidate and the production OMO",
		run: (m) => withTemp((dir) => {
			const agentDir = join(dir, "agent");
			makeStore(agentDir, 8);
			const old = makeOmo(dir, "5.1.19-zgw", workerText(6));
			const cur = makeOmo(dir, "5.1.30-zgw", workerText(7));
			const next = makeOmo(dir, "5.1.40-zgw", workerText(9));
			const behind = m.candidateReport(old, cur, agentDir);
			strictEqual(behind.lines[0], `thread gateway 스키마: 저장소 스키마 8 (${join(agentDir, "gateway", "gateway.sqlite")}), 후보 5.1.19-zgw 지원 6, 운영 5.1.30-zgw 지원 7`);
			ok(behind.lines[1]!.startsWith("경고: 저장소(스키마 8)가 후보 5.1.19-zgw 지원(6)보다 새롭습니다."), behind.lines.join("\n"));
			ok(behind.lines[2]!.startsWith("경고: 저장소(스키마 8)가 운영 OMO 5.1.30-zgw 지원(7)보다 새롭습니다."), behind.lines.join("\n"));
			strictEqual(behind.lines.length, 3);
			deepStrictEqual(behind.data.candidate, { label: "5.1.19-zgw", supported: 6, error: null });
			const ahead = m.candidateReport(next, old, join(dir, "fresh"));
			strictEqual(ahead.lines.length, 2, ahead.lines.join("\n"));
			ok(ahead.lines[0]!.includes("저장소 없음"), ahead.lines.join("\n"));
			ok(ahead.lines[1]!.startsWith("주의: 후보는 스키마를 9까지 올립니다."), ahead.lines.join("\n"));
			const equal = m.candidateReport(cur, cur, join(dir, "fresh"));
			strictEqual(equal.lines.length, 1, equal.lines.join("\n"));
			const unpinned = m.candidateReport(next, null, agentDir);
			deepStrictEqual(unpinned.lines, [`thread gateway 스키마: 저장소 스키마 8 (${join(agentDir, "gateway", "gateway.sqlite")}), 후보 5.1.40-zgw 지원 9, 운영 고정 없음`]);
			strictEqual(unpinned.data.production, null);
			const broken = m.candidateReport(join(dir, "gone"), cur, agentDir);
			ok(broken.lines[0]!.includes("후보 gone 지원 읽지 못함(ENOENT"), broken.lines.join("\n"));
			strictEqual(broken.lines.length, 2, broken.lines.join("\n"));
		}),
	},
	{
		name: "host compatibility is reported apart from the functional result and a missing store is never an approval",
		run: (m) => withTemp((dir) => {
			const c = m.hostCompatibility;
			strictEqual(c({ state: "ok", version: 10 }, 7), "incompatible");
			strictEqual(c({ state: "ok", version: 10 }, 10), "compatible");
			strictEqual(c({ state: "ok", version: 7 }, 10), "compatible");
			strictEqual(c({ state: "missing" }, 10), "unverified");
			strictEqual(c({ state: "unreadable", reason: "x" }, 10), "unverified");
			strictEqual(c({ state: "ok", version: 7 }, null), "unverified");
			const agentDir = join(dir, "agent");
			makeStore(agentDir, 10);
			const seven = makeOmo(dir, "5.1.44-zgw", workerText(7));
			const ten = makeOmo(dir, "5.1.48-zgw", workerText(10));
			strictEqual(m.candidateReport(seven, null, agentDir).data.compatibility, "incompatible");
			strictEqual(m.candidateReport(ten, seven, agentDir).data.compatibility, "compatible");
			strictEqual(m.candidateReport(seven, null, join(dir, "isolated")).data.compatibility, "unverified");
		}),
	},
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Schema> => await import(join(root, SCRIPT_FILE)) as Schema;
