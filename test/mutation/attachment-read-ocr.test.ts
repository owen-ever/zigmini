import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { randomInt } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { build, cleanup, sharedBuild } from "../fixtures/attachments/documents/native-harness.ts";

const native = process.platform === "darwin" && process.arch === "arm64";
const repo = resolve(import.meta.dir, "../..");
type Rule = { readonly file: string; readonly before: string; readonly changes: readonly [string, string]; readonly watcher: string };
const SERVICE = "src/attachments/service.ts", STORE = "src/attachments/store.ts", API = "src/attachments/api.ts", HUB = "src/hub.ts";
const rules: readonly Rule[] = [
	{ file: SERVICE, before: "while (this.active >= maxInFlight) await", changes: ["while (this.active >= maxInFlight + 1) await", "while (false) await"], watcher: "third tool-read OCR waits for one of the two processing slots" },
	{ file: SERVICE, before: "if (current?.key === key) return this.joinOcr(current, signal);", changes: ["", "if (false) return this.joinOcr(current as OcrJob, signal);"], watcher: "concurrent reads of one document share one OCR job" },
	{ file: SERVICE, before: "finally { if (--job.waiters === 0) job.abort.abort(); }", changes: ["finally { job.abort.abort(); }", "finally { job.waiters -= 1; }"], watcher: "shared OCR job stops only when its last reader leaves" },
	{ file: API, before: "this.d.service.managedRead(call, params, req.signal)", changes: ["this.d.service.managedRead(call, params)", "this.d.service.managedRead(call, params, new AbortController().signal)"], watcher: "aborted tool-read request cancels OCR and frees its lease" },
	{ file: SERVICE, before: "for (const id of [...this.ocrJobs.keys()]) this.stopOcrIfRevoked(id);", changes: ["", "void this.ocrJobs.size;"], watcher: "retiring the recipient cancels running tool-read OCR" },
	{ file: SERVICE, before: "\t\tthis.stopOcrIfRevoked(id);\n", changes: ["", "\t\tvoid id;\n"], watcher: "revoking the last grant cancels running tool-read OCR" },
	{ file: SERVICE, before: 'if (this.o.store.attachments.info(id).state === "revoked") this.ocrJobs', changes: ["this.ocrJobs", 'if (this.o.store.attachments.info(id).state !== "") this.ocrJobs'], watcher: "revoking one of two grants keeps OCR running for the other" },
	{ file: SERVICE, before: "await this.documentOcr(id, `full:${manifest.preparationRevision}`, signal, jobSignal => this.pdfDocument(bytes, () => true, jobSignal, () => true))", changes: ["await this.pdfDocument(bytes, () => true, signal, () => true)", "await this.pdfDocument(bytes, () => true, new AbortController().signal, () => true)"], watcher: "on-demand OCR for the resolver waits in the same queue" },
	{ file: STORE, before: "return !row || row.revoked_at !== null;", changes: ["return !row;", "return false;"], watcher: "history marks only the revoked grant of a shared file" },
	{ file: STORE, before: "return { ...data,\n\t\t\t...(\"attachments\" in data", changes: ["data.seen = true; return { ...data,\n\t\t\t...(\"attachments\" in data", "(data as { grantRevoked?: boolean }).grantRevoked = true; return { ...data,\n\t\t\t...(\"attachments\" in data"], watcher: "messages without attachments keep their exact shape" },
	{ file: STORE, before: "...(Array.isArray(data.references) ?", changes: ["...(false ?", "...(data.references === null ?"], watcher: "referenced attachments report their own grant state" },
	{ file: HUB, before: "type, data: this.withAttachmentState(stored).data, seq: stored.seq", changes: ["type, data, seq: stored.seq", "type, data: stored.data, seq: stored.seq"], watcher: "live message frame carries the grant state" },
	{ file: HUB, before: "const e = this.withAttachmentState(stored);", changes: ["const e = stored;", "const e = { ...stored };"], watcher: "history marks only the revoked grant of a shared file" },
	{ file: SERVICE, before: " revokedGrantIds: this.o.store.attachments.revokedGrantIds(id),", changes: ["", " revokedGrantIds: [],"], watcher: "revoke event names the revoked grants for connected clients" },
];

