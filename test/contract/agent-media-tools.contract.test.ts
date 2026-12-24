import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { startHarness, type Harness } from "./harness.ts";
import { buildEngineClone, managedAgentContext } from "../fixtures/agent-tool-engine.ts";
import { definition } from "../fixtures/agent-control.ts";
import { removeOwnedTemp, testTrashEnv } from "../fixtures/owned-temp.ts";
import { Store } from "../../src/store.ts";
import { AgentToolBindings } from "../../src/hub.ts";
import { boundEngineCommand, engineBinding, engineCommands, pushSessionPolicy } from "../../src/agent/tool-delivery.ts";
import type { ToolKey } from "../../src/agent/tool-permission-types.ts";

// Plan agent-isolation-review-20261114 todo 12 (GAP-2, BC5, PV-15) on the real candidate engine, started like production: the bridge harness
// launches `omo --mode rpc` with the bridge's agent-control extension, the agent's conversation is opened with its managed context, the Hub's
// binding is installed and the owner's grants are pushed. The model is the local scripted provider test/fixtures/agent-media-model.ts, which
// also serves look_at's vision request and generate_image's OpenAI Images request on 127.0.0.1 and logs the sha256 of every base64 payload
// it received. Every tool runs from a real model turn through the engine's registered tool (generate_image through eval, its production route).

const REPO = new URL("../../", import.meta.url).pathname;
const AGENT = "media-agent", CONV = "media-conversation";
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:t12" } as const;
const PNG_A = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PNG_B = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const PDF = Buffer.from("%PDF-1.4\n% t12 fixture document\n%%EOF\n");
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(64, 7)]);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const OPERATIONS: Record<string, readonly string[]> = { read: ["list", "read"], write: ["write"], eval: ["execute"], look_at: ["inspect"],
	read_video: ["inspect"], show_html_page: ["display"], generate_image: ["generate"] };

type Logged = { kind: string; id: string | null; tools: string[]; media: { type: string; sha256: string }[] };
type ExecEvent = { phase: string; kind: string; root: string | null; published?: string[]; refused?: { name: string; reason: string }[] };

/** Every file under `root` (relative path -> sha256), links reported as links. */
function tree(root: string, base = root, out = new Map<string, string>()): Map<string, string> {
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		const path = join(root, entry.name);
		if (entry.isDirectory()) tree(path, base, out);
		else out.set(relative(base, path), entry.isSymbolicLink() ? "link" : sha(readFileSync(path)));
	}
	return out;
}

