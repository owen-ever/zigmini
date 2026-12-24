import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SCAN_LIMITS, scanCopy } from "../../host/omo-bridge/agent-control.ts";
import { createRestrictedExecutor } from "../../host/omo-bridge/agent-execution.ts";
import { AgentContentFiles } from "../../src/agent/file-core.ts";
import { withAgentDir } from "../fixtures/engine-source-agent-session.ts";
import { fn } from "../fixtures/engine-source-connection.ts";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 12 (plan GAP-2, BC5): look_at, read_video, generate_image and show_html_page of a registered agent session never
// open a host path. Each call gets one launch of the session's restricted executor (todo 7); inputs come from its copy of the knowledge
// folder, outputs are written under the copy's outputs/ and published by the release. An ordinary session gets no scope. The behavior
// guards run the patched dispatch.ts with a stand-in executor registered where todo 7 keeps them (Symbol.for("senpi.restrictedExecution")).
// TOOL_GUARDS run the real tools over the gateway's own executor, knowledge copy and publication; no process is started, and the only
// network is an OpenAI Images stand-in on the loopback address. GUARDS also checks the wiring in the text.
const NAME = "agent-isolation-t12";
const SRC_ROOT = "packages/coding-agent/src";
const BUILTIN = `${SRC_ROOT}/core/extensions/builtin`;
const DISPATCH = `${BUILTIN}/permission-system/dispatch.ts`;
const IMAGE_INPUT = `${BUILTIN}/look-at/image-input.ts`;
const LOOK_RUNNER = `${BUILTIN}/look-at/runner.ts`;
const VIDEO = `${BUILTIN}/video-in/index.ts`;
const REFERENCES = `${BUILTIN}/imagegen/reference-images.ts`;
const IMAGE_TOOL = `${BUILTIN}/imagegen/tool.ts`;
const HTML_TOOL = `${SRC_ROOT}/extensions/html-render/tool.ts`;
const HTML_IMAGES = `${SRC_ROOT}/extensions/html-render/images.ts`;
const HOST_TOOLS = `${SRC_ROOT}/host-tools.ts`;
const IMAGE_STATE = `${BUILTIN}/imagegen/state.ts`;
const TOOLS = [DISPATCH, IMAGE_INPUT, VIDEO, IMAGE_TOOL, IMAGE_STATE, HTML_TOOL, HOST_TOOLS];
const TARGETS = [REFERENCES, IMAGE_TOOL, IMAGE_INPUT, LOOK_RUNNER, DISPATCH, VIDEO, HTML_TOOL, HOST_TOOLS];
const EXECUTORS = Symbol.for("senpi.restrictedExecution");

type Loose = Record<string, unknown>;
interface Handle {
	read(buffer: Buffer, offset: number, length: number, position: null): Promise<{ bytesRead: number }>;
	close(): Promise<void>;
}
interface Scope {
	open(raw: string): Promise<Handle>;
	read(raw: string, limit: number): Promise<Buffer>;
	output(raw: string): string;
	shown(path: string): string;
	release(): Promise<{ published: string[]; refused: unknown[] }>;
}
interface Dispatch {
	agentMediaScope(ctx: unknown, signal?: AbortSignal): Promise<Scope | undefined>;
	agentHostRouteAllowed(ctx: unknown): boolean;
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
}
type At = (path: string) => Loose;
export interface Modules {
	readonly dispatch: Loose;
	/** The media tools by their path, with the dispatch.ts of their own checkout; placed on first use. */
	readonly tools: () => Promise<At>;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const dispatch = (await importPlaced(source, [DISPATCH]))[DISPATCH]!;
	let tools: Promise<At> | undefined;
	return { dispatch, tools: () => (tools ??= importPlaced(source, TOOLS).then((placed) => (path) => placed[path]!)), read: source.read, targets: source.targets };
}

