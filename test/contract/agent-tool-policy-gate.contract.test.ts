import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, watch, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { contractEngineRoot } from "../fixtures/contract-engine.ts";
import { manifestOf, verifyHashes } from "../../src/engine/install.ts";
import { Store } from "../../src/store.ts";
import { engineCommands, pushSessionPolicy, type EnginePolicy } from "../../src/agent/tool-delivery.ts";

// Plan agent-isolation-review-20261114 todo 1, attempt 2 (operator decision 2026-11-21, command_seq 64). An APFS clone of the real engine
// (manifest hashes verified) is started the way production starts it (omo-ai/bin/omo.js --mode rpc) in an isolated home with no auth, so
// the omo-ai plugin registers thread_close, thread_archive and js_kernel_guard. Grants for those tools, for thread_bind, and for a ready
// control tool (read) are stored in a real Store. The production push (pushSessionPolicy over engineCommands) applies the policy, and a
// -e probe extension calls each tool through the engine's own executeTool. The tools that must not run never execute; read still runs.
// Since todo 16 thread_close and thread_archive are delivered: the engine's t16 fence runs them only on a thread the agent owns
// (test/contract/agent-thread-ownership.contract.test.ts, on the candidate engine); this shipped-engine test only checks the push.

const REPO = new URL("../../", import.meta.url).pathname;
const REAL_HOME = homedir();
const WAIT_MS = 60_000;
const AGENT = "agent-a";
const CONV = "agent-conv";
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:gate" } as const;

// F3-N5: this test verifies the shipped (deploy) manifest's hashes, so its engine is the engine under test (ZGW_OMO_BIN, else the
// built contract engine), never AGENT_TOOL_ENGINE_SOURCE: since todo 30 that names the isolation base (contract-engine.ts
// isolationBaseRoot), whose files differ from the deploy hashes by design.
const engineSource = (): string => contractEngineRoot();

const PROBE = `
import { appendFileSync } from "node:fs";
export default function (pi) {
	pi.rpc.handle("zgw.agent_tool_tools", () => ({ exposed: true }));
	pi.rpc.handle("t01.exec", async (data) => {
		try {
			const result = await pi.executeTool(data.name, data.args, { activateInactiveTool: true });
			return { outcome: "ran", text: JSON.stringify(result?.content ?? null).slice(0, 2000) };
		} catch (error) {
			const code = typeof error?.code === "string" ? error.code : null;
			// executeTool throws these codes before the tool body (agent-session.js executeTool); any other error came from the body.
			const before = ["blocked", "unknown_tool", "inactive_tool", "invalid_params"];
			return { outcome: before.includes(code) ? code : "ran", code, message: String(error?.message ?? error).slice(0, 2000) };
		}
	});
	pi.on("session_start", () => appendFileSync(process.env.T01_READY_FILE, "ready\\n"));
}
`;

interface Exec { outcome: string; code?: string | null; message?: string; text?: string }