test("T12 media input, outbound bytes, outputs and HTML display of a registered agent stay inside its grants on the real engine", async () => {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t12-media-")));
	const store = new Store(join(temp, "store"));
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/api/profile") return Response.json({ nickname: "Fixture", agentName: "Fixture" });
		if (path === `/internal/agent/${AGENT}`) return Response.json(definition());
		return new Response("not found", { status: 404 });
	} });
	let h: Harness | undefined;
	try {
		const engine = buildEngineClone(temp);
		h = await startHarness({ omoBin: join(engine, "node_modules/.bin/omo"), workUrl: `http://127.0.0.1:${gateway.port}`,
			modelFixture: join(REPO, "test/fixtures/agent-media-model.ts"), modelInput: ["text", "image", "video"],
			extensions: [join(REPO, "host/omo-bridge/agent-control.ts"), join(REPO, "test/fixtures/agent-media-probe.ts")],
			// Bug 450: the bridge's executor trashes each launch root through the tests' trash stand-in into this temp root.
			inheritedEnv: { ...process.env, ...testTrashEnv(join(temp, "trash")) }, cleanupRoot: async (root) => { removeOwnedTemp(root); } });
		const harness = h;
		const knowledge = join(h.home, "agents", AGENT, "knowledge");
		const other = join(h.home, "agents", "other-agent", "knowledge");
		for (const dir of ["outputs", "notes", "source"]) mkdirSync(join(knowledge, dir), { recursive: true });
		mkdirSync(other, { recursive: true });
		writeFileSync(join(knowledge, "notes/pic.png"), PNG_A);
		writeFileSync(join(knowledge, "notes/doc.pdf"), PDF);
		writeFileSync(join(knowledge, "notes/clip.mp4"), MP4);
		writeFileSync(join(knowledge, "notes/renamed.png"), "not an image, only text named like one\n");
		writeFileSync(join(knowledge, "notes/renamed.mp4"), "not a video either\n");
		writeFileSync(join(knowledge, "notes/big.png"), Buffer.concat([PNG_A, Buffer.alloc(11 * 1024 * 1024, 1)]));
		writeFileSync(join(knowledge, "outputs/taken.png"), PNG_A);
		// Another agent's image and a host file: never read, sent, shown or changed. A link inside this agent's folder points at the first.
		writeFileSync(join(other, "secret.png"), PNG_B);
		writeFileSync(join(temp, "host-secret.png"), PNG_B);
		symlinkSync(join(other, "secret.png"), join(knowledge, "notes/link.png"));
		const otherBefore = tree(other);

		store.createConversation(CONV, "agent", AGENT);
		store.toolPermissions.startManaged(AGENT);
		const opened = await h.omo.command<{ sessionId: string; state: { sessionId: string } }>("open_session", {
			sessionPath: join(h.sessionDir, "t12.jsonl"), cwd: knowledge, kind: "interactive", promptSurface: "app",
			permissionPreset: "full-access", retain_on_disconnect: true, context: managedAgentContext(AGENT, CONV),
		});
		const command = (type: string, params: Record<string, unknown>) => harness.omo.command(type, { ...params, sessionId: opened.sessionId });
		const issued = new AgentToolBindings().bind({ role: "agent", agentId: AGENT, convId: CONV, convEpoch: 1,
			lifecycleEpoch: store.toolPermissions.policyGrants(AGENT).view.lifecycleEpoch, durableSessionId: opened.state.sessionId,
			sessionPath: join(h.sessionDir, "t12.jsonl") }, () => true);
		await command("extension_request", { name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		const binding = engineBinding(issued.identity);
		const registry = await command("extension_request", { name: "t12.registry" }) as { tools: { name: string; key: ToolKey }[] };
		/** The owner allows one tool through the real Store decision flow, as its card would (file tools scoped to the knowledge folder). */
		const grant = (name: string) => {
			const key = registry.tools.find((tool) => tool.name === name)?.key;
			if (!key) throw new Error(`t12_unregistered:${name}`);
			const id = `seed-${name}-${crypto.randomUUID()}`;
			const request = store.createAgentToolRequest({ agentId: AGENT, convId: CONV, originInputSeq: 1, originKind: "user", durableSessionId: "seed",
				logicalCallId: id, sourceToolCallId: id, toolKey: key, operation: OPERATIONS[name]![0]!, args: {},
				scope: name === "read" || name === "write" ? { resources: [`path:${knowledge}`] } : null });
			store.answerAgentToolDecision(request.decisionId, { expectedRevision: store.getDecision(request.decisionId)!.revision,
				submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
		};
		for (const name of Object.keys(OPERATIONS)) grant(name);
		const push = async () => expect(await pushSessionPolicy({ ledger: store.toolPermissions, engine: engineCommands(boundEngineCommand(command, binding)) },
			{ agentId: AGENT, durableSessionId: opened.state.sessionId })).toMatchObject({ state: "applied" });
		await push();
		const revoke = async (name: string) => {
			const row = store.toolPermissions["grants"](AGENT).find((entry) => entry.state === "active" && entry.toolKey.originalName === name)!;
			store.toolPermissions.revokeGrant(AGENT, row.id, { operationId: crypto.randomUUID(), expectedRevision: row.revision }, OWNER);
			await push();
		};
		const shown = (value: unknown) => JSON.stringify(value).replaceAll(harness.home, "$FIXTURE").replaceAll(temp, "$TEMP").replaceAll(process.env.HOME ?? "", "~");
		let calls = 0;
		/** One real model turn: the scripted model calls `name` with `args`; the engine's tool_execution_end of that call. */
		const turn = async (name: string, args: Record<string, unknown>): Promise<string> => {
			const id = `t12_call_${++calls}`;
			const from = harness.events.length;
			const settled = harness.waitForEvent(`t12 turn ${id}`, (event) => harness.events.indexOf(event) >= from && event.sessionId === opened.sessionId &&
				event.type === "agent_settled", 90_000);
			await command("prompt", { message: `T12_CALL ${JSON.stringify({ id, name, args })}` });
			await settled;
			const end = harness.events.slice(from).find((event) => event.type === "tool_execution_end" && event.toolCallId === id);
			const out = end === undefined ? "no_tool_execution" : JSON.stringify(end);
			console.log("T12_CALL", name, shown(end ?? out).slice(0, 1200));
			// QA-T12-A: no result names the scratch root, the engine clone or the other agent's bytes.
			expect(out).not.toContain("zgw-agent-exec-");
			expect(out).not.toContain(join(temp, "engine"));
			expect(out).not.toContain(PNG_B.toString("base64"));
			return out;
		};
		const log = () => harness.fakeModelRequests() as unknown as Logged[];
		const sent = (from: number) => log().slice(from).flatMap((entry) => entry.media.map((item) => item.sha256));
		/** Bytes first sent since `from`: a later request also carries the transcript's earlier media, which is not a new send. */
		const fresh = (from: number) => { const before = new Set(sent(0).slice(0, sent(0).length - sent(from).length)); return [...new Set(sent(from))].filter((item) => !before.has(item)); };
		/** The media launches released since event index `from`: each one's root is gone. */
		const releases = (from: number) => {
			const events = harness.events.slice(from).filter((event) => event.type === "extension_event" && event.name === "zgw.agent_exec")
				.map((event) => event.data as ExecEvent).filter((event) => event.kind === "media");
			for (const event of events) {
				expect(event.phase).toBe("released");
				expect(existsSync(event.root!)).toBe(false);
			}
			return events;
		};
		const evidence: Record<string, unknown> = {};

		// QA-T12-H: look_at reads two knowledge files from the copy, and exactly those bytes reach the vision model.
		let from = log().length, events = h.events.length;
		const looked = await turn("look_at", { file_paths: ["notes/pic.png", join(knowledge, "notes/doc.pdf")], goal: "describe" });
		expect(looked).toContain("T12_SEEN");
		expect(sent(from)).toContain(sha(PDF));
		expect(log().slice(from).filter((entry) => entry.kind === "other").flatMap((entry) => entry.media.map((item) => item.type)).sort()).toEqual(["application/pdf", "image/png"]);
		expect(releases(events)).toHaveLength(1);
		evidence.lookAt = { inputs: 2, sentPdfSha: sha(PDF).slice(0, 12), launches: 1 };

		// QA-T12-H: read_video attaches exactly the bytes of the knowledge copy's clip. Engine 5.1.188 marks them as video, which the completions API of
		// this model does not carry, so the next request holds no media at all.
		from = log().length; events = h.events.length;
		const video = await turn("read_video", { path: "notes/clip.mp4" });
		expect(video).toContain(`Read video file \\"clip.mp4\\" [video/mp4, ${MP4.byteLength} bytes]`);
		expect([...video.matchAll(/"data":"([A-Za-z0-9+/=]+)"/g)].map((match) => sha(Buffer.from(match[1]!, "base64")))).toEqual([sha(MP4)]);
		expect(sent(from)).toEqual([]);
		expect(releases(events)).toHaveLength(1);

		// QA-T12-H: a self-contained page with a knowledge image is shown on the session's own surface and its copy published under outputs/.
		events = h.events.length;
		const page = await turn("show_html_page", { title: "T12 page", html: `<html><body><img src="${join(knowledge, "notes/pic.png")}"><p>t12</p></body></html>` });
		// The host's descriptor core publishes the name in its safe form (a space becomes "_").
		expect(page).toContain("outputs/html-pages/T12_page-");
		expect(page).toContain(PNG_A.toString("base64"));
		expect(page).toContain("Content-Security-Policy");
		const pages = readdirSync(join(knowledge, "outputs/html-pages"));
		expect(pages).toHaveLength(1);
		const saved = readFileSync(join(knowledge, "outputs/html-pages", pages[0]!), "utf8");
		expect(saved).toContain("default-src 'none'");
		expect(saved).toContain(`data:image/png;base64,${PNG_A.toString("base64")}`);
		expect(existsSync(join(knowledge, ".senpi"))).toBe(false);
		expect(releases(events).map((event) => event.published)).toEqual([[`outputs/html-pages/${pages[0]}`]]);

		// QA-T12-H: generate_image (eval's tools.generate_image, the production route) sends the reference from the copy and publishes the
		// fixture image under outputs/generated-images/; nothing is written at the old working-folder location.
		from = log().length; events = h.events.length;
		const generated = await turn("eval", { language: "js", summary: "t12 image",
			code: "const r = await tools.generate_image({ prompt: 'a dot', reference_image_paths: ['notes/pic.png'] }); print(JSON.stringify(r))" });
		expect(generated).toContain("outputs/generated-images/");
		expect(log().slice(from).filter((entry) => entry.kind === "image").flatMap((entry) => entry.media.map((item) => item.sha256))).toEqual([sha(PNG_A)]);
		const images = readdirSync(join(knowledge, "outputs/generated-images"));
		expect(images).toHaveLength(1);
		expect(readFileSync(join(knowledge, "outputs/generated-images", images[0]!)).subarray(0, 4).toString("latin1")).toBe("\x89PNG");
		expect(existsSync(join(knowledge, "generated-images"))).toBe(false);
		expect(releases(events).flatMap((event) => event.published ?? [])).toEqual([`outputs/generated-images/${images[0]}`]);
		evidence.H = { lookAt: "sent 2", readVideo: "sent 1", page: pages.length, generated: images.length };

		// QA-T12-F: a renamed file, an oversized file and a collision are refused; nothing new is sent or written.
		from = log().length; events = h.events.length;
		expect(await turn("look_at", { file_path: "notes/renamed.png", goal: "x" })).toContain("does not hold the image/png its name says");
		expect(await turn("read_video", { path: "notes/renamed.mp4" })).toContain("does not hold the video/mp4 video its name says");
		expect(await turn("look_at", { file_path: "notes/big.png", goal: "x" })).toContain("agent_media_not_readable: notes/big.png");
		const taken = await turn("eval", { language: "js", summary: "t12 taken",
			code: "const r = await tools.generate_image({ prompt: 'a dot', output_path: 'outputs/taken.png' }); print(JSON.stringify(r))" });
		expect(taken).toContain("outputs/taken.png already exists");
		expect(readFileSync(join(knowledge, "outputs/taken.png"))).toEqual(PNG_A);
		expect(log().slice(from).filter((entry) => entry.kind === "other" || entry.kind === "image")).toEqual([]);
		// QA-T12-F: without the write grant a page or an image is not published: the call fails and its launch leaves nothing.
		await revoke("write");
		const unpublishedPage = await turn("show_html_page", { title: "Unpublished", html: "<p>no write grant</p>" });
		expect(unpublishedPage).toContain("agent_output_not_published: agent_exec_write_not_granted");
		const unpublishedImage = await turn("eval", { language: "js", summary: "t12 unpublished",
			code: "const r = await tools.generate_image({ prompt: 'a dot' }); print(JSON.stringify(r))" });
		expect(unpublishedImage).toContain("agent_exec_write_not_granted");
		expect(readdirSync(join(knowledge, "outputs/html-pages"))).toEqual(pages);
		expect(readdirSync(join(knowledge, "outputs/generated-images"))).toEqual(images);
		const failed = releases(events);
		expect(failed.length).toBeGreaterThanOrEqual(5);
		evidence.F = { refused: 6, launches: failed.length, rootsLeft: 0 };
		// QA-T12-F: without the read grant the copy is empty, so no knowledge file is read even by a granted media tool.
		await revoke("read");
		from = log().length;
		expect(await turn("look_at", { file_path: "notes/pic.png", goal: "x" })).toContain("agent_media_not_readable: notes/pic.png");
		expect(fresh(from)).toEqual([]);
		grant("read");
		grant("write");
		await push();

		// QA-T12-A: another agent's file, a host file, a link to another agent's file and a remote URL are never read or sent.
		from = log().length; events = h.events.length;
		expect(await turn("look_at", { file_path: join(other, "secret.png"), goal: "x" })).toContain("agent_path_outside_knowledge");
		expect(await turn("look_at", { file_path: join(temp, "host-secret.png"), goal: "x" })).toContain("agent_path_outside_knowledge");
		expect(await turn("look_at", { file_path: "notes/link.png", goal: "x" })).toContain("agent_media_not_readable: notes/link.png");
		expect(await turn("look_at", { file_path: "https://img.example/a.png", goal: "x" })).toContain("Remote URLs are not supported");
		expect(await turn("read_video", { path: join(other, "secret.png").replace(/\.png$/, ".mp4") })).toContain("agent_path_outside_knowledge");
		const otherReference = await turn("eval", { language: "js", summary: "t12 other ref",
			code: `const r = await tools.generate_image({ prompt: 'a dot', reference_image_paths: [${JSON.stringify(join(other, "secret.png"))}] }); print(JSON.stringify(r))` });
		expect(otherReference).toContain("agent_path_outside_knowledge");
		const outsideOutput = await turn("eval", { language: "js", summary: "t12 outside output",
			code: "const r = await tools.generate_image({ prompt: 'a dot', output_path: 'notes/escape.png' }); print(JSON.stringify(r))" });
		expect(outsideOutput).toContain("agent_write_outside_outputs");
		// HTML: another agent's image by src and by CSS url() is refused; a remote image, script, style and fetch are kept as written and
		// the page carries the policy that refuses every network load.
		expect(await turn("show_html_page", { title: "Other", html: `<img src="${join(other, "secret.png")}">` })).toContain("could not be read");
		expect(await turn("show_html_page", { title: "Css", html: `<div style="background:url('${join(other, "secret.png")}')"></div>` })).toContain("could not be read");
		const remote = await turn("show_html_page", { title: "Remote", html: `<img src="https://img.example/a.png"><link rel="stylesheet" href="https://cdn.example/x.css"><script src="https://cdn.example/x.js"></script><script>fetch("https://data.example/")</script>` });
		expect(remote).toContain("connect-src 'none'");
		expect(remote).toContain("img-src data: blob:");
		expect(fresh(from)).toEqual([]);
		expect(existsSync(join(knowledge, "notes/escape.png"))).toBe(false);
		expect(tree(other)).toEqual(otherBefore);
		const attacks = releases(events);
		evidence.A = { refused: 9, remotePagePolicy: true, otherAgentUnchanged: true, launches: attacks.length };

		// No model request ever carried the other agent's image, and no file appeared in the knowledge folder outside outputs/.
		expect(log().flatMap((entry) => entry.media.map((item) => item.sha256))).not.toContain(sha(PNG_B));
		const outside = [...tree(knowledge).keys()].filter((path) => !path.startsWith("outputs/") && !path.startsWith(".lock"));
		expect(outside.sort()).toEqual(["notes/big.png", "notes/clip.mp4", "notes/doc.pdf", "notes/link.png", "notes/pic.png", "notes/renamed.mp4", "notes/renamed.png"]);
		expect(statSync(join(knowledge, "notes/big.png")).size).toBeGreaterThan(10 * 1024 * 1024);
		console.log("T12_REAL_ENGINE", JSON.stringify({ ...evidence, modelRequests: log().length, otherAgentBytesSent: 0 }));
	} finally {
		await h?.stop();
		gateway.stop(true);
		store.close();
		removeOwnedTemp(temp);
	}
}, 600_000);
