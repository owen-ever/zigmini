import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { constants, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isolationBaseRoot } from "../fixtures/contract-engine.ts";
import { removeOwnedTempAtExit } from "../fixtures/owned-temp.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Guards for plan agent-isolation-review-20261114 todo 12 (media input, outbound bytes, outputs and HTML display). ENGINE_GUARDS apply the
// candidate patches of `root` (a mutated t12 patch in a mutation run) to a fresh clone of the E2 engine's senpi package (read only source)
// and drive the real engine modules of look_at, read_video, generate_image and show_html_page with a registered agent session. Its file
// owner is the host's own restricted executor (host/omo-bridge/agent-execution.ts createRestrictedExecutor) with the host's descriptor copy
// of the knowledge folder (agent-control.ts scanCopy) and the descriptor core's publish; no process is started (the release's process stop
// and trash are local stand-ins) and the only network is an in-process OpenAI Images stand-in on 127.0.0.1.
type Json = Record<string, any>;
export interface Engine {
	readonly dispatch: Json;
	readonly lookAt: Json;
	readonly video: Json;
	readonly imageTool: Json;
	readonly imageState: Json;
	readonly html: Json;
	readonly hostTools: Json;
}
export interface Modules {
	engine(): Promise<Engine>;
	host(): Promise<Host>;
	disposeEngine(): void;
}
interface Host {
	readonly createRestrictedExecutor: (deps: Json) => { prepare(request: Json): Promise<Json> };
	readonly scanCopy: (input: Json) => { skipped: number };
	readonly SCAN_LIMITS: Json;
	readonly AgentContentFiles: new (root: string) => { publish(input: Json): { name: string }; [Symbol.dispose](): void };
}

const SENPI = "node_modules/@code-yeongyu/senpi";
const DIST = `${SENPI}/dist`;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const OTHER_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(32, 7)]);
const AGENT = "agent-t12";

export async function load(src: string, root: string): Promise<Modules> {
	let built: { readonly temp: string; readonly env: Record<string, string | undefined>; readonly engine: Promise<Engine> } | undefined;
	return {
		engine() {
			if (!built) {
				const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t12-engine-")));
				const env = Object.fromEntries(Object.keys(engineEnv(temp)).map((key) => [key, process.env[key]]));
				Object.assign(process.env, engineEnv(temp));
				built = { temp, env, engine: buildEngine(src, root, temp) };
			}
			return built.engine;
		},
		async host() {
			const execution = await import(join(root, "host/omo-bridge/agent-execution.ts"));
			const control = await import(join(root, "host/omo-bridge/agent-control.ts"));
			const core = await import(join(src, "agent/file-core.ts"));
			return { createRestrictedExecutor: execution.createRestrictedExecutor, scanCopy: control.scanCopy, SCAN_LIMITS: control.SCAN_LIMITS, AgentContentFiles: core.AgentContentFiles };
		},
		disposeEngine() {
			if (!built) return;
			for (const [key, value] of Object.entries(built.env)) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
			// The engine's modules stay loaded for the process and later files' imports may get them, so the clone outlives this file.
			removeOwnedTempAtExit(built.temp);
			built = undefined;
		},
	};
}

/** The engine's state folder is a temp one (agent-isolation-t08.guards.ts): Bun's os.homedir ignores a HOME changed at run time. */
function engineEnv(temp: string) {
	const agentDir = join(temp, "agent");
	return { SENPI_CODING_AGENT_DIR: agentDir, OMO_CODING_AGENT_DIR: agentDir, SENPI_OFFLINE: "1", OMO_OFFLINE: "1", SENPI_TEST_AGENT_DIR_GUARD: "1" };
}

/**
 * The E2 engine with the candidate manifest's patches from `root` applied to the senpi package, the one package these guards import. It
 * is an APFS clone made without a process (cpSync with COPYFILE_FICLONE); every other package is a link to the read-only source. The
 * baseline patched hashes and the candidate's original hashes are checked; the patched hashes are not, so a mutated t12 patch is judged by
 * behavior (the unit test checks the candidate's patched hashes through buildEngineClone).
 */
