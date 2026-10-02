import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { admission, connectNative, executeCutover, protectedHashes, snapshots, type Lifecycle } from "../../host/omo-check/account-cutover.ts";
import { record } from "../../src/maintenance.ts";
import { connectInboxSocket } from "../fixtures/inbox-server.ts";
import { startAccountCutoverFixture as fixture, accountCutoverLifecycle } from "../fixtures/account-cutover.ts";
import { within } from "../contract/harness.ts";

test("cutover fence uses accepted-input evidence and ignores stored unanswered inbox records", async () => {
	const { server, config } = await fixture();
	const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	try {
		const before = await admission(config);
		expect(before.blocker).toBeNull();
		const decisions = await (await fetch(`${server.webUrl}/api/decisions`)).json();
		expect(decisions.counters.unresolved).toBe(3);
		const stale = await fetch(`${server.webUrl}/internal/cutover`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}` },
			body: JSON.stringify({ operation: "acquire", id: crypto.randomUUID(), cutoff: "stale" }),
		});
		expect(stale.status).toBe(409);
		expect((await admission(config)).owner).toBeNull();
		const id = crypto.randomUUID();
		await admission(config, { operation: "acquire", id, cutoff: before.ledger.sha256 });
		const refused = socket.wait((event) => event.type === "error" && record(event.data) && event.data.message === "maintenance_held");
		socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "must not be accepted" } }));
		await refused;
		const held = await admission(config);
		expect(held.ledger).toEqual(before.ledger);
		expect((await fetch(`${server.webUrl}/api/model`, { method: "PUT", body: "{}" })).status).toBe(503);
		await admission(config, { operation: "release", id, cutoff: before.ledger.sha256 });
		expect((await admission(config)).owner).toBeNull();
	} finally { await socket.close(); await server.stop(); }
}, 180_000);

test("controller preserves main peer and worker across real native replacement without auth changes", async () => {
	const { server, config } = await fixture();
	const h = server.harness;
	const stages: string[] = [];
	try {
		const initial = await snapshots(config, h.omo, (await admission(config)).ledger);
		for (const saved of initial.filter((value) => value.row.kind === "worker" || value.row.context.zgw_conv === "peer")) {
			await h.omo.command("extension_request", { sessionId: saved.row.sessionId, name: "zgw.set_model",
				data: { provider: "fake", modelId: "fake-2" } });
			await h.omo.command("set_thinking_level", { sessionId: saved.row.sessionId, level: "high", scope: "turn" });
		}
		const before = await snapshots(config, h.omo, (await admission(config)).ledger);
		const protectedBefore = protectedHashes(config);
		const result = await executeCutover(config, await accountCutoverLifecycle(server, config), (stage) => stages.push(stage));
		expect(result.status).toBe("verified");
		expect(result.sessionIds).toHaveLength(3);
		expect(stages).toEqual(["checked", "fenced", "drain-attempted", "replacement-ready", "preserved", "gateway-preserved", "verified"]);
		expect(protectedHashes(config)).toBe(protectedBefore);
		const client = await connectNative(config);
		try {
			for (const conv of ["main", "peer"]) expect((await fetch(`${server.webUrl}/api/commands?conv=${conv}`)).status).toBe(200);
			const after = await snapshots(config, client, (await admission(config)).ledger);
			expect(after.map((value) => value.row.durableSessionId).sort()).toEqual([...result.sessionIds].sort());
			for (const value of after) {
				const saved = before.find((entry) => entry.row.durableSessionId === value.row.durableSessionId);
				if (!saved) throw new Error("protected_peer_missing");
				expect(value.controls).toBe(saved.controls);
				expect(value.goal).toBe(saved.goal);
				expect({ ...value.row, sessionId: saved.row.sessionId }).toEqual(saved.row);
				expect(createHash("sha256").update(readFileSync(value.row.sessionPath).subarray(0, saved.bytes)).digest("hex"))
					.toBe(saved.history);
				const accounts = await client.command<{ accounts: { name: string; pinned: boolean }[] }>(
					"get_provider_accounts", { sessionId: value.row.sessionId, provider: "chatgpt-subscription" });
				expect(accounts.accounts.map((account) => account.name)).toEqual(["default", "login-2", "login-3"]);
				expect(accounts.accounts.filter((account) => account.pinned).map((account) => account.name)).toEqual(["default"]);
			}
		} finally { client.stop(); }
		expect(h.fakeModelRequests()).toEqual([]);
	} finally { await server.stop(); }
}, 240_000);

test("preflight HOLD and pre-drain rollback never retire the native generation", async () => {
	const { server, config } = await fixture();
	let replaced = false;
	const lifecycle: Lifecycle = {
		async prepare() { throw new Error("owned preflight fault"); },
		async replace() { replaced = true; },
		async stop() {},
	};
	try {
		await expect(executeCutover(config, lifecycle, () => {})).rejects.toThrow("owned preflight fault");
		expect(replaced).toBe(false);
		expect((await admission(config)).owner).toBeNull();
		const stages: string[] = [];
		await expect(executeCutover(config, { ...lifecycle, async prepare() {} }, (stage) => {
			stages.push(stage);
			if (stage === "fenced") throw new Error("owned post-fence fault");
		})).rejects.toThrow("owned post-fence fault");
		expect(stages).toEqual(["checked", "fenced", "HOLD"]);
		expect(replaced).toBe(false);
		expect((await admission(config)).owner).toBeNull();
	} finally { await server.stop(); }
}, 180_000);

test("drain uncertainty retains the fence without retry rollback or Goal mutation", async () => {
	const { server, config } = await fixture();
	let calls = 0;
	try {
		const before = protectedHashes(config);
		await expect(executeCutover(config, {
			async prepare() {},
			async replace() { calls++; throw new Error("uncertain native drain"); },
			async stop() {},
		}, () => {})).rejects.toThrow("uncertain native drain");
		expect(calls).toBe(1);
		expect((await admission(config)).owner).not.toBeNull();
		expect(protectedHashes(config)).toBe(before);
	} finally { await server.stop(); }
}, 180_000);

test("newly accepted input invalidates the reviewed cutoff before the fence or native signals", async () => {
	const { server, config } = await fixture();
	const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	let replacements = 0;
	try {
		const before = await admission(config);
		await expect(executeCutover(config, {
			async prepare() {
				const handled = socket.wait((event) => event.type === "main.input.handled");
				socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "/gpt-account" } }));
				await handled;
			},
			async replace() { replacements++; },
			async stop() {},
		}, () => {})).rejects.toThrow("cutover_input_changed");
		const after = await admission(config);
		expect(after.owner).toBeNull();
		expect(after.ledger.sha256).not.toBe(before.ledger.sha256);
		expect(replacements).toBe(0);
		expect(server.harness.fakeModelRequests()).toEqual([]);
	} finally { await socket.close(); await server.stop(); }
}, 180_000);

test("an executing native bash request holds before mutation while a stored Goal does not", async () => {
	const { server, config } = await fixture();
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const gate = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch() { entered.resolve(); await release.promise; return new Response("released"); },
	});
	let command: Promise<unknown> | undefined;
	let prepared = false;
	try {
		command = server.harness.omo.command("bash", {
			sessionId: server.mainSessionId,
			command: `curl --noproxy '*' -fsS http://127.0.0.1:${gate.port}/`,
		});
		await within(entered.promise, "native bash latch entered", 10_000);
		await expect(executeCutover(config, {
			async prepare() { prepared = true; },
			async replace() { throw new Error("must not replace active native"); },
			async stop() {},
		}, () => {})).rejects.toThrow("native_not_idle");
		expect(prepared).toBe(false);
		expect((await admission(config)).owner).toBeNull();
	} finally {
		release.resolve();
		try { if (command) await within(command, "native bash latch release", 10_000); }
		finally { gate.stop(true); await server.stop(); }
	}
}, 180_000);

