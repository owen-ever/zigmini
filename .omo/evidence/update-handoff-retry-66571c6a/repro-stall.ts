// Symptom 1 of the 2.1.0-beta update failure on another Mac: "Check of the new generation (slot a) failed: Could not
// connect to slot a". Starts the REAL bridge of <package> as the new slot a (slot b active) on a copy of a real engine in
// an isolated ZIGMINI_HOME and HOME, waits until the bridge reports its engine running, then runs that package's own
// generationHealth. Mode `stall<ms>` stops the engine process with SIGSTOP for <ms> right before the check, the way a busy
// or slow Mac stalls a new engine's event loop just after it opened its socket; `normal` does not.
// Usage: bun repro-stall.ts <empty work dir> <normal|stall<ms>> <package tree> <engine folder> <port>
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [work, mode, pkg, engineSrc, portText] = process.argv.slice(2) as [string, string, string, string, string];
const port = Number(portText);
const home = join(work, "home");
const zh = join(work, "zhome");
const agent = join(work, "agent");
const snap = join(zh, "generations", "repro");
const engineName = basename(engineSrc);
for (const dir of [home, agent, join(zh, "run"), join(zh, "omo"), join(zh, "logs"), join(zh, "sessions")]) mkdirSync(dir, { recursive: true });
cpSync(pkg, snap, { recursive: true });
Bun.spawnSync(["cp", "-c", "-R", engineSrc, join(zh, "omo", engineName)]);
symlinkSync(engineName, join(zh, "omo", "current"));

const consent = await import(join(snap, "src/consent/consent.ts"));
consent.writeConsent(zh, consent.newRecord(consent.loadNotice(), "repro", new Date()));
const record = { slot: "a", state: "starting", port, version: "repro", snapshot: snap, engine: engineName, since: new Date().toISOString() };
writeFileSync(join(zh, "run", "runtime-slots.json"), JSON.stringify({ schema: 1, slots: [{ ...record, slot: "b", state: "active", port: port + 1 }, record] }));

const env: Record<string, string> = {
	PATH: "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin", HOME: home, USER: process.env.USER ?? "", LOGNAME: process.env.LOGNAME ?? "",
	TMPDIR: process.env.TMPDIR ?? "/tmp", LANG: "en_US.UTF-8", ZIGMINI_HOME: zh, ZGW_OMO_AGENT_DIR: agent,
	ZGW_RUNTIME_SLOT: "a", ZGW_RUNTIME_ENGINE: engineName, ZGW_OMO_PORT: String(port), ZGW_PORT: String(port + 7),
};
const scrub = (text: string) => text.replaceAll(work, "<work>").replaceAll(process.env.HOME ?? "\u0000", "~");
const t0 = Date.now();
const ms = () => Date.now() - t0;
const bridge = Bun.spawn([process.execPath, join(snap, "host/omo-bridge/bridge.ts")], { cwd: zh, env,
	stdout: Bun.file(join(zh, "logs", "bridge.log")), stderr: Bun.file(join(zh, "logs", "bridge.err.log")) });
console.log(`mode=${mode} engine=${engineName}`);

const tokenFile = join(zh, "secrets", "omo-ws-token");
const status = async (): Promise<{ omo?: string; omoPid?: number } | null> => {
	if (!existsSync(tokenFile)) return null;
	try {
		const res = await fetch(`http://127.0.0.1:${port}/internal/generation`, { method: "POST",
			headers: { authorization: `Bearer ${readFileSync(tokenFile, "utf8").trim()}`, "content-type": "application/json" }, body: '{"action":"status"}', signal: AbortSignal.timeout(5000) });
		return res.status === 200 ? await res.json() as { omo?: string; omoPid?: number } : null;
	} catch {
		return null;
	}
};

let omoPid: number | undefined;
let result = "not_run";
try {
	const deadline = Date.now() + 90_000;
	let st = await status();
	while (st?.omo !== "running" && Date.now() < deadline && bridge.exitCode === null) {
		await Bun.sleep(1000);
		st = await status();
	}
	omoPid = st?.omoPid;
	console.log(`t=${ms()}ms generation status omo=${st?.omo}`);
	if (st?.omo === "running") {
		const { generationHealth } = await import(join(snap, "src/update/handoff-system.ts"));
		const stall = /^stall(\d+)$/.exec(mode);
		if (stall && omoPid !== undefined) {
			process.kill(omoPid, "SIGSTOP");
			console.log(`t=${ms()}ms engine SIGSTOP for ${stall[1]}ms`);
			setTimeout(() => {
				try {
					process.kill(omoPid!, "SIGCONT");
					console.log(`t=${ms()}ms engine SIGCONT`);
				} catch {
					// the engine already exited
				}
			}, Number(stall[1]));
		}
		const h0 = ms();
		const health = await generationHealth(record, readFileSync(tokenFile, "utf8").trim(), join(zh, "sessions"), home);
		result = health === null ? "ok" : String(health);
		console.log(`t=${ms()}ms generationHealth took ${ms() - h0}ms -> ${result}`);
	}
} finally {
	bridge.kill("SIGTERM");
	await Promise.race([bridge.exited, Bun.sleep(15_000)]);
	if (bridge.exitCode === null) bridge.kill("SIGKILL");
	if (omoPid !== undefined) {
		try {
			process.kill(omoPid, 0);
			process.kill(omoPid, "SIGKILL");
			console.log("engine was still alive after the bridge stopped; killed");
		} catch {
			console.log("engine gone with the bridge");
		}
	}
	const lines = readFileSync(join(zh, "logs", "bridge.err.log"), "utf8").split("\n").filter((line) => /requester|lost|timed out|stall|did not prove/i.test(line));
	console.log(scrub(lines.slice(0, 12).join("\n")));
	console.log(`VERDICT ${result === "ok" ? "PASS" : "FAIL"} mode=${mode}: ${result}`);
}
