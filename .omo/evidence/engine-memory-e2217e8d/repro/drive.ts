
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
// Read before the harness loads: loading it reduces this process's environment to a clean one.
const CLAUDE = process.env.REPRO_CLAUDE === "1";
const [wt, out, plan] = process.argv.slice(2) as [string, string, string];
const steps = JSON.parse(plan) as { name: string; sessions: number; turns: number; images: number; snapshot?: boolean; keepOpen?: boolean; hold?: boolean; wait?: number; gc?: boolean; file?: string; keep?: boolean; turn?: boolean; memory?: "big" | "small" | "none"; rounds?: number; every?: number; bigMB?: number; mix?: "open" | "reopen"; churn?: string[]; cells?: "image" | "text" | "bash"; natural?: { rounds: number; every: number; life: number; churnEveryMs: number; gc?: boolean; holdBig?: boolean } }[];
const { startHarness } = await import(join(wt, "test/contract/harness.ts")) as typeof import("/dev/null");
const probeDir = mkdtempSync(join(out, "probe-"));
function png(side: number): Buffer {
	const raw = Buffer.alloc((side * 3 + 1) * side, crypto.getRandomValues(new Uint8Array(24)));
	for (let y = 0; y < side; y++) raw[y * (side * 3 + 1)] = 0;
	const part = (type: string, data: Buffer) => { const head = Buffer.concat([Buffer.from(type), data]); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(head) >>> 0); return Buffer.concat([len, head, crc]); };
	const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(side, 0); ihdr.writeUInt32BE(side, 4); ihdr.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", ihdr), part("IDAT", deflateSync(raw, { level: 0 })), part("IEND", Buffer.alloc(0))]);
}
writeFileSync(join(out, "started"), String(Date.now()));
const h = await startHarness({ modelFixture: join(import.meta.dir, "model.ts"), modelInput: ["text", "image"],
	modelGeometry: { contextWindow: 1_000_000, maxTokens: 32_000 }, compactionSettings: { enabled: false },
	onEvent: (e: { type: string }) => { if (e.type === "host_trimmed" || e.type === "host_memory_pressure" || e.type === "host_stalled") appendFileSync(join(out, "host-events.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...e }) + "\n"); },
	inheritedEnv: { ...process.env, ZGW_MEMPROBE_DIR: probeDir, BUN_OPTIONS: "--preload " + join(import.meta.dir, "probe.ts"), ...(CLAUDE ? { CLAUDE_CODE_EXECUTABLE: join(import.meta.dir, "fake-claude"), CLAUDE_CODE_OAUTH_TOKEN: "fake-token-for-the-memory-repro", FAKE_CLAUDE_LOG: join(out, "claude.log"), HTTPS_PROXY: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9" } : {}), SENPI_RPC_SESSION_IDLE_EVICTION_MS: process.env.REPRO_EVICT_MS ?? "3600000" } });
let asked = 0; let enginePid = 0;
// The preload runs in the engine and in the process that supervises it: the engine is the one that holds the sessions.
function pickEngine(): void { const pids = readdirSync(probeDir).filter((f) => f.startsWith("ready-")).map((f) => Number(f.slice(6))); const rss = (pid: number) => Number(Bun.spawnSync(["ps", "-o", "rss=", "-p", String(pid)]).stdout.toString()); enginePid = pids.sort((a, b) => rss(b) - rss(a))[0]!; console.log("ENGINE_PID", enginePid, "rss MB", Math.round(rss(enginePid) / 1024)); }
async function measure(label: string, snapshot = false, gc = true): Promise<void> {
	const id = String(++asked);
	writeFileSync(join(probeDir, "r.tmp"), JSON.stringify({ id, label, gc, ...(snapshot ? { snapshot: join(out, label.replaceAll(" ", "-") + ".heapsnapshot") } : {}) }));
	renameSync(join(probeDir, "r.tmp"), join(probeDir, "request-" + enginePid + ".json"));
	const file = join(probeDir, "answer-" + id + ".json");
	const limit = Date.now() + 40_000;
	while (!existsSync(file)) { if (Date.now() > limit) throw new Error("no answer for " + label); await Bun.sleep(50); }
	const a = JSON.parse(readFileSync(file, "utf8"));
	const mb = (n: number) => Math.round(n / 1048576 * 10) / 10;
	console.log(JSON.stringify({ label, footprintBeforeGC: a.footprintBefore, footprint: a.footprint, heapMB: mb(a.heapSize), extraMB: mb(a.extraMemorySize), objects: a.objectCount, rssMB: mb(a.memory.rss) }));
	appendFileSync(join(out, "measures.jsonl"), JSON.stringify(a) + "\n");
}
let n = 0;
async function run(sessions: number, turns: number, images: number): Promise<string[]> {
	const ids = await Promise.all(Array.from({ length: sessions }, async () => {
		const name = "m" + ++n; const cwd = join(h.workDir, name); mkdirSync(cwd, { recursive: true });
		const open = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, "zgw-" + name + ".jsonl"), cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: name } });
		if (CLAUDE) await h.omo.command("set_model", { sessionId: open.sessionId, provider: "anthropic-subscription", modelId: "claude-opus-5-5", scope: "session" });
		return { id: open.sessionId, cwd };
	}));
	for (let t = 0; t < turns; t++) for (const s of ids) {
		const files = Array.from({ length: images }, (_, i) => "t" + t + "-" + i + ".png");
		for (const f of files) writeFileSync(join(s.cwd, f), png(620));
		const mark = h.events.length;
		await h.omo.command("prompt", { sessionId: s.id, message: files.length ? "READ " + files.join(" ") : "SAY turn " + t });
		await h.waitForEvent("agent_idle", (e: { type: string; sessionId?: string }) => e.type === "agent_idle" && e.sessionId === s.id && h.events.indexOf(e) >= mark, 60_000);
		h.events.splice(0, Math.max(0, h.events.length - 50));
	}
	return ids.map((s) => s.id);
}
// A memory store like the operator's in shape only: about 1,100 small notes and one large, often edited one. Every text is made up here.
const WORDS = "engine bridge session memory footprint heap collector allocator window release branch commit gateway notice button screen phone report verify measure queue slot worker tunnel cache index render layout motion button color font keyboard focus scroll upload package version patch review merge conflict evidence".split(" ");
let wordAt = 7; const word = () => { wordAt = (wordAt * 1103515245 + 12345) % 2147483648; return WORDS[wordAt % WORDS.length]! + (wordAt % 4999); };
const fact = (i: number) => "- [2026-12-30] Fact " + i + ": " + Array.from({ length: 34 }, word).join(" ") + " 가나다. (source: test)\n";
const note = (description: string, body: string) => "---\ndescription: " + description + "\n---\n" + body;
const git = (repo: string, ...args: string[]) => { const r = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" }); if (r.exitCode !== 0) throw new Error("git " + args[0] + ": " + r.stderr.toString().slice(0, 600) + r.stdout.toString().slice(0, 300)); return r.stdout.toString().trim(); };
async function turn(id: string, message: string): Promise<void> {
	const mark = h.events.length;
	await h.omo.command("prompt", { sessionId: id, message });
	await h.waitForEvent("agent_idle", (e: { type: string; sessionId?: string }) => e.type === "agent_idle" && e.sessionId === id && h.events.indexOf(e) >= mark, 60_000);
	h.events.splice(0, h.events.length);
}
// Several sessions answer at the same time, each reading images and text files. "open" keeps the sessions for every round, "reopen" ends them after each one.
async function mixRounds(name: string, mode: "open" | "reopen", sessions: number, rounds: number, every: number, images: number, churn: string[]): Promise<void> {
	// The one added condition: while the sessions answer, large sessions are opened and closed one after another, as parked ones are when they come back.
	let churning = churn.length > 0; let reopened = 0;
	const big = churn.map((file) => { const id = "c" + ++n; const cwd = join(h.workDir, id); mkdirSync(cwd, { recursive: true }); const path = join(h.sessionDir, "zgw-" + id + ".jsonl"); writeFileSync(path, readFileSync(file, "utf8").replace("@CWD@", cwd)); fileSessions.push(path); return { path, cwd, id }; });
	const churnLoop = (async () => { for (let i = 0; churning; i++) { const c = big[i % big.length]!; const open = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: c.path, cwd: c.cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: c.id } }); await Bun.sleep(300); await h.omo.command("close_session", { sessionId: open.sessionId }); reopened++; await Bun.sleep(300); } })();
	const openAll = async () => await Promise.all(Array.from({ length: sessions }, async () => { const id = "x" + ++n; const cwd = join(h.workDir, id); mkdirSync(cwd, { recursive: true }); const open = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, "zgw-" + id + ".jsonl"), cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: id } }); if (CLAUDE) await h.omo.command("set_model", { sessionId: open.sessionId, provider: "anthropic-subscription", modelId: "claude-opus-5-5", scope: "session" }); return { id: open.sessionId, cwd }; }));
	let live = await openAll();
	for (let r = 1; r <= rounds; r++) {
		h.events.splice(0, h.events.length);
		await Promise.all(live.map(async (s) => {
			const files: string[] = [];
			for (let i = 0; i < images; i++) { const f = "r" + r + "-" + i + ".png"; writeFileSync(join(s.cwd, f), png(620)); files.push(f); }
			for (let i = 0; i < 2; i++) { const f = "r" + r + "-" + i + ".txt"; writeFileSync(join(s.cwd, f), Array.from({ length: 700 }, () => word() + " " + word() + " " + word() + " " + word()).join("\n")); files.push(f); }
			const idle = h.waitForEvent("agent_idle", (e: { type: string; sessionId?: string }) => e.type === "agent_idle" && e.sessionId === s.id, 90_000);
			await h.omo.command("prompt", { sessionId: s.id, message: "READ " + files.join(" ") }); await idle;
		}));
		if (r % every === 0) await measure(name + " r" + r);
		if (mode === "reopen" && r < rounds) { await close(live.map((s) => s.id)); live = await openAll(); }
	}
	churning = false; await churnLoop; console.log("REOPENED", reopened);
	await Bun.sleep(20_000); await measure(name + " idle 20s", false, false);
	await close(live.map((s) => s.id)); await measure(name + " closed"); await Bun.sleep(15_000); await measure(name + " closed 15s");
}
// No forced collection until the end. Sessions answer at the same time and each is replaced after `life` turns, so what is alive stays about the same.
async function naturalRounds(name: string, sessions: number, images: number, plan: { rounds: number; every: number; life: number; churnEveryMs: number; gc?: boolean; holdBig?: boolean }, churn: string[]): Promise<void> {
	const fresh = async () => { const id = "y" + ++n; const cwd = join(h.workDir, id); mkdirSync(cwd, { recursive: true }); const open = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, "zgw-" + id + ".jsonl"), cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: id } }); if (CLAUDE) await h.omo.command("set_model", { sessionId: open.sessionId, provider: "anthropic-subscription", modelId: "claude-opus-5-5", scope: "session" }); return { id: open.sessionId, cwd }; };
	const big = churn.map((file) => { const id = "c" + ++n; const cwd = join(h.workDir, id); mkdirSync(cwd, { recursive: true }); const path = join(h.sessionDir, "zgw-" + id + ".jsonl"); writeFileSync(path, readFileSync(file, "utf8").replace("@CWD@", cwd)); fileSessions.push(path); return { path, cwd, id }; });
	let churning = big.length > 0; let reopened = 0;
	// holdBig: every large session stays open beside the others, and one at a time is closed and opened again.
	const heldBig = new Map<string, string>(); const openBig = async (c: { path: string; cwd: string; id: string }) => (await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: c.path, cwd: c.cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: c.id } })).sessionId;
	if (plan.holdBig) for (const c of big) heldBig.set(c.id, await openBig(c));
	const churnLoop = (async () => { for (let i = 0; churning; i++) { const c = big[i % big.length]!; if (plan.holdBig) { await h.omo.command("close_session", { sessionId: heldBig.get(c.id)! }); heldBig.set(c.id, await openBig(c)); reopened++; await Bun.sleep(plan.churnEveryMs); continue; } const open = { sessionId: await openBig(c) }; await Bun.sleep(1_000); await h.omo.command("close_session", { sessionId: open.sessionId }); reopened++; await Bun.sleep(plan.churnEveryMs); } })();
	const live: { id: string; cwd: string }[] = []; for (let i = 0; i < sessions; i++) live.push(await fresh());
	for (let r = 1; r <= plan.rounds; r++) {
		h.events.splice(0, h.events.length);
		await Promise.all(live.map(async (s) => {
			const files: string[] = [];
			for (let i = 0; i < images; i++) { const f = "r" + r + "-" + i + ".png"; writeFileSync(join(s.cwd, f), png(620)); files.push(f); }
			for (let i = 0; i < 2; i++) { const f = "r" + r + "-" + i + ".txt"; writeFileSync(join(s.cwd, f), Array.from({ length: 700 }, () => word() + " " + word() + " " + word() + " " + word()).join("\n")); files.push(f); }
			const idle = h.waitForEvent("agent_idle", (e: { type: string; sessionId?: string }) => e.type === "agent_idle" && e.sessionId === s.id, 90_000);
			await h.omo.command("prompt", { sessionId: s.id, message: "READ " + files.join(" ") }); await idle;
		}));
		for (let i = 0; i < live.length; i++) if ((r + i) % plan.life === 0) { await h.omo.command("close_session", { sessionId: live[i]!.id }); live[i] = await fresh(); }
		if (r % plan.every === 0) await measure(name + " r" + r, false, plan.gc === true);
		const free = Number(/free percentage: (\d+)/.exec(Bun.spawnSync(["memory_pressure", "-Q"]).stdout.toString())?.[1] ?? 100);
		if (free < 20) { console.log("STOPPED_FOR_MEMORY free%", free, "round", r); break; }
	}
	churning = false; await churnLoop; console.log("REOPENED", reopened);
	for (const id of heldBig.values()) await h.omo.command("close_session", { sessionId: id });
	await Bun.sleep(30_000); await measure(name + " idle 30s", false, false);
	await close(live.map((s) => s.id)); await Bun.sleep(5_000); await measure(name + " closed", false, false);
	await Bun.sleep(30_000); await measure(name + " closed 30s", false, false);
	await measure(name + " forced GC"); await Bun.sleep(15_000); await measure(name + " GC + 15s", false, false);
}
// Images come back from eval cells, across a process boundary. "text" does the same file reads and returns only sizes.
async function cellRounds(name: string, kind: "image" | "text" | "bash", sessions: number, rounds: number, every: number, images: number): Promise<void> {
	const live = await Promise.all(Array.from({ length: sessions }, async () => { const id = "e" + ++n; const cwd = join(h.workDir, id); mkdirSync(cwd, { recursive: true }); const open = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, "zgw-" + id + ".jsonl"), cwd, permissionPreset: "full-access", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: id } }); return { id: open.sessionId, cwd }; }));
	let shown = 0;
	for (let r = 1; r <= rounds; r++) {
		h.events.splice(0, h.events.length);
		await Promise.all(live.map(async (s) => {
			const files = Array.from({ length: images }, (_, i) => "r" + r + "-" + i + ".png"); for (const f of files) writeFileSync(join(s.cwd, f), png(620));
			const idle = h.waitForEvent("agent_idle", (e: { type: string; sessionId?: string }) => e.type === "agent_idle" && e.sessionId === s.id, 90_000);
			await h.omo.command("prompt", { sessionId: s.id, message: "EVAL " + kind + " " + files.join(" ") }); await idle;
			for (const f of files) rmSync(join(s.cwd, f));
		}));
		if (r === 1) { const last = readFileSync(join(h.sessionDir, readdirSync(h.sessionDir).filter((f) => f.startsWith("zgw-e")).at(-1)!), "utf8"); shown = last.split('"type":"image"').length - 1; console.log("CELL_CHECK", kind, "images in the first session:", shown, "text ok:", last.includes(".png "), "bash ok:", /bash 2 \d+/.test(last)); if (kind === "bash" && !/bash 2 \d+/.test(last)) { console.log(last.split("\n").filter((l) => l.includes("toolResult")).map((l) => l.slice(0, 700)).join("\n")); throw new Error("the shell commands did not run"); } if (kind === "image" && shown === 0) { console.log(last.split("\n").filter((l) => l.includes("toolResult")).map((l) => l.slice(0, 700)).join("\n")); throw new Error("the cells returned no image"); } }
		if (r % every === 0) await measure(name + " r" + r);
	}
	await close(live.map((s) => s.id)); await Bun.sleep(3_000); await measure(name + " closed"); await Bun.sleep(15_000); await measure(name + " closed 15s");
}
async function memoryRounds(name: string, target: "big" | "small" | "none", rounds: number, sessions: number, every: number, bigMB: number): Promise<void> {
	const agents = join(dirname(h.home), "omo-memory", "agents"); const cwd = join(h.workDir, "mem-" + ++n); mkdirSync(cwd, { recursive: true });
	const before = new Set(existsSync(agents) ? readdirSync(agents) : []);
	const ids: string[] = [];
	for (let i = 0; i < sessions; i++) { const open = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, "zgw-mem" + n + "-" + i + ".jsonl"), cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: "mem" + n + "-" + i } }); ids.push(open.sessionId); await turn(open.sessionId, "SAY first"); }
	const made = readdirSync(agents).filter((d) => !before.has(d) && existsSync(join(agents, d, "repo", ".git"))); if (made.length !== 1) throw new Error("memory folders made: " + made.join(","));
	const repo = join(agents, made[0]!, "repo"); mkdirSync(join(repo, "notes/facts"), { recursive: true });
	for (let i = 0; i < 1100; i++) writeFileSync(join(repo, "notes/facts", "small-" + i + ".md"), note("small note " + i, Array.from({ length: 18 }, (_, k) => fact(i * 100 + k)).join("")));
	let facts = 0; let body = ""; while (body.length < bigMB * 1048576) body += fact(++facts); writeFileSync(join(repo, "notes/facts/big.md"), note("daily facts", body));
	git(repo, "add", "-A"); git(repo, "commit", "-q", "-m", "seed the test notes");
	for (const id of ids) await turn(id, "SAY " + word() + " " + word());
	await measure(name + " seeded");
	for (let r = 1; r <= rounds; r++) {
		if (target !== "none") { const file = "notes/facts/" + (target === "big" ? "big.md" : "small-3.md"); appendFileSync(join(repo, file), fact(1_000_000 + r)); git(repo, "add", file); git(repo, "commit", "-q", "-m", "add a fact " + r); }
		for (const id of ids) await turn(id, "SAY " + word() + " " + word() + " " + word());
		if (r % every === 0) await measure(name + " r" + r);
	}
	await close(ids); await measure(name + " closed");
}
async function held(sessions: number, images: number, name: string): Promise<string[]> {
	const list = Array.from({ length: sessions }, () => { const id = "h" + ++n; const cwd = join(h.workDir, id); mkdirSync(cwd, { recursive: true }); return { name: id, cwd }; });
	const release = join(out, "release-" + name.replaceAll(" ", "-"));
	const ids: string[] = [];
	for (const s of list) {
		const open = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, "zgw-" + s.name + ".jsonl"), cwd: s.cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, context: { zgw_conv: s.name } });
		const files = Array.from({ length: images }, (_, i) => "h-" + i + ".png");
		for (const f of files) writeFileSync(join(s.cwd, f), png(620));
		ids.push(open.sessionId);
		await h.omo.command("prompt", { sessionId: open.sessionId, message: "HOLD " + release + " " + files.join(" ") });
		const until = Date.now() + 30_000; while (readdirSync(out).filter((f) => f.startsWith("release-" + name.replaceAll(" ", "-") + ".held-")).length < ids.length) { if (Date.now() > until) throw new Error("turn did not reach the hold"); await Bun.sleep(50); }
	}
	const prefix = "release-" + name.replaceAll(" ", "-") + ".held-"; const limit = Date.now() + 60_000;
	while (readdirSync(out).filter((f) => f.startsWith(prefix)).length < sessions) { if (Date.now() > limit) throw new Error("turns did not reach the hold"); await Bun.sleep(100); }
	h.events.splice(0, h.events.length);
	await measure(name + " running");
	const mark = h.events.length;
	writeFileSync(release, "");
	for (const id of ids) await h.waitForEvent("agent_idle", (e: { type: string; sessionId?: string }) => e.type === "agent_idle" && e.sessionId === id && h.events.indexOf(e) >= mark, 60_000);
	h.events.splice(0, h.events.length);
	return ids;
}
const close = (ids: string[]) => Promise.all(ids.map((sessionId) => h.omo.command("close_session", { sessionId })));
let failed: unknown; const kept: string[] = []; const fileSessions: string[] = [];
try {
	console.log("ENGINE", readdirSync(probeDir).filter((f) => f.startsWith("ready-")).join(" "));
	const keeper = await run(1, 1, 0);
	await close(await run(2, 1, 1));
	pickEngine();
	if (CLAUDE) { const seen = existsSync(join(out, "claude.log")) ? readFileSync(join(out, "claude.log"), "utf8") : ""; if (!seen.includes("turn bytes=")) throw new Error("the turns did not go through the fake claude"); console.log("CLAUDE_LANE_OK"); }
	await measure("start");
	for (const step of steps) {
		if (step.cells !== undefined) { await cellRounds(step.name, step.cells, step.sessions, step.rounds ?? 30, step.every ?? 10, step.images); continue; }
		if (step.natural !== undefined) { await naturalRounds(step.name, step.sessions, step.images, step.natural, step.churn ?? []); continue; }
		if (step.mix !== undefined) { await mixRounds(step.name, step.mix, step.sessions, step.rounds ?? 40, step.every ?? 10, step.images, step.churn ?? []); continue; }
		if (step.memory !== undefined) { await memoryRounds(step.name, step.memory, step.rounds ?? 40, step.sessions, step.every ?? 10, step.bigMB ?? 2); continue; }
		if (step.file !== undefined) {
			const name = "f" + ++n; const cwd = join(h.workDir, name); mkdirSync(cwd, { recursive: true });
			const text = readFileSync(step.file, "utf8"); const path = join(h.sessionDir, "zgw-" + name + ".jsonl"); fileSessions.push(path);
			writeFileSync(path, text.replace("@CWD@", cwd));
			const t0 = performance.now();
			const open = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: path, cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", auto_title: false, provider: "fake", modelId: "fake-1", context: { zgw_conv: name } });
			await h.omo.command("set_model", { sessionId: open.sessionId, provider: "fake", modelId: "fake-1", scope: "session" });
			console.log("OPENED", step.name, Math.round(performance.now() - t0), "ms");
			await measure(step.name + " open", false);
			if (step.turn !== false) {
				const mark = h.events.length;
				await h.omo.command("prompt", { sessionId: open.sessionId, message: "SAY turn" });
				await h.waitForEvent("agent_idle", (e: { type: string; sessionId?: string }) => e.type === "agent_idle" && e.sessionId === open.sessionId && h.events.indexOf(e) >= mark, 90_000);
				h.events.splice(0, h.events.length);
				await measure(step.name + " turn", false);
			}
			if (step.keep) { kept.push(open.sessionId); continue; }
			await h.omo.command("close_session", { sessionId: open.sessionId });
			await measure(step.name + " closed", step.snapshot);
			continue;
		}
		if (step.name === "close kept") { await close(kept.splice(0)); await measure("kept closed", step.snapshot); continue; }
		if (step.wait !== undefined) { await Bun.sleep(step.wait * 1000); await measure(step.name, false, step.gc ?? false); continue; }
		const ids = step.hold ? await held(step.sessions, step.images, step.name) : await run(step.sessions, step.turns, step.images);
		await measure(step.name + " open");
		if (step.keepOpen) continue;
		await close(ids);
		await measure(step.name + " closed", step.snapshot);
	}
} catch (error) { failed = error; console.error("REPRO_FAILED", error); writeFileSync(join(out, "process.log"), h.processLog()); }
finally { for (const f of fileSessions) rmSync(f, { force: true }); cpSync(h.sessionDir, join(out, "sessions"), { recursive: true }); await h.stop(); rmSync(probeDir, { recursive: true, force: true }); }
if (failed) process.exit(1);
console.log("REPRO_DONE");
process.exit(0);