test("a registered agent's stored grants for js_kernel_guard and thread_bind run nothing on the real engine; thread_close and thread_archive are pushed; a granted read still runs", async () => {
	const source = engineSource();
	const temp = mkdtempSync(join(tmpdir(), "zgw-agent-tool-policy-gate-"));
	let child: ReturnType<typeof Bun.spawn> | undefined;
	let store: Store | undefined;
	try {
		for (const dir of ["home", "agent", "sessions", "work", "ext", "store"]) mkdirSync(join(temp, dir));
		writeFileSync(join(temp, "work", "listed.txt"), "listed\n");
		const engine = join(temp, "engine");
		expect(Bun.spawnSync(["cp", "-cR", source, engine]).exitCode).toBe(0);
		const manifest = manifestOf((JSON.parse(readFileSync(join(REPO, "src/engine/compat.json"), "utf8")) as { omo: string }).omo, join(REPO, "host/omo-check/patches"))!;
		verifyHashes(engine, manifest, "patchedSha256");
		const ext = join(temp, "ext");
		writeFileSync(join(ext, "probe.mjs"), PROBE);
		writeFileSync(join(temp, "agent/settings.json"), JSON.stringify({ snapshot: false }));
		const ready = join(ext, "ready.txt");

		// Stored grants of a managed agent, allowed by the owner as an inbox allow would.
		store = new Store(join(temp, "store"));
		store.createConversation(CONV, "agent");
		store.toolPermissions.startManaged(AGENT);
		// Todo 30 (bug 549): computer, omo_browser_bridge and omo_desktop_toolkit have no enforcing adapter; their stored grants (an
		// older grant, as an inbox allow of an earlier version made) must reach no engine policy and run nothing.
		for (const [name, operation] of [["thread_close", "control_owned"], ["thread_archive", "control_owned"], ["js_kernel_guard", "execute"],
			["thread_bind", "control_owned"], ["read", "read"], ["computer", "act"], ["omo_browser_bridge", "act"], ["omo_desktop_toolkit", "act"]] as const) {
			const req = store.createAgentToolRequest({ agentId: AGENT, convId: CONV, originInputSeq: 1, originKind: "user", durableSessionId: "durable-gate",
				logicalCallId: `seed-${name}`, sourceToolCallId: `seed-${name}`, toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: name, registrationDigest: "d".repeat(64) },
				operation, args: { name }, scope: null });
			store.answerAgentToolDecision(req.decisionId, { expectedRevision: store.getDecision(req.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: req.proposalDigest } } }, OWNER);
		}
		expect(store.toolPermissions.policyGrants(AGENT).grants.map((row) => row.toolKey.originalName).sort()).toEqual(["computer", "js_kernel_guard", "omo_browser_bridge",
			"omo_desktop_toolkit", "read", "thread_archive", "thread_bind", "thread_close"]);

		// Subscribe before the engine starts: resolve once the probe saw session_start.
		const started = Promise.withResolvers<void>();
		const watcher = watch(ext, () => { try { if (readFileSync(ready, "utf8").includes("ready")) started.resolve(); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } });
		child = Bun.spawn([process.execPath, join(engine, "node_modules/omo-ai/bin/omo.js"), "--mode", "rpc", "--session-dir", join(temp, "sessions"), "-e", join(ext, "probe.mjs")], {
			cwd: join(temp, "work"), stdin: "pipe", stdout: "pipe", stderr: "pipe",
			env: { HOME: join(temp, "home"), PATH: process.env.PATH ?? "", TMPDIR: tmpdir(), LANG: "en_US.UTF-8", OMO_CODING_AGENT_DIR: join(temp, "agent"),
				SENPI_CODING_AGENT_DIR: join(temp, "agent"), OMO_OFFLINE: "1", SENPI_OFFLINE: "1", T01_READY_FILE: ready },
		});
		const proc = child;
		const stderr = new Response(proc.stderr as ReadableStream).text();
		const pending = new Map<string, (line: Record<string, unknown>) => void>();
		void (async () => {
			let buffer = "";
			for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
				buffer += new TextDecoder().decode(chunk);
				for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
					const line = buffer.slice(0, at).trim();
					buffer = buffer.slice(at + 1);
					if (!line.startsWith("{")) continue;
					const message = JSON.parse(line) as Record<string, unknown>;
					if (message.type === "response" && typeof message.id === "string") pending.get(message.id)?.(message);
				}
			}
		})();
		const exited = proc.exited.then(async (code) => { throw new Error(`engine_exited:${code}:${(await stderr).slice(-800)}`); });
		let timer: ReturnType<typeof setTimeout> | undefined;
		const bounded = <T>(promise: Promise<T>, label: string) => Promise.race([promise, exited,
			new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout:${label}`)), WAIT_MS); })]).finally(() => clearTimeout(timer));
		await bounded(started.promise, "session_start");
		watcher.close();
		let next = 0;
		const policies: EnginePolicy[] = [];
		const command = async (type: string, params: Record<string, unknown>): Promise<unknown> => {
			const id = `gate-${++next}`;
			if (type === "zgw.agent_tool_policy") policies.push(params.policy as EnginePolicy);
			const answered = new Promise<Record<string, unknown>>((done) => pending.set(id, done));
			(proc.stdin as import("bun").FileSink).write(`${JSON.stringify({ id, type, ...params })}\n`);
			const response = await bounded(answered, type);
			pending.delete(id);
			if (response.success !== true) throw new Error(`rpc_failed:${type}:${String(response.error)}`);
			return response.data;
		};
		const exec = (name: string, args: Record<string, unknown>) => command("extension_request", { name: "t01.exec", data: { name, args } }) as Promise<Exec>;

		// The production push of the stored grants.
		expect(await pushSessionPolicy({ ledger: store.toolPermissions, engine: engineCommands(command) }, { agentId: AGENT, durableSessionId: "durable-gate" }))
			.toMatchObject({ state: "applied" });
		const gated = {
			js_kernel_guard: await exec("js_kernel_guard", {}),
			thread_bind: await exec("thread_bind", { thread: "other-thread" }),
		};
		const unadapted = {
			computer: await exec("computer", { action: "screenshot" }),
			omo_browser_bridge: await exec("omo_browser_bridge", { action: "snapshot" }),
			omo_desktop_toolkit: await exec("omo_desktop_toolkit", { action: "screenshot" }),
		};
		for (const [label, result] of Object.entries(unadapted)) expect(result.outcome, `${label}: ${result.message ?? ""}`).not.toBe("ran");
		const executions = [...Object.values(gated), ...Object.values(unadapted)].filter((result) => result.outcome === "ran").length;
		// Held for consent (the policy's missing: hold), never run; thread_bind is not registered by 5.1.79 at all.
		expect(Object.fromEntries(Object.entries(gated).map(([label, result]) => [label, result.outcome]))).toEqual({ js_kernel_guard: "blocked", thread_bind: "unknown_tool" });
		expect(executions).toBe(0);
		for (const [label, result] of Object.entries(gated)) if (label !== "thread_bind") expect(result.message, label).toContain("permission_pending");
		const pushed = policies.at(-1)!.grants.map((grant) => grant.toolName);
		expect(pushed).toContain("read");
		for (const name of ["thread_close", "thread_archive"]) expect(pushed).toContain(name);
		for (const name of ["js_kernel_guard", "thread_bind", "computer", "omo_browser_bridge", "omo_desktop_toolkit"]) expect(pushed).not.toContain(name);
		// Control: an ungranted ready tool is held too (the policy is live, nothing written), and the granted read runs after all of the above
		// (no blanket deny, and the session was not closed by any of the calls above).
		expect((await exec("write", { path: "created.txt", content: "x" })).outcome).toBe("blocked");
		expect(existsSync(join(temp, "work", "created.txt"))).toBe(false);
		const listed = await exec("read", { path: "listed.txt" });
		expect(listed.outcome).toBe("ran");
		expect(listed.text).toContain("listed");
		console.log("AGENT_TOOL_POLICY_GATE", JSON.stringify({ engine: source.replace(REAL_HOME, "~"), manifestRevision: manifest.revision, pushed,
			gated: Object.fromEntries(Object.entries(gated).map(([label, result]) => [label, result.outcome])),
			unadapted: Object.fromEntries(Object.entries(unadapted).map(([label, result]) => [label, [result.outcome, result.code ?? null]])), executions, effects: executions, control: listed.outcome }));
	} finally {
		if (child && child.exitCode === null && child.signalCode === null) { child.kill("SIGTERM"); await child.exited; }
		store?.close();
		const left = Bun.spawnSync(["ps", "-axo", "pid=,command="]).stdout.toString().split("\n").filter((line) => line.includes(temp));
		removeOwnedTemp(realpathSync(temp));
		console.log("AGENT_TOOL_POLICY_GATE_CLEANUP", JSON.stringify({ processesLeft: left.length, action: "remove" }));
		expect(left).toEqual([]);
	}
}, 120_000);
