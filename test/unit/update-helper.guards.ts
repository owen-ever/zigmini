import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ConsentModule from "../../src/consent/consent.ts";
import type * as CliModule from "../../src/update/cli.ts";
import type * as HelperModule from "../../src/update/helper.ts";
import type * as InstallListModule from "../../src/update/install-list.ts";
import { acceptedLicenses } from "../../src/engine/install.ts";
import type * as RequestModule from "../../src/update/request.ts";
import type * as StateModule from "../../src/update/state.ts";
import type * as StrategyModule from "../../src/update/strategy.ts";
import type * as TextModule from "../../src/server-text.ts";
import type * as TargetModule from "../../src/update/target.ts";
import { koreanGuards } from "./update-text.guards.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { setEngineLink } from "../../src/runtime/engine-link.ts";

// Mutation guard tests for plan Todo 23 (update pre-check, helper, rollback, state events, target reading). They take
// the modules as parameters so the mutation run can execute them against a mutated copy of src/. node:assert keeps a
// killed mutant from failing the test. Every system effect (bun, launchctl, health) is a fake; files live in temp dirs.

export interface Modules {
	readonly request: typeof RequestModule;
	readonly helper: typeof HelperModule;
	readonly installList: typeof InstallListModule;
	readonly state: typeof StateModule;
	readonly strategy: typeof StrategyModule;
	readonly target: typeof TargetModule;
	readonly cli: typeof CliModule;
	readonly consent: typeof ConsentModule;
	readonly text: typeof TextModule;
}

type TargetInfo = TargetModule.TargetInfo;
type Probe = HelperModule.Probe;

const NOTICE_1 = { version: 1, text: "안내문 1" };
const NOTICE_2 = { version: 2, text: "안내문 2" };
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const record = (notice: { version: number; text: string }) => ({ noticeVersion: notice.version, noticeSha256: sha(notice.text), acceptedAt: "2026-10-15T00:00:00.000Z", zigminiVersion: "1.0.0" });
/** Bounds every fake wait: a mutant that removes a loop's deadline fails by this throw instead of hanging the run. */
const SLEEP_BUDGET = 200;
const TARGET: TargetInfo = { version: "1.0.1", notice: NOTICE_1, engine: { omo: "5.1.30", threadSchema: 7 }, source: "zigmini@1.0.1" };

function input(over: Partial<RequestModule.PrecheckInput> = {}): RequestModule.PrecheckInput {
	return { kind: "npm", origin: "web", current: { version: "1.0.0", engineOmo: "5.1.30" }, target: TARGET, consent: record(NOTICE_1), pending: null, licenses: [],
		busy: false, force: false, confirmSchema: false, running: false, store: { state: "ok", version: 7 }, globalEngine: null, ...over };
}

function temp(): string {
	// The helper follows the language saved in its home (followHomeLanguage); these guards assert the Korean texts.
	const home = mkdtempSync(join(tmpdir(), "zgw-update-guard-"));
	writeFileSync(join(home, "language"), "ko\n");
	return home;
}

interface Box {
	readonly home: string;
	readonly root: string;
	readonly calls: string[];
	readonly bunInstalls: string[];
	installed: string;
	running: boolean;
	now: number;
	readonly deps: HelperModule.HelperDeps;
}

interface BoxOptions {
	readonly sources?: Readonly<Record<string, string>>;
	readonly broken?: readonly string[];
	readonly packFails?: boolean;
	readonly engineFails?: boolean;
	/** `setup --engine-only` refuses the candidate before selecting it (findings 214-217); omo/current stays. */
	readonly engineRefuses?: boolean;
	readonly restartFails?: boolean;
	readonly rollbackOmo?: string;
	readonly newEngine?: string;
	readonly disconnectedProbes?: number;
	readonly packNoFile?: boolean;
	readonly startFails?: boolean;
	readonly noEngineLink?: boolean;
	/**
	 * Bugs 513/514: keep Bun's global package.json and bun.lock like Bun 1.4.2 does. `bun add -g <tgz>` after a registry
	 * install keeps both dependency lines; `bun add -g zigmini@<v>` while a duplicate list already names <v> exits 0 and
	 * changes nothing. Without this option there is no global list (an install the helper cannot read).
	 */
	readonly list?: { readonly lock: readonly string[]; readonly spec: string; readonly resolved: string };
}

function writeList(folder: string, lock: readonly string[], spec: string, resolved: string): void {
	writeFileSync(join(folder, "package.json"), JSON.stringify({ dependencies: { zigmini: spec } }));
	writeFileSync(join(folder, "bun.lock"), ["{", '  "lockfileVersion": 1,', '  "workspaces": {', '    "": {', '      "dependencies": {',
		...lock.map((line) => `        "zigmini": "${line}",`), "      },", "    },", "  },", '  "packages": {',
		`    "zigmini": ["zigmini@${resolved}", {}, "sha512-x"],`, "  }", "}", ""].join("\n"));
}

/**
 * A fake install: `bun add -g <source>` writes package.json with the source's version, the prev tarball holds the
 * packed version, a version listed in `broken` never answers health, and each sleep moves the clock.
 */
function box(m: Modules, options: BoxOptions = {}): Box {
	const home = temp();
	const global = join(home, "global");
	const root = join(global, "node_modules", "zigmini");
	mkdirSync(root, { recursive: true });
	const list = options.list === undefined ? null : { lock: [...options.list.lock], spec: options.list.spec, resolved: options.list.resolved };
	if (list !== null) writeList(global, list.lock, list.spec, list.resolved);
	mkdirSync(join(home, "data"), { recursive: true });
	mkdirSync(join(home, "omo"), { recursive: true });
	if (!options.noEngineLink) symlinkSync("5.1.19-zgw", join(home, "omo", "current"));
	writeFileSync(join(root, "package.json"), JSON.stringify({ version: "1.0.0" }));
	writeFileSync(join(home, "data", "gateway.sqlite"), "after-update");
	writeFileSync(join(home, "data", "gateway.sqlite-wal"), "wal");
	writeFileSync(join(home, "backup.sqlite"), "before-update");
	let disconnected = options.disconnectedProbes ?? 0;
	let sleeps = 0;
	const b: Box = {
		home, root, calls: [], bunInstalls: [], installed: "1.0.0", running: true, now: 0,
		deps: {
			home, packageRoot: root, bunPath: "/bin/bun", bunInstall: join(home, "bun"), registry: null, dataDir: join(home, "data"), omoCurrent: join(home, "omo", "current"),
			run: async (args, _cwd, env) => {
				b.bunInstalls.push(env.BUN_INSTALL!);
				b.calls.push(args.slice(1).join(" "));
				if (args[1] === "pm") {
					if (options.packFails) return { code: 1, stdout: "", stderr: "pack broke" };
					if (options.packNoFile) return { code: 0, stdout: "", stderr: "" };
					writeFileSync(args[args.indexOf("--filename") + 1]!, b.installed);
					return { code: 0, stdout: "", stderr: "" };
				}
				if (args[1] === "add") {
					const source = args[3]!;
					const file = source.endsWith(".tgz");
					const version = file ? readFileSync(source, "utf8") : options.sources?.[source];
					if (version === undefined) return { code: 1, stdout: "", stderr: `no ${source}` };
					if (list !== null) {
						const spec = file ? source : source.slice("zigmini@".length);
						if (!file && list.lock.length > 1 && list.lock.includes(spec)) return { code: 0, stdout: "", stderr: "" };
						const last = list.lock.at(-1);
						list.lock = file && last !== undefined && !last.endsWith(".tgz") ? [source, last] : [spec];
						list.spec = spec;
						list.resolved = spec;
						writeList(global, list.lock, list.spec, list.resolved);
					}
					b.installed = version;
					writeFileSync(join(root, "package.json"), JSON.stringify({ version }));
					return { code: 0, stdout: "", stderr: "" };
				}
				if (options.engineRefuses) return { code: 1, stdout: "", stderr: "engine_schema_incompatible:store=10,supported=7" };
				if (options.engineFails) return { code: 1, stdout: "", stderr: "engine broke" };
				rmSync(join(home, "omo", "current"), { force: true });
				symlinkSync(options.newEngine ?? "5.1.30-zgw", join(home, "omo", "current"));
				return { code: 0, stdout: "", stderr: "" };
			},
			restart: async (target) => {
				b.calls.push(`restart ${target}`);
				b.running = true;
				return options.restartFails ? "kickstart broke" : null;
			},
			stop: async (target) => {
				b.calls.push(`stop ${target}`);
				b.running = false;
			},
			start: async (target) => {
				b.calls.push(`start ${target}`);
				b.running = true;
				return options.startFails ? "bootstrap broke" : null;
			},
			prepare: async () => {},
			renewSupervisor: async () => null,
			probe: async (): Promise<Probe | null> => {
				if (!b.running || options.broken?.includes(b.installed)) return null;
				const rolledBack = b.installed === "1.0.0" && options.rollbackOmo !== undefined;
				if (b.installed === "1.0.0" && b.calls.includes("start gateway") && disconnected > 0) {
					disconnected--;
					return { status: 200, omo: "disconnected", version: "1.0.0" };
				}
				return { status: 200, omo: rolledBack ? options.rollbackOmo! : "ready", version: b.installed };
			},
			strategy: m.strategy.restartAll,
			sleep: async (ms) => {
				if (++sleeps > SLEEP_BUDGET) throw new Error("sleep budget exceeded: a wait loop did not end");
				b.now += ms;
			},
			now: () => b.now,
			readyWaitMs: 5_000,
		},
	};
	return b;
}

function request(over: Partial<StateModule.UpdateRequest> = {}, home = ""): StateModule.UpdateRequest {
	return { id: "u1", from: "1.0.0", to: "1.0.1", source: "zigmini@1.0.1", noticeChanged: false, engineChanged: false,
		backup: join(home, "backup.sqlite"), origin: "web", requestedAt: "2026-10-15T00:00:00.000Z", ...over };
}

async function withBox(m: Modules, options: BoxOptions, fn: (b: Box) => Promise<void>): Promise<void> {
	const b = box(m, options);
	try {
		await fn(b);
	} finally {
		rmSync(b.home, { recursive: true, force: true });
	}
}

function apiDeps(m: Modules, home: string, over: Partial<RequestModule.UpdateApiDeps> = {}) {
	const snapshots: string[] = [];
	const launched: number[] = [];
	const deps: RequestModule.UpdateApiDeps = {
		kind: "npm", home, backups: join(home, "data", "backups"), current: { version: "1.0.0", engineOmo: "5.1.30" },
		resolve: async () => TARGET, busy: () => false, questions: () => [], helper: async () => "stopped", consent: () => m.consent.readConsent(home), pending: () => m.consent.readPending(home), licenses: () => [],
		store: () => ({ state: "ok", version: 7 }), globalEngine: () => null,
		snapshot: (path) => { snapshots.push(path); writeFileSync(path, "copy"); },
		launch: async () => { launched.push(1); return null; },
		now: () => new Date("2026-10-15T12:00:00.000Z"), ...over,
	};
	return { deps, snapshots, launched };
}

/** The record of an update that succeeded; its helper may still end the old engine. */
function finishedUpdate(m: Modules, home: string): StateModule.UpdateState {
	const at = "2026-10-15T11:00:00.000Z";
	const done: StateModule.UpdateState = { id: "u-last", from: "0.9.0", to: "1.0.0", phase: "done", at,
		result: { ok: true, from: "0.9.0", to: "1.0.0", rolledBack: false, logPath: "", message: "done", omo: "ready", finishedAt: at } };
	m.state.writeState(home, done);
	return done;
}