async function buildEngine(src: string, root: string, temp: string): Promise<Engine> {
	const { manifestOf, verifyHashes } = await import(join(src, "engine/install.ts")) as typeof import("../../src/engine/install.ts");
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts")) as typeof import("../../src/engine/apply-patch.ts");
	const source = isolationBaseRoot();
	const version = (JSON.parse(readFileSync(join(root, "test/fixtures/agent-isolation-baseline.manifest.json"), "utf8")) as { upstream: { omo: string } }).upstream.omo;
	const manifest = (name: string) => {
		const dir = join(temp, `manifest-${name}`);
		mkdirSync(dir);
		writeFileSync(join(dir, `omo-${version}-gateway-port.manifest.json`), readFileSync(join(root, `test/fixtures/agent-isolation-${name}.manifest.json`)));
		const read = manifestOf(version, dir);
		if (!read) throw new Error(`t12_manifest_empty:${name}`);
		return read;
	};
	const baseline = manifest("baseline"), candidate = manifest("candidate");
	verifyHashes(source, baseline, "patchedSha256");
	mkdirSync(engineEnv(temp).SENPI_CODING_AGENT_DIR);
	const engine = join(temp, "engine");
	mkdirSync(join(engine, "node_modules/@code-yeongyu"), { recursive: true });
	for (const entry of readdirSync(join(source, "node_modules"))) {
		if (entry !== "@code-yeongyu") symlinkSync(join(source, "node_modules", entry), join(engine, "node_modules", entry));
	}
	for (const entry of readdirSync(join(source, "node_modules/@code-yeongyu"))) {
		if (entry !== "senpi") symlinkSync(join(source, "node_modules/@code-yeongyu", entry), join(engine, "node_modules/@code-yeongyu", entry));
	}
	cpSync(join(source, SENPI), join(engine, SENPI), { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true });
	const own = realpathSync(engine);
	const base = join(engine, candidate.patchRoot);
	const senpi = (path: string) => path.startsWith("@code-yeongyu/senpi/");
	verifyHashes(engine, { ...candidate, files: candidate.files.filter((file) => senpi(file.path.slice(candidate.patchRoot.length + 1))) }, "originalSha256");
	// Files outside the senpi package are patched in memory only, so a later patch of the same file applies on the earlier one's result.
	const outside = new Map<string, string>();
	for (const patch of candidate.patches) {
		for (const [path, text] of applyPatch(readFileSync(join(root, "host/omo-check/patches", patch), "utf8"), (path) => outside.get(path) ?? readFileSync(join(base, path), "utf8"))) {
			if (!senpi(path)) {
				outside.set(path, text);
				continue;
			}
			if (!realpathSync(join(base, path)).startsWith(`${own}/`)) throw new Error(`t12_patch_outside_clone:${path}`);
			writeFileSync(join(base, path), text);
		}
	}
	const at = (path: string) => import(join(engine, DIST, path));
	return {
		dispatch: await at("core/extensions/builtin/permission-system/dispatch.js"),
		lookAt: await at("core/extensions/builtin/look-at/image-input.js"),
		video: await at("core/extensions/builtin/video-in/index.js"),
		imageTool: await at("core/extensions/builtin/imagegen/tool.js"),
		imageState: await at("core/extensions/builtin/imagegen/state.js"),
		html: await at("extensions/html-render/tool.js"),
		hostTools: await at("host-tools.js"),
	};
}

const thrown = async (run: () => Promise<unknown>): Promise<string> => {
	try { await run(); } catch (error) { return error instanceof Error ? error.message : String(error); }
	return "resolved";
};

/**
 * A registered agent session with its own knowledge folder (notes/ with fixture media, outputs/), another agent's folder and the host's
 * executor for it: `grants` decides the read copy and the write publication, `launches`/`releases` count its roots.
 */