/** The patched exports; a missing one fails the guard (the engine without the patch has none of them). */
function dispatchOf(m: Pick<Modules, "dispatch">): Dispatch {
	for (const name of ["agentMediaScope", "agentHostRouteAllowed"]) ok(typeof m.dispatch[name] === "function", `engine source export missing: ${name}`);
	return m.dispatch as unknown as Dispatch;
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const HOST_PNG = Buffer.concat([PNG.subarray(0, 8), Buffer.from("host copy, never read")]);

interface World {
	readonly knowledge: string;
	readonly link: string;
	readonly copy: string;
	readonly session: object;
	readonly prepared: Loose[];
	releases: number;
}

/**
 * A knowledge folder, a link to it, and the executor's copy root: the copy holds photo.png (other bytes than the host's), a link and a
 * folder; secret.txt exists only on the host. The stand-in executor of `session` gives that root and publishes what outputs/ holds.
 */
async function withWorld(run: (world: World) => Promise<void>): Promise<void> {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t12-source-")));
	try {
		const knowledge = join(temp, "knowledge");
		const copy = join(temp, "copy");
		const link = join(temp, "knowledge-link");
		mkdirSync(join(knowledge, "outputs"), { recursive: true });
		mkdirSync(join(copy, "outputs"), { recursive: true });
		mkdirSync(join(copy, "folder"));
		writeFileSync(join(knowledge, "photo.png"), HOST_PNG);
		writeFileSync(join(knowledge, "secret.txt"), "host only");
		writeFileSync(join(copy, "photo.png"), PNG);
		symlinkSync(join(copy, "photo.png"), join(copy, "linked.png"));
		symlinkSync(knowledge, link);
		const world: World = { knowledge, link, copy, session: {}, prepared: [], releases: 0 };
		const registry = ((globalThis as unknown as Record<symbol, WeakMap<object, unknown> | undefined>)[EXECUTORS] ??= new WeakMap());
		registry.set(world.session, {
			prepare: async (request: Loose) => {
				world.prepared.push(request);
				return {
					shell: "/bin/sh", args: [], cwd: copy, env: {},
					release: async () => {
						world.releases++;
						return { published: ["outputs/published.png", 7, null], refused: [] };
					},
				};
			},
		});
		await run(world);
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}
async function rejected(run: () => Promise<unknown>): Promise<string | undefined> {
	try {
		await run();
	} catch (error) {
		ok(error instanceof Error, "a refusal is an Error");
		return error.message;
	}
	return undefined;
}

const SCOPE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ordinary session gets no media scope and may route; a managed one without its executor refuses and never routes; an aborted call starts nothing",
		async run(m) {
			const d = dispatchOf(m);
			strictEqual(await d.agentMediaScope({ cwd: "/work", sessionManager: {} }), undefined);
			strictEqual(await d.agentMediaScope({ cwd: "/work" }), undefined);
			for (const ctx of [{ cwd: "/work", sessionManager: {} }, { cwd: "/work" }, undefined, null]) strictEqual(d.agentHostRouteAllowed(ctx), true);
			const throwing = Object.defineProperty({ cwd: "/work" }, "sessionManager", { get: () => { throw new Error("gone"); } });
			strictEqual(await d.agentMediaScope(throwing), undefined);
			strictEqual(d.agentHostRouteAllowed(throwing), false);
			const managed = {};
			d.requireExternalPermissionAuthority(managed, { role: "agent", agentId: "a1", convId: "c1" });
			ok((await rejected(() => d.agentMediaScope({ cwd: "/work", sessionManager: managed })))?.includes("agent_exec_restricted_unavailable"));
			strictEqual(d.agentHostRouteAllowed({ cwd: "/work", sessionManager: managed }), false);
			await withWorld(async (world) => {
				const ctx = { cwd: world.knowledge, sessionManager: world.session };
				strictEqual(d.agentHostRouteAllowed(ctx), false);
				const aborted = new AbortController();
				aborted.abort();
				strictEqual(await rejected(() => d.agentMediaScope(ctx, aborted.signal)), "agent_exec_aborted");
				strictEqual(world.prepared.length, 0);
				const scope = await d.agentMediaScope(ctx);
				ok(scope !== undefined);
				deepStrictEqual(world.prepared.map((request) => request.kind), ["media"]);
				await scope.release();
			});
		},
	},
	{
		name: "a media scope maps knowledge paths into its copy and refuses outside, dot-dot, empty, NUL and non-outputs targets",
		async run(m) {
			const d = dispatchOf(m);
			await withWorld(async (world) => {
				const scope = (await d.agentMediaScope({ cwd: world.knowledge, sessionManager: world.session }))!;
				strictEqual(scope.output("outputs/a.png"), join(world.copy, "outputs/a.png"));
				strictEqual(scope.output(join(world.knowledge, "outputs/b/c.png")), join(world.copy, "outputs/b/c.png"));
				strictEqual(scope.shown(join(world.copy, "outputs/a.png")), "outputs/a.png");
				for (const raw of ["notes.txt", "outputs", "outputsx/a.png", join(world.knowledge, "photo.png")])
					ok(String((() => { try { return scope.output(raw); } catch (error) { return (error as Error).message; } })()).startsWith("agent_write_outside_outputs"), raw);
				for (const raw of ["/etc/hosts", "../photo.png", ".", join(world.knowledge, "..", "copy", "photo.png")])
					ok((await rejected(() => scope.read(raw, 1_000_000)))?.startsWith("agent_path_outside_knowledge"), raw);
				for (const raw of ["", "photo\0.png"]) strictEqual(await rejected(() => scope.read(raw, 1_000_000)), "agent_media_path_invalid", JSON.stringify(raw));
				await scope.release();
				// A working folder named through a link maps both its own and its real spelling.
				const linked = (await d.agentMediaScope({ cwd: world.link, sessionManager: world.session }))!;
				deepStrictEqual(await linked.read(join(world.knowledge, "photo.png"), 1_000_000), PNG);
				deepStrictEqual(await linked.read(join(world.link, "photo.png"), 1_000_000), PNG);
				await linked.release();
			});
		},
	},
	{
		name: "a media scope reads only regular copy files within the limit, never a link or a host file, and its release publishes once",
		async run(m) {
			const d = dispatchOf(m);
			await withWorld(async (world) => {
				const scope = (await d.agentMediaScope({ cwd: world.knowledge, sessionManager: world.session }))!;
				deepStrictEqual(await scope.read("photo.png", PNG.byteLength), PNG);
				strictEqual(await rejected(() => scope.read("photo.png", PNG.byteLength - 1)), "agent_media_too_large: photo.png");
				for (const raw of ["secret.txt", "linked.png", "folder", "missing.png"])
					strictEqual(await rejected(() => scope.read(raw, 1_000_000)), `agent_media_not_readable: ${raw}`);
				const handle = await scope.open("photo.png");
				const buffer = Buffer.alloc(8);
				strictEqual((await handle.read(buffer, 0, 8, null)).bytesRead, 8);
				await handle.close();
				deepStrictEqual(buffer, PNG.subarray(0, 8));
				strictEqual(await rejected(() => scope.open("linked.png")), "agent_media_not_readable: linked.png");
				const first = scope.release();
				strictEqual(scope.release(), first);
				deepStrictEqual(await first, { published: ["outputs/published.png"], refused: [] });
				strictEqual(world.releases, 1);
			});
		},
	},
];

