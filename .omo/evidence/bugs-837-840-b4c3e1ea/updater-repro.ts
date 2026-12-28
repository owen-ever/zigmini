/// <reference types="bun" />
// bun updater-repro.ts <source root> <isolated port>. Real launcher and job query, local target and snapshot.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { strictEqual } from "node:assert/strict";

const root = resolve(process.argv[2]!);
const port = Number(process.argv[3]);
if (!Number.isInteger(port) || port < 8800 || port > 65532) throw new Error("Use an isolated port");
const load = (file: string) => import(pathToFileURL(join(root, "src", file)).href);
const [jobs, api, paths] = await Promise.all(["cli/launchd.ts", "update/request.ts", "runtime/paths.ts"].map(load));
const mac = process.platform === "darwin";
const prefix = "dev.zgwtest.b4c3e1ea.updater";
const label = `${prefix}.updater`;
const base = realpathSync(mkdtempSync(join(tmpdir(), "zgw-837-")));
const home = join(base, "home");
const env = { HOME: base, USERPROFILE: base, ZIGMINI_HOME: home, ZGW_HOME: home, ZIGMINI_LAUNCHD_PREFIX: prefix,
	ZGW_PORT: String(port), ZGW_OMO_PORT: String(port + 1), ZGW_LAN_PORT: String(port + 2), LANG: "en_US.UTF-8" };
Object.assign(process.env, env);
const ctx = { paths: paths.runtimePaths(env, () => false), env, userHome: base, uid: process.getuid?.() ?? 0,
	packageRoot: join(base, "empty"), bunPath: process.execPath };
const deps = jobs.systemDeps();
const domain = `gui/${ctx.uid}`;
const foreign = join(base, "foreign.plist");
const dir = join(home, "update");
const backups = join(home, "data", "backups");
const config = join(home, "config.env");
const job = () => jobs.agentState(deps, ctx, label);
const helper = () => jobs.updaterJob(deps, ctx, "npm");
const snapshot = () => readdirSync(dir).sort().map((file) => {
	const bytes = readFileSync(join(dir, file));
	return { file, size: bytes.length, sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex") };
});
async function row(reason: string, previous: boolean) {
	for (const folder of [dir, backups]) {
		rmSync(folder, { recursive: true, force: true });
		mkdirSync(folder, { recursive: true });
	}
	const at = "2026-10-15T00:00:00.000Z";
	const old = { id: "uOLD", from: "1.0.0", to: "2.0.0" };
	if (previous) {
		writeFileSync(join(dir, "request.json"), ` ${JSON.stringify({ ...old, source: "zigmini@2.0.0", origin: "web", requestedAt: at,
			backup: "previous.sqlite", noticeChanged: false, engineChanged: false })}\r\n`);
		writeFileSync(join(dir, "state.json"), `\t${JSON.stringify({ ...old, phase: "done", at,
			result: { ...old, ok: true, rolledBack: false, logPath: "", message: "done", omo: "ready", finishedAt: at } })}\r\n`);
	}
	const before = snapshot();
	const originals = before.map(({ file }) => readFileSync(join(dir, file)));
	let launched = 0;
	const answer = await api.requestUpdate({}, "web", {
		home, backups, kind: "npm", current: { version: "2.0.0", engineOmo: null }, helper,
		resolve: async () => ({ version: "3.0.0", source: "zigmini@3.0.0", notice: { version: 1, text: "n" }, engine: null }),
		busy: () => false, questions: () => [], consent: () => ({ noticeVersion: 1 }), pending: () => null,
		store: () => ({ state: "missing" }), globalEngine: () => null, now: () => new Date(),
		snapshot: (path: string) => writeFileSync(path, "copy"),
		launch: () => { launched++; return jobs.launchUpdater(deps, ctx); },
	});
	const after = snapshot();
	const same = before.length === after.length && before.every(({ file }, i) => existsSync(join(dir, file)) && originals[i]!.equals(readFileSync(join(dir, file))));
	answer.body.message = answer.body.message.replaceAll(base, "TMP");
	console.log(JSON.stringify({ reason, previous, launched, answer, before, after, same, copies: readdirSync(backups) }));
	strictEqual(launched, 1);
	strictEqual(answer.status, 500);
	strictEqual(answer.body.code, "helper_failed");
}
async function run(reason: string) {
	await row(reason, true);
	await row(reason, false);
}
try {
	strictEqual(ctx.paths.launchdPrefix, prefix);
	mkdirSync(ctx.paths.run, { recursive: true });
	if (mac) {
		strictEqual(job().known && !job().loaded, true);
		writeFileSync(config, "invalid line\n");
		await run("invalid config");
		rmSync(config);
		// Register a dormant job, not a running helper (which would be refused before the backup).
		writeFileSync(foreign, `<plist version="1.0"><dict><key>Label</key><string>${label}</string><key>ProgramArguments</key><array><string>/usr/bin/true</string></array></dict></plist>`);
		const registered = deps.launchctl(["bootstrap", domain, foreign]);
		strictEqual(registered.code, 0, registered.stderr);
		strictEqual(job().loaded && job().pid === null, true);
		await run("other plist");
	} else {
		strictEqual(process.platform, "win32");
		await run("no supervisor");
	}
} finally {
	if (mac && existsSync(foreign) && job().loaded) {
		strictEqual(job().path, foreign);
		strictEqual(deps.launchctl(["bootout", `${domain}/${label}`]).code, 0);
		for (const end = Date.now() + 10_000; job().loaded;) {
			if (Date.now() >= end) throw new Error("test job still loaded");
			await Bun.sleep(50);
		}
	}
	if (mac) strictEqual(job().known && !job().loaded, true);
	rmSync(base, { recursive: true, force: true });
	console.log("clean: temporary home removed; no test job");
}