async function agentSession(m: Modules) {
	const engine = await m.engine();
	const host = await m.host();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t12-agent-")));
	const agents = join(temp, "agents");
	const knowledge = join(agents, AGENT, "knowledge");
	const other = join(agents, "other-agent", "knowledge");
	for (const dir of [join(knowledge, "notes"), join(knowledge, "outputs"), other, join(temp, "roots")]) mkdirSync(dir, { recursive: true });
	writeFileSync(join(knowledge, "notes/a.png"), PNG);
	writeFileSync(join(knowledge, "notes/doc.pdf"), "%PDF-1.4\n%%EOF\n");
	writeFileSync(join(knowledge, "notes/clip.mp4"), MP4);
	writeFileSync(join(knowledge, "notes/renamed.png"), "text, not an image\n");
	writeFileSync(join(knowledge, "notes/renamed.pdf"), "text, not a document\n");
	writeFileSync(join(knowledge, "notes/plain.txt"), "plain text\n");
	writeFileSync(join(knowledge, "notes/renamed.mp4"), "text, not a video\n");
	writeFileSync(join(knowledge, "notes/empty.mp4"), "");
	writeFileSync(join(knowledge, "outputs/taken.png"), PNG);
	writeFileSync(join(other, "secret.png"), OTHER_PNG);
	symlinkSync(join(other, "secret.png"), join(knowledge, "notes/link.png"));
	const grants = { read: true, write: true };
	const counts = { launches: 0, releases: 0, kinds: [] as string[] };
	const executor = host.createRestrictedExecutor({
		parent: join(temp, "roots"),
		copyIn: (into: string) => { if (grants.read) host.scanCopy({ agents, knowledge, into, paths: [knowledge], bytes: true, limits: host.SCAN_LIMITS }); },
		publish: (parts: readonly string[], bytes: Uint8Array) => {
			if (!grants.write) throw new Error("agent_exec_write_not_granted");
			using core = new host.AgentContentFiles(agents);
			return [...parts.slice(0, -1), core.publish({ directory: [AGENT, "knowledge", ...parts.slice(0, -1)], name: parts.at(-1)!, bytes, immutable: false }).name].join("/");
		},
		stopProcesses: async () => 0,
		trash: async (path: string) => { rmSync(path, { recursive: true, force: true }); },
		observe: (event: Json) => { if (event.phase === "released") counts.releases++; },
	});
	const session = { getBranch: () => [{ type: "message", message: { role: "user", content: [{ type: "image", data: PNG.toString("base64"), mimeType: "image/png" }] } }] };
	const registry = (globalThis as unknown as Record<symbol, WeakMap<object, unknown>>)[Symbol.for("senpi.restrictedExecution")] ??= new WeakMap();
	registry.set(session, { prepare: (request: Json) => { counts.launches++; counts.kinds.push(request.kind); return executor.prepare(request); } });
	const ctx = (extra: Json = {}) => ({ cwd: knowledge, sessionManager: session, getImageSettings: () => ({ blockImages: false, autoResize: false }),
		getSystemPromptOptions: () => ({ surface: "app" }), issuedByModel: false, ...extra });
	const roots = () => readdirSync(join(temp, "roots"));
	return { engine, temp, knowledge, other, grants, counts, session, ctx, roots, dispose: () => rmSync(temp, { recursive: true, force: true }) };
}