const OTHER_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(32, 7)]);
const AGENT = "agent-t12";
interface Tool { execute(id: string, params: unknown, signal: undefined, onUpdate: undefined, ctx: unknown): Promise<{ content: Loose[]; details: Loose }> }
interface AgentWorld {
	readonly at: At;
	readonly d: Dispatch;
	readonly temp: string;
	readonly knowledge: string;
	/** Another agent's file. */
	readonly secret: string;
	/** What the gateway lets a launch copy in and publish. */
	readonly grants: { read: boolean; write: boolean };
	readonly kinds: string[];
	/** The launches so far, the roots released and the roots left. */
	readonly launches: () => [number, number, number];
	readonly ctx: (more?: Loose) => Loose;
}
/**
 * A registered agent session with a knowledge folder of media and a link into another agent's folder. Its launches are the gateway's own:
 * createRestrictedExecutor with the descriptor copy (scanCopy) and publication (AgentContentFiles) the bridge gives it.
 */
const withAgentSession = (run: (world: AgentWorld) => Promise<void>) => (m: Modules): Promise<void> => withAgentDir(async (temp) => {
	dispatchOf(m);
	const at = await m.tools();
	const agents = join(temp, "agents"), roots = join(temp, "roots");
	const knowledge = join(agents, AGENT, "knowledge"), other = join(agents, "other-agent", "knowledge");
	for (const dir of [join(knowledge, "notes"), join(knowledge, "outputs"), other, roots]) mkdirSync(dir, { recursive: true });
	const files: Record<string, string | Buffer> = { "notes/a.png": PNG, "notes/doc.pdf": "%PDF-1.4\n%%EOF\n", "notes/clip.mp4": MP4, "notes/renamed.png": "text, not an image\n", "notes/renamed.pdf": "text, not a document\n",
		"notes/plain.txt": "plain text\n", "notes/renamed.mp4": "text, not a video\n", "notes/empty.mp4": "", "outputs/taken.png": PNG };
	for (const [path, bytes] of Object.entries(files)) writeFileSync(join(knowledge, path), bytes);
	const secret = join(other, "secret.png");
	writeFileSync(secret, OTHER_PNG);
	symlinkSync(secret, join(knowledge, "notes/link.png"));
	const grants = { read: true, write: true };
	const kinds: string[] = [];
	let released = 0;
	const executor = createRestrictedExecutor({
		parent: roots,
		copyIn: (into) => { if (grants.read) scanCopy({ agents, knowledge, into, paths: [knowledge], bytes: true, limits: SCAN_LIMITS }); },
		publish: (parts: readonly string[], bytes: Uint8Array) => {
			if (!grants.write) throw new Error("agent_exec_write_not_granted");
			using core = new AgentContentFiles(agents);
			return [...parts.slice(0, -1), core.publish({ directory: [AGENT, "knowledge", ...parts.slice(0, -1)], name: parts.at(-1)!, bytes, immutable: false }).name].join("/");
		},
		stopProcesses: async () => 0,
		trash: async (path) => { rmSync(path, { recursive: true, force: true }); },
		observe: (event) => { if ((event as unknown as Loose).phase === "released") released++; },
	});
	const session = { getSessionId: () => "t12-session",
		getBranch: () => [{ type: "message", message: { role: "user", content: [{ type: "image", data: PNG.toString("base64"), mimeType: "image/png" }] } }] };
	const registry = ((globalThis as unknown as Record<symbol, WeakMap<object, unknown> | undefined>)[EXECUTORS] ??= new WeakMap());
	registry.set(session, { prepare: (request: { kind: "media" }) => { kinds.push(request.kind); return executor.prepare(request); } });
	await run({
		at, d: dispatchOf({ dispatch: at(DISPATCH) }), temp, knowledge, secret, grants, kinds, launches: () => [kinds.length, released, readdirSync(roots).length],
		ctx: (more = {}) => ({ cwd: knowledge, sessionManager: session, getImageSettings: () => ({ blockImages: false, autoResize: false }), getSystemPromptOptions: () => ({ surface: "app" }), issuedByModel: false, ...more }),
	});
});

