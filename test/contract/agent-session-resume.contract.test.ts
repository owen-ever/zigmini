import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OmoClient } from "../../src/omo/client.ts";
import { connectInboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";
import { definition } from "../unit/agent-session.guards.ts";
import { within } from "./harness.ts";

type Agent = { id: string; convId: string; definitionSha: string; appliedSha: string | null; stale: boolean; staleReason?: string };
type Controls = { model: { provider: string; id: string }; thinkingLevel: string; sessionId: string };

test("stale QA 11/12/13: real engine restart retains file controls rather than new creation defaults", async () => {
	// The shared harness uses an isolated HOME and two HTTP fake models, never subscription credentials.
	const server = await startInboxServer({ agentsOpen: true });
	const h = server.harness;
	const web = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	const request = (path: string, method = "GET", body?: unknown) => fetch(`${server.webUrl}${path}`, {
		method, signal: AbortSignal.timeout(30_000),
		...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
	});
	const down = Promise.withResolvers<void>(), up = Promise.withResolvers<void>(), ready = Promise.withResolvers<void>();
	let restarting = false, disconnected = false;
	const observer = new OmoClient(h.url, h.token, {
		onEvent() {},
		onStatus(status) {
			if (status === "ready") {
				ready.resolve();
				if (disconnected) up.resolve();
			}
			if (restarting && status === "disconnected") { disconnected = true; down.resolve(); }
		},
	});
	try {
		observer.start();
		await within(ready.promise, "restart observer ready", 10_000);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "stale-contract", version: "1" } }));
		const cases: { change: string; agent: Agent; path: string; before: Controls }[] = [];
		for (const change of ["model", "thinking", "body"]) {
			// Given A has a real persisted fake-model turn and an applied snapshot.
			const a = definition("model: { provider: fake, modelId: fake-1 }\nthinking: low\nrules: { gateway: false, install: false }");
			const created = await request("/api/agents", "POST", { source: a });
			expect(created.status).toBe(201);
			const agent: Agent = await created.json();
			expect((await request(`/api/commands?conv=${agent.convId}`)).status).toBe(200);
			const path = join(h.sessionDir, `zgw-${agent.convId}.jsonl`);
			const opened = await h.omo.command<{ sessionId: string; attached: boolean }>("open_session", {
				sessionPath: path, cwd: join(h.home, "agents", agent.id, "knowledge"),
			});
			expect(opened.attached).toBe(true);
			const mark = h.events.length;
			const settled = h.waitForEvent("persist agent turn", event =>
				h.events.indexOf(event) >= mark && event.sessionId === opened.sessionId && event.type === "agent_settled");
			await h.omo.command("prompt", { sessionId: opened.sessionId, message: "Hello" });
			await settled;
			expect(existsSync(path)).toBe(true);
			const before = await h.omo.command<Controls>("get_state", { sessionId: opened.sessionId });
			expect(before.model.id).toBe("fake-1");
			expect(before.thinkingLevel).toBe("low");
			const b = change === "model" ? a.replace("fake-1", "fake-2")
				: change === "thinking" ? a.replace("thinking: low", "thinking: high") : a + "\nBODY_B";
			expect((await request(`/api/agents/${agent.id}`, "PUT", { source: b })).status).toBe(200);
			cases.push({ change, agent, path, before });
		}
		// Subscribe to both transport and gateway state before terminating this harness's native child.
		const gatewayReady = web.wait(event => event.type === "omo.status" &&
			typeof event.data === "object" && event.data !== null && "status" in event.data && event.data.status === "ready", web.events.length, 90_000);
		const bridgePid = Number(readFileSync(join(h.home, "run/omo-bridge.pid"), "utf8"));
		const children = Bun.spawn(["pgrep", "-P", String(bridgePid)], { stdout: "pipe", stderr: "pipe" });
		const [exit, stdout, stderr] = await Promise.all([children.exited, new Response(children.stdout).text(), new Response(children.stderr).text()]);
		expect([exit, stderr]).toEqual([0, ""]);
		const pids = stdout.trim().split(/\s+/).map(Number);
		expect(pids).toHaveLength(1);
		const nativePid = pids[0];
		if (!nativePid || !Number.isSafeInteger(nativePid)) throw new Error("fixture_native_pid_missing");
		restarting = true;
		process.kill(nativePid, "SIGKILL");
		await within(down.promise, "native disconnected", 30_000);
		await within(up.promise, "native restarted", 90_000);
		await gatewayReady;
		// When gateway command discovery resumes the same files with B as creation defaults.
		for (const c of cases) {
			const mark = server.rpcCommands.length;
			expect((await request(`/api/commands?conv=${c.agent.convId}`)).status).toBe(200);
			const open = server.rpcCommands.slice(mark).find(frame => frame.type === "open_session" && frame.sessionPath === c.path);
			expect(open).toBeDefined();
			const attached = await h.omo.command<{ sessionId: string }>("open_session", {
				sessionPath: c.path, cwd: join(h.home, "agents", c.agent.id, "knowledge"),
			});
			const after = await h.omo.command<Controls>("get_state", { sessionId: attached.sessionId });
			// Then native keeps its durable identity and controls, while only a body-only change clears stale.
			expect(after.sessionId).toBe(c.before.sessionId);
			expect(after.model).toEqual(c.before.model);
			expect(after.thinkingLevel).toBe(c.before.thinkingLevel);
			const current: Agent = await (await request(`/api/agents/${c.agent.id}`)).json();
			if (c.change === "body") expect(current).toMatchObject({ stale: false, appliedSha: current.definitionSha });
			else expect(current).toMatchObject({ stale: true, staleReason: "unknown", appliedSha: null });
			console.log("REAL_AGENT_RESUME", JSON.stringify({ change: c.change, sameFile: open?.sessionPath === c.path,
				sameDurableId: after.sessionId === c.before.sessionId, openModel: open?.modelId, openThinking: open?.thinkingLevel,
				storedModel: after.model.id, storedThinking: after.thinkingLevel, appliedSha: current.appliedSha,
				savedSha: current.definitionSha, stale: current.stale, staleReason: current.staleReason }));
		}
		expect(h.fakeModelRequests().length).toBeGreaterThanOrEqual(3);
	} finally {
		observer.stop();
		try { await web.close(); }
		finally { await server.stop(); }
	}
	console.log("REAL_AGENT_RESUME cleanup=gateway,bridge,native,fake-model,sockets,temp-roots");
}, 180_000);