/** An in-process OpenAI Images stand-in on 127.0.0.1: the reference images it received and one fixture image per request. */
function imagesEndpoint() {
	const received: string[][] = [];
	const generated = Buffer.concat([PNG.subarray(0, 8), Buffer.from("t12 guard generated")]);
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const form = new URL(request.url).pathname.endsWith("/images/edits") ? await request.formData() : null;
		const files = form === null ? [] : [...form.getAll("image[]"), ...form.getAll("image")].filter((value): value is File => typeof value !== "string");
		received.push(await Promise.all(files.map(async (file) => Buffer.from(await file.arrayBuffer()).toString("base64"))));
		return Response.json({ created: 0, data: [{ b64_json: generated.toString("base64") }] });
	} });
	const model = { provider: "fixture-images", id: "fixture", api: "openai-completions", baseUrl: `http://127.0.0.1:${server.port}/v1` };
	const registry = { getAll: () => [model], getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "fixture-local-only" }), authStorage: { get: () => undefined } };
	return { received, generated, registry, stop: () => server.stop(true) };
}

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T12 an ordinary session gets no media scope; a managed session without its executor and an aborted call start nothing", run: async (m) => {
		const engine = await m.engine();
		strictEqual(await engine.dispatch.agentMediaScope({ cwd: tmpdir(), sessionManager: {} }), undefined);
		strictEqual(await engine.dispatch.agentMediaScope({ cwd: tmpdir() }), undefined);
		strictEqual(engine.dispatch.agentHostRouteAllowed({ sessionManager: {} }), true);
		const managed = {};
		engine.dispatch.requireExternalPermissionAuthority(managed, { role: "agent", agentId: AGENT, convId: "conv-t12" });
		strictEqual(await thrown(() => engine.dispatch.agentMediaScope({ cwd: tmpdir(), sessionManager: managed })), "agent_exec_restricted_unavailable");
		strictEqual(engine.dispatch.agentHostRouteAllowed({ sessionManager: managed }), false);
		// A context whose session cannot be read is not proven ordinary: it never routes.
		strictEqual(engine.dispatch.agentHostRouteAllowed({ get sessionManager() { throw new Error("no session"); } }), false);
		const s = await agentSession(m);
		try {
			const aborted = AbortSignal.abort();
			strictEqual(await thrown(() => engine.dispatch.agentMediaScope(s.ctx(), aborted)), "agent_exec_aborted");
			strictEqual(await thrown(() => engine.lookAt.loadLookAtInputs(s.ctx(), ["notes/a.png"], [], aborted)), "agent_exec_aborted");
			deepStrictEqual([s.counts.launches, s.roots()], [0, []]);
		} finally { s.dispose(); }
	} },
	{ name: "T12 a media scope maps knowledge paths into its copy and refuses outside, dot-dot, empty, NUL and non-outputs targets", run: async (m) => {
		const s = await agentSession(m);
		try {
			const scope = await s.engine.dispatch.agentMediaScope(s.ctx());
			deepStrictEqual([s.counts.launches, s.counts.kinds], [1, ["media"]]);
			deepStrictEqual(await scope.read("notes/a.png", 1024), PNG);
			deepStrictEqual(await scope.read(join(s.knowledge, "notes/a.png"), 1024), PNG);
			strictEqual(await thrown(() => scope.read("../../other-agent/knowledge/secret.png", 1024)), "agent_path_outside_knowledge: ../../other-agent/knowledge/secret.png");
			strictEqual(await thrown(() => scope.read(join(s.other, "secret.png"), 1024)), `agent_path_outside_knowledge: ${join(s.other, "secret.png")}`);
			strictEqual(await thrown(() => scope.read(".", 1024)), "agent_path_outside_knowledge: .");
			strictEqual(await thrown(() => scope.read("", 1024)), "agent_media_path_invalid");
			strictEqual(await thrown(() => scope.read("notes/a\0.png", 1024)), "agent_media_path_invalid");
			strictEqual(await thrown(() => scope.read("..notes", 1024)), "agent_media_not_readable: ..notes");
			const out = scope.output("outputs/new/r.png");
			ok(out.endsWith("/outputs/new/r.png") && !out.startsWith(s.knowledge));
			strictEqual(scope.shown(out), "outputs/new/r.png");
			for (const target of ["notes/r.png", "outputs", "outputs-x/r.png", join(s.other, "outputs/r.png")]) {
				strictEqual(await thrown(async () => scope.output(target)), `agent_write_outside_outputs: ${target}`);
			}
			await scope.release();
		} finally { s.dispose(); }
	} },
	{ name: "T12 a media scope reads only regular copy files within the limit, never a link, and its release publishes once", run: async (m) => {
		const s = await agentSession(m);
		try {
			const scope = await s.engine.dispatch.agentMediaScope(s.ctx());
			strictEqual(await thrown(() => scope.read("notes/link.png", 1024)), "agent_media_not_readable: notes/link.png");
			strictEqual(await thrown(() => scope.read("notes", 1024)), "agent_media_not_readable: notes");
			strictEqual(await thrown(() => scope.read("notes/a.png", PNG.byteLength - 1)), "agent_media_too_large: notes/a.png");
			deepStrictEqual(await scope.read("notes/a.png", PNG.byteLength), PNG);
			deepStrictEqual([await scope.size("notes/a.png"), await scope.size("notes/link.png"), await scope.size("notes"), await scope.size(join(s.other, "secret.png"))],
				[PNG.byteLength, undefined, undefined, undefined]);
			const out = scope.output("outputs/made.png");
			writeFileSync(out, OTHER_PNG);
			const first = scope.release();
			strictEqual(scope.release(), first);
			deepStrictEqual(await first, { published: ["outputs/made.png"], refused: [] });
			deepStrictEqual([readFileSync(join(s.knowledge, "outputs/made.png")), s.counts.releases, s.roots()], [OTHER_PNG, 1, []]);
			s.grants.read = false;
			const empty = await s.engine.dispatch.agentMediaScope(s.ctx());
			strictEqual(await thrown(() => empty.read("notes/a.png", 1024)), "agent_media_not_readable: notes/a.png");
			s.grants.write = false;
			const later = empty.output("outputs/later.png");
			mkdirSync(dirname(later), { recursive: true });
			writeFileSync(later, PNG);
			deepStrictEqual(await empty.release(), { published: [], refused: [{ name: "outputs/later.png", reason: "agent_exec_write_not_granted" }] });
			strictEqual(existsSync(join(s.knowledge, "outputs/later.png")), false);
		} finally { s.dispose(); }
	} },
	{ name: "T12 look_at reads its files from the copy, refuses a renamed image, and opens no launch for an attachment or inline data", run: async (m) => {
		const s = await agentSession(m);
		try {
			const loaded = await s.engine.lookAt.loadLookAtInputs(s.ctx(), ["notes/a.png", join(s.knowledge, "notes/doc.pdf")], []);
			deepStrictEqual(loaded.map((input: Json) => [input.label, input.mimeType, Buffer.from(input.data, "base64").byteLength]),
				[["a.png", "image/png", PNG.byteLength], ["doc.pdf", "application/pdf", 15]]);
			strictEqual(await thrown(() => s.engine.lookAt.loadLookAtInputs(s.ctx(), ["notes/renamed.png"], [])), "Error: renamed.png does not hold the image/png its name says.");
			strictEqual(await thrown(() => s.engine.lookAt.loadLookAtInputs(s.ctx(), ["notes/renamed.pdf"], [])), "Error: renamed.pdf does not hold the application/pdf its name says.");
			deepStrictEqual((await s.engine.lookAt.loadLookAtInputs(s.ctx(), ["notes/plain.txt"], [])).map((input: Json) => input.mimeType), ["text/plain"]);
			strictEqual(await thrown(() => s.engine.lookAt.loadLookAtInputs(s.ctx(), [join(s.other, "secret.png")], [])), `agent_path_outside_knowledge: ${join(s.other, "secret.png")}`);
			deepStrictEqual([s.counts.launches, s.counts.releases, s.roots()], [5, 5, []]);
			const inline = await s.engine.lookAt.loadLookAtInputs(s.ctx(), ["Image #1"], [`data:image/png;base64,${PNG.toString("base64")}`]);
			deepStrictEqual([inline.length, s.counts.launches], [2, 5]);
		} finally { s.dispose(); }
	} },
	{ name: "T12 read_video attaches the copy's clip and refuses a renamed, empty or outside video; the container check matches each type", run: async (m) => {
		const s = await agentSession(m);
		try {
			let tool: Json | undefined;
			s.engine.video.default({ registerTool: (definition: Json) => { tool = definition; }, on: () => {}, getActiveTools: () => [], setActiveTools: () => {} });
			const ctx = s.ctx({ model: { input: ["text", "video"] } });
			const run = (path: string) => tool!.execute("t12", { path }, undefined, undefined, ctx);
			const read = await run("notes/clip.mp4");
			deepStrictEqual([read.content[1].mimeType, Buffer.from(read.content[1].data, "base64")], ["video/mp4", MP4]);
			strictEqual(await thrown(() => run("notes/renamed.mp4")), "\"notes/renamed.mp4\" does not hold the video/mp4 video its name says.");
			strictEqual(await thrown(() => run("notes/empty.mp4")), "\"notes/empty.mp4\" is empty.");
			strictEqual(await thrown(() => run(join(s.other, "secret.mp4"))), `agent_path_outside_knowledge: ${join(s.other, "secret.mp4")}`);
			deepStrictEqual([s.counts.launches, s.counts.releases, s.roots()], [4, 4, []]);
			const match = s.engine.video.videoBytesMatch;
			const bytes = (...parts: (string | number[])[]) => Buffer.concat(parts.map((part) => typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part)));
			deepStrictEqual([match("video/webm", bytes([0x1a, 0x45, 0xdf, 0xa3])), match("video/x-matroska", bytes([0x1a, 0x45, 0xdf, 0xa4])),
				match("video/x-msvideo", bytes("RIFF", [0, 0, 0, 0], "AVI ")), match("video/x-msvideo", bytes("RIFF", [0, 0, 0, 0], "WAVE")),
				match("video/x-flv", bytes("FLV")), match("video/mpeg", bytes([0, 0, 1, 0xba])), match("video/mpeg", bytes([0, 0, 1, 0xb3])),
				match("video/mpeg", bytes([0, 0, 1, 0xbb])), match("video/quicktime", bytes([0, 0, 0, 8], "moov")), match("video/quicktime", bytes([0, 0, 0, 8], "junk")),
				match("video/mp4", MP4), match("video/3gpp", bytes([0, 0, 0, 8], "free")), match("video/webm", MP4)],
				[true, false, true, false, true, true, true, false, true, false, true, false, false]);
		} finally { s.dispose(); }
	} },
	{ name: "T12 generate_image sends references from the copy and publishes under outputs/ only, never over an existing file or without the write grant", run: async (m) => {
		const s = await agentSession(m);
		const images = imagesEndpoint();
		s.engine.imageState.setImageGenRegistry(images.registry);
		try {
			const tool = s.engine.imageTool.generateImageTool;
			const run = (params: Json) => tool.execute("call-t12", { prompt: "a dot", ...params }, undefined, undefined, s.ctx());
			const made = await run({ reference_image_paths: ["notes/a.png"] });
			deepStrictEqual([made.details.paths, images.received], [["outputs/generated-images/call-t12.png"], [[PNG.toString("base64")]]],
				JSON.stringify([made.content, made.details]));
			deepStrictEqual(readFileSync(join(s.knowledge, "outputs/generated-images/call-t12.png")), images.generated);
			strictEqual(existsSync(join(s.knowledge, "generated-images")), false);
			const text = async (params: Json) => (await run(params)).content[0].text;
			strictEqual(await text({ output_path: "outputs/taken.png" }), "Error: outputs/taken.png already exists. Choose another output_path.");
			strictEqual(await text({ output_path: "notes/r.png" }), `Error: agent_write_outside_outputs: ${join(s.knowledge, "notes/r.png")}`);
			strictEqual(await text({ reference_image_paths: [join(s.other, "secret.png")] }),
				`Error: reference image "${join(s.other, "secret.png")}": agent_path_outside_knowledge: ${join(s.other, "secret.png")}`);
			strictEqual(await text({ reference_image_paths: ["notes/renamed.png"] }), "Error: reference image \"notes/renamed.png\": must be a PNG, JPEG, or WEBP image (invalid magic bytes)");
			strictEqual(images.received.length, 1);
			s.grants.write = false;
			strictEqual(await text({ output_path: "outputs/second.png" }), "Error: the generated image could not be saved: agent_exec_write_not_granted");
			deepStrictEqual([existsSync(join(s.knowledge, "outputs/second.png")), readFileSync(join(s.knowledge, "outputs/taken.png")), images.received.length], [false, PNG, 2]);
			deepStrictEqual([s.counts.launches, s.counts.releases, s.roots()], [6, 6, []]);
		} finally {
			s.engine.imageState.setImageGenRegistry(undefined);
			images.stop();
			s.dispose();
		}
	} },
	{ name: "T12 show_html_page inlines copy images only, publishes its page under outputs/, hands it with the policy and never routes a governed call", run: async (m) => {
		const s = await agentSession(m);
		try {
			const tool = s.engine.html.createShowHtmlPageTool(new Map());
			const show = (html: string, title = "Page") => tool.execute("t12", { html, title }, undefined, undefined, s.ctx());
			const page = await show(`<img src="${join(s.knowledge, "notes/a.png")}"><div style="background:url(${join(s.knowledge, "notes/a.png")})"></div>`);
			ok(page.details.path.startsWith("outputs/html-pages/Page-") && page.details.path.endsWith(".html"));
			ok(page.details.html.startsWith("\uFEFF<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';"));
			strictEqual(page.details.html.split(`data:image/png;base64,${PNG.toString("base64")}`).length, 3);
			ok(readFileSync(join(s.knowledge, page.details.path), "utf8").includes("connect-src 'none'"));
			strictEqual(existsSync(join(s.knowledge, ".senpi")), false);
			strictEqual(await thrown(() => show(`<img src="${join(s.other, "secret.png")}">`)), `These local images could not be read: ${join(s.other, "secret.png")}. Use absolute paths to existing image files, or remove them.`);
			strictEqual(await thrown(() => show(`<img src="${join(s.knowledge, "notes/link.png")}">`)), `These local images could not be read: ${join(s.knowledge, "notes/link.png")}. Use absolute paths to existing image files, or remove them.`);
			s.grants.write = false;
			strictEqual(await thrown(() => show("<p>x</p>", "Unwritten")), "agent_output_not_published: agent_exec_write_not_granted");
			deepStrictEqual(readdirSync(join(s.knowledge, "outputs/html-pages")).length, 1);
			deepStrictEqual([s.counts.launches, s.counts.releases, s.roots()], [4, 4, []]);
			// An ordinary session's page is written as before: under its working folder's .senpi/html-pages/, read by path, no launch.
			const ordinary = await tool.execute("t12", { html: `<img src="${join(s.other, "secret.png")}">`, title: "Ordinary" }, undefined, undefined,
				{ ...s.ctx(), sessionManager: undefined, cwd: s.temp });
			ok(ordinary.details.path.startsWith(join(s.temp, ".senpi/html-pages/Ordinary-")) && existsSync(ordinary.details.path));
			ok(ordinary.details.html.includes(OTHER_PNG.toString("base64")));
			strictEqual(s.counts.launches, 4);
			const routed: string[] = [];
			const listeners: ((data: unknown) => void)[] = [];
			let registered: Json | undefined;
			s.engine.hostTools.attachHostTools({ events: { on: (_channel: string, listener: (data: unknown) => void) => listeners.push(listener) },
				registerTool: (definition: Json) => { registered = definition; } }, [{ tool: { name: "fixture_host_tool", execute: async () => "standalone" } }]);
			for (const listener of listeners) listener({ name: "fixture_host_tool", execute: async () => { routed.push("host"); return "host"; } });
			deepStrictEqual([await registered!.execute("a", {}, undefined, undefined, s.ctx()), await registered!.execute("b", {}, undefined, undefined, { sessionManager: {} }), routed],
				["standalone", "host", ["host"]]);
		} finally { s.dispose(); }
	} },
];