test("HTTP command success cannot verify a peer changed after owning gateway rebind", async () => {
	const { server, config } = await fixture();
	const upstreams = new Set<WebSocket>();
	const closes: Promise<void>[] = [];
	let armed = false;
	let changed = false;
	const proxy = Bun.serve<{ upstream: WebSocket }>({
		hostname: "127.0.0.1", port: 0,
		async fetch(req, listener) {
			const url = new URL(req.url);
			if (url.pathname === "/ws") {
				const upstream = new WebSocket(server.webUrl.replace("http:", "ws:") + "/ws");
				upstreams.add(upstream);
				const opened = Promise.withResolvers<void>();
				const closed = Promise.withResolvers<void>();
				closes.push(closed.promise);
				upstream.addEventListener("open", () => opened.resolve(), { once: true });
				upstream.addEventListener("error", () => opened.reject(new Error("proxy_upstream_failed")), { once: true });
				upstream.addEventListener("close", () => { upstreams.delete(upstream); closed.resolve(); }, { once: true });
				await within(opened.promise, "proxy upstream ready before downstream", 10_000);
				return listener.upgrade(req, { data: { upstream } }) ? undefined : new Response("upgrade failed", { status: 400 });
			}
			const response = await fetch(new URL(url.pathname + url.search, server.webUrl), {
				method: req.method, headers: req.headers,
				...(req.method === "POST" ? { body: await req.arrayBuffer() } : {}),
				signal: AbortSignal.timeout(15_000),
			});
			if (armed && !changed && url.pathname === "/api/commands" && url.searchParams.get("conv") === "peer") {
				expect(response.status).toBe(200);
				const client = await connectNative(config);
				try {
					const listed = await client.command<{ sessions: { sessionId: string; context: { zgw_conv?: string } }[] }>(
						"list_sessions", { include_workers: true, include_all: true });
					const peer = listed.sessions.find((row) => row.context.zgw_conv === "peer");
					if (!peer) throw new Error("proxy_peer_missing");
					await client.command("extension_request", { sessionId: peer.sessionId, name: "zgw.set_model",
						data: { provider: "fake", modelId: "fake-2" } });
					changed = true;
				} finally { client.stop(); }
			}
			return response;
		},
		websocket: {
			open(socket) {
				socket.data.upstream.onmessage = (event) => socket.send(String(event.data));
				socket.data.upstream.onclose = () => socket.close();
			},
			message(socket, message) { socket.data.upstream.send(String(message)); },
			close(socket) { socket.data.upstream.close(); },
		},
	});
	const stages: string[] = [];
	try {
		await expect(executeCutover({ ...config, gateway: `http://127.0.0.1:${proxy.port}` },
			await accountCutoverLifecycle(server, config), (stage) => {
				stages.push(stage);
				if (stage === "preserved") armed = true;
			})).rejects.toThrow("protected_session_changed");
		expect(changed).toBe(true);
		expect(stages).not.toContain("verified");
		expect(stages.at(-1)).toBe("HOLD");
	} finally {
		for (const upstream of upstreams) upstream.close();
		proxy.stop(true);
		try { await within(Promise.all(closes), "proxy upstream teardown", 10_000); }
		finally { await server.stop(); }
	}
}, 240_000);

test("an older cutover API without retained rebind support holds before mutation", async () => {
	const { server, config } = await fixture();
	let mutations = 0;
	let prepared = false;
	const older = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(req) {
			if (req.method !== "GET") mutations++;
			const response = await fetch(`${server.webUrl}/internal/cutover`, {
				headers: { authorization: `Bearer ${server.harness.token}` },
				signal: AbortSignal.timeout(15_000),
			});
			const value: unknown = await response.json();
			if (!record(value)) throw new Error("cutover_response_missing");
			const { retainedRebind: _unsupported, ...oldContract } = value;
			return Response.json(oldContract);
		},
	});
	try {
		await expect(executeCutover({ ...config, gateway: `http://127.0.0.1:${older.port}` }, {
			async prepare() { prepared = true; },
			async replace() { throw new Error("unsupported gateway must not reach native replacement"); },
			async stop() {},
		}, () => {})).rejects.toThrow("cutover_rebind_contract_unavailable");
		expect(prepared).toBe(false);
		expect(mutations).toBe(0);
		expect((await admission(config)).owner).toBeNull();
	} finally { older.stop(true); await server.stop(); }
}, 180_000);