/** A home with the current notice agreed to, so a plain request is accepted. */
async function withHome(m: Modules, fn: (home: string) => Promise<void>): Promise<void> {
	const home = temp();
	try {
		m.consent.writeConsent(home, record(NOTICE_1));
		await fn(home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

/** A target lookup that stays open until the guard releases it: the time a first request spends resolving. */
function heldResolve() {
	const held = Promise.withResolvers<TargetInfo>();
	return { resolve: () => held.promise, release: held.resolve };
}

function savedRequest(m: Modules, home: string): StateModule.UpdateRequest | null {
	return m.state.parseRequest(JSON.parse(readFileSync(join(home, "update", "request.json"), "utf8")));
}

const KO_GUARDS: readonly Guard<Modules>[] = [
	{ name: "precheck-passes-a-plain-update-and-reports-what-changed", run: (m) => {
		deepStrictEqual(m.request.precheck(input()), { ok: true, noticeChanged: false, engineChanged: false });
		deepStrictEqual(m.request.precheck(input({ current: { version: "1.0.0", engineOmo: "5.1.19" }, store: { state: "ok", version: 7 } })), { ok: true, noticeChanged: false, engineChanged: true });
		deepStrictEqual(m.request.precheck(input({ target: { ...TARGET, engine: null } })), { ok: true, noticeChanged: false, engineChanged: false });
	} },
	{ name: "precheck-refuses-checkout-running-and-same-version-in-that-order", run: (m) => {
		const code = (over: Partial<RequestModule.PrecheckInput>) => { const r = m.request.precheck(input(over)); return r.ok ? "ok" : r.code; };
		strictEqual(code({ kind: "checkout", running: true }), "not_updatable");
		strictEqual(code({ running: true, current: { version: "1.0.1", engineOmo: "5.1.30" } }), "in_progress");
		strictEqual(code({ current: { version: "1.0.1", engineOmo: "5.1.30" }, busy: true }), "same_version");
	} },
	{ name: "a-busy-gateway-answers-409-unless-forced", run: (m) => {
		const busy = m.request.precheck(input({ busy: true }));
		ok(!busy.ok);
		strictEqual(busy.code, "busy");
		strictEqual(busy.message, "진행 중인 턴이 끊깁니다");
		deepStrictEqual(m.request.precheck(input({ busy: true, force: true })), { ok: true, noticeChanged: false, engineChanged: false });
	} },
	{ name: "a-new-notice-needs-a-matching-pending-consent-and-the-app-is-sent-to-the-mac", run: (m) => {
		const target = { ...TARGET, notice: NOTICE_2 };
		const web = m.request.precheck(input({ target }));
		ok(!web.ok);
		strictEqual(web.code, "consent_required");
		deepStrictEqual(web.notice, NOTICE_2);
		const app = m.request.precheck(input({ target, origin: "app", pending: record(NOTICE_2) }));
		ok(!app.ok);
		strictEqual(app.code, "consent_on_mac");
		strictEqual(app.message, "맥에서 새 권한 안내에 동의해야 합니다");
		deepStrictEqual(m.request.precheck(input({ target, pending: record(NOTICE_2) })), { ok: true, noticeChanged: true, engineChanged: false });
		deepStrictEqual(m.request.precheck(input({ target, origin: "cli", consent: null, pending: record(NOTICE_2) })), { ok: true, noticeChanged: true, engineChanged: false });
		const stalePending = m.request.precheck(input({ target, pending: { ...record(NOTICE_2), noticeSha256: sha("다른 글") } }));
		strictEqual(stalePending.ok ? "ok" : stalePending.code, "consent_required");
		const oldPending = m.request.precheck(input({ target, pending: record(NOTICE_1) }));
		strictEqual(oldPending.ok ? "ok" : oldPending.code, "consent_required");
		deepStrictEqual(m.request.precheck(input({ origin: "app" })), { ok: true, noticeChanged: false, engineChanged: false });
	} },
	{ name: "bug-983-a-new-engine-with-another-license-needs-the-consent-to-that-text-before-the-update", run: (m) => {
		const license = { sha256: sha("새 라이선스"), text: "새 라이선스" };
		const asks = { target: { ...TARGET, license }, current: { version: "1.0.0", engineOmo: "5.1.19" }, licenses: [sha("옛 라이선스")] };
		const web = m.request.precheck(input(asks));
		ok(!web.ok);
		deepStrictEqual([web.code, web.license], ["license_required", license]);
		const app = m.request.precheck(input({ ...asks, origin: "app" }));
		ok(!app.ok);
		deepStrictEqual([app.code, app.license, app.message.startsWith("맥에서")], ["license_required", undefined, true]);
		for (const over of [{ licenses: [sha("옛 라이선스"), license.sha256] }, { target: TARGET }]) {
			deepStrictEqual(m.request.precheck(input({ ...asks, ...over })), { ok: true, noticeChanged: false, engineChanged: true });
		}
		// The engine stays, so its installer, which would stop, does not run.
		deepStrictEqual(m.request.precheck(input({ ...asks, current: input().current })), { ok: true, noticeChanged: false, engineChanged: false });
	} },
	{ name: "bug-983-the-consent-to-a-license-counts-for-the-text-that-was-shown-and-a-refusal-changes-nothing", run: (m) => withHome(m, async (home) => {
		const license = { sha256: sha("새 라이선스"), text: "새 라이선스" };
		const target = { ...TARGET, license };
		const { deps, launched } = apiDeps(m, home, { resolve: async () => target, current: { version: "1.0.0", engineOmo: "5.1.19" }, licenses: () => acceptedLicenses(home) });
		const answer = (body: Record<string, unknown>) => m.request.acceptUpdateConsent({ version: "1.0.1", answer: "동의", ...body }, deps);
		const asked = await m.request.requestUpdate({ version: "1.0.1" }, "web", deps);
		deepStrictEqual([asked.status, (asked.body as { code: string }).code, launched.length], [409, "license_required", 0]);
		for (const [body, status, code] of [
			[{ licenseSha256: license.sha256, answer: "아니요" }, 400, "declined"], [{ licenseSha256: sha("다른 글") }, 409, "license_changed"], [{ licenseSha256: 5 }, 400, "bad_request"],
		] as const) {
			const refused = await answer(body);
			deepStrictEqual([refused.status, (refused.body as { code: string }).code], [status, code]);
			strictEqual(existsSync(join(home, "omo")), false);
		}
		strictEqual((await answer({ licenseSha256: license.sha256 })).status, 200);
		strictEqual((await m.request.requestUpdate({ version: "1.0.1" }, "web", deps)).status, 202);
		strictEqual(launched.length, 1);
	}) },
	{ name: "an-engine-change-that-raises-the-shared-schema-needs-confirmation", run: (m) => {
		const engine = { current: { version: "1.0.0", engineOmo: "5.1.19" }, store: { state: "ok", version: 6 } as const };
		const ask = m.request.precheck(input(engine));
		ok(!ask.ok);
		strictEqual(ask.code, "schema_confirm");
		deepStrictEqual(ask.lines, ["이 업데이트는 공유 스키마를 6→7로 올립니다.", "되돌리면 옛 엔진이 공유 폴더를 읽지 못할 수 있습니다"]);
		deepStrictEqual(m.request.precheck(input({ ...engine, confirmSchema: true })), { ok: true, noticeChanged: false, engineChanged: true });
		deepStrictEqual(m.request.precheck(input({ ...engine, store: { state: "missing" } })), { ok: true, noticeChanged: false, engineChanged: true });
		deepStrictEqual(m.request.schemaLines({ ...TARGET, engine: { omo: "9", threadSchema: null } }, { state: "ok", version: 6 }, null),
			["새 엔진이 공유 스키마를 몇으로 올리는지 알 수 없습니다.", "되돌리면 옛 엔진이 공유 폴더를 읽지 못할 수 있습니다"]);
		deepStrictEqual(m.request.schemaLines(TARGET, { state: "ok", version: 6 }, "5.2.0"),
			["이 업데이트는 공유 스키마를 6→7로 올립니다.", "같은 폴더를 쓰는 다른 OMO 5.2.0 버전은 7 스키마를 지원하는지 알 수 없습니다.", "되돌리면 옛 엔진이 공유 폴더를 읽지 못할 수 있습니다"]);
		strictEqual(m.request.schemaLines(TARGET, { state: "ok", version: 7 }, null), null);
	} },
	{ name: "a-store-newer-than-the-target-engine-is-refused-first-and-force-or-confirm-cannot-bypass-it", run: (m) => {
		const old = { target: { ...TARGET, engine: { omo: "5.1.44", revision: 1, threadSchema: 7 } }, store: { state: "ok", version: 10 } as const };
		const code = (over: Partial<RequestModule.PrecheckInput>) => { const r = m.request.precheck(input({ ...old, ...over })); return r.ok ? "ok" : r.code; };
		for (const over of [{}, { force: true }, { confirmSchema: true }, { force: true, confirmSchema: true, busy: true },
			{ current: { version: "1.0.0", engineOmo: "5.1.44", engineRevision: 1 } }, { target: { ...old.target, notice: NOTICE_2 } }] satisfies Partial<RequestModule.PrecheckInput>[]) {
			strictEqual(code(over), "schema_incompatible", JSON.stringify(over));
		}
		const refused = m.request.precheck(input(old));
		ok(!refused.ok);
		deepStrictEqual(refused.lines?.length, 2);
		strictEqual(code({ current: { version: "1.0.1", engineOmo: "5.1.30" } }), "same_version");
		strictEqual(code({ target: { ...TARGET, engine: { omo: "5.1.48", threadSchema: 10 } } }), "ok");
		strictEqual(code({ target: { ...TARGET, engine: { omo: "5.1.48", threadSchema: 11 } }, confirmSchema: true }), "ok");
		strictEqual(code({ target: { ...TARGET, engine: { omo: "x", threadSchema: null } }, confirmSchema: true }), "ok");
		strictEqual(code({ target: { ...TARGET, engine: null } }), "ok");
		strictEqual(code({ store: { state: "missing" } }), "ok");
		strictEqual(code({ store: { state: "unreadable", reason: "x" }, confirmSchema: true }), "ok");
		strictEqual(m.request.schemaRefusal(TARGET, { state: "ok", version: 7 }), null);
		strictEqual(m.request.schemaRefusal(TARGET, { state: "ok", version: 8 })?.code, "schema_incompatible");
	} },
	{ name: "a-forced-incompatible-request-answers-409-before-backup-request-file-or-helper", run: async (m) => {
		const home = temp();
		try {
			m.consent.writeConsent(home, record(NOTICE_1));
			const { deps, snapshots, launched } = apiDeps(m, home, { store: () => ({ state: "ok", version: 10 }) });
			const answer = await m.request.requestUpdate({ version: "1.0.1", force: true, confirmSchema: true }, "web", deps);
			deepStrictEqual([answer.status, (answer.body as { code: string }).code], [409, "schema_incompatible"]);
			deepStrictEqual([snapshots.length, launched.length, m.state.readState(home), existsSync(join(home, "update", "request.json"))], [0, 0, null, false]);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "an-installer-schema-refusal-is-an-untouched-rollback-without-stop-start-or-db-restore", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, engineRefuses: true }, async (b) => {
			const result = await m.helper.runHelper(request({ engineChanged: true }, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack], [false, true]);
			ok(result.message.includes("engine_schema_incompatible:store=10,supported=7"), result.message);
			strictEqual(b.calls.some((call) => /^(stop|start|restart) /.test(call)), false, b.calls.join("\n"));
			strictEqual(readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), "after-update");
			strictEqual(readlinkSync(join(b.home, "omo", "current")), "5.1.19-zgw");
			strictEqual(b.installed, "1.0.0");
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, engineFails: true }, async (b) => {
			const result = await m.helper.runHelper(request({ engineChanged: true }, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, b.installed], [false, true, "1.0.0"]);
			strictEqual(b.calls.some((call) => /^(stop|start|restart) /.test(call)), false, "bug 513: another engine failure is untouched too");
			strictEqual(readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), "after-update");
			strictEqual(readlinkSync(join(b.home, "omo", "current")), "5.1.19-zgw");
		});
	} },
	{ name: "the-update-body-defaults-to-latest-and-rejects-wrong-types", run: (m) => {
		deepStrictEqual(m.request.parseUpdateBody({}), { version: "latest", force: false, confirmSchema: false });
		deepStrictEqual(m.request.parseUpdateBody({ version: "", force: true, confirmSchema: true }), { version: "latest", force: true, confirmSchema: true });
		deepStrictEqual(m.request.parseUpdateBody({ version: "1.0.1" }), { version: "1.0.1", force: false, confirmSchema: false });
		for (const bad of [null, "x", { version: 1 }, { force: "yes" }, { confirmSchema: 1 }]) strictEqual(m.request.parseUpdateBody(bad), null, JSON.stringify(bad));
	} },
	{ name: "an-accepted-request-backs-up-writes-the-request-and-starts-the-helper", run: async (m) => {
		const home = temp();
		try {
			m.consent.writeConsent(home, record(NOTICE_1));
			const { deps, snapshots, launched } = apiDeps(m, home);
			const answer = await m.request.requestUpdate({ version: "1.0.1" }, "web", deps);
			strictEqual(answer.status, 202);
			strictEqual((answer.body as { ok: boolean }).ok, true);
			deepStrictEqual(snapshots, [join(home, "data", "backups", "preupdate-2026-10-15T120000-000Z.sqlite")]);
			strictEqual(launched.length, 1);
			const saved = m.state.parseRequest(JSON.parse(readFileSync(join(home, "update", "request.json"), "utf8")));
			deepStrictEqual(saved, { id: (answer.body as { id: string }).id, from: "1.0.0", to: "1.0.1", source: "zigmini@1.0.1", noticeChanged: false, engineChanged: false,
				backup: snapshots[0], origin: "web", requestedAt: "2026-10-15T12:00:00.000Z" });
			strictEqual(m.state.readState(home)?.phase, "queued");
			const again = await m.request.requestUpdate({ version: "1.0.1" }, "web", deps);
			strictEqual(again.status, 409);
			strictEqual((again.body as { code: string }).code, "in_progress");
			strictEqual(launched.length, 1);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "a-refused-request-and-a-failed-launch-leave-no-update", run: async (m) => {
		const home = temp();
		try {
			m.consent.writeConsent(home, record(NOTICE_1));
			const busy = apiDeps(m, home, { busy: () => true });
			const refused = await m.request.requestUpdate({}, "web", busy.deps);
			strictEqual(refused.status, 409);
			strictEqual((refused.body as { code: string }).code, "busy");
			deepStrictEqual(busy.snapshots, []);
			strictEqual(existsSync(join(home, "update", "request.json")), false);
			strictEqual((await m.request.requestUpdate({}, "web", apiDeps(m, home, { kind: "checkout" }).deps)).status, 409);
			deepStrictEqual((await m.request.requestUpdate({ force: 1 }, "web", busy.deps)).body, { ok: false, code: "bad_request", message: "본문은 { version?, force?, confirmSchema? } 입니다" });
			const checkout = await m.request.requestUpdate({}, "web", apiDeps(m, home, { kind: "checkout", resolve: async () => { throw new Error("no lookup for a checkout"); } }).deps);
			deepStrictEqual([checkout.status, (checkout.body as { code: string }).code], [409, "not_updatable"]);
			const noBackup = apiDeps(m, home, { snapshot: () => { throw new Error("disk full"); } });
			const failedBackup = await m.request.requestUpdate({}, "web", noBackup.deps);
			deepStrictEqual(failedBackup, { status: 500, body: { ok: false, code: "backup_failed", message: "DB 백업 실패: disk full" } });
			deepStrictEqual(noBackup.launched, []);
			strictEqual(existsSync(join(home, "update", "request.json")), false);
			const gone = await m.request.requestUpdate({}, "web", apiDeps(m, home, { resolve: async () => { throw new m.target.TargetError("레지스트리 HTTP 500"); } }).deps);
			deepStrictEqual(gone, { status: 502, body: { ok: false, code: "target_unavailable", message: "레지스트리 HTTP 500" } });
			const broken = await m.request.requestUpdate({}, "web", apiDeps(m, home, { launch: async () => "launchctl 5" }).deps);
			deepStrictEqual(broken, { status: 500, body: { ok: false, code: "helper_failed", message: "업데이트 도우미를 시작하지 못했습니다: launchctl 5" } });
			const state = m.state.readState(home);
			strictEqual(state, null);
			deepStrictEqual(readdirSync(join(home, "update")), []);
			deepStrictEqual(readdirSync(busy.deps.backups), []);
			strictEqual(m.state.updateRunning(state, Date.parse("2026-10-15T12:00:00.000Z")), false);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	...["launch", "throw", "snapshot", "request.json", "state.json", "leftover", "previous-mac", "previous-pc"].map((failure): Guard<Modules> => ({
		name: `bug-837-restore-the-exact-records-after-${failure}`,
		run: (m) => withHome(m, async (home) => {
			const dir = m.state.updateDir(home);
			const last = finishedUpdate(m, home);
			const state = join(dir, "state.json");
			const request = join(dir, "request.json");
			writeFileSync(request, ` {"id":"${last.id}", "extra":42}\r\n`);
			if (failure === "leftover") rmSync(state);
			else writeFileSync(state, `\t${JSON.stringify(last)}\r\n`);
			const records = () => readdirSync(dir).sort().map((file) => [file, readFileSync(join(dir, file))]);
			const before = records();
			const previous = failure.startsWith("previous");
			let job: StateModule.HelperJob = "stopped";
			const { deps, launched } = apiDeps(m, home, {
				helper: async () => job,
				snapshot: (path) => {
					writeFileSync(path, "partial");
					if (failure === "snapshot") throw new Error("disk full");
				},
				launch: async () => {
					launched.push(1);
					if (failure === "throw") throw new Error("offline");
					if (previous) {
						job = "running";
						return failure === "previous-pc" ? "supervisor_request_409_already_running" : "이전 업데이트의 도우미가 아직 돌고 있어(pid 42) 그대로 두었습니다";
					}
					return "offline";
				},
			});
			mkdirSync(deps.backups, { recursive: true });
			writeFileSync(join(deps.backups, "preupdate-old.sqlite"), "keep");
			const blocked = failure.endsWith(".json");
			if (blocked) mkdirSync(join(dir, `${failure}.tmp`));
			const answer = await m.request.requestUpdate({}, "web", deps);
			strictEqual(answer.status, previous ? 409 : 500);
			strictEqual(launched.length, blocked || failure === "snapshot" ? 0 : 1);
			if (previous) deepStrictEqual(answer.body, { ok: false, code: "in_progress", message: m.text.say(m.request.DRAINING_MESSAGE) });
			else if (launched.length) deepStrictEqual(answer.body, { ok: false, code: "helper_failed", message: "업데이트 도우미를 시작하지 못했습니다: offline" });
			if (blocked) rmSync(join(dir, `${failure}.tmp`), { recursive: true });
			deepStrictEqual(records(), before);
			deepStrictEqual(readdirSync(deps.backups), ["preupdate-old.sqlite"]);
			strictEqual(readFileSync(join(deps.backups, "preupdate-old.sqlite"), "utf8"), "keep");
		}),
	})),
	{ name: "bug-837-the-records-come-back-although-the-copy-cannot-be-removed", run: (m) => withHome(m, async (home) => {
		finishedUpdate(m, home);
		const dir = m.state.updateDir(home);
		writeFileSync(join(dir, "request.json"), "{\"id\":\"before\"}");
		const records = () => readdirSync(dir).sort().map((file) => [file, readFileSync(join(dir, file), "utf8")]);
		const before = records();
		const { deps } = apiDeps(m, home, { snapshot: (path) => { mkdirSync(path); }, launch: async () => "offline" });
		await rejects(m.request.requestUpdate({}, "web", deps));
		deepStrictEqual(records(), before);
	}) },
	{ name: "bug-837-a-record-that-cannot-be-read-is-left-alone-and-not-taken-for-missing", run: (m) => withHome(m, async (home) => {
		finishedUpdate(m, home);
		const state = join(m.state.updateDir(home), "state.json");
		const bytes = readFileSync(state);
		chmodSync(state, 0);
		try {
			const { deps, launched } = apiDeps(m, home, { launch: async () => "offline" });
			strictEqual((await m.request.requestUpdate({}, "web", deps)).status, 500);
			deepStrictEqual([launched, readdirSync(deps.backups), readdirSync(m.state.updateDir(home))], [[], [], ["state.json"]]);
		} finally {
			chmodSync(state, 0o600);
		}
		deepStrictEqual(readFileSync(state), bytes);
	}) },
	{ name: "bug-837-vacuum-into-preserves-an-existing-copy-on-a-clock-collision", run: (m) => withHome(m, async (home) => {
		const db = new Database(":memory:");
		try {
			db.exec("CREATE TABLE marker AS SELECT 42 AS value");
			const { deps } = apiDeps(m, home, { snapshot: (path) => { db.query("VACUUM INTO ?").run(path); } });
			strictEqual((await m.request.requestUpdate({}, "web", deps)).status, 202);
			const { backup } = savedRequest(m, home)!;
			const bytes = readFileSync(backup);
			ok(bytes.length > 0);
			finishedUpdate(m, home);
			strictEqual((await m.request.requestUpdate({}, "web", deps)).status, 500);
			deepStrictEqual(readFileSync(backup), bytes);
		} finally {
			db.close();
		}
	}) },
	{ name: "bug-837-a-withdrawn-queue-is-never-announced-and-a-retry-is", run: (m) => withHome(m, async (home) => {
		const last = finishedUpdate(m, home);
		const now = () => Date.parse(last.at);
		const events: string[] = [];
		const read = () => m.state.readState(home, "client");
		const watcher = new m.state.UpdateWatcher({ read, now, startedAt: now(), publish: (e) => events.push(e.type) });
		watcher.tick();
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<string>();
		const checking = Promise.withResolvers<void>();
		const stopped = Promise.withResolvers<StateModule.HelperJob>();
		let launching = false;
		const first = apiDeps(m, home, {
			launch: () => { launching = true; entered.resolve(); return release.promise; },
			helper: async () => {
				if (!launching) return "stopped";
				checking.resolve();
				return stopped.promise;
			},
		});
		const retry = apiDeps(m, home, { now: () => new Date("2026-10-15T13:00:00.000Z") });
		const ask = () => m.request.requestUpdate({}, "cli", retry.deps);
		const refused = { status: 409, body: { ok: false, code: "in_progress", message: "업데이트가 이미 진행 중입니다" } };
		const pending = m.request.requestUpdate({}, "web", first.deps);
		await Promise.race([entered.promise, pending]);
		watcher.tick();
		const visible = read();
		const during = await ask();
		release.resolve("offline");
		await Promise.race([checking.promise, pending]);
		const checkingAnswer = await ask();
		stopped.resolve("stopped");
		strictEqual((await pending).status, 500);
		watcher.tick();
		deepStrictEqual([visible, events], [null, ["update.result"]]);
		deepStrictEqual([during, checkingAnswer, retry.snapshots], [refused, refused, []]);
		strictEqual((await ask()).status, 202);
		watcher.tick();
		watcher.tick();
		deepStrictEqual(events, ["update.result", "update.progress"]);
	}) },
	...["running", "unknown", "pack", "done"].map((signal): Guard<Modules> => ({
		name: `bug-837-keep-the-handoff-after-a-lost-reply-${signal}`,
		run: (m) => withHome(m, async (home) => {
			const last = finishedUpdate(m, home);
			let job: StateModule.HelperJob = "stopped";
			const { deps, snapshots } = apiDeps(m, home, {
				helper: async () => job,
				launch: async () => {
					const queued = m.state.readState(home)!;
					if (signal === "running" || signal === "unknown") job = signal;
					else if (signal === "pack") m.state.writeState(home, { ...queued, phase: "pack" });
					else m.state.writeState(home, { ...queued, phase: "done", result: last.result });
					return "response lost";
				},
			});
			const answer = await m.request.requestUpdate({}, "web", deps);
			const saved = savedRequest(m, home)!;
			const state = m.state.readState(home)!;
			deepStrictEqual([saved.id, state.phase, state.result, readFileSync(snapshots[0]!, "utf8")],
				[state.id, job === "stopped" ? signal : "queued", signal === "done" ? last.result : null, "copy"]);
			if (signal === "unknown") deepStrictEqual(answer, { status: 500, body: { ok: false, code: "helper_failed", message: "업데이트 도우미를 시작하지 못했습니다: response lost" } });
			else deepStrictEqual(answer, { status: 202, body: { ok: true, id: saved.id, from: saved.from, to: saved.to } });
		}),
	})),
	{ name: "consent-for-an-update-is-written-pending-only-for-the-exact-word-and-version", run: async (m) => {
		const home = temp();
		try {
			const deps = apiDeps(m, home, { resolve: async () => ({ ...TARGET, notice: NOTICE_2 }) }).deps;
			deepStrictEqual(await m.request.acceptUpdateConsent({ version: "1.0.1", noticeVersion: 2, answer: "네" }, deps), { status: 400, body: { ok: false, code: "declined", message: "동의하지 않아 업데이트하지 않습니다" } });
			deepStrictEqual(await m.request.acceptUpdateConsent({ version: "1.0.1", noticeVersion: 1, answer: "동의" }, deps), { status: 409, body: { ok: false, code: "notice_changed", message: "권한 안내문이 그사이 바뀌었습니다. 다시 확인하세요" } });
			deepStrictEqual(await m.request.acceptUpdateConsent({ version: "1.0.1", answer: "동의" }, deps), { status: 400, body: { ok: false, code: "bad_request", message: "본문은 { version, noticeVersion 또는 licenseSha256, answer } 입니다" } });
			deepStrictEqual(await m.request.acceptUpdateConsent({ version: "1.0.1", noticeVersion: 2, answer: "동의" }, { ...deps, resolve: async () => { throw new Error("레지스트리 HTTP 503"); } }),
				{ status: 502, body: { ok: false, code: "target_unavailable", message: "레지스트리 HTTP 503" } });
			strictEqual(m.consent.readPending(home), null);
			deepStrictEqual(await m.request.acceptUpdateConsent({ version: "1.0.1", noticeVersion: 2, answer: "동의" }, deps), { status: 200, body: { ok: true } });
			deepStrictEqual(m.consent.readPending(home), { ...record(NOTICE_2), acceptedAt: "2026-10-15T12:00:00.000Z", zigminiVersion: "1.0.1" });
			strictEqual((await m.request.acceptUpdateConsent({ version: "1.0.1", noticeVersion: 2, answer: "동의" }, { ...deps, kind: "checkout" })).status, 409);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "a-successful-update-installs-restarts-waits-ready-and-keeps-the-prev-tarball", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			mkdirSync(join(b.home, "update"));
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, result.omo, result.from, result.to], [true, false, "ready", "1.0.0", "1.0.1"]);
			strictEqual(b.now, 0, "a ready new version is not waited for");
			deepStrictEqual(b.calls, [`pm pack --filename ${join(b.home, "update", "prev-1.0.0.tgz")} --ignore-scripts --quiet`, "add -g zigmini@1.0.1", "restart bridge", "restart gateway"]);
			ok(b.bunInstalls.every((dir) => dir === join(b.home, "bun")));
			strictEqual(readFileSync(join(b.home, "update", "prev-engine"), "utf8"), "5.1.19-zgw\n");
			strictEqual(readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), "after-update");
			const state = m.state.readState(b.home);
			deepStrictEqual([state?.phase, state?.result?.ok], ["done", true]);
			ok(readFileSync(result.logPath, "utf8").includes("단계: health"));
		});
	} },
	{ name: "a-new-version-that-never-gets-ready-is-rolled-back-with-db-package-and-engine", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"] }, async (b) => {
			const result = await m.helper.runHelper(request({ engineChanged: true }, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, result.omo], [false, true, "ready"]);
			strictEqual(b.now, 5000, "only the new version's ready wait (5 s) takes time: the stop and the old version answer at once");
			strictEqual(b.installed, "1.0.0");
			strictEqual(readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), "before-update");
			strictEqual(existsSync(join(b.home, "data", "gateway.sqlite-wal")), false);
			strictEqual(readlinkSync(join(b.home, "omo", "current")), "5.1.19-zgw");
			deepStrictEqual(b.calls.slice(-5), ["stop gateway", "stop bridge", `add -g ${join(b.home, "update", "prev-1.0.0.tgz")}`, "start bridge", "start gateway"]);
			ok(result.message.includes("1.0.0 버전으로 되돌렸습니다"));
			ok(result.message.includes("업데이트 전 백업 뒤에 생긴 기록(대화 등)은 없어졌을 수 있습니다."));
			ok(result.message.includes("5초 안에 준비되지 않았습니다"));
			strictEqual(m.state.readState(b.home)?.result?.rolledBack, true);
		});
	} },
	{ name: "a-failed-update-to-an-engine-with-a-version-of-its-own-goes-back-to-the-old-engine-folder", run: async (m) => {
		for (const old of ["5.1.188-zgw", "5.1.79-zgw.24"]) {
			await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"], newEngine: "0.0.1-beta" }, async (b) => {
				const current = join(b.home, "omo", "current");
				setEngineLink(current, old);
				const restart = b.deps.restart, seen: (string | null)[] = [];
				const result = await m.helper.runHelper(request({ engineChanged: true }, b.home), { ...b.deps, restart: async (target) => {
					seen.push(m.helper.engineLink(current));
					return await restart(target);
				} });
				deepStrictEqual([result.ok, result.rolledBack, seen[0], m.helper.engineLink(current)], [false, true, "0.0.1-beta", old]);
			});
		}
	} },
	{ name: "bug-706-a-request-that-runs-again-or-days-late-is-rolled-back-without-putting-its-old-db-backup-back", run: async (m) => {
		const asked = Date.parse(request().requestedAt);
		const rolledBack = async (last: { id: string; phase: StateModule.Phase } | null, late: number) => {
			let found: unknown[] = [];
			await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"] }, async (b) => {
				if (last !== null) m.state.writeState(b.home, { ...last, from: "1.0.0", to: "1.0.1", at: request().requestedAt, result: null });
				b.now = asked + late;
				const result = await m.helper.runHelper(request({}, b.home), b.deps);
				deepStrictEqual([result.ok, result.rolledBack, b.installed, b.calls.slice(-2)], [false, true, "1.0.0", ["start bridge", "start gateway"]], result.message);
				found = [readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), existsSync(join(b.home, "data", "gateway.sqlite-wal")),
					result.message.includes(m.helper.LOST_RECORDS.ko), result.message.includes(m.helper.KEPT_RECORDS.ko), readFileSync(result.logPath, "utf8").includes(request().requestedAt)];
			});
			return found;
		};
		const restored = ["before-update", false, true, false, false];
		const kept = ["after-update", true, false, true, true];
		deepStrictEqual(await rolledBack({ id: "u1", phase: "queued" }, 1_000), restored, "the run the request started");
		deepStrictEqual(await rolledBack({ id: "u1", phase: "queued" }, m.state.STALE_MS - 1), restored, "the gateway still calls this update running");
		deepStrictEqual(await rolledBack({ id: "u0", phase: "restart" }, 1_000), restored, "the state of another request");
		deepStrictEqual(await rolledBack(null, 1_000), restored, "no state yet");
		deepStrictEqual(await rolledBack({ id: "u1", phase: "queued" }, m.state.STALE_MS), kept, "never started, and the gateway went on without it");
		deepStrictEqual(await rolledBack(null, 8 * 24 * 60 * 60_000), kept, "days later");
		for (const phase of ["pack", "install", "consent", "engine", "restart", "health", "rollback"] as const) {
			deepStrictEqual(await rolledBack({ id: "u1", phase }, 1_000), kept, `cut off at ${phase}`);
		}
	} },
	{ name: "improvement-107-limit-the-default-ready-wait-outlasts-a-new-version-that-is-ready-after-150-seconds", run: async (m) => {
		strictEqual(m.helper.READY_WAIT_MS, 600_000);
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const slow = { ...b.deps, readyWaitMs: undefined, probe: async (): Promise<Probe | null> =>
				b.installed === "1.0.1" && b.now < 150_000 ? { status: 200, omo: "connecting", version: "1.0.1" } : await b.deps.probe() };
			const result = await m.helper.runHelper(request({}, b.home), slow);
			deepStrictEqual([result.ok, result.rolledBack, b.installed, b.now], [true, false, "1.0.1", 150_000]);
		});
	} },
	{ name: "consent-is-promoted-before-the-engine-and-restored-on-rollback", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"] }, async (b) => {
			m.consent.writeConsent(b.home, record(NOTICE_1));
			m.consent.writePending(b.home, record(NOTICE_2));
			const before = readFileSync(join(b.home, "consent.json"), "utf8");
			const result = await m.helper.runHelper(request({ noticeChanged: true, engineChanged: true }, b.home), b.deps);
			strictEqual(result.rolledBack, true);
			strictEqual(readFileSync(join(b.home, "consent.json"), "utf8"), before);
			strictEqual(existsSync(join(b.home, "consent.pending.json")), false);
			strictEqual(existsSync(join(b.home, "consent.prev.json")), false);
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			m.consent.writeConsent(b.home, record(NOTICE_1));
			m.consent.writePending(b.home, record(NOTICE_2));
			const result = await m.helper.runHelper(request({ noticeChanged: true }, b.home), b.deps);
			strictEqual(result.ok, true);
			strictEqual(m.consent.readConsent(b.home)?.noticeVersion, 2);
			strictEqual(existsSync(join(b.home, "consent.prev.json")), false);
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			m.consent.writeConsent(b.home, record(NOTICE_1));
			const result = await m.helper.runHelper(request({ noticeChanged: true }, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack], [false, true]);
			ok(result.message.includes("새 권한 안내에 대한 동의 기록이 없습니다"));
			strictEqual(m.consent.readConsent(b.home)?.noticeVersion, 1);
		});
	} },
	{ name: "the-engine-step-runs-only-for-an-engine-change-and-its-failure-rolls-back", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			strictEqual((await m.helper.runHelper(request({ engineChanged: true }, b.home), b.deps)).ok, true);
			ok(b.calls.includes(`${join(b.root, "src/cli/main.ts")} setup --non-interactive --engine-only`));
			strictEqual(readlinkSync(join(b.home, "omo", "current")), "5.1.30-zgw");
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, engineFails: true }, async (b) => {
			const result = await m.helper.runHelper(request({ engineChanged: true }, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack], [false, true]);
			ok(result.message.includes("새 엔진 설치 실패: engine broke"));
			strictEqual(b.installed, "1.0.0");
		});
	} },
	{ name: "install-version-mismatch-and-restart-failure-roll-back", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.2" } }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, b.installed], [false, true, "1.0.0"]);
			ok(result.message.includes("설치된 버전이 1.0.2입니다(기대 1.0.1)"));
			ok(result.message.includes("실행 중인 게이트웨이와 브리지는 다시 시작하지 않았고"), result.message);
			deepStrictEqual(b.calls.filter((call) => /^(stop|start|restart) /.test(call)), [], "bug 513: an install failure restarts nothing");
			strictEqual(readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), "after-update", "bug 513: and restores no DB backup");
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, restartFails: true }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			strictEqual(result.rolledBack, true);
			ok(result.message.includes("bridge 재시작 실패: kickstart broke"));
		});
		await withBox(m, {}, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			strictEqual(result.rolledBack, true);
			ok(result.message.includes("새 버전 설치 실패: no zigmini@1.0.1"));
			strictEqual(b.calls.includes("stop gateway"), false);
		});
	} },
	{ name: "a-failed-pack-stops-before-any-change", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, packFails: true }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack], [false, false]);
			ok(result.message.startsWith("업데이트를 시작하지 못했습니다(바뀐 것 없음): 지금 버전 저장 실패: pack broke"));
			deepStrictEqual(b.calls, [`pm pack --filename ${join(b.home, "update", "prev-1.0.0.tgz")} --ignore-scripts --quiet`]);
			strictEqual(readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), "after-update");
		});
	} },
	{ name: "a-pack-that-writes-no-tarball-stops-and-a-failed-restart-of-the-old-version-is-not-a-rollback", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, packNoFile: true }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack], [false, false]);
			strictEqual(b.installed, "1.0.0");
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"], startFails: true }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack], [false, false]);
			ok(result.message.includes("시작: bridge: bootstrap broke"));
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"], noEngineLink: true }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack], [false, true]);
			strictEqual(readFileSync(join(b.home, "update", "prev-engine"), "utf8"), "\n");
			strictEqual(existsSync(join(b.home, "omo", "current")) || readdirSync(join(b.home, "omo")).includes("current"), false, "no engine link is invented");
		});
	} },
	{ name: "a-rollback-onto-an-old-engine-says-to-update-again-when-the-schema-is-too-new", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"], rollbackOmo: "schema_too_new" }, async (b) => {
			const result = await m.helper.runHelper(request({ engineChanged: true }, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, result.omo], [false, true, "schema_too_new"]);
			ok(result.message.endsWith("옛 엔진이 공유 폴더 스키마를 읽지 못해 브리지가 멈췄습니다. 다시 업데이트하세요(새 엔진 필요)."));
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1", "1.0.0"] }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, result.omo], [false, false, null]);
			ok(result.message.includes("이전 버전 1.0.0의 웹이 응답하지 않습니다"));
		});
	} },
	{ name: "the-rollback-waits-until-the-old-bridge-is-ready-again", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"], disconnectedProbes: 3 }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, result.omo], [false, true, "ready"]);
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"], disconnectedProbes: 100 }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, result.omo], [false, true, "disconnected"]);
		});
	} },
	{ name: "state-runs-until-a-result-or-staleness-and-parses-strictly", run: (m) => {
		const at = "2026-10-15T12:00:00.000Z";
		const state = { id: "u1", from: "1.0.0", to: "1.0.1", phase: "install" as const, at, result: null };
		strictEqual(m.state.updateRunning(state, Date.parse(at) + 60_000), true);
		strictEqual(m.state.updateRunning(state, Date.parse(at) + 20 * 60_000), false);
		strictEqual(m.state.updateRunning(null, 0), false);
		strictEqual(m.state.updateRunning({ ...state, result: { ok: true } as never }, Date.parse(at)), false);
		deepStrictEqual(m.state.parseState(state), state);
		strictEqual(m.state.parseState({ ...state, result: { ok: "yes", rolledBack: false } })?.result, null);
		strictEqual(m.state.parseState({ ...state, result: { ok: true, rolledBack: "no" } })?.result, null);
		for (const bad of [null, 5, { ...state, phase: "x" }, { ...state, id: 1 }, { ...state, from: 1 }, { ...state, to: 1 }, { ...state, at: null }]) strictEqual(m.state.parseState(bad), null, JSON.stringify(bad));
		strictEqual(m.state.parseRequest({ ...request(), noticeChanged: "no" }), null);
		strictEqual(m.state.parseRequest({ ...request(), backup: 1 }), null);
		// Work 63902443 (bug 607 sweep): a request file that holds no object reads as no request.
		for (const value of [null, "request", 7]) strictEqual(m.state.parseRequest(value), null);
		deepStrictEqual(m.state.parseRequest(request()), request());
	} },
	{ name: "the-watcher-publishes-each-phase-once-and-a-recent-result-once", run: (m) => {
		let current: StateModule.UpdateState | null = null;
		const published: { type: string; data: unknown }[] = [];
		const startedAt = Date.parse("2026-10-15T12:10:00.000Z");
		const watcher = new m.state.UpdateWatcher({ read: () => current, publish: (e) => published.push({ type: e.type, data: e.data }), now: () => startedAt, startedAt });
		watcher.tick();
		current = { id: "u1", from: "1.0.0", to: "1.0.1", phase: "install", at: "2026-10-15T12:00:00.000Z", result: null };
		watcher.tick();
		watcher.tick();
		current = { ...current, phase: "restart" };
		watcher.tick();
		const result = { ok: true, from: "1.0.0", to: "1.0.1", rolledBack: false, logPath: "/l", message: "m", omo: "ready", finishedAt: "2026-10-15T12:01:00.000Z" };
		current = { ...current, phase: "done", result };
		watcher.tick();
		watcher.tick();
		deepStrictEqual(published as unknown[], [
			{ type: "update.progress", data: { id: "u1", from: "1.0.0", to: "1.0.1", phase: "install", label: "새 버전을 설치하는 중" } },
			{ type: "update.progress", data: { id: "u1", from: "1.0.0", to: "1.0.1", phase: "restart", label: "게이트웨이와 브리지를 다시 시작하는 중" } },
			{ type: "update.result", data: { id: "u1", ...result } },
		]);
		const late = new m.state.UpdateWatcher({ read: () => current, publish: (e) => published.push({ type: e.type, data: e.data }), now: () => 0, startedAt: Date.parse("2026-10-15T12:11:00.001Z") });
		late.tick();
		strictEqual(published.length, 3);
		const edge = new m.state.UpdateWatcher({ read: () => current, publish: (e) => published.push({ type: e.type, data: e.data }), now: () => 0, startedAt: Date.parse("2026-10-15T12:11:00.000Z") });
		edge.tick();
		strictEqual(published.length, 4, "a result exactly 10 minutes old is still announced");
	} },
	{ name: "bug-961-an-update-without-news-for-the-gateways-limit-ends-for-the-clients", run: (m) => withHome(m, async (home) => {
		strictEqual(m.state.clientState(home, 0), null);
		const at = "2026-10-15T12:00:00.000Z";
		const running: StateModule.UpdateState = { id: "u1", from: "1.0.0", to: "1.0.1", phase: "install", at, result: null };
		m.state.writeState(home, running);
		const limit = Date.parse(at) + 20 * 60_000;
		deepStrictEqual(m.state.clientState(home, limit - 1), running);
		deepStrictEqual(m.state.clientState(home, limit), { ...running, result: { ok: false, from: "1.0.0", to: "1.0.1", rolledBack: false,
			logPath: join(home, "update", "update-u1.log"), omo: null, finishedAt: "2026-10-15T12:20:00.000Z",
			message: "업데이트가 진행 소식을 더 보내지 않아 끝났는지 알 수 없습니다. 컴퓨터를 다시 시작한 뒤 버전을 확인해 주세요." } });
		deepStrictEqual(m.state.readState(home), running, "the record itself stays the helper's");
		m.state.writeState(home, { ...running, at: "soon" });
		strictEqual(m.state.clientState(home, limit)?.result?.finishedAt, "1970-01-01T00:20:00.000Z");
		const done = finishedUpdate(m, home);
		deepStrictEqual(m.state.clientState(home, limit), done, "a recorded result stays as it is");
		m.state.writeState(home, { ...running, phase: "queued" });
		m.state.launching.add(home);
		try {
			strictEqual(m.state.clientState(home, limit), null, "a queue that may still be withdrawn is nobody's news");
		} finally {
			m.state.launching.delete(home);
		}
	}) },
	{ name: "bug-961-a-silent-update-that-goes-on-is-told-anew-with-its-step-and-its-real-result", run: (m) => {
		const events: unknown[] = [];
		const running: StateModule.UpdateState = { id: "u1", from: "1.0.0", to: "1.0.1", phase: "install", at: "2026-10-15T12:00:00.000Z", result: null };
		const result = { ok: false, from: "1.0.0", to: "1.0.1", rolledBack: false, logPath: "/l", message: "silent", omo: null, finishedAt: "2026-10-15T12:20:00.000Z" };
		const done = { ...result, ok: true, message: "done" };
		let current = running;
		const watcher = new m.state.UpdateWatcher({ read: () => current, now: () => 0, startedAt: Date.parse(running.at),
			publish: (e) => { const data = e.data as { phase?: string; message?: string }; events.push(data.phase ?? data.message); } });
		for (const next of [running, { ...running, result }, running, { ...running, result: done }]) {
			current = next;
			watcher.tick();
			watcher.tick();
		}
		deepStrictEqual(events, ["install", "silent", "install", "done"]);
	} },
	{ name: "bug-983-the-target-tells-the-license-text-of-its-engine", run: (m) => {
		const pkg = JSON.stringify({ name: "zigmini", version: "1.0.1", zigmini: { permissionNotice: { version: 2, sha256: "x", text: "t" } } });
		deepStrictEqual(m.target.parseTarget(pkg, null, "s", null, "글\n").license, { sha256: sha("글\n"), text: "글\n" });
		strictEqual("license" in m.target.parseTarget(pkg, null, "s", null, null), false);
	} },
	{ name: "the-target-needs-zigmini-a-version-and-a-notice-and-reads-the-engine-pin", run: (m) => {
		const pkg = (over: Record<string, unknown> = {}) => JSON.stringify({ name: "zigmini", version: "1.0.1", zigmini: { permissionNotice: { version: 2, sha256: "x", text: "t" } }, ...over });
		deepStrictEqual(m.target.parseTarget(pkg(), '{"omo":"5.1.30","threadSchema":7}', "s"), { version: "1.0.1", notice: { version: 2, text: "t" }, engine: { omo: "5.1.30", threadSchema: 7 }, source: "s", handoff: false });
		strictEqual(m.target.parseTarget(pkg({ zigmini: { permissionNotice: { version: 2, sha256: "x", text: "t" }, updateStrategies: ["generationHandoff"] } }), null, "s").handoff, true);
		strictEqual(m.target.parseTarget(pkg({ zigmini: { permissionNotice: { version: 2, sha256: "x", text: "t" }, updateStrategies: "generationHandoff" } }), null, "s").handoff, false);
		deepStrictEqual(m.target.parseEnginePin('{"omo":"5.1.30"}'), { omo: "5.1.30", threadSchema: null });
		deepStrictEqual(m.target.parseEnginePin('{"omo":"5.1.30","threadSchema":7.5}'), { omo: "5.1.30", threadSchema: null });
		for (const bad of [null, "{", '{"omo":5}']) strictEqual(m.target.parseEnginePin(bad), null, String(bad));
		const message = (text: string | null) => { try { m.target.parseTarget(text, null, "s"); return "parsed"; } catch (error) { return (error as Error).message; } };
		strictEqual(message(null), "대상 패키지에 package.json이 없습니다");
		strictEqual(message("{"), "대상 패키지의 package.json을 읽지 못했습니다");
		strictEqual(message(pkg({ name: "other" })), "대상 패키지가 zigmini가 아닙니다");
		strictEqual(message(pkg({ version: "../x" })), "대상 패키지의 버전이 올바르지 않습니다");
		strictEqual(message(pkg({ zigmini: {} })), "대상 패키지에 권한 안내문이 없습니다");
		const bytes = new TextEncoder().encode("tarball");
		const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
		strictEqual(m.target.integrityMatches(bytes, integrity), true);
		strictEqual(m.target.integrityMatches(new TextEncoder().encode("other"), integrity), false);
		strictEqual(m.target.integrityMatches(bytes, integrity.replace("sha512-", "sha1-")), false);
		strictEqual(m.target.integrityMatches(bytes, integrity.replace("sha512-", "sha1-xx")), false, "only a sha512 value is accepted");
	} },
	{ name: "the-engine-revision-is-read-only-for-a-target-that-has-an-engine-pin", run: (m) => {
		const pkg = JSON.stringify({ name: "zigmini", version: "1.0.1", zigmini: { permissionNotice: { version: 2, sha256: "x", text: "t" } } });
		const pin = '{"omo":"5.1.48","threadSchema":10}';
		deepStrictEqual(m.target.parseTarget(pkg, pin, "s", '{"revision":2}').engine, { omo: "5.1.48", threadSchema: 10, revision: 2 });
		deepStrictEqual(m.target.parseTarget(pkg, pin, "s", '{"version":"0.0.1-beta","revision":2}').engine, { omo: "5.1.48", threadSchema: 10, version: "0.0.1-beta", revision: 2 });
		strictEqual(m.target.parseTarget(pkg, null, "s", '{"revision":2}').engine, null);
		deepStrictEqual(m.target.parseTarget(pkg, pin, "s", null).engine, { omo: "5.1.48", threadSchema: 10 });
		let thrown: unknown = null;
		try { m.target.parseTarget(pkg, pin, "s", "{"); } catch (error) { thrown = error; }
		ok(thrown instanceof m.target.TargetError, String(thrown));
	} },
	{ name: "resolveTarget-uses-the-local-source-or-a-verified-registry-download", run: async (m) => {
		const dir = temp();
		try {
			const entries: Record<string, string> = { "package/package.json": JSON.stringify({ name: "zigmini", version: "1.0.1", zigmini: { permissionNotice: NOTICE_2 } }), "package/src/engine/compat.json": '{"omo":"5.1.30","threadSchema":7}' };
			const readEntry = (_tgz: string, entry: string) => entries[entry] ?? null;
			const local = await m.target.resolveTarget("latest", { env: { ZIGMINI_UPDATE_SOURCE: "/q/n1.tgz" }, fetch: (() => { throw new Error("no fetch"); }) as never, readEntry, dir });
			deepStrictEqual([local.version, local.source, local.notice.version], ["1.0.1", "/q/n1.tgz", 2]);
			const mismatch = await m.target.resolveTarget("1.0.2", { env: { ZIGMINI_UPDATE_SOURCE: "/q/n1.tgz" }, fetch: (() => null) as never, readEntry, dir }).then(() => "ok", (e: Error) => e.message);
			strictEqual(mismatch, "ZIGMINI_UPDATE_SOURCE의 1.0.1 버전이 요청한 1.0.2 버전과 다릅니다");
			const bytes = new TextEncoder().encode("tgz-bytes");
			const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
			const doc = { "dist-tags": { latest: "1.0.1" }, versions: { "1.0.1": { dist: { tarball: "http://r/zigmini-1.0.1.tgz", integrity } } } };
			const urls: string[] = [];
			const fetcher = (async (url: string) => { urls.push(String(url)); return String(url).endsWith(".tgz") ? new Response(bytes) : Response.json(doc); }) as unknown as typeof fetch;
			const remote = await m.target.resolveTarget("latest", { env: { ZIGMINI_REGISTRY_URL: "http://r" }, fetch: fetcher, readEntry, dir });
			deepStrictEqual([remote.version, remote.source], ["1.0.1", "zigmini@1.0.1"]);
			deepStrictEqual(urls, ["http://r/zigmini", "http://r/zigmini-1.0.1.tgz"]);
			strictEqual(readFileSync(join(dir, "target-1.0.1.tgz"), "utf8"), "tgz-bytes");
			const tampered = { ...doc, versions: { "1.0.1": { dist: { tarball: "http://r/zigmini-1.0.1.tgz", integrity: `sha512-${createHash("sha512").update("x").digest("base64")}` } } } };
			const bad = await m.target.resolveTarget("1.0.1", { env: { ZIGMINI_REGISTRY_URL: "http://r" }, fetch: (async (url: string) => String(url).endsWith(".tgz") ? new Response(bytes) : Response.json(tampered)) as never, readEntry, dir }).then(() => "ok", (e: Error) => e.message);
			strictEqual(bad, "1.0.1 패키지의 무결성 값이 맞지 않습니다");
			const missing = await m.target.resolveTarget("2.0.0", { env: { ZIGMINI_REGISTRY_URL: "http://r" }, fetch: fetcher, readEntry, dir }).then(() => "ok", (e: Error) => e.message);
			strictEqual(missing, "레지스트리에 2.0.0 버전이 없습니다");
			const notVersion = await m.target.resolveTarget("../../x", { env: {}, fetch: fetcher, readEntry, dir }).then(() => "ok", (e: Error) => e.message);
			strictEqual(notVersion, "버전 형식이 아닙니다: ../../x");
			const down = await m.target.resolveTarget("latest", { env: { ZIGMINI_REGISTRY_URL: "http://r" }, fetch: (async () => new Response("x", { status: 500 })) as never, readEntry, dir }).then(() => "ok", (e: Error) => e.message);
			strictEqual(down, "레지스트리 HTTP 500");
			const reg = (body: unknown, tgz: Response = new Response(bytes)) => (async (url: string) => String(url).endsWith(".tgz") ? tgz : Response.json(body)) as unknown as typeof fetch;
			const fail = (requested: string, fetcher: typeof fetch, entry = readEntry) => m.target.resolveTarget(requested, { env: { ZIGMINI_REGISTRY_URL: "http://r" }, fetch: fetcher, readEntry: entry, dir }).then(() => "ok", (e: Error) => e.message);
			strictEqual(await fail("latest", reg({ versions: doc.versions })), "레지스트리에 latest 버전이 없습니다");
			strictEqual(await fail("latest", reg({ ...doc, "dist-tags": { latest: "../x" } })), "레지스트리에 latest 버전이 없습니다");
			strictEqual(await fail("1.0.1", reg(doc, new Response("gone", { status: 404 }))), "1.0.1 패키지를 받지 못했습니다");
			const other = (_tgz: string, entry: string) => entry === "package/package.json" ? JSON.stringify({ name: "zigmini", version: "1.0.2", zigmini: { permissionNotice: NOTICE_2 } }) : null;
			strictEqual(await fail("1.0.1", reg(doc), other), "받은 패키지의 1.0.2 버전이 요청한 1.0.1 버전과 다릅니다");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "a-handoff-that-stopped-the-bridge-to-put-the-engine-store-back-says-so-and-one-that-did-not-says-nothing-was-restarted", run: async (m) => {
		const told = async (over: { readonly bridgeStopped?: true }) => {
			let message = "";
			await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
				const deps = { ...b.deps, strategy: { name: "handoff", run: async () => ({ untouched: true as const, message: "unhealthy", ...over }) } };
				message = (await m.helper.runHelper(request({}, b.home), deps)).message;
			});
			ok(message.includes("1.0.0"), message);
			return [/bridge was stopped|브리지를 멈췄고/.test(message), /bridge were not restarted|브리지는 다시 시작하지 않았고/.test(message)];
		};
		deepStrictEqual([await told({ bridgeStopped: true }), await told({})], [[true, false], [false, true]]);
	} },
	{ name: "improvement-77-a-handoff-that-failed-before-any-restart-only-reinstalls-the-old-package", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const deps = { ...b.deps, strategy: { name: "handoff", run: async () => ({ untouched: true as const, message: "new generation unhealthy" }) } };
			const result = await m.helper.runHelper(request({}, b.home), deps);
			strictEqual(result.ok, false);
			strictEqual(result.rolledBack, true);
			ok(result.message.includes("new generation unhealthy"));
			ok(result.message.includes("1.0.0"));
			strictEqual(b.installed, "1.0.0");
			deepStrictEqual(b.calls.filter((call) => /^(stop|start|restart) /.test(call)), []);
			strictEqual(readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), "after-update");
			strictEqual(existsSync(join(b.home, "data", "gateway.sqlite-wal")), true);
			strictEqual(m.helper.engineLink(join(b.home, "omo", "current")), "5.1.19-zgw");
			strictEqual(m.state.readState(b.home)?.result?.ok, false);
		});
	} },
	{ name: "bug-704-when-main-failed-on-the-new-engine-only-the-gateway-goes-back-and-its-records-stay", run: async (m) => {
		const write = (path: string, sql: string) => {
			rmSync(path, { force: true });
			const db = new Database(path);
			db.exec(sql);
			db.close();
		};
		const names = (path: string) => {
			const db = new Database(path, { readonly: true });
			try {
				return db.query<{ name: string }, []>("SELECT name FROM t ORDER BY name").all().map((row) => row.name);
			} finally {
				db.close();
			}
		};
		const table = "CREATE TABLE t (name TEXT);";
		for (const [changed, engineKept] of [[false, true], [true, true], [true, false]] as const) {
			await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
				const live = join(b.home, "data", "gateway.sqlite");
				rmSync(`${live}-wal`);
				write(join(b.home, "backup.sqlite"), `${table} INSERT INTO t VALUES ('before')`);
				write(live, `${table} INSERT INTO t VALUES ('before'), ('since');${changed ? " CREATE UNIQUE INDEX one ON t (name);" : ""}`);
				const deps = { ...b.deps, strategy: { name: "handoff", run: async () => ({ served: true as const, engineKept, message: "main_model_changed" }) } };
				const result = await m.helper.runHelper(request({}, b.home), deps);
				deepStrictEqual([result.ok, result.rolledBack, b.installed], [false, true, "1.0.0"], result.message);
				deepStrictEqual(b.calls.filter((call) => /^(stop|start|restart) /.test(call)), engineKept ? ["stop gateway", "start gateway"] : ["stop gateway", "stop bridge", "start bridge", "start gateway"]);
				deepStrictEqual(names(live), ["before", "since"]);
				for (const text of ["main_model_changed", m.helper.RECORDS_STAY.ko]) ok(result.message.includes(text), result.message);
				strictEqual(result.message.includes(m.helper.ENGINE_KEPT.ko), engineKept);
				strictEqual(result.message.includes(m.helper.LOST_RECORDS.ko), false);
			});
		}
		// An old request (bug 706) keeps the DB, but the old version must still find the tables it knows.
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const live = join(b.home, "data", "gateway.sqlite");
			rmSync(`${live}-wal`);
			write(join(b.home, "backup.sqlite"), `${table} INSERT INTO t VALUES ('before')`);
			write(live, `${table} INSERT INTO t VALUES ('before'), ('since'); CREATE UNIQUE INDEX one ON t (name);`);
			const deps = { ...b.deps, strategy: { name: "handoff", run: async () => ({ served: true as const, engineKept: true, message: "x" }) } };
			const result = await m.helper.runHelper(request({ requestedAt: new Date(b.now - 86_400_000).toISOString() }, b.home), deps);
			deepStrictEqual([result.rolledBack, names(live), result.message.includes(m.helper.RECORDS_STAY.ko)], [true, ["before", "since"], true], result.message);
			const db = new Database(live, { readonly: true });
			deepStrictEqual(db.query("SELECT name FROM sqlite_master WHERE type = 'index'").all(), []);
			db.close();
		});
		// The same when the handoff succeeded and the new version stopped working after it; a plain restart served nobody before that.
		for (const [name, stays] of [["generationHandoff", true], ["restart-all", false]] as const) {
			await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
				const live = join(b.home, "data", "gateway.sqlite");
				rmSync(`${live}-wal`);
				write(join(b.home, "backup.sqlite"), `${table} INSERT INTO t VALUES ('before')`);
				write(live, `${table} INSERT INTO t VALUES ('before'), ('since');`);
				const probe = async () => b.installed === "1.0.1" ? { status: 200, omo: "starting", version: "1.0.1" } : b.deps.probe();
				const result = await m.helper.runHelper(request({}, b.home), { ...b.deps, probe, strategy: { name, run: async () => null } });
				deepStrictEqual([result.ok, result.rolledBack, names(live)], [false, true, stays ? ["before", "since"] : ["before"]], result.message);
				strictEqual(result.message.includes(m.helper.LOST_RECORDS.ko), !stays);
			});
		}
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const deps = { ...b.deps, strategy: { name: "handoff", run: async () => ({ served: true as const, engineKept: true, message: "x" }) } };
			const result = await m.helper.runHelper(request({}, b.home), deps);
			deepStrictEqual([result.rolledBack, b.calls.at(-1)], [false, "start gateway"], result.message);
			strictEqual(readFileSync(join(b.home, "data", "gateway.sqlite"), "utf8"), "after-update", "records that cannot be moved stay where they are");
		});
	} },
	{ name: "bug-704-an-update-that-waits-for-main-still-counts-as-running-after-twenty-minutes", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const seen: unknown[] = [];
			const running = () => m.state.updateRunning(m.state.readState(b.home), b.now);
			const deps = { ...b.deps, strategy: { name: "handoff", run: async (ctx: StrategyModule.StrategyContext) => {
				b.now += m.state.STALE_MS - 1;
				ctx.alive();
				b.now += m.state.STALE_MS - 1;
				seen.push(running(), m.state.readState(b.home)?.phase);
				b.now += 1;
				seen.push(running());
				return null;
			} } };
			strictEqual((await m.helper.runHelper(request({}, b.home), deps)).ok, true);
			deepStrictEqual(seen, [true, "restart", false]);
		});
	} },
	{ name: "improvement-77-an-untouched-failure-whose-reinstall-fails-is-not-a-rollback", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const deps = { ...b.deps, strategy: { name: "handoff", run: async () => {
				rmSync(join(m.state.updateDir(b.home), "prev-1.0.0.tgz"), { force: true });
				return { untouched: true as const, message: "unhealthy" };
			} } };
			const result = await m.helper.runHelper(request({}, b.home), deps);
			strictEqual(result.ok, false);
			strictEqual(result.rolledBack, false);
			ok(result.message.includes("zigmini doctor"));
		});
	} },
	{ name: "bug-513-a-reinstall-that-leaves-another-version-installed-is-reported-and-is-not-a-rollback", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const deps = { ...b.deps, strategy: { name: "handoff", run: async () => {
				writeFileSync(join(m.state.updateDir(b.home), "prev-1.0.0.tgz"), "9.9.9");
				return { untouched: true as const, message: "unhealthy" };
			} } };
			const result = await m.helper.runHelper(request({}, b.home), deps);
			deepStrictEqual([result.ok, result.rolledBack, b.installed], [false, false, "9.9.9"]);
			ok(result.message.includes("설치된 버전이 9.9.9입니다(기대 1.0.0)"), result.message);
		});
	} },
	{ name: "bug-513-a-rolled-back-registry-install-comes-back-from-the-registry-and-the-same-update-then-installs", run: async (m) => {
		const sources = { "zigmini@1.0.1": "1.0.1", "zigmini@1.0.0": "1.0.0" };
		await withBox(m, { sources, list: { lock: ["1.0.0"], spec: "1.0.0", resolved: "1.0.0" } }, async (b) => {
			const unhealthy = { ...b.deps, strategy: { name: "handoff", run: async () => ({ untouched: true as const, message: "Could not connect to slot a" }) } };
			const first = await m.helper.runHelper(request({}, b.home), unhealthy);
			deepStrictEqual([first.ok, first.rolledBack, b.installed], [false, true, "1.0.0"]);
			ok(b.calls.includes("add -g zigmini@1.0.0"), b.calls.join("\n"));
			strictEqual(b.calls.some((call) => call.startsWith("add -g ") && call.endsWith(".tgz")), false, "the tarball is only the fallback");
			const list = m.installList.readInstallList(b.root);
			deepStrictEqual([list?.lockLines, list?.spec, list === null ? null : m.installList.judgeInstallList(list).state], [1, "1.0.0", "clean"]);
			const second = await m.helper.runHelper(request({ id: "u2" }, b.home), b.deps);
			deepStrictEqual([second.ok, b.installed], [true, "1.0.1"], second.message);
		});
	} },
	{ name: "bug-513-a-tangled-list-is-repaired-before-the-install-and-the-result-says-so", run: async (m) => {
		const sources = { "zigmini@1.0.1": "1.0.1", "zigmini@1.0.0": "1.0.0" };
		const tgz = "/h/update/prev-1.0.0.tgz";
		await withBox(m, { sources, list: { lock: [tgz, "1.0.1"], spec: tgz, resolved: tgz } }, async (b) => {
			const before = m.installList.readInstallList(b.root);
			deepStrictEqual(before === null ? null : m.installList.judgeInstallList(before), { state: "tangled", problem: "duplicate" });
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, b.installed], [true, "1.0.1"], result.message);
			strictEqual(b.calls.indexOf("add -g zigmini@1.0.0") >= 0 && b.calls.indexOf("add -g zigmini@1.0.0") < b.calls.indexOf("add -g zigmini@1.0.1"), true, b.calls.join("\n"));
			ok(result.message.includes("설치 목록이 꼬여 있어(bun.lock에 zigmini가 2번 있습니다) `bun add -g zigmini@1.0.0`로 정리했습니다."), result.message);
			ok(readFileSync(result.logPath, "utf8").includes("설치 목록(업데이트 전): tangled"));
			ok(m.state.readState(b.home)?.result?.message.includes("정리했습니다"));
		});
	} },
	{ name: "bug-513-offline-the-list-is-only-checked-the-failure-reported-and-the-tarball-is-the-fallback", run: async (m) => {
		const tgz = "/h/update/prev-1.0.0.tgz";
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, list: { lock: [tgz, "1.0.1"], spec: tgz, resolved: tgz } }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.ok, result.rolledBack, b.installed], [false, true, "1.0.0"], result.message);
			ok(result.message.includes("설치된 버전이 1.0.0입니다(기대 1.0.1)"), result.message);
			ok(result.message.includes("정리하지 못했습니다(no zigmini@1.0.0)"), result.message);
			ok(result.message.includes("`zigmini doctor --fix`"), result.message);
			deepStrictEqual(b.calls.filter((call) => /^(stop|start|restart) /.test(call)), []);
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, list: { lock: ["1.0.0"], spec: "1.0.0", resolved: "1.0.0" } }, async (b) => {
			const unhealthy = { ...b.deps, strategy: { name: "handoff", run: async () => ({ untouched: true as const, message: "unhealthy" }) } };
			const result = await m.helper.runHelper(request({}, b.home), unhealthy);
			deepStrictEqual([result.ok, result.rolledBack, b.installed], [false, true, "1.0.0"], result.message);
			const adds = b.calls.filter((call) => call.startsWith("add -g "));
			deepStrictEqual(adds, ["add -g zigmini@1.0.1", "add -g zigmini@1.0.0", `add -g ${join(b.home, "update", "prev-1.0.0.tgz")}`, "add -g zigmini@1.0.0"]);
			ok(result.message.includes("정리하지 못했습니다"), result.message);
		});
	} },
	{ name: "bug-513-the-install-list-is-read-from-the-raw-lock-and-judged", run: (m) => {
		const il = m.installList;
		const list = (over: Partial<InstallListModule.InstallList>): InstallListModule.InstallList => ({ spec: "2.0.0-beta", lockLines: 1, resolved: "2.0.0-beta", installed: "2.0.0-beta", ...over });
		deepStrictEqual(il.judgeInstallList(list({})), { state: "clean" });
		deepStrictEqual(il.judgeInstallList(list({ lockLines: 2 })), { state: "tangled", problem: "duplicate" });
		deepStrictEqual(il.judgeInstallList(list({ spec: "/x/prev.tgz", resolved: "/x/prev.tgz" })), { state: "file" });
		deepStrictEqual(il.judgeInstallList(list({ resolved: "/x/prev.tgz" })), { state: "tangled", problem: "file_resolution" });
		deepStrictEqual(il.judgeInstallList(list({ spec: "2.1.0-beta" })), { state: "tangled", problem: "version_mismatch" });
		deepStrictEqual(il.judgeInstallList(list({ spec: "^2.0.0-beta", installed: "2.1.0-beta", resolved: "2.1.0-beta" })), { state: "clean" });
		deepStrictEqual(il.judgeInstallList(list({ spec: "latest", installed: "9.9.9" })), { state: "clean" });
		deepStrictEqual(["2.0.0-beta", "^1.2.0", "latest", "/a/b.tgz", "b.tgz", "file:x", "npm:zigmini@1", "a\\b", "x.tar.gz"].map(il.registrySpec),
			[true, true, true, false, false, false, false, false, false]);
		const home = temp();
		try {
			const root = join(home, "g", "node_modules", "zigmini");
			strictEqual(il.readInstallList(root), null, "no global folder");
			mkdirSync(root, { recursive: true });
			writeFileSync(join(root, "package.json"), JSON.stringify({ version: "2.0.0-beta" }));
			writeFileSync(join(home, "g", "package.json"), JSON.stringify({ dependencies: { other: "1.0.0" } }));
			strictEqual(il.readInstallList(root), null, "no zigmini dependency");
			writeList(join(home, "g"), ["/u/prev-2.0.0-beta.tgz", "2.1.0-beta"], "/u/prev-2.0.0-beta.tgz", "/u/prev-2.0.0-beta.tgz");
			deepStrictEqual(il.readInstallList(root), { spec: "/u/prev-2.0.0-beta.tgz", lockLines: 2, resolved: "/u/prev-2.0.0-beta.tgz", installed: "2.0.0-beta" });
			rmSync(join(home, "g", "bun.lock"));
			deepStrictEqual(il.readInstallList(root), { spec: "/u/prev-2.0.0-beta.tgz", lockLines: 0, resolved: null, installed: "2.0.0-beta" });
			strictEqual(il.globalFolder(root), join(home, "g"));
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "bug-513-the-repair-installs-the-installed-version-from-the-same-registry-and-checks-the-result", run: async (m) => {
		const home = temp();
		try {
			const folder = join(home, "g");
			const root = join(folder, "node_modules", "zigmini");
			mkdirSync(root, { recursive: true });
			writeFileSync(join(root, "package.json"), JSON.stringify({ version: "2.0.0-beta" }));
			writeList(folder, ["/u/p.tgz", "2.1.0-beta"], "/u/p.tgz", "/u/p.tgz");
			const list = m.installList.readInstallList(root)!;
			const seen: { args: readonly string[]; cwd: string; env: Readonly<Record<string, string>> }[] = [];
			const run = (repairs: boolean) => async (args: readonly string[], cwd: string, env: Readonly<Record<string, string>>) => {
				seen.push({ args, cwd, env });
				if (!repairs) return { code: 1, stdout: "", stderr: "warn\n\nerror: ConnectionRefused downloading package manifest zigmini\n" };
				writeList(folder, ["2.0.0-beta"], "2.0.0-beta", "2.0.0-beta");
				return { code: 0, stdout: "", stderr: "" };
			};
			const failed = await m.installList.repairInstallList(root, list, { bunPath: "/b/bun", bunInstall: "/b", registry: "http://r", run: run(false) });
			deepStrictEqual([failed.fixed, failed.code, failed.command, failed.detail], [false, 1, "bun add -g zigmini@2.0.0-beta --registry http://r", "warn | error: ConnectionRefused downloading package manifest zigmini"]);
			deepStrictEqual(seen[0], { args: ["/b/bun", "add", "-g", "zigmini@2.0.0-beta", "--registry", "http://r"], cwd: folder, env: { BUN_INSTALL: "/b" } });
			const fixed = await m.installList.repairInstallList(root, list, { bunPath: "/b/bun", bunInstall: "/b", registry: null, run: run(true) });
			deepStrictEqual([fixed.fixed, fixed.code, fixed.command, fixed.detail, fixed.after?.lockLines], [true, 0, "bun add -g zigmini@2.0.0-beta", "", 1]);
			const none = await m.installList.repairInstallList(root, { ...list, installed: null }, { bunPath: "/b/bun", bunInstall: "/b", registry: null, run: run(true) });
			deepStrictEqual([none.fixed, seen.length], [false, 2], "no installed version installs nothing");
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "improvement-77-the-result-is-recorded-before-the-old-generation-drain-and-the-helper-waits-for-it", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			let release: () => void = () => {};
			const drained = new Promise<void>((resolve) => { release = resolve; });
			const seen: (boolean | undefined)[] = [];
			let settled = false;
			const deps = { ...b.deps, strategy: { name: "handoff", run: async () => null, settle: async () => {
				seen.push(m.state.readState(b.home)?.result?.ok);
				await drained;
				settled = true;
			} } };
			const running = m.helper.runHelper(request({}, b.home), deps);
			for (let i = 0; i < 20 && seen.length === 0; i++) await new Promise((resolve) => setImmediate(resolve));
			deepStrictEqual(seen, [true]);
			strictEqual(settled, false);
			release();
			const result = await running;
			strictEqual(result.ok, true);
			strictEqual(settled, true);
		});
	} },
	{ name: "bug-970-the-files-of-the-later-steps-are-loaded-before-anything-changes-or-nothing-changes", run: async (m) => {
		for (const broken of [false, true]) {
			await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, list: { lock: ["1.0.0", "/old.tgz"], spec: "1.0.0", resolved: "1.0.0" } }, async (b) => {
				const before: string[][] = [];
				const result = await m.helper.runHelper(request({}, b.home), { ...b.deps, prepare: async () => {
					before.push([...b.calls]);
					if (broken) throw new SyntaxError("Export named 'x' not found in module 'y'.");
				} });
				deepStrictEqual(before, [[]], "the tangled install list is repaired after it, because the repair installs a package");
				strictEqual(result.ok, !broken);
				if (!broken) return;
				deepStrictEqual([b.calls, b.installed, result.rolledBack], [[], "1.0.0", false]);
				strictEqual(result.message, "업데이트를 시작하지 못했습니다(바뀐 것 없음): 업데이트에 필요한 파일을 읽지 못했습니다: Export named 'x' not found in module 'y'.");
				deepStrictEqual(m.state.readState(b.home)?.result, result);
			});
		}
	} },
	{ name: "bug-970-a-supervisor-that-was-not-replaced-is-in-the-result-of-an-update-that-worked", run: async (m) => {
		for (const renew of [async () => "no answer", async () => { throw new Error("no answer"); }]) {
			await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
				const events: unknown[] = [];
				const watcher = new m.state.UpdateWatcher({ read: () => m.state.readState(b.home), publish: (event) => events.push(event.data), now: () => 0, startedAt: 0 });
				const steps: string[] = [];
				const result = await m.helper.runHelper(request({}, b.home), { ...b.deps,
					strategy: { name: "handoff", run: async () => null, settle: async () => { steps.push("settled"); } },
					renewSupervisor: () => {
						steps.push("renewed");
						watcher.tick();
						return renew();
					} });
				deepStrictEqual(steps, ["settled", "renewed"], "the old engine's work ends under the supervisor that started it");
				deepStrictEqual([result.ok, result.rolledBack, result.supervisorError, b.installed], [true, false, "no answer", "1.0.1"]);
				strictEqual(result.message, "1.0.1 버전으로 업데이트했습니다. zigmini를 켜 두는 프로그램은 새 버전으로 바꾸지 못했습니다. `zigmini doctor`를 실행하면 할 일을 알려 줍니다. 까닭: no answer");
				deepStrictEqual(m.state.readState(b.home)?.result, result);
				watcher.tick();
				deepStrictEqual(events.map((event) => (event as { ok?: boolean }).ok), [true], "the clients heard once that the update worked");
			});
		}
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), b.deps);
			deepStrictEqual([result.message, "supervisorError" in result], ["1.0.1 버전으로 업데이트했습니다", false]);
		});
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" }, broken: ["1.0.1"] }, async (b) => {
			const result = await m.helper.runHelper(request({}, b.home), { ...b.deps, renewSupervisor: async () => { throw new Error("reached:renewSupervisor"); } });
			deepStrictEqual([result.ok, result.rolledBack, result.message.includes("reached")], [false, true, false], "an update that went back keeps its supervisor");
		});
	} },
	{ name: "improvement-77-the-strategy-gets-the-request", run: async (m) => {
		await withBox(m, { sources: { "zigmini@1.0.1": "1.0.1" } }, async (b) => {
			const ids: (string | undefined)[] = [];
			const deps = { ...b.deps, strategy: { name: "handoff", run: async (ctx: StrategyModule.StrategyContext) => { ids.push(ctx.request?.id); return null; } } };
			strictEqual((await m.helper.runHelper(request({}, b.home), deps)).ok, true);
			deepStrictEqual(ids, ["u1"]);
		});
	} },
	{ name: "improvement-77-a-busy-gateway-is-no-refusal-when-the-target-offers-the-handoff", run: (m) => {
		strictEqual(m.request.precheck(input({ busy: true, target: { ...TARGET, handoff: true } })).ok, true);
		const refused = m.request.precheck(input({ busy: true, target: { ...TARGET, handoff: false } }));
		strictEqual(refused.ok ? null : refused.code, "busy");
		const plain = m.request.precheck(input({ busy: true }));
		strictEqual(plain.ok ? null : plain.code, "busy");
	} },
	{ name: "improvement-77-an-update-is-refused-while-the-previous-handoff-drains", run: async (m) => {
		const home = temp();
		try {
			const { deps, launched, snapshots } = apiDeps(m, home, { draining: () => true });
			const answer = await m.request.requestUpdate({ version: "1.0.1" }, "web", deps);
			strictEqual(answer.status, 409);
			strictEqual((answer.body as { code: string }).code, "in_progress");
			strictEqual((answer.body as { message: string }).message, m.text.say(m.request.DRAINING_MESSAGE));
			deepStrictEqual([launched.length, snapshots.length], [0, 0]);
			const free = apiDeps(m, home, { draining: () => false });
			const body = (await m.request.requestUpdate({ version: "1.0.1" }, "web", free.deps)).body as { message?: string };
			ok(body.message !== m.text.say(m.request.DRAINING_MESSAGE));
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "waiting-questions-refuse-the-update-with-409-even-forced-and-start-nothing", run: async (m) => {
		const home = temp();
		try {
			const { deps, launched, snapshots } = apiDeps(m, home, { questions: () => ["배포할까요?", "권한 요청: bash"],
				resolve: async () => { throw new Error("no lookup while questions wait"); } });
			for (const raw of [{ version: "1.0.1" }, { version: "1.0.1", force: true, confirmSchema: true }]) {
				const answer = await m.request.requestUpdate(raw, "app", deps);
				strictEqual(answer.status, 409);
				deepStrictEqual(answer.body, { ok: false, code: "pending_questions",
					message: "답을 기다리는 질문이 2개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다.",
					count: 2, titles: ["배포할까요?", "권한 요청: bash"] });
			}
			deepStrictEqual([launched.length, snapshots.length, m.state.readState(home)], [0, 0, null]);
			const checkout = await m.request.requestUpdate({}, "web", apiDeps(m, home, { kind: "checkout", questions: () => ["q"] }).deps);
			strictEqual((checkout.body as { code: string }).code, "not_updatable");
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "no-waiting-question-starts-the-update-and-answering-the-last-one-unblocks-it", run: async (m) => {
		const home = temp();
		try {
			m.consent.writeConsent(home, record(NOTICE_1));
			const waiting = ["하나 남은 질문"];
			const { deps, launched } = apiDeps(m, home, { questions: () => [...waiting] });
			const refused = await m.request.requestUpdate({ version: "1.0.1" }, "web", deps);
			deepStrictEqual([refused.status, (refused.body as { count: number }).count, launched.length], [409, 1, 0]);
			strictEqual((refused.body as { message: string }).message, "답을 기다리는 질문이 1개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다.");
			waiting.pop();
			const started = await m.request.requestUpdate({ version: "1.0.1" }, "web", deps);
			deepStrictEqual([started.status, launched.length], [202, 1]);
			strictEqual(m.request.questionRefusal([]), null);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "bug-800-a-second-request-while-the-first-resolves-is-refused-without-resolving-backing-up-or-launching", run: async (m) => {
		await withHome(m, async (home) => {
			const held = heldResolve();
			const first = apiDeps(m, home, { resolve: held.resolve });
			const pending = m.request.requestUpdate({ version: "1.0.1" }, "web", first.deps);
			let lookups = 0;
			const second = apiDeps(m, home, { resolve: async () => { lookups++; return TARGET; } });
			const refused = await m.request.requestUpdate({ version: "1.0.1" }, "cli", second.deps);
			deepStrictEqual(refused, { status: 409, body: { ok: false, code: "in_progress", message: "업데이트가 이미 진행 중입니다" } });
			deepStrictEqual([lookups, second.snapshots.length, second.launched.length, m.state.readState(home), existsSync(join(home, "update", "request.json"))], [0, 0, 0, null, false]);
			held.release(TARGET);
			const answer = await pending;
			strictEqual(answer.status, 202);
			const id = (answer.body as { id: string }).id;
			deepStrictEqual([savedRequest(m, home)?.id, savedRequest(m, home)?.origin, m.state.readState(home)?.id, first.launched.length], [id, "web", id, 1]);
		});
	} },
	{ name: "bug-800-a-request-for-another-version-during-the-first-is-refused-and-the-first-version-is-installed", run: async (m) => {
		await withHome(m, async (home) => {
			const held = heldResolve();
			const pending = m.request.requestUpdate({ version: "1.0.1" }, "web", apiDeps(m, home, { resolve: held.resolve }).deps);
			const other = apiDeps(m, home, { resolve: async () => ({ ...TARGET, version: "1.0.2", source: "zigmini@1.0.2" }) });
			const refused = await m.request.requestUpdate({ version: "1.0.2" }, "app", { ...other.deps, consent: () => record(NOTICE_1), now: () => new Date("2026-10-15T12:00:01.000Z") });
			held.release(TARGET);
			strictEqual((await pending).status, 202);
			strictEqual(refused.status, 409);
			deepStrictEqual([savedRequest(m, home)?.to, savedRequest(m, home)?.source, m.state.readState(home)?.to, other.launched.length], ["1.0.1", "zigmini@1.0.1", "1.0.1", 0]);
		});
	} },
	{ name: "bug-800-a-first-request-that-ended-before-queued-or-at-launch-does-not-block-the-next", run: async (m) => {
		const endings: readonly (readonly [string, Partial<RequestModule.UpdateApiDeps>, number])[] = [
			["target_unavailable", { resolve: async () => { throw new Error("offline"); } }, 502],
			["same_version", { resolve: async () => ({ ...TARGET, version: "1.0.0" }) }, 409],
			["busy", { busy: () => true }, 409],
			["consent_required", { resolve: async () => ({ ...TARGET, notice: NOTICE_2 }) }, 409],
			["schema_confirm", { resolve: async () => ({ ...TARGET, engine: { omo: "5.1.40", threadSchema: 8 } }) }, 409],
			["schema_incompatible", { store: () => ({ state: "ok", version: 10 }) }, 409],
			["backup_failed", { snapshot: () => { throw new Error("disk full"); } }, 500],
			["helper_failed", { launch: async () => "launchctl 5" }, 500],
		];
		for (const [code, over, status] of endings) {
			await withHome(m, async (home) => {
				const ended = await m.request.requestUpdate({ version: "1.0.1" }, "web", apiDeps(m, home, over).deps);
				deepStrictEqual([ended.status, (ended.body as { code: string }).code], [status, code]);
				const next = apiDeps(m, home);
				const answer = await m.request.requestUpdate({ version: "1.0.1" }, "web", next.deps);
				deepStrictEqual([answer.status, next.launched.length], [202, 1], code);
			});
		}
	} },
	{ name: "bug-835-a-helper-that-still-runs-or-cannot-be-asked-refuses-the-request-before-the-lookup-and-leaves-the-record-of-the-last-update", run: async (m) => {
		for (const [job, message] of [["running", m.request.DRAINING_MESSAGE], ["unknown", m.request.HELPER_UNKNOWN]] as const) {
			await withHome(m, async (home) => {
				const last = finishedUpdate(m, home);
				const { deps, snapshots, launched } = apiDeps(m, home, { helper: async () => job, resolve: async () => { throw new Error("no lookup while the helper runs"); } });
				deepStrictEqual(await m.request.requestUpdate({ version: "1.0.1", force: true }, "web", deps),
					{ status: 409, body: { ok: false, code: "in_progress", message: m.text.say(message) } });
				deepStrictEqual([m.state.readState(home), existsSync(join(home, "update", "request.json")), snapshots.length, launched.length], [last, false, 0, 0]);
				// Once the helper has ended the same request is accepted.
				strictEqual((await m.request.requestUpdate({ version: "1.0.1" }, "web", apiDeps(m, home).deps)).status, 202);
			});
		}
	} },
	{ name: "bug-835-a-helper-that-starts-during-the-target-lookup-refuses-the-request-before-the-db-copy", run: async (m) => {
		for (const job of ["running", "unknown"] as const) {
			await withHome(m, async (home) => {
				const last = finishedUpdate(m, home);
				let now: StateModule.HelperJob = "stopped";
				const { deps, snapshots, launched } = apiDeps(m, home, { helper: async () => now, resolve: async () => { now = job; return TARGET; } });
				const answer = await m.request.requestUpdate({ version: "1.0.1" }, "web", deps);
				deepStrictEqual([answer.status, (answer.body as { code: string }).code], [409, "in_progress"]);
				deepStrictEqual([m.state.readState(home), existsSync(join(home, "update", "request.json")), snapshots.length, launched.length], [last, false, 0, 0]);
			});
		}
	} },
	{ name: "bug-835-two-requests-at-once-with-a-slow-answer-about-the-helper-start-one-update", run: async (m) => {
		await withHome(m, async (home) => {
			const answers = [Promise.withResolvers<StateModule.HelperJob>(), Promise.withResolvers<StateModule.HelperJob>()];
			const askedAgain = Promise.withResolvers<void>();
			let asked = 0;
			const first = apiDeps(m, home, { helper: () => {
				if (asked === 1) askedAgain.resolve();
				return answers[asked++]!.promise;
			} });
			const second = apiDeps(m, home);
			const refused = { status: 409, body: { ok: false, code: "in_progress", message: "업데이트가 이미 진행 중입니다" } };
			const pending = m.request.requestUpdate({ version: "1.0.1" }, "web", first.deps);
			deepStrictEqual(await m.request.requestUpdate({ version: "1.0.1" }, "cli", second.deps), refused);
			answers[0]!.resolve("stopped");
			await Promise.race([askedAgain.promise, pending]);
			strictEqual(asked, 2);
			deepStrictEqual(await m.request.requestUpdate({ version: "1.0.1" }, "cli", second.deps), refused);
			answers[1]!.resolve("stopped");
			strictEqual((await pending).status, 202);
			deepStrictEqual([first.launched.length, first.snapshots.length, second.launched.length, second.snapshots.length], [1, 1, 0, 0]);
		});
	} },
	{ name: "bug-835-an-update-is-unfinished-until-it-has-a-result-and-its-helper-has-ended", run: async (m) => {
		await withHome(m, async (home) => {
			const at = Date.parse("2026-10-15T11:00:00.000Z");
			const unfinished = (job: StateModule.HelperJob) => m.state.updateUnfinished(home, async () => job, at);
			deepStrictEqual([await unfinished("stopped"), await unfinished("running"), await unfinished("unknown")], [false, true, true]);
			const last = finishedUpdate(m, home);
			deepStrictEqual([await unfinished("stopped"), await unfinished("running"), await unfinished("unknown")], [false, true, true]);
			m.state.writeState(home, { ...last, phase: "install", result: null });
			strictEqual(await unfinished("stopped"), true);
		});
	} },
	{ name: "bug-1038-a-line-that-died-in-an-install-is-told-with-what-to-do-and-the-old-version-comes-back", run: async (m) => {
		const list = { lock: ["1.0.0"], spec: "1.0.0", resolved: "1.0.0" };
		const sources = { "zigmini@1.0.1": "1.0.1", "zigmini@1.0.0": "1.0.0" };
		const died = (what: string) => `업데이트에 실패했습니다: ${what} 중에 인터넷 연결이 끊기거나 멈췄습니다. 인터넷 연결을 확인한 뒤 다시 업데이트하세요. 실행 중인 게이트웨이와 브리지는 다시 시작하지 않았고, 설치를 1.0.0 버전으로 되돌렸습니다.`;
		for (const [words, step, told] of [
			["Resolving dependencies\nerror: Timeout downloading package manifest zigmini", "zigmini@1.0.1", died("새 버전 설치")],
			["error: Timeout downloading tarball zigmini@1.0.1", "zigmini@1.0.1", died("새 버전 설치")],
			["error: ConnectionRefused downloading package manifest zigmini", "zigmini@1.0.1", died("새 버전 설치")],
			["error: DNSResolveFailed downloading package manifest zigmini", "zigmini@1.0.1", died("새 버전 설치")],
			["engine_download_failed: registry.npmjs.org: stalled: nothing arrived for 30 s", "--non-interactive", died("새 엔진 설치")],
		] as const) {
			await withBox(m, { list, sources }, async (b) => {
				const run: HelperModule.HelperDeps["run"] = async (args, cwd, env) => args[3] === step ? { code: 1, stdout: "", stderr: `${words}\n` } : await b.deps.run(args, cwd, env);
				const result = await m.helper.runHelper(request({ engineChanged: true }, b.home), { ...b.deps, run });
				deepStrictEqual([result.ok, result.rolledBack, result.message], [false, true, told]);
				deepStrictEqual(b.calls.slice(-1), ["add -g zigmini@1.0.0"]);
				ok(readFileSync(result.logPath, "utf8").includes(words), "the log keeps Bun's own words");
			});
		}
	} },
	{ name: "bug-1038-every-command-of-an-update-gives-up-a-connection-that-brings-nothing-for-30-seconds", run: async (m) => {
		const out = await m.cli.runCommand([process.execPath, "-e", "console.log(process.env.BUN_CONFIG_HTTP_IDLE_TIMEOUT, process.env.BUN_INSTALL)"], tmpdir(), { BUN_INSTALL: "/b" });
		deepStrictEqual(out, { code: 0, stdout: "30 /b\n", stderr: "" });
	} },
	{ name: "bug-1038-a-slow-download-of-the-new-version-has-no-limit-and-one-that-brings-nothing-for-30-seconds-ends-with-what-to-do", run: async (m) => {
		const dir = temp();
		const { timeout } = AbortSignal;
		try {
			const limits: number[] = [];
			AbortSignal.timeout = (ms) => { limits.push(ms); return new AbortController().signal; };
			const parts = ["tgz", "-by", "tes"];
			const integrity = `sha512-${createHash("sha512").update(parts.join("")).digest("base64")}`;
			const doc = { "dist-tags": { latest: "1.0.1" }, versions: { "1.0.1": { dist: { tarball: "http://r/zigmini-1.0.1.tgz", integrity } } } };
			const readEntry = (_tgz: string, entry: string) => entry === "package/package.json" ? JSON.stringify({ name: "zigmini", version: "1.0.1", zigmini: { permissionNotice: NOTICE_2 } }) : null;
			const waits: number[] = [];
			let expire = () => {};
			const watch = (expired: () => void, ms: number) => { waits.push(ms); expire = expired; return () => {}; };
			const ask = async (tarball: () => Response, document: () => Promise<Response> = async () => Response.json(doc)) => await m.target.resolveTarget("latest", { env: { ZIGMINI_REGISTRY_URL: "http://r" },
				fetch: (async (url: string | URL) => String(url).endsWith(".tgz") ? tarball() : await document()) as unknown as typeof fetch, readEntry, dir, watch }).then((found) => found.version, (error: Error) => error.message);
			const body = (end: (stream: ReadableStreamDefaultController) => void) => {
				const left = [...parts];
				return () => new Response(new ReadableStream({ pull: (stream) => {
					const part = left.shift();
					if (part === undefined) end(stream);
					else stream.enqueue(new TextEncoder().encode(part));
				} }));
			};
			const file = join(dir, "target-1.0.1.tgz");
			strictEqual(await ask(body((stream) => stream.close())), "1.0.1");
			deepStrictEqual([waits, limits, readFileSync(file, "utf8")], [[30_000, 30_000, 30_000, 30_000], [15_000], "tgz-bytes"], "each part begins the time anew, and only the small document has a limit in all");
			const died = "인터넷이 응답하지 않아 새 버전을 받지 못했습니다. 바뀐 것은 없습니다. 인터넷 연결을 확인한 뒤 다시 업데이트하세요.";
			deepStrictEqual([await ask(body(() => expire())), existsSync(file)], [died, false]);
			deepStrictEqual([await ask(body((stream) => stream.error(new Error("reset")))), existsSync(file)], ["1.0.1 패키지를 받지 못했습니다", false]);
			const never = () => { throw new Error("no package is asked for"); };
			const refused = async () => { throw new Error("refused"); };
			deepStrictEqual([await ask(never, refused), await ask(never, async () => new Response("{"))], ["레지스트리에 연결하지 못했습니다: refused", "레지스트리에 latest 버전이 없습니다"]);
			AbortSignal.timeout = () => AbortSignal.abort(new Error("timed out"));
			deepStrictEqual([await ask(never, refused), await ask(never, async () => new Response("{"))], [died, died]);
		} finally {
			AbortSignal.timeout = timeout;
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "bug-800-a-request-that-resolves-for-one-gateway-home-does-not-block-another", run: async (m) => {
		await withHome(m, (home) => withHome(m, async (otherHome) => {
			const held = heldResolve();
			const pending = m.request.requestUpdate({ version: "1.0.1" }, "web", apiDeps(m, home, { resolve: held.resolve }).deps);
			const answer = await m.request.requestUpdate({ version: "1.0.1" }, "web", apiDeps(m, otherHome).deps);
			held.release(TARGET);
			deepStrictEqual([answer.status, (await pending).status], [202, 202]);
		}));
	} },
];

export const GUARDS = koreanGuards(KO_GUARDS);

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/request.ts", anchor: "export function pendingMatches(" },
	{ file: "src/update/request.ts", anchor: "export function schemaLines(" },
	{ file: "src/update/request.ts", anchor: "export function schemaRefusal(" },
	{ file: "src/update/request.ts", anchor: "export function precheck(" },
	{ file: "src/update/request.ts", anchor: "export function questionRefusal(" },
	{ file: "src/update/request.ts", anchor: "export function parseUpdateBody(" },
	{ file: "src/update/state.ts", anchor: "export const launching = new Set", lines: 1 },
	{ file: "src/update/state.ts", anchor: "export function readState(" },
	{ file: "src/update/state.ts", anchor: "export function writeRecord(" },
	{ file: "src/update/request.ts", anchor: "function undoRecord(" },
	{ file: "src/update/request.ts", anchor: "function detail(" },
	{ file: "src/update/request.ts", anchor: "function previousHelper(" },
	{ file: "src/update/request.ts", anchor: "export async function requestUpdate(" },
	{ file: "src/update/request.ts", anchor: "function helperRefusal(" },
	{ file: "src/update/request.ts", anchor: "async function queueRequest(" },
	{ file: "src/update/request.ts", anchor: "export async function acceptUpdateConsent(" },
	{ file: "src/update/helper.ts", anchor: "export const READY_WAIT_MS", lines: 1 },
	{ file: "src/update/helper.ts", anchor: "export async function runHelper(" },
	{ file: "src/update/helper.ts", anchor: "async function rollback(" },
	{ file: "src/update/helper.ts", anchor: "export function restoreDatabase(" },
	{ file: "src/update/helper.ts", anchor: "export async function waitFor(" },
	{ file: "src/update/strategy.ts", anchor: "export const restartAll" },
	{ file: "src/update/helper.ts", anchor: "async function untouchedRollback(" },
	{ file: "src/update/helper.ts", anchor: "function rollbackAttempt(" },
	{ file: "src/update/helper.ts", anchor: "function restoreEngineLink(" },
	{ file: "src/update/install-list.ts", anchor: "export function registrySpec(" },
	{ file: "src/update/install-list.ts", anchor: "export function readInstallList(" },
	{ file: "src/update/install-list.ts", anchor: "export function judgeInstallList(" },
	{ file: "src/update/install-list.ts", anchor: "export async function repairInstallList(" },
	{ file: "src/update/state.ts", anchor: "export function updateRunning(" },
	{ file: "src/update/state.ts", anchor: "export function clientState(" },
	{ file: "src/update/state.ts", anchor: "export async function updateUnfinished(" },
	{ file: "src/update/state.ts", anchor: "export function parseState(" },
	{ file: "src/update/state.ts", anchor: "export function parseRequest(" },
	{ file: "src/update/state.ts", anchor: "export class UpdateWatcher" },
	{ file: "src/update/target.ts", anchor: "export function parseTarget(" },
	{ file: "src/update/target.ts", anchor: "export function parseEnginePin(" },
	{ file: "src/update/target.ts", anchor: "export function integrityMatches(" },
	{ file: "src/update/target.ts", anchor: "export async function resolveTarget(" },
	{ file: "src/update/cli.ts", anchor: "export async function runCommand(" },
	{ file: "src/engine/idle-line.ts", anchor: "export const BUN_IDLE", lines: 1 },
	{ file: "src/engine/idle-line.ts", anchor: "export function lineDied(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	request: await import(join(src, "update/request.ts")) as Modules["request"],
	helper: await import(join(src, "update/helper.ts")) as Modules["helper"],
	installList: await import(join(src, "update/install-list.ts")) as Modules["installList"],
	state: await import(join(src, "update/state.ts")) as Modules["state"],
	strategy: await import(join(src, "update/strategy.ts")) as Modules["strategy"],
	target: await import(join(src, "update/target.ts")) as Modules["target"],
	cli: await import(join(src, "update/cli.ts")) as Modules["cli"],
	consent: await import(join(src, "consent/consent.ts")) as Modules["consent"],
	text: await import(join(src, "server-text.ts")) as Modules["text"],
});