test.skipIf(!native)("fresh seed selects real source mutants of read OCR limits and grant state", async () => {
	// Given: a fresh or replayed seed and generated copies of the real source tree.
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
	assert(Number.isSafeInteger(seed) && seed >= 0 && seed < 2 ** 32);
	console.log("READ_OCR_MUTATION_SEED", seed);
	const root = realpathSync(mkdtempSync(join(tmpdir(), "read-ocr-mutants-")));
	symlinkSync(join(repo, "node_modules"), join(root, "node_modules"));
	const results: unknown[] = [];
	await build();
	try {
		const candidates = rules.map((rule, index) => {
			const after = rule.changes[(seed >>> index) & 1];
			assert(after !== undefined);
			const text = readFileSync(join(repo, rule.file), "utf8");
			assert.equal(text.split(rule.before).length, 2, `stale mutation anchor: ${rule.before}`);
			const destination = join(root, `candidate-${index}`);
			mkdirSync(join(destination, "scripts"), { recursive: true });
			cpSync(join(repo, "src"), join(destination, "src"), { recursive: true });
			for (const file of ["secret-rules.ts", "secret-scan.rules.json", "secret-scan.allow.json"]) cpSync(join(repo, "scripts", file), join(destination, "scripts", file));
			writeFileSync(join(destination, rule.file), text.replace(rule.before, () => after));
			return { rule, after, source: join(destination, "src") };
		});
		const control = join(repo, "src");
		// When: one child runs the clean control and every selected mutant against the real helper.
		const { DOCUMENT_READER_SOURCE: _unused, ...inherited } = process.env;
		const child = Bun.spawn([process.execPath, join(repo, "test/fixtures/attachments/documents/read-ocr-mutant.ts"), JSON.stringify([{ source: control, guards: null }, ...candidates.map(item => ({ source: item.source, guards: [item.rule.watcher] }))])],
			{ cwd: repo, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...inherited, ...sharedBuild().helper, TMPDIR: root } });
		const timer = setTimeout(() => child.kill("SIGKILL"), 270_000);
		let stdout = "";
		try {
			const [exit, out, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
			stdout = out;
			assert.equal(exit, 0, stderr.replaceAll(homedir(), "~").slice(-2000));
		} finally { clearTimeout(timer); child.kill(); await child.exited; }
		const line = stdout.split("\n").find(item => item.startsWith("READ_OCR_VERDICT "));
		assert(line, "missing child verdict");
		const verdicts = new Map((JSON.parse(line.slice("READ_OCR_VERDICT ".length)) as { source: string; killedBy: string[] }[]).map(item => [item.source, item.killedBy]));
		assert.deepEqual(verdicts.get(control), []);
		// Then: each named watcher observes its mutant, and no survivor is tolerated.
		for (const { rule, after, source } of candidates) {
			const killedBy = verdicts.get(source);
			assert(killedBy);
			assert(killedBy.includes(rule.watcher), `survived:${rule.before} -> ${after}; killedBy=${JSON.stringify(killedBy)}`);
			results.push({ file: rule.file, before: rule.before.slice(0, 80), after: after.slice(0, 80), killedBy });
		}
		console.log("READ_OCR_MUTATION_JSON", JSON.stringify({ seed, control: "passed", mutants: results.length, survivors: 0, equivalents: [], mutations: results }));
	} finally {
		await cleanup();
		const destination = join(homedir(), ".Trash", basename(root));
		console.log("READ_OCR_MUTATION_CLEANUP", JSON.stringify({ source: root.replaceAll(homedir(), "~"), destination: destination.replaceAll(homedir(), "~") }));
		renameSync(root, destination);
	}
}, 290_000);
