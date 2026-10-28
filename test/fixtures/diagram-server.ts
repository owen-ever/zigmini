import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineBuildId } from "../../src/engine/build-id.ts";
import { manifestOf } from "../../src/engine/install.ts";
import { omoAi } from "../../src/engine/omo-ai.ts";
import { Store } from "../../src/store.ts";
import { DIAGRAM_FIXTURES, DIAGRAM_IMAGE, DIAGRAM_IMAGE_BYTES } from "./diagram-data.ts";
import { startInboxServer } from "./inbox-server.ts";
import { installedVersions } from "../contract/harness.ts";

export function requireDiagramEngine(): string {
	const binary = process.env.ZGW_OMO_BIN;
	const version = omoAi.pinnedVersion();
	const manifest = manifestOf(version);
	if (!binary || !manifest ||
		!realpathSync(binary).endsWith(`/${engineBuildId(version, manifest.revision)}/node_modules/omo-ai/bin/omo.js`) ||
		installedVersions().omo !== version) throw new Error("diagram_delivery_requires_explicit_immutable_pinned_engine");
	return binary;
}

export async function startDiagramServer() {
	let otherSeq = 0;
	const server = await startInboxServer({
		omoBin: requireDiagramEngine(),
		modelFixture: new URL("./diagram-model.ts", import.meta.url).pathname,
		prepare(_harness, dataDir) {
			const media = join(dataDir, "..", "media");
			mkdirSync(media, { recursive: true });
			writeFileSync(join(media, DIAGRAM_IMAGE), DIAGRAM_IMAGE_BYTES);
			const store = new Store(dataDir);
			try {
				store.createConversation("diagram-unrelated", "Unrelated fixture");
				otherSeq = store.appendEvent("diagram-unrelated", "message.final", {
					itemId: "diagram-unrelated-answer", text: "Unrelated conversation source.",
				}).seq;
			} finally { store.close(); }
		},
	});
	writeFileSync(join(server.harness.home, "access.json"), JSON.stringify({ url: server.appUrl }));
	const control = async (path: string, body?: unknown): Promise<Response> => {
		const response = await fetch(`${server.harness.fakeModelUrl}/__control/${path}`, {
			method: body === undefined ? "GET" : "POST",
			...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
			signal: AbortSignal.timeout(60_000),
		});
		if (!response.ok) throw new Error(`diagram_control:${path}:${response.status}`);
		return response;
	};
	return {
		server, otherSeq, control,
		async arm(id: string, fixture: string, prompt?: string) { await control("arm", { id, fixture, prompt }); },
		async release(id: string) { await control(`release/${id}`, {}); },
		async stop() {
			try { await control("release-all", {}); }
			finally { await server.stop(); }
		},
	};
}

/** Optional QA control port, bounded to this test-only range. Never a public listener. */
export function diagramControlPort(value: string | undefined): number {
	const port = value === undefined ? 0 : Number(value);
	if (!Number.isInteger(port) || (port !== 0 && (port < 19080 || port > 19099))) throw new Error("diagram_control_port_requires_0_or_19080_through_19099");
	return port;
}

if (import.meta.main) {
	const stopped = Promise.withResolvers<void>();
	const shutdown = () => stopped.resolve();
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	let fixture: Awaited<ReturnType<typeof startDiagramServer>> | undefined;
	let controlServer: ReturnType<typeof Bun.serve> | undefined;
	const deadline = setTimeout(shutdown, 30 * 60_000);
	try {
		const port = diagramControlPort(process.env.ZGW_DIAGRAM_CONTROL_PORT);
		fixture = await startDiagramServer();
		const active = fixture;
		controlServer = Bun.serve({
			hostname: "127.0.0.1", port, idleTimeout: 0,
			async fetch(request) {
				if (request.headers.has("origin")) return new Response("origin denied", { status: 403 });
				const url = new URL(request.url);
				// Browser origins and DNS rebinding cannot reach the test controls.
				if (url.hostname !== "127.0.0.1") return new Response("host denied", { status: 403 });
				if (url.pathname === "/fixtures" && request.method === "GET") return Response.json(DIAGRAM_FIXTURES);
				if (url.pathname === "/restart" && request.method === "POST") {
					await active.server.restart();
					return Response.json({ ok: true });
				}
				if (url.pathname === "/shutdown" && request.method === "POST") {
					shutdown();
					return Response.json({ ok: true });
				}
				if (/^\/(?:arm|release\/[a-z0-9-]{1,48}|release-all)$/.test(url.pathname) && request.method === "POST") {
					return active.control(url.pathname.slice(1), await request.json());
				}
				if (/^\/(?:entered\/[a-z0-9-]{1,48}|captures|state)$/.test(url.pathname) && request.method === "GET") {
					return active.control(url.pathname.slice(1));
				}
				return new Response("not found", { status: 404 });
			},
		});
		console.log(`DIAGRAM_QA_READY ${JSON.stringify({
			webUrl: active.server.webUrl, appUrl: active.server.appUrl,
			controlUrl: `http://127.0.0.1:${controlServer.port}`,
			fixtures: DIAGRAM_FIXTURES.map(({ id }) => id), otherSeq: active.otherSeq,
		})}`);
		await stopped.promise;
	} finally {
		clearTimeout(deadline);
		controlServer?.stop(true);
		await fixture?.stop();
		process.removeListener("SIGINT", shutdown);
		process.removeListener("SIGTERM", shutdown);
		console.log("DIAGRAM_QA_CLEANED");
	}
}