/** The media tools of a registered agent over the gateway's own executor. */
const TOOL_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a scope over the gateway's executor reads its copy of the knowledge folder and publishes under the write grant only; without the read grant the copy is empty",
		run: withAgentSession(async (w) => {
			const scope = (await w.d.agentMediaScope(w.ctx() as { cwd: string }))!;
			deepStrictEqual([await scope.read("notes/a.png", PNG.byteLength), await scope.read(join(w.knowledge, "notes/a.png"), 1024)], [PNG, PNG]);
			strictEqual(await rejected(() => scope.read(w.secret, 1024)), `agent_path_outside_knowledge: ${w.secret}`);
			strictEqual(await rejected(() => scope.read("../../other-agent/knowledge/secret.png", 1024)), "agent_path_outside_knowledge: ../../other-agent/knowledge/secret.png");
			for (const raw of ["notes/link.png", "notes", "..notes"]) strictEqual(await rejected(() => scope.read(raw, 1024)), `agent_media_not_readable: ${raw}`);
			strictEqual(await rejected(async () => scope.output(join(dirname(w.secret), "outputs/r.png"))), `agent_write_outside_outputs: ${join(dirname(w.secret), "outputs/r.png")}`);
			const made = scope.output("outputs/made.png");
			ok(!made.startsWith(w.knowledge));
			writeFileSync(made, OTHER_PNG);
			deepStrictEqual(await scope.release(), { published: ["outputs/made.png"], refused: [] });
			deepStrictEqual([readFileSync(join(w.knowledge, "outputs/made.png")), w.kinds, w.launches()], [OTHER_PNG, ["media"], [1, 1, 0]]);
			w.grants.read = false;
			w.grants.write = false;
			const bare = (await w.d.agentMediaScope(w.ctx()))!;
			strictEqual(await rejected(() => bare.read("notes/a.png", 1024)), "agent_media_not_readable: notes/a.png");
			const later = bare.output("outputs/later.png");
			mkdirSync(dirname(later), { recursive: true });
			writeFileSync(later, PNG);
			deepStrictEqual(await bare.release(), { published: [], refused: [{ name: "outputs/later.png", reason: "agent_exec_write_not_granted" }] });
			strictEqual(existsSync(join(w.knowledge, "outputs/later.png")), false);
		}),
	},
	{
		name: "look_at reads its files from the copy, refuses a renamed or outside one, and opens no launch for an attachment, inline data or an aborted call",
		run: withAgentSession(async (w) => {
			const load = fn(w.at(IMAGE_INPUT), "loadLookAtInputs") as (ctx: unknown, paths: string[], inline: string[], signal?: AbortSignal) => Promise<{ label: string; mimeType: string; data: string }[]>;
			const files = await load(w.ctx(), ["notes/a.png", join(w.knowledge, "notes/doc.pdf")], []);
			deepStrictEqual(files.map(({ label, mimeType, data }) => [label, mimeType, Buffer.from(data, "base64").byteLength]), [["a.png", "image/png", PNG.byteLength], ["doc.pdf", "application/pdf", 15]]);
			strictEqual(await rejected(() => load(w.ctx(), ["notes/renamed.png"], [])), "Error: renamed.png does not hold the image/png its name says.");
			strictEqual(await rejected(() => load(w.ctx(), ["notes/renamed.pdf"], [])), "Error: renamed.pdf does not hold the application/pdf its name says.");
			deepStrictEqual((await load(w.ctx(), ["notes/plain.txt"], [])).map(({ mimeType }) => mimeType), ["text/plain"]);
			strictEqual(await rejected(() => load(w.ctx(), [w.secret], [])), `agent_path_outside_knowledge: ${w.secret}`);
			deepStrictEqual(w.launches(), [5, 5, 0]);
			strictEqual((await load(w.ctx(), ["Image #1"], [`data:image/png;base64,${PNG.toString("base64")}`])).length, 2);
			strictEqual(await rejected(() => load(w.ctx(), ["notes/a.png"], [], AbortSignal.abort())), "agent_exec_aborted");
			deepStrictEqual(w.launches(), [5, 5, 0]);
		}),
	},
	{
		name: "read_video attaches the copy's clip and refuses a renamed, empty or outside video; the container check knows each type",
		run: withAgentSession(async (w) => {
			let tool: Tool | undefined;
			fn(w.at(VIDEO), "default")({ registerTool: (definition: Tool) => { tool = definition; }, on: () => {}, getActiveTools: () => [], setActiveTools: () => {} });
			const run = (path: string) => tool!.execute("t12", { path }, undefined, undefined, w.ctx({ model: { input: ["text", "video"] } }));
			const block = (await run("notes/clip.mp4")).content[1]!;
			deepStrictEqual([block.mimeType, Buffer.from(String(block.data), "base64")], ["video/mp4", MP4]);
			strictEqual(await rejected(() => run("notes/renamed.mp4")), '"notes/renamed.mp4" does not hold the video/mp4 video its name says.');
			strictEqual(await rejected(() => run("notes/empty.mp4")), '"notes/empty.mp4" is empty.');
			const outside = join(dirname(w.secret), "secret.mp4");
			strictEqual(await rejected(() => run(outside)), `agent_path_outside_knowledge: ${outside}`);
			deepStrictEqual(w.launches(), [4, 4, 0]);
			const match = fn(w.at(VIDEO), "videoBytesMatch");
			const bytes = (...parts: (string | number[])[]) => Buffer.concat(parts.map((part) => typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part)));
			const size = [0, 0, 0, 8];
			const holds: readonly (readonly [string, Buffer])[] = [["video/webm", bytes([0x1a, 0x45, 0xdf, 0xa3])], ["video/x-msvideo", bytes("RIFF", size, "AVI ")], ["video/x-flv", bytes("FLV")], ["video/mpeg", bytes([0, 0, 1, 0xba])],
				["video/mpeg", bytes([0, 0, 1, 0xb3])], ["video/quicktime", bytes(size, "moov")], ["video/mp4", MP4]];
			const fails: readonly (readonly [string, Buffer])[] = [["video/x-matroska", bytes([0x1a, 0x45, 0xdf, 0xa4])], ["video/x-msvideo", bytes("RIFF", size, "WAVE")], ["video/mpeg", bytes([0, 0, 1, 0xbb])],
				["video/quicktime", bytes(size, "junk")], ["video/3gpp", bytes(size, "free")], ["video/webm", MP4]];
			for (const [type, content] of holds) strictEqual(match(type, content), true, type);
			for (const [type, content] of fails) strictEqual(match(type, content), false, type);
		}),
	},
	{
		name: "generate_image sends its references from the copy and publishes under outputs/ only, never over a file, from another agent's folder or without the write grant",
		run: withAgentSession(async (w) => {
			const received: string[][] = [];
			const generated = Buffer.concat([PNG.subarray(0, 8), Buffer.from("t12 guard generated")]);
			const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
				const form = new URL(request.url).pathname.endsWith("/images/edits") ? await request.formData() : undefined;
				const sent = [...form?.getAll("image[]") ?? [], ...form?.getAll("image") ?? []].filter((value) => typeof value !== "string") as Blob[];
				received.push(await Promise.all(sent.map(async (file) => Buffer.from(await file.arrayBuffer()).toString("base64"))));
				return Response.json({ created: 0, data: [{ b64_json: generated.toString("base64") }] });
			} });
			const setRegistry = fn(w.at(IMAGE_STATE), "setImageGenRegistry");
			setRegistry({ getAll: () => [{ provider: "fixture-images", id: "fixture", api: "openai-completions", baseUrl: `http://127.0.0.1:${server.port}/v1` }],
				getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "fixture-local-only" }), authStorage: { get: () => undefined } });
			try {
				const run = (params: Loose) => (w.at(IMAGE_TOOL).generateImageTool as Tool).execute("call-t12", { prompt: "a dot", ...params }, undefined, undefined, w.ctx());
				const answer = async (params: Loose) => (await run(params)).content[0]!.text;
				const made = await run({ reference_image_paths: ["notes/a.png"] });
				deepStrictEqual([made.details.paths, received], [["outputs/generated-images/call-t12.png"], [[PNG.toString("base64")]]], String(made.content[0]?.text));
				deepStrictEqual([readFileSync(join(w.knowledge, "outputs/generated-images/call-t12.png")), existsSync(join(w.knowledge, "generated-images"))], [generated, false]);
				strictEqual(await answer({ output_path: "outputs/taken.png" }), "Error: outputs/taken.png already exists. Choose another output_path.");
				strictEqual(await answer({ output_path: "notes/r.png" }), `Error: agent_write_outside_outputs: ${join(w.knowledge, "notes/r.png")}`);
				strictEqual(await answer({ reference_image_paths: [w.secret] }), `Error: reference image "${w.secret}": agent_path_outside_knowledge: ${w.secret}`);
				strictEqual(await answer({ reference_image_paths: ["notes/renamed.png"] }), 'Error: reference image "notes/renamed.png": must be a PNG, JPEG, or WEBP image (invalid magic bytes)');
				strictEqual(received.length, 1);
				w.grants.write = false;
				strictEqual(await answer({ output_path: "outputs/second.png" }), "Error: the generated image could not be saved: agent_exec_write_not_granted");
				deepStrictEqual([existsSync(join(w.knowledge, "outputs/second.png")), readFileSync(join(w.knowledge, "outputs/taken.png")), received.length, w.launches()], [false, PNG, 2, [6, 6, 0]]);
			} finally {
				setRegistry(undefined);
				server.stop(true);
			}
		}),
	},
	{
		name: "show_html_page inlines images of the copy only, publishes under outputs/ and hands the page with its policy; an ordinary session's page stays in its folder",
		run: withAgentSession(async (w) => {
			const tool = fn(w.at(HTML_TOOL), "createShowHtmlPageTool")(new Map()) as Tool;
			const show = (html: string, title = "Page") => tool.execute("t12", { html, title }, undefined, undefined, w.ctx());
			const image = join(w.knowledge, "notes/a.png");
			const { path, html } = (await show(`<img src="${image}"><div style="background:url(${image})"></div>`)).details as { path: string; html: string };
			ok(path.startsWith("outputs/html-pages/Page-") && path.endsWith(".html"), path);
			ok(html.startsWith("\uFEFF<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';"));
			strictEqual(html.split(`data:image/png;base64,${PNG.toString("base64")}`).length, 3);
			ok(readFileSync(join(w.knowledge, path), "utf8").includes("connect-src 'none'"));
			strictEqual(existsSync(join(w.knowledge, ".senpi")), false);
			for (const missing of [w.secret, join(w.knowledge, "notes/link.png")])
				strictEqual(await rejected(() => show(`<img src="${missing}">`)), `These local images could not be read: ${missing}. Use absolute paths to existing image files, or remove them.`);
			w.grants.write = false;
			strictEqual(await rejected(() => show("<p>x</p>", "Unwritten")), "agent_output_not_published: agent_exec_write_not_granted");
			deepStrictEqual([readdirSync(join(w.knowledge, "outputs/html-pages")).length, w.launches()], [1, [4, 4, 0]]);
			const ordinary = (await tool.execute("t12", { html: `<img src="${w.secret}">`, title: "Ordinary" }, undefined, undefined, w.ctx({ sessionManager: undefined, cwd: w.temp }))).details as { path: string; html: string };
			ok(ordinary.path.startsWith(join(w.temp, ".senpi/html-pages/Ordinary-")) && existsSync(ordinary.path), ordinary.path);
			ok(ordinary.html.includes(OTHER_PNG.toString("base64")));
			strictEqual(w.kinds.length, 4);
		}),
	},
	{
		name: "a routed host tool of a registered agent runs in its own process, never on the host; an ordinary session's call is routed",
		run: withAgentSession(async (w) => {
			const listeners: ((data: unknown) => void)[] = [];
			let registered: { execute: (...args: unknown[]) => Promise<unknown> } | undefined;
			fn(w.at(HOST_TOOLS), "attachHostTools")({ events: { on: (_channel: string, listener: (data: unknown) => void) => listeners.push(listener) }, registerTool: (definition: typeof registered) => { registered = definition; } },
				[{ tool: { name: "fixture_host_tool", execute: async () => "standalone" } }]);
			let routed = 0;
			for (const listener of listeners) listener({ name: "fixture_host_tool", execute: async () => { routed++; return "host"; } });
			deepStrictEqual([await registered!.execute("a", {}, undefined, undefined, w.ctx()), routed], ["standalone", 0]);
			deepStrictEqual([await registered!.execute("b", {}, undefined, undefined, { sessionManager: {} }), routed], ["host", 1]);
		}),
	},
];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [...SCOPE_GUARDS, ...TOOL_GUARDS];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "upstream reads html-render images through an injected descriptor opener and attaches read_video as a video block",
		run({ read }) {
			ok(read(HTML_IMAGES).includes("openFile: OpenImageFile = (path) => open(path, \"r\"),"));
			ok(read(HTML_IMAGES).includes("bytes = await readImageWithinLimit(filePathFor(path), openFile);"));
			ok(read(VIDEO).includes("{ type: \"video\", data: data.toString(\"base64\"), mimeType },"));
		},
	},
];