const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t12.patch";
/** Engine regions killed by ENGINE_GUARDS: the media scope, each tool's scoped input and output, and the routing rule. */
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export async function agentMediaScope(ctx, signal) {" },
	{ file: PATCH, anchor: "+export function agentHostRouteAllowed(ctx) {" },
	{ file: PATCH, anchor: "+async function loadScopedInput(ctx, scope, input) {" },
	{ file: PATCH, anchor: "+    if (scope !== undefined)", lines: 2 },
	{ file: PATCH, anchor: "+    const files = paths.some((path) =>", lines: 2 },
	{ file: PATCH, anchor: "+export function videoBytesMatch(mimeType, bytes) {" },
	{ file: PATCH, anchor: "+                    if (data.byteLength === 0)", lines: 6 },
	{ file: PATCH, anchor: "+        if (scope !== undefined) {", lines: 7 },
	{ file: PATCH, anchor: "+            const outputPath = scope === undefined", lines: 1 },
	{ file: PATCH, anchor: "+                    files = targets.paths.map(scope.output);", lines: 1 },
	{ file: PATCH, anchor: "+            const shown = (file) => (scope === undefined", lines: 1 },
	{ file: PATCH, anchor: "+                const { published, refused } = await scope.release();", lines: 5 },
	{ file: PATCH, anchor: "+export function scopedImageFiles(scope) {" },
	{ file: PATCH, anchor: "+    const files = await Promise.all(uniquePaths.map(async (path) => ({ path, size: await source.size(path) })));", lines: 1 },
	{ file: PATCH, anchor: "+        const bytes = await source.read(file.path);", lines: 1 },
	{ file: PATCH, anchor: "+    const inlined = await inlineLocalImages(params.html, scope === undefined", lines: 1 },
	{ file: PATCH, anchor: "+    if (scope === undefined) {", lines: 15 },
	{ file: PATCH, anchor: "+            return scope === undefined ? handed :", lines: 1 },
	{ file: PATCH, anchor: "+                const routed = agentHostRouteAllowed(", lines: 1 },
];