/** What each mutant runs: the guards of dispatch.ts alone, which place no second checkout. */
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...SCOPE_GUARDS, ...KEPT_GUARDS];

/** The text between `from` and the next `until` after it; a missing marker fails. */
function between(text: string, from: string, until: string): string {
	const at = text.indexOf(from);
	ok(at >= 0, `missing: ${from}`);
	const end = text.indexOf(until, at + from.length);
	ok(end >= 0, `missing after ${from}: ${until}`);
	return text.slice(at, end);
}
const before = (text: string, first: string, second: string) => {
	ok(text.includes(first), `missing: ${first}`);
	ok(text.includes(second), `missing: ${second}`);
	ok(text.indexOf(first) < text.indexOf(second), `${first} must come before ${second}`);
};

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	...TOOL_GUARDS,
	{
		name: "the patch changes the eight files of its surface; look_at reads files from the copy and refuses a renamed image",
		run({ read, targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
			ok(!targets.includes(HTML_IMAGES));
			const input = read(IMAGE_INPUT);
			ok(input.includes("&& detectMimeType(bytes) !== named)"));
			before(input, "if (scope !== undefined) return loadScopedInput(ctx, scope, input);", "const path = isAbsolute(input) ? input : resolve(ctx.cwd, input);");
			const load = between(input, "export async function loadLookAtInputs(", "const totalBytes =");
			ok(load.includes("const scope = files ? await agentMediaScope(ctx, signal) : undefined;"));
			before(load, "loadPathInput(ctx, path, scope)", "await scope?.release();");
			ok(read(LOOK_RUNNER).includes("await loadLookAtInputs(ctx, inputPaths(args), inputData(args), signal);"));
		},
	},
	{
		name: "read_video, generate_image, show_html_page and routed host tools of a registered session use only the scope",
		run({ read }) {
			const video = read(VIDEO);
			before(video, "const scope = await agentMediaScope(ctx, signal);", "const stats = await fsStat(absolutePath);");
			before(video, "if (!videoBytesMatch(mimeType, data))", "{ type: \"video\", data: data.toString(\"base64\"), mimeType },");
			ok(video.includes("await scope.release();"));
			const references = read(REFERENCES);
			ok(references.includes("const bytes = await scope.read(path, MAX_REFERENCE_BYTES);"));
			ok(references.includes("loadImageFile(cwd, path, \"mask image\", scope)"));
			const tool = read(IMAGE_TOOL);
			before(tool, "const scope = await agentMediaScope(ctx, signal);", "loadReferenceImages(ctx.cwd, params.reference_image_paths, scope)");
			ok(tool.includes("files = targets.paths.map((target) => scope.output(target));"));
			ok(tool.includes("const { published, refused } = await scope.release();"));
			ok(tool.includes("\t\t} finally {\n\t\t\tawait scope?.release();\n\t\t}"));
			const html = read(HTML_TOOL);
			ok(html.includes("inlineLocalImages(params.html, scope === undefined ? undefined : (path) => scope.open(path))"));
			ok(html.includes("dirname(scope.output(join(cwd, \"outputs\", \"html-pages\", \"page.html\")))"));
			before(html, "let path = await writePageExclusively(dir, safeName, prepared);", "path = shared;");
			ok(html.includes("html: injectHtmlRenderBootstrap(handed.details.html)"));
			ok(read(HOST_TOOLS).includes("const routed = agentHostRouteAllowed(args[4]) ? route : undefined;"));
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the behavior guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\tif (typeof raw !== \"string\" || raw.length === 0 || raw.includes(", lines: 8 },
	{ file: PATCH, anchor: "+\t\tif (!regular) {", lines: 5 },
	{ file: PATCH, anchor: "+\t\t\t\tif ((await file.stat()).size > limit)", lines: 3 },
	{ file: PATCH, anchor: "+\tconst executor = session === undefined ? undefined : restrictedExecutor(session);", lines: 2 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "limit-off-by-one", pattern: / > limit\)/g, replace: () => " >= limit)" },
];
