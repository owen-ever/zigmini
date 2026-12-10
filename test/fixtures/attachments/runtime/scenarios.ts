import { strict as assert } from "node:assert";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync, linkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { ledger, RuntimeWorld, safe, sha, type Route, type StartOptions } from "./world.ts";
import { removeOwnedTemp } from "../../owned-temp.ts";
import { AGENT_TOOL_FEATURE } from "../../../../src/protocol.ts";
import { buildEngineClone } from "../../agent-tool-engine.ts";

export type Outcome = { status: "passed"; proof: Record<string, unknown> } | { status: "failed" | "unexercised"; reason: string; proof?: Record<string, unknown> };
export type Trace = (row: Record<string, unknown>) => void;
type Body = Record<string, unknown>;
const script = (value: Body = {}) => `T11_SCRIPT ${JSON.stringify(value)}`;
const AGENT = (name: string) => `---\nname: ${name}\ndescription: Isolated fixture\n---\nRole\n`;

// A row with unproven sub-cases reports them, so a partial run can never read as a full pass.
const finish = (proof: Body, gaps: string[]): Outcome => gaps.length ? { status: "unexercised", reason: gaps.join("; "), proof } : { status: "passed", proof };

export interface ScenarioOptions { readonly gatewayEntry?: () => string }
let shared: ScenarioOptions = {};
export const configure = (options: ScenarioOptions) => { shared = options; };

async function withWorld(run: (world: RuntimeWorld) => Promise<Outcome>, route: Route = "ocr", options: StartOptions = {}): Promise<Outcome> {
	const world = await RuntimeWorld.start(route, { agentsOpen: true, ...options, ...shared });
	try { return await run(world); }
	finally { await world.stop(); }
}
/**
 * A world whose agents run on the agent isolation candidate (E2 + t02..t18). The Hub opens a managed agent's session only on an engine
 * with the BC1 binding (agent_tool_authority_binding), which the 5.1.51 attachment candidate lacks; text reads need no document support.
 */
async function withAgentWorld(run: (world: RuntimeWorld) => Promise<Outcome>): Promise<Outcome> {
	const temp = mkdtempSync(join(tmpdir(), "t21-engine-"));
	try { return await withWorld(run, "ocr", { omoBin: join(buildEngineClone(temp), "node_modules/.bin/omo") }); }
	finally { removeOwnedTemp(temp); }
}
async function connected(world: RuntimeWorld): Promise<void> {
	await world.open("main", world.draft());
	await world.web.connect();
}
type Message = { role: string; content: unknown };
const lastMessages = (world: RuntimeWorld): Message[] => (world.requests().at(-1)?.body.messages ?? []) as Message[];
const toolText = (message: Message) => typeof message.content === "string" ? message.content : JSON.stringify(message.content);
const toolResults = (world: RuntimeWorld) => lastMessages(world).filter(message => message.role === "tool").map(toolText);
const lastToolResult = (world: RuntimeWorld) => toolResults(world).at(-1) ?? "";

// Auxiliary engine requests can follow a turn, so read assertions use the newest request that carries a pages tool result.
const readRequest = (world: RuntimeWorld, from: number) => {
	const found = world.requests().slice(from).filter(request => ((request.body.messages ?? []) as Message[]).some(message => message.role === "tool" && toolText(message).includes('"view":"pages"'))).at(-1);
	assert(found, "no request carried a pages tool result");
	return found;
};
async function turn(world: RuntimeWorld, conv: string, text: string, attachments: string[] = [], extra: Body = {}, submissionId?: string): Promise<string> {
	const socket = world.web.socket!;
	const after = socket.events.length;
	const id = world.send(conv, text, attachments, submissionId, world.web, extra);
	await socket.wait(event => event.type === "turn.completed" && event.conv === conv, after, 90_000).catch(error => { throw new Error(`turn_timeout conv=${conv}: ${String(error)}; ${JSON.stringify(socket.events.slice(after).map(e => [e.type, e.conv, e.type === "error" ? e.data : undefined]))}`); });
	return id;
}
async function refusedSend(world: RuntimeWorld, conv: string, text: string, attachments: string[], extra: Body = {}, submissionId: string = crypto.randomUUID()): Promise<string> {
	const socket = world.web.socket!;
	const after = socket.events.length;
	world.send(conv, text, attachments, submissionId, world.web, extra);
	const event = await socket.wait(e => e.type === "error" && e.conv === conv && [submissionId, undefined].includes((e.data as { submissionId?: string }).submissionId), after, 30_000).catch(error => { throw new Error(`refusal_timeout conv=${conv}: ${String(error)}; ${JSON.stringify(socket.events.slice(after).map(e => [e.type, e.conv]))}`); });
	assert.equal(socket.events.slice(after).filter(e => e.type === "message.user").length, 0, "a refused send stored a message");
	return String((event.data as { message: string }).message);
}
async function ready(world: RuntimeWorld, conv: string, draftId: string, name: string, text: string): Promise<string> {
	world.files.file(name, text);
	const { attachmentId } = await world.pick(conv, draftId, name);
	assert.equal((await world.settled(attachmentId)).state, "ready", name);
	return attachmentId;
}
async function refused(world: RuntimeWorld, name: string): Promise<string> {
	const draftId = world.draft();
	const picker = await world.open("main", draftId);
	const listed = await (await world.web.post(`/api/host-file-pickers/${picker.pickerId}/list`, { directoryToken: picker.currentDirectoryToken })).json() as { entries: { name: string; entryToken: string; selectable?: boolean }[] };
	const row = listed.entries.find(entry => entry.name === name);
	if (!row || row.selectable === false) return "not-selectable";
	const selected = await world.web.post(`/api/host-file-pickers/${picker.pickerId}/select`, { entryToken: row.entryToken, operationId: crypto.randomUUID() });
	if (selected.status !== 202) return `http-${selected.status}`;
	const { attachmentId } = await selected.json() as { attachmentId: string };
	const status = await world.settled(attachmentId);
	assert.notEqual(status.state, "ready", `${name} became ready`);
	return `state-${String(status.state)}`;
}
async function attachmentProcesses(world: RuntimeWorld): Promise<string> {
	return (await $`pgrep -fl ${world.files.temp}`.nothrow().quiet().text()).trim();
}
const userEvent = (world: RuntimeWorld, conv: string) => [...world.web.socket!.events].reverse().find(event => event.type === "message.user" && event.conv === conv);
const grantOf = (world: RuntimeWorld, conv: string, id: string): string => {
	const event = userEvent(world, conv);
	const row = ((event?.data as { attachments?: { id: string; grantId: string }[] })?.attachments ?? []).find(item => item.id === id);
	assert(row, "accepted message has no grant");
	return row.grantId;
};
async function status(world: RuntimeWorld, id: string) { return await (await world.web.get(`/api/attachments/${id}`)).json() as { state: string; revision: number }; }
async function agent(world: RuntimeWorld, name: string): Promise<{ id: string; convId: string }> {
	const response = await fetch(`${world.server.webUrl}/api/agents`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: AGENT(name) }) });
	assert.equal(response.status, 201, await response.clone().text());
	const body = await response.json() as { id: string; convId?: string };
	assert(body.convId, "agent has no conversation id");
	return { id: body.id, convId: body.convId };
}

let corpusRoot: string | undefined;
let corpusBuild: Promise<string> | undefined;
const corpus = (): Promise<string> => corpusBuild ??= buildCorpus();
async function buildCorpus(): Promise<string> {
	const key = sha(readFileSync(join(import.meta.dir, "../documents/Generate.swift"))).slice(0, 16);
	const reusable = join(tmpdir(), `attachment-corpus-${key}`);
	if (existsSync(join(reusable, "fixtures", "scan.pdf"))) {
		ledger.resources.push({ kind: "pdf-corpus", path: safe(reusable), state: "reused" });
		return reusable;
	}
	const root = reusable;
	mkdirSync(root, { recursive: true });
	ledger.resources.push({ kind: "pdf-corpus", path: safe(root), state: "created" });
	const generator = join(root, "generate");
	await $`xcrun swiftc -parse-as-library -target arm64-apple-macosx27.0 -module-cache-path ${join(root, "cache")} ${join(import.meta.dir, "../documents/Generate.swift")} -o ${generator} -framework PDFKit -framework CoreText`.quiet();
	mkdirSync(join(root, "fixtures"));
	await $`${generator} ${join(root, "fixtures")}`.quiet();
	corpusRoot = root;
	return root;
}
export function releaseCorpus(): void {
	if (!corpusRoot || process.env.ATTACHMENT_KEEP_CORPUS === "1") return;
	removeOwnedTemp(corpusRoot);
	ledger.resources.push({ kind: "pdf-corpus", path: safe(corpusRoot), state: "removed" });
	corpusRoot = undefined;
	corpusBuild = undefined;
}
export const pdf = async (name: string) => readFileSync(join(await corpus(), "fixtures", `${name}.pdf`));

const OCR_EXPECT: Record<string, RegExp[]> = {
	text: [/NATIVE ORCHID 742/], scan: [/BLUE ORCHID SEVEN/, /파란 하늘/], mixed: [/NATIVE HEADER 829/, /BLUE ORCHID SEVEN/], rotated: [/BLUE ORCHID/],
};

async function q03Route(route: Route, trace: Trace): Promise<Body> {
	const originals = Object.fromEntries(await Promise.all([...Object.keys(OCR_EXPECT), "all"].map(async name => [name, await pdf(name)] as const)));
	const outcome = await withWorld(async world => {
		await connected(world);
		const draftId = world.draft();
		const ids: Record<string, string> = {};
		for (const [name, bytes] of Object.entries(originals)) {
			world.files.file(`${name}.pdf`, bytes);
			ids[name] = (await world.pick("main", draftId, `${name}.pdf`)).attachmentId;
			assert.equal((await world.settled(ids[name]!)).state, "ready", name);
		}
		const proof: Body = {};
		const pagesRead = (results: string[]) => {
			const seen = results.flatMap(text => (JSON.parse(text.slice(0, text.indexOf("\n") < 0 ? undefined : text.indexOf("\n"))) as { coverage: { pages: { page: number; representation: string }[] } }).coverage.pages);
			assert(seen.every(row => row.representation === "rendered-image"), "a page was not rendered");
			return seen.map(row => row.page);
		};
		if (route === "native-document") {
			const files: Body = {};
			for (const name of ["text", "scan", "mixed", "all"]) {
				await turn(world, "main", script({ reads: [] }), [ids[name]!]);
				const request = world.requests().at(-1)!;
				const wire = JSON.stringify(request.body);
				assert(wire.includes(`"inlineMime":"application/pdf"`), `${name}: no native file part`);
				assert(wire.includes(sha(originals[name]!)), `${name}: native file bytes differ from the original`);
				files[name] = sha(originals[name]!);
				proof.path = request.path;
			}
			proof.nativeFiles = files;
		} else if (route === "pages") {
			const coverage: Body = {};
			for (const [name, total] of [["all", 4], ["mixed", 1], ["rotated", 1], ["scan", 1]] as const) {
				const earlier = toolResults(world).length;
				await turn(world, "main", script({ reads: [{ id: ids[name]!, view: "pages" }] }), [ids[name]!]);
				const pages = pagesRead(toolResults(world).slice(earlier));
				assert.deepEqual([...new Set(pages)].sort((a, b) => a - b), Array.from({ length: total }, (_, index) => index + 1), `${name}: incomplete page coverage`);
				const wire = JSON.stringify(world.requests().at(-1)!.body);
				const images = (wire.match(/"inlineMime":"image\/[a-z]+"/g) ?? []).length;
				assert(images >= total, `${name}: expected ${total} page images, saw ${images}`);
				assert(!wire.includes(`"inlineMime":"application/pdf"`), `${name}: pages route leaked the PDF bytes`);
				coverage[name] = { pages: total, images };
			}
			proof.coverage = coverage;
		} else {
			for (const [name, patterns] of Object.entries(OCR_EXPECT)) {
				await turn(world, "main", script({ reads: [{ id: ids[name]!, view: "text" }] }), [ids[name]!]);
				const text = toolResults(world).join("\n");
				for (const pattern of patterns) assert(pattern.test(text), `${name}: ${pattern}`);
				assert(/page 1/.test(text), `${name}: no page coverage marker`);
			}
			proof.sentinels = Object.keys(OCR_EXPECT);
		}
		trace({ event: "route", route, proof });
		return { status: "passed", proof };
	}, route);
	assert.equal(outcome.status, "passed");
	return outcome.status === "passed" ? outcome.proof : {};
}

export const SCENARIOS: Record<string, (trace: Trace) => Promise<Outcome>> = {
	Q01: trace => withWorld(async world => {
		let canaryHits = 0;
		const canary = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() { canaryHits += 1; return new Response("x"); } });
		try {
			const originals = {
				"report.html": `<html><body>Q01_HTML_SENTINEL<script>fetch('http://127.0.0.1:${canary.port}/x')</script><img src="http://127.0.0.1:${canary.port}/i"></body></html>`,
				"note.md": "# Q01_MD_SENTINEL\n", "plain.txt": "Q01_TXT_SENTINEL 한글\n",
			};
			await connected(world);
			const draftId = world.draft();
			const ids: string[] = [];
			for (const [name, text] of Object.entries(originals)) ids.push(await ready(world, "main", draftId, name, text));
			await turn(world, "main", script(), ids);
			const results = toolResults(world);
			trace({ event: "tool-results", count: results.length });
			for (const sentinel of ["Q01_HTML_SENTINEL", "Q01_MD_SENTINEL", "Q01_TXT_SENTINEL 한글"]) assert(results.some(text => text.includes(sentinel)), `missing ${sentinel}`);
			const digests: Body = {};
			for (const [index, [name, text]] of Object.entries(originals).entries()) {
				const download = await world.web.get(`/api/attachments/${ids[index]}/download`);
				assert.equal(download.status, 200);
				const bytes = new Uint8Array(await download.arrayBuffer());
				assert.equal(sha(bytes), sha(text), name);
				digests[name] = sha(bytes);
			}
			assert.equal(canaryHits, 0, "the HTML attachment reached the network");
			return { status: "passed", proof: { digests, toolResults: results.length, htmlNetworkCalls: canaryHits } };
		} finally { canary.stop(true); }
	}),
	Q02: () => withWorld(async world => {
		await connected(world);
		const body = JSON.stringify({ convId: "main", draftId: world.draft() });
		const noCookie = await fetch(`${world.server.webUrl}/api/host-file-pickers`, { method: "POST", headers: { origin: world.server.webUrl, "content-type": "application/json" }, body });
		assert.equal(noCookie.status, 403, "an unregistered request was accepted");
		const appBrowser = await fetch(`${world.server.appUrl}/api/host-file-pickers`, { method: "POST", headers: { origin: world.server.appUrl, "x-zigmini-host-files": "1", "content-type": "application/json" }, body });
		assert.equal(appBrowser.status, 401);
		for (const response of [noCookie, appBrowser]) assert(!/Downloads|Computer|rootEntries|\/Users\//.test(await response.text()), "refusal exposed host metadata");
		const device = await world.server.pair();
		const approved = await device.request("/api/host-file-pickers", { method: "POST", headers: { "content-type": "application/json" }, body });
		assert.equal(approved.status, 200, "an approved device needs no new setup");
		assert(!(await approved.text()).includes(homedir()), "picker leaked the host home path");
		return { status: "passed", proof: { unregistered: 403, appPortBrowser: 401, approvedDevice: 200 } };
	}),
	Q03: async trace => {
		const routes: Body = {};
		for (const route of ["ocr", "pages", "native-document"] as const) routes[route] = await q03Route(route, trace);
		return { status: "passed", proof: { routes } };
	},
	Q05: () => withWorld(async world => {
		await connected(world);
		const draftId = world.draft();
		world.files.file("cancel.txt", "Q05_CANCEL\n");
		const { attachmentId } = await world.pick("main", draftId, "cancel.txt");
		await world.barrierReached();
		const held = await status(world, attachmentId);
		assert.equal((await world.web.post(`/api/attachments/${attachmentId}/discard`, { expectedRevision: held.revision })).status, 200);
		world.barrierRelease();
		assert.equal((await world.settled(attachmentId, ["discarded"])).state, "discarded");
		const resurrected = await status(world, attachmentId);
		assert.equal(resurrected.state, "discarded", "late completion resurrected a discarded attachment");
		const refusedCode = await refusedSend(world, "main", script(), [attachmentId]);
		world.files.file("big.pdf", await pdf("limit300"));
		const big = await world.pick("main", draftId, "big.pdf");
		const socket = world.web.socket!;
		await socket.wait(e => e.type === "attachment.updated" && (e.data as { attachmentId: string; state: string }).attachmentId === big.attachmentId && ["sealed", "preparing", "ready", "error"].includes((e.data as { state: string }).state), 0, 60_000);
		const inPreparation = await status(world, big.attachmentId);
		assert.equal((await world.web.post(`/api/attachments/${big.attachmentId}/discard`, { expectedRevision: inPreparation.revision })).status, 200);
		assert.equal((await world.settled(big.attachmentId, ["discarded"])).state, "discarded");
		const keep = await ready(world, "main", draftId, "keep.txt", "Q05_KEEP\n");
		const drop = await ready(world, "main", draftId, "drop.txt", "Q05_DROP\n");
		const dropStatus = await status(world, drop);
		assert.equal((await world.web.post(`/api/attachments/${drop}/discard`, { expectedRevision: dropStatus.revision })).status, 200);
		const batch = await refusedSend(world, "main", script(), [keep, drop]);
		assert.equal((await status(world, keep)).state, "ready", "a failed batch lost its surviving item");
		await turn(world, "main", script(), [keep]);
		const results = toolResults(world).join("\n");
		assert(results.includes("Q05_KEEP") && !results.includes("Q05_DROP"));
		assert.equal(await attachmentProcesses(world), "", "a helper outlived its cancelled job");
		return { status: "passed", proof: { refusedCode, batch, preparationState: inPreparation.state } };
	}, "ocr", { barrierStage: "copy.before" }),
	Q06: () => withAgentWorld(async world => {
		await connected(world);
		const b = await agent(world, "Agent B");
		const draftId = world.draft();
		const id = await ready(world, "main", draftId, "scoped.txt", "Q06_SCOPED\n");
		await turn(world, "main", script(), [id]);
		assert(toolResults(world).join("").includes("Q06_SCOPED"));
		await turn(world, b.convId, script({ reads: [{ id, view: "text" }] }));
		const denied = lastToolResult(world);
		assert(!denied.includes("Q06_SCOPED"), "agent B read agent A's attachment");
		const cross = await refusedSend(world, b.convId, script(), [id]);
		const a2 = await agent(world, "Agent C");
		const peerId = await ready(world, a2.convId, world.draft(), "peer.txt", "Q06_PEER\n");
		await turn(world, a2.convId, script(), [peerId]);
		assert(toolResults(world).join("").includes("Q06_PEER"));
		await turn(world, b.convId, script({ reads: [{ id: peerId, view: "text" }] }));
		assert(!lastToolResult(world).includes("Q06_PEER"), "agent B read agent C's attachment");
		const cloneResponse = await fetch(`${world.server.webUrl}/api/agents/${b.id}/clone`, { method: "POST" });
		assert.equal(cloneResponse.status, 200, await cloneResponse.clone().text());
		const clone = await cloneResponse.json() as { convId: string };
		await turn(world, clone.convId, script({ reads: [{ id, view: "text" }] }));
		assert(!lastToolResult(world).includes("Q06_SCOPED"), "the clone read another conversation's attachment");
		world.files.file("moving.txt", "Q06_MOVING\n");
		const moving = await world.pick("main", draftId, "moving.txt");
		await turn(world, b.convId, script({ reads: [] }));
		assert.equal((await world.settled(moving.attachmentId)).state, "ready", "switching agents disturbed preparation");
		const socket = world.web.socket!;
		const after = socket.events.length;
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		await socket.wait(event => event.type === "session.rotated" && event.conv === "main", after, 60_000);
		await turn(world, "main", script({ reads: [{ id, view: "text" }] }));
		assert(toolResults(world).join("").includes("Q06_SCOPED"), "same conversation could not reread after rotation");
		return { status: "passed", proof: { denied: denied.slice(0, 200), crossSend: cross } };
	}),
	Q07: () => withWorld(async world => {
		await connected(world);
		const draftId = world.draft();
		world.files.file("retry.txt", "Q07_FIRST\n");
		const picker = await world.open("main", draftId);
		const listed = await (await world.web.post(`/api/host-file-pickers/${picker.pickerId}/list`, { directoryToken: picker.currentDirectoryToken })).json() as { entries: { name: string; entryToken: string }[] };
		const row = listed.entries.find(entry => entry.name === "retry.txt")!;
		const operationId = crypto.randomUUID();
		const first = await (await world.web.post(`/api/host-file-pickers/${picker.pickerId}/select`, { entryToken: row.entryToken, operationId })).json() as { attachmentId: string };
		assert.equal((await world.settled(first.attachmentId)).state, "ready");
		world.files.file("retry.txt", "Q07_CHANGED\n");
		const again = await world.web.post(`/api/host-file-pickers/${picker.pickerId}/select`, { entryToken: row.entryToken, operationId });
		assert.equal((await again.json() as { attachmentId: string }).attachmentId, first.attachmentId, "an exact retry made a second snapshot");
		world.files.file("second.txt", "Q07_SECOND\n");
		const reopened = await (await world.web.post(`/api/host-file-pickers/${picker.pickerId}/list`, { directoryToken: picker.currentDirectoryToken })).json() as { entries: { name: string; entryToken: string }[] };
		const changed = await world.web.post(`/api/host-file-pickers/${picker.pickerId}/select`, { entryToken: reopened.entries.find(entry => entry.name === "second.txt")!.entryToken, operationId });
		assert.equal(changed.status, 409, "a changed payload under the same operation was accepted");
		const bytes = new Uint8Array(await (await world.web.get(`/api/attachments/${first.attachmentId}/download`)).arrayBuffer());
		assert.equal(sha(bytes), sha("Q07_FIRST\n"), "a retry reread the changed source");
		const socket = world.web.socket!;
		const after = socket.events.length;
		const submissionId = crypto.randomUUID(), text = script();
		const id = await turn(world, "main", text, [first.attachmentId], {}, submissionId);
		const requestsBeforeRetry = world.requests().length;
		const retryAfter = socket.events.length;
		world.send("main", text, [first.attachmentId], id);
		const echo = await socket.wait(event => event.type === "message.user" && (event.data as { submissionId?: string }).submissionId === id, retryAfter, 30_000);
		const stored = socket.events.slice(after).filter(event => event.type === "message.user");
		assert.equal(stored[0]!.seq, echo.seq, "an exact retry did not return the original receipt");
		assert.equal(new Set(stored.map(event => event.seq)).size, 1, "an exact retry created a second message");
		assert.equal((stored[0]!.data as { submissionId?: string }).submissionId, id, "the accepted message did not name its submission");
		assert.equal(world.requests().length, requestsBeforeRetry, "an exact retry reached the model again");
		const conflict = await refusedSend(world, "main", script({ reads: [] }), [first.attachmentId], {}, submissionId);
		const privateValue = ["10", "39", "0", "47"].join(".");
		const heldId = await ready(world, "main", world.draft(), "held.txt", "Q07_HELD\n");
		const heldSubmission = crypto.randomUUID(), heldText = `${script({ reads: [] })}\n${privateValue}`;
		const heldMark = socket.events.length;
		const heldEvent = socket.wait(event => event.type === "security-check.held", heldMark, 30_000);
		world.send("main", heldText, [heldId], heldSubmission);
		await heldEvent;
		const heldListing = await (await fetch(`${world.server.webUrl}/api/security-check/held`)).json() as { held: { id: string; draft: string }[] };
		const hold = heldListing.held.find(entry => entry.draft === heldText);
		assert(hold, "the held send is not listed");
		const approvedAt = socket.events.length;
		const accepted = socket.wait(event => event.type === "message.user" && (event.data as { submissionId?: string }).submissionId === heldSubmission, approvedAt, 30_000);
		const approved = await fetch(`${world.server.webUrl}/api/security-check/held/${hold.id}`, { method: "POST", body: JSON.stringify({ send: true, remember: false, expectedRevision: 1, submissionId: crypto.randomUUID() }) });
		assert(approved.ok, await approved.clone().text());
		const original = await accepted.catch(error => { throw new Error(`approved_message_missing: ${String(error)}; ${JSON.stringify(socket.events.slice(approvedAt).map(event => event.type))}`); });
		await socket.wait(event => event.type === "security-check.state" && (event.data as { id?: string; status?: string }).id === hold.id && (event.data as { status?: string }).status === "sent", approvedAt, 30_000);
		const heldRetryAt = socket.events.length;
		world.send("main", heldText, [heldId], heldSubmission);
		const heldEcho = await socket.wait(event => event.type === "message.user" && (event.data as { submissionId?: string }).submissionId === heldSubmission, heldRetryAt, 30_000).catch(error => { throw new Error(`held_retry_no_receipt: ${String(error)}; ${JSON.stringify(socket.events.slice(heldRetryAt).map(event => [event.type, event.data]))}`); });
		assert.equal(heldEcho.seq, original.seq, "a held-then-approved retry did not return the original receipt");
		const heldConflict = await refusedSend(world, "main", `${heldText} changed`, [heldId], {}, heldSubmission);
		assert.equal(heldConflict, "submission_conflict", "a changed payload under an approved hold was not refused");
		return { status: "passed", proof: { heldRetrySeq: heldEcho.seq, heldConflict, distinctMessages: new Set(stored.map(event => event.seq)).size, retryReceiptSeq: echo.seq, conflict } };
	}),
	Q08: () => withWorld(async world => {
		await connected(world);
		const outside = join(world.files.temp, "outside-secret.txt");
		writeFileSync(outside, "Q08_OUTSIDE_BYTES\n");
		const downloads = join(world.files.home, "Downloads");
		symlinkSync(outside, join(downloads, "leaf-link.txt"));
		linkSync(outside, join(downloads, "hard.txt"));
		await $`mkfifo ${join(downloads, "pipe.txt")}`.quiet();
		const results: Body = {};
		for (const name of ["leaf-link.txt", "hard.txt", "pipe.txt"]) results[name] = await refused(world, name);
		const draftId = world.draft();
		const safeId = await ready(world, "main", draftId, "sibling.txt", "Q08_SIBLING\n");
		world.files.file("sibling.txt", "Q08_REPLACED_LATER\n");
		const sibling = new Uint8Array(await (await world.web.get(`/api/attachments/${safeId}/download`)).arrayBuffer());
		assert.equal(sha(sibling), sha("Q08_SIBLING\n"), "a sealed snapshot followed its mutable source");
		const replacedPicker = await world.open("main", draftId);
		world.files.file("replaced.txt", "Q08_OLD\n");
		const listed = await (await world.web.post(`/api/host-file-pickers/${replacedPicker.pickerId}/list`, { directoryToken: replacedPicker.currentDirectoryToken })).json() as { entries: { name: string; entryToken: string }[] };
		unlinkSync(join(downloads, "replaced.txt"));
		writeFileSync(join(downloads, "replaced.txt"), "Q08_NEW_INODE\n");
		const replaced = await world.web.post(`/api/host-file-pickers/${replacedPicker.pickerId}/select`, { entryToken: listed.entries.find(entry => entry.name === "replaced.txt")!.entryToken, operationId: crypto.randomUUID() });
		if (replaced.status === 202) {
			const body = await replaced.json() as { attachmentId: string };
			assert.notEqual((await world.settled(body.attachmentId)).state, "ready", "a replaced inode was sealed");
		}
		results.replacedInode = replaced.status;
		assert.equal(lstatSync(outside).size, Buffer.byteLength("Q08_OUTSIDE_BYTES\n"));
		const nfc = "caf\u00e9.txt", nfd = "cafe\u0301.txt";
		const pair: Body = {};
		for (const [folder, name, text] of [["nfc-folder", nfc, "Q08_NFC_BYTES\n"], ["nfd-folder", nfd, "Q08_NFD_BYTES\n"]] as const) {
			mkdirSync(join(downloads, folder));
			writeFileSync(join(downloads, folder, name), text);
			const selected = await world.pick("main", draftId, name, world.web, folder).catch(async () => world.pick("main", draftId, name.normalize("NFC"), world.web, folder).catch(async () => world.pick("main", draftId, name.normalize("NFD"), world.web, folder)));
			const state = await world.settled(selected.attachmentId);
			assert.equal(state.state, "ready", folder);
			const body = await (await world.web.get(`/api/attachments/${selected.attachmentId}/download`)).text();
			assert.equal(body, text, `${folder}: the same-name pair crossed bytes`);
			pair[folder] = sha(body);
		}
		const latin = "report.txt", cyrillic = "r\u0435port.txt";
		const lookalike = [[latin, "Q08_LATIN_BYTES\n"], [cyrillic, "Q08_CYRILLIC_BYTES\n"]] as const;
		for (const [name, text] of lookalike) writeFileSync(join(downloads, name), text);
		for (const [name, text] of lookalike) {
			const selected = await world.pick("main", draftId, name);
			assert.equal((await world.settled(selected.attachmentId)).state, "ready", name);
			const body = await (await world.web.get(`/api/attachments/${selected.attachmentId}/download`)).text();
			assert.equal(body, text, "a visually identical name crossed bytes");
			pair[name === latin ? "latin" : "cyrillic"] = sha(body);
		}
		return { status: "passed", proof: { results, pair } };
	}),
	"Q08-swap": () => withWorld(async world => {
		await connected(world);
		const outside = join(world.files.temp, "outside-secret.txt");
		writeFileSync(outside, "Q08_OUTSIDE_BYTES\n");
		const target = join(world.files.home, "Downloads", "swap.txt");
		world.files.file("swap.txt", "Q08_INSIDE\n");
		const { attachmentId } = await world.pick("main", world.draft(), "swap.txt");
		await world.barrierReached();
		unlinkSync(target);
		symlinkSync(outside, target);
		world.barrierRelease();
		const settled = await world.settled(attachmentId);
		assert.notEqual(settled.state, "ready", "the swapped symlink was sealed");
		const download = await world.web.get(`/api/attachments/${attachmentId}/download`);
		assert(!(await download.text()).includes("Q08_OUTSIDE_BYTES"), "outside bytes escaped");
		return { status: "passed", proof: { state: settled.state, downloadStatus: download.status } };
	}, "ocr", { barrierStage: "leaf.before" }),
	"Q08-ancestor": () => withWorld(async world => {
		await connected(world);
		const downloads = join(world.files.home, "Downloads"), folder = join(downloads, "sub");
		const outsideDir = join(world.files.temp, "outside-dir");
		mkdirSync(outsideDir);
		writeFileSync(join(outsideDir, "inner.txt"), "Q08_OUTSIDE_BYTES\n");
		mkdirSync(folder);
		writeFileSync(join(folder, "inner.txt"), "Q08_INSIDE\n");
		const picker = await world.open("main", world.draft());
		const list = async (directoryToken: string) => (await (await world.web.post(`/api/host-file-pickers/${picker.pickerId}/list`, { directoryToken })).json() as { entries: { name: string; entryToken: string }[] }).entries;
		const sub = (await list(picker.currentDirectoryToken)).find(entry => entry.name === "sub")!;
		const inner = (await list(sub.entryToken)).find(entry => entry.name === "inner.txt")!;
		world.barrierArm();
		const selected = await world.web.post(`/api/host-file-pickers/${picker.pickerId}/select`, { entryToken: inner.entryToken, operationId: crypto.randomUUID() });
		assert.equal(selected.status, 202);
		const { attachmentId } = await selected.json() as { attachmentId: string };
		await world.barrierReached();
		renameSync(folder, join(downloads, "sub-moved"));
		symlinkSync(outsideDir, folder);
		world.barrierRelease();
		const settled = await world.settled(attachmentId);
		assert.notEqual(settled.state, "ready", "the swapped ancestor was followed");
		const download = await world.web.get(`/api/attachments/${attachmentId}/download`);
		assert(!(await download.text()).includes("Q08_OUTSIDE_BYTES"), "outside bytes escaped through an ancestor");
		return { status: "passed", proof: { state: settled.state, downloadStatus: download.status } };
	}, "ocr", { barrierStage: "component.before:0", barrierManual: true }),
	"Q10-barrier": () => withWorld(async world => {
		await connected(world);
		world.files.file("barrier.pdf", await pdf("scan"));
		const { attachmentId } = await world.pick("main", world.draft(), "barrier.pdf");
		assert.equal((await world.settled(attachmentId)).state, "ready");
		await turn(world, "main", script({ reads: [] }), [attachmentId]);
		const grantId = grantOf(world, "main", attachmentId);
		world.armReader();
		const socket = world.web.socket!;
		const mark = socket.events.length;
		world.send("main", script({ reads: [{ id: attachmentId, view: "pages" }] }), []);
		await world.readerReached();
		const revoked = await world.web.post(`/api/attachments/${attachmentId}/revoke`, { grantId, expectedRevision: 1 });
		const revokeStatus = revoked.status;
		world.readerRelease();
		await socket.wait(event => event.type === "turn.completed" && event.conv === "main", mark, 90_000);
		const wire = JSON.stringify(world.requests().at(-1)!.body);
		const delivered = /"inlineMime":"image\/[a-z]+"/.test(wire);
		if (revokeStatus === 200) {
			assert(!delivered, "a revocation that won the race still delivered pages");
			assert.equal((await world.web.get(`/api/attachments/${attachmentId}/download`)).status, 410);
		} else {
			assert.equal(revokeStatus, 409, "an active read must make revocation win or report busy");
			assert(delivered, "a read that won the race delivered nothing");
		}
		return { status: "passed", proof: { revokeStatus, delivered } };
	}, "pages", { readerBarrier: true }),
	Q10: () => withWorld(async world => {
		await connected(world);
		const draftId = world.draft();
		const id = await ready(world, "main", draftId, "revoke.txt", "Q10_SENTINEL\n");
		await turn(world, "main", script(), [id]);
		assert(toolResults(world).join("").includes("Q10_SENTINEL"));
		const grantId = grantOf(world, "main", id);
		const revoked = await world.web.post(`/api/attachments/${id}/revoke`, { grantId, expectedRevision: 1 });
		assert.equal(revoked.status, 200, await revoked.clone().text());
		await turn(world, "main", script({ reads: [{ id, view: "text" }] }));
		assert(!lastToolResult(world).includes("Q10_SENTINEL"), "a revoked grant still reads");
		assert.equal((await world.web.get(`/api/attachments/${id}/download`)).status, 410);
		const resurrect = await refusedSend(world, "main", script(), [id]);
		const device = await world.server.pair();
		const open = () => device.request("/api/host-file-pickers", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ convId: "main", draftId: world.draft() }) });
		assert.equal((await open()).status, 200);
		const removed = await fetch(`${world.server.webUrl}/api/devices/${device.id}`, { method: "DELETE" });
		assert.equal(removed.status, 200, await removed.clone().text());
		assert.equal((await open()).status, 401, "a removed device kept host-file access");
		const b = await agent(world, "Doomed");
		const scoped = await ready(world, b.convId, world.draft(), "agent.txt", "Q10_AGENT\n");
		await turn(world, b.convId, script(), [scoped]);
		const deleted = await fetch(`${world.server.webUrl}/api/agents/${b.id}/delete`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Doomed" }) });
		assert.equal(deleted.status, 200, await deleted.clone().text());
		const entry = (await deleted.json() as { entry: unknown }).entry;
		const restored = await fetch(`${world.server.webUrl}/api/agents/trash/${encodeURIComponent(typeof entry === "string" ? entry : (entry as { id: string }).id)}/restore`, { method: "POST", body: "" });
		const restoredStatus = restored.status;
		let restoredRead = "not-attempted";
		if (restored.ok) {
			await turn(world, b.convId, script({ reads: [{ id: scoped, view: "text" }] }));
			restoredRead = lastToolResult(world);
			assert(!restoredRead.includes("Q10_AGENT"), "a restored agent regained its old grant");
		}
		const gaps = restored.ok ? [] : [`agent restore returned ${restoredStatus}`];
		return finish({ resurrect, restoredStatus, restoredRead: restoredRead.slice(0, 200) }, gaps);
	}),
	Q11: () => withWorld(async world => {
		await connected(world);
		const draftId = world.draft();
		world.files.file("crash.txt", "Q11_BEFORE\n");
		const crashing = await world.pick("main", draftId, "crash.txt");
		await world.barrierReached();
		await world.crashAndRestart(() => { world.files.file("crash.txt", "Q11_AFTER_CRASH\n"); });
		const after = await world.settled(crashing.attachmentId, ["error", "unavailable", "discarded", "ready"]);
		if (after.state === "ready") {
			const bytes = await (await world.web.get(`/api/attachments/${crashing.attachmentId}/download`)).text();
			assert.notEqual(bytes, "Q11_AFTER_CRASH\n", "recovery reopened the mutable path");
		}
		world.barrierRelease();
		const id = await ready(world, "main", world.draft(), "held.txt", "Q11_HELD\n");
		const socket = world.web.socket!;
		const submissionId = crypto.randomUUID(), text = script({ hold: "q11-turn" });
		const start = socket.events.length;
		world.send("main", text, [id], submissionId);
		await socket.wait(event => event.type === "message.user" && event.conv === "main", start, 30_000);
		await world.modelEntered("q11-turn");
		await world.crashAndRestart();
		const retryStart = world.web.socket!.events.length;
		world.send("main", text, [id], submissionId);
		await world.modelRelease("q11-turn");
		await world.web.socket!.wait(event => event.type === "message.user" && (event.data as { submissionId?: string }).submissionId === submissionId, retryStart, 30_000);
		const history = await world.history("main");
		assert.equal(history.filter(event => event.type === "message.user").length, 1, "the uncertain send was admitted twice");
		const corrupt = await ready(world, "main", world.draft(), "corrupt.txt", "Q11_CORRUPT\n");
		await world.restartWith(() => { writeFileSync(join(world.server.harness.home, "attachments", corrupt, "original"), "tampered"); });
		const corrupted = await status(world, corrupt);
		assert.notEqual(corrupted.state, "ready", "a corrupted sealed blob stayed ready");
		assert.equal((await world.web.get(`/api/attachments/${corrupt}/download`)).status, 410);
		const sealedBytes = await pdf("all");
		world.files.file("sealed.pdf", sealedBytes);
		const sealing = await world.pick("main", world.draft(), "sealed.pdf");
		await world.web.socket!.wait(event => event.type === "attachment.updated" && (event.data as { attachmentId: string }).attachmentId === sealing.attachmentId && ["sealed", "preparing"].includes((event.data as { state: string }).state), 0, 60_000);
		await world.crashAndRestart(() => { world.files.file("sealed.pdf", "Q11_REPLACED_AFTER_SEAL"); });
		const recovered = await world.settled(sealing.attachmentId, ["ready", "error", "unavailable"]);
		assert.equal(recovered.state, "ready", "a sealed attachment did not recover from its sealed bytes");
		assert.equal(sha(new Uint8Array(await (await world.web.get(`/api/attachments/${sealing.attachmentId}/download`)).arrayBuffer())), sha(sealedBytes), "recovery reopened the mutable path");
		const unsent = await ready(world, "main", world.draft(), "unsent.txt", "Q11_UNSENT\n");
		await world.crashAndRestart(() => { world.files.file("unsent.txt", "Q11_REPLACED_BEFORE_SEND\n"); });
		await turn(world, "main", script(), [unsent]);
		const read = toolResults(world).join("");
		assert(read.includes("Q11_UNSENT") && !read.includes("Q11_REPLACED"), "a crash before send changed what is read");
		return { status: "passed", proof: { crashState: after.state, corruptedState: corrupted.state, sealedRecovered: recovered.state } };
	}, "ocr", { barrierStage: "copy.before" }),
	Q12: () => withWorld(async world => {
		await connected(world);
		const b = await agent(world, "Other");
		const draftId = world.draft();
		const id = await ready(world, "main", draftId, "ref.txt", "Q12_REF\n");
		await turn(world, "main", script(), [id]);
		const event = userEvent(world, "main")!;
		await turn(world, "main", script({ reads: [{ id, view: "text" }] }), [], { references: [event.seq!] });
		assert(toolResults(world).join("").includes("Q12_REF"), "a document-only reference could not read");
		const cross = await refusedOrIgnored(world, b.convId, event.seq!);
		const many: string[] = [];
		for (let index = 0; index < 5; index += 1) many.push(await ready(world, "main", draftId, `cap-${index}.txt`, `Q12_CAP_${index}\n`));
		const cap = await refusedSend(world, "main", script(), many);
		assert.equal(cap, "too_many_attachments");
		const upload = async () => {
			const form = new FormData();
			form.append("image", new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZcAAAAASUVORK5CYII=", "base64")], { type: "image/png" }), "pixel.png");
			const response = await fetch(`${world.server.webUrl}/api/upload`, { method: "POST", body: form });
			assert.equal(response.status, 200, await response.clone().text());
			return (await response.json() as { name: string }).name;
		};
		const images = [await upload(), await upload()];
		const combined = await refusedSend(world, "main", script(), many.slice(0, 3), { images });
		assert.equal(combined, "too_many_attachments", "images plus documents exceeded the cap");
		const allowed = await turnWithImages(world, many.slice(0, 3), images.slice(0, 1));
		assert.equal(allowed, 3 + 1, "the combined cap refused an allowed send");
		const grants = new Set(world.web.socket!.events.filter(e => e.type === "message.user" && e.conv === "main").flatMap(e => ((e.data as { attachments?: { id: string; grantId: string }[] }).attachments ?? []).filter(row => row.id === id).map(row => row.grantId)));
		assert(grants.size >= 1);
		for (const grantId of grants) {
			const revoke = await world.web.post(`/api/attachments/${id}/revoke`, { grantId, expectedRevision: 1 });
			assert.equal(revoke.status, 200, await revoke.clone().text());
		}
		const socket = world.web.socket!;
		const revokedAfter = socket.events.length;
		const revokedSubmission = world.send("main", script({ reads: [{ id, view: "text" }] }), [], undefined, world.web, { references: [event.seq!] });
		const verdict = await socket.wait(e => (e.type === "error" && e.conv === "main") || (e.type === "turn.completed" && e.conv === "main"), revokedAfter, 60_000);
		if (verdict.type === "turn.completed") {
			const stored = socket.events.slice(revokedAfter).find(e => e.type === "message.user");
			throw new Error(`PRODUCT_DEFECT revoked reference accepted: submission ${revokedSubmission}; reference seq ${event.seq}; message.user ${JSON.stringify(stored?.data).slice(0, 400)}; tool result ${lastToolResult(world).slice(0, 300)}`);
		}
		const unavailable = String((verdict.data as { message: string }).message);
		assert.equal(unavailable, "attachment_reference_unavailable", "wrong reference refusal code");
		return { status: "passed", proof: { cross, cap, combined, allowed, unavailable } };
	}),
	Q18: () => withWorld(async world => {
		await connected(world);
		const bytes = await pdf("scan");
		world.files.file("scan.pdf", bytes);
		const { attachmentId } = await world.pick("main", world.draft(), "scan.pdf");
		assert.equal((await world.settled(attachmentId)).state, "ready");
		await turn(world, "main", script({ reads: [{ id: attachmentId, view: "pages" }] }), [attachmentId]);
		const socket = world.web.socket!;
		const after = socket.events.length;
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		await socket.wait(event => event.type === "session.rotated" && event.conv === "main", after, 60_000);
		await turn(world, "main", script({ reads: [{ id: attachmentId, view: "pages" }] }));
		const wire = JSON.stringify(world.requests().at(-1)!.body);
		assert((wire.match(/"inlineMime":"image\/[a-z]+"/g) ?? []).length >= 1, `the cold reread had no page image: ${JSON.stringify(world.requests().at(-1)!.body.messages).slice(-1800)}`);
		assert(!/"inlineMime":"application\/pdf"/.test(wire), "a PDF was labelled as an image part");
		for (let round = 0; round < 3; round += 1) await turn(world, "main", `${script({ reads: [] })}\n${"history padding for compaction ".repeat(1500)}`);
		const compactMark = socket.events.length;
		world.send("main", "/compact", []);
		const compacted = await socket.wait(event => event.type === "session.compaction" && (event.data as { status?: string }).status !== "running", compactMark, 90_000);
		const compactStatus = (compacted.data as { status: string }).status;
		assert(!/fail|cancel|error/i.test(compactStatus), `the compaction ended as ${compactStatus}: ${JSON.stringify(compacted.data).slice(0, 300)}; ${world.server.log().split("\n").filter(line => /compact/i.test(line)).slice(-4).join(" | ").slice(0, 700)}`);
		const beforeCompactRead = world.requests().length;
		await turn(world, "main", script({ reads: [{ id: attachmentId, view: "pages" }] }));
		const afterCompact = JSON.stringify(readRequest(world, beforeCompactRead).body);
		assert((afterCompact.match(/"inlineMime":"image\/[a-z]+"/g) ?? []).length >= 1, "no page image after compaction");
		assert(!afterCompact.includes(`"inlineMime":"application/pdf"`), "a PDF was labelled as an image after compaction");
		const changed = await fetch(`${world.server.webUrl}/api/model`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: "fixture-pages-b", modelId: "fixture-vision-b" }) });
		assert.equal(changed.status, 200, await changed.clone().text());
		const beforeChangeRead = world.requests().length;
		await turn(world, "main", script({ reads: [{ id: attachmentId, view: "pages" }] }));
		const afterChange = readRequest(world, beforeChangeRead);
		assert.equal(afterChange.body.model, "fixture-vision-b", "the provider change did not reach the request");
		const changedWire = JSON.stringify(afterChange.body);
		assert((changedWire.match(/"inlineMime":"image\/[a-z]+"/g) ?? []).length >= 1, "no page image after the provider change");
		assert(!changedWire.includes(`"inlineMime":"application/pdf"`), "a PDF was labelled as an image after the provider change");
		return { status: "passed", proof: { coldSeedReread: true, compactStatus, providerAfterChange: afterChange.body.model } };
	}, "pages"),
};

// J01 is 293 plus the agent files UX: these use the real files API and agent file tools, with only provider replies scripted.
type TreeRow = { path: string; type: string; size: number };
const agentApi = (world: RuntimeWorld, id: string, path: string, init?: RequestInit) => fetch(`${world.server.webUrl}/api/agents/${id}${path}`, init);
async function tree(world: RuntimeWorld, id: string): Promise<TreeRow[]> {
	const response = await agentApi(world, id, "/files");
	assert.equal(response.status, 200, await response.clone().text());
	return (await response.json() as TreeRow[]).filter(row => !row.path.split("/").some(part => part.startsWith(".lock"))).map(({ path, type, size }) => ({ path, type, size })).sort((a, b) => a.path.localeCompare(b.path));
}
const uxArea = (rows: TreeRow[]) => rows.filter(row => /^(source|outputs)(\/|$)/.test(row.path));
async function seededAgent(world: RuntimeWorld, name: string) {
	const created = await agent(world, name);
	const form = new FormData();
	form.append("file", new Blob(["J01_SOURCE_BYTES\n"]), "note.txt");
	const uploaded = await agentApi(world, created.id, "/source", { method: "POST", body: form });
	assert.equal(uploaded.status, 201, await uploaded.clone().text());
	const sourceName = (await uploaded.json() as { name: string }).name;
	const outputs = join(world.server.harness.home, "agents", created.id, "knowledge", "outputs");
	mkdirSync(outputs, { recursive: true });
	writeFileSync(join(outputs, "result.txt"), "J01_OUTPUT_BYTES\n");
	return { ...created, source: `source/${sourceName}`, output: "outputs/result.txt" };
}
const download = async (world: RuntimeWorld, id: string, path: string) => {
	const response = await agentApi(world, id, `/files/download?path=${encodeURIComponent(path)}`);
	assert.equal(response.status, 200, `${path}: ${await response.clone().text()}`);
	return response.text();
};
const J01_NAME = "j01-private-attachment.txt", J01_BYTES = "J01_ATTACHMENT_SENTINEL\n";
async function attachToAgent(world: RuntimeWorld, conv: string): Promise<string> {
	const id = await ready(world, conv, world.draft(), J01_NAME, J01_BYTES);
	await turn(world, conv, script(), [id]);
	assert(toolResults(world).join("").includes("J01_ATTACHMENT_SENTINEL"), "the owning agent could not read its attachment");
	return id;
}

/**
 * The owner's own add of the read tool from the agent editor (POST .../tool-permissions/grant, applied at once, no card).
 * A managed agent runs read only with this grant; without it the engine authority holds the call for a card (294), before
 * agent-control's knowledge check that refusedRead is about (improvement 474: the test engine now has that authority).
 */
async function grantRead(world: RuntimeWorld, agentId: string): Promise<void> {
	const owner = await ownerClient(world);
	const catalog = await agentApi(world, agentId, "/tool-permissions/catalog", { headers: owner });
	assert.equal(catalog.status, 200, await catalog.clone().text());
	const read = ((await catalog.json()) as { tools: { toolName: string; operations: string[] }[] }).tools.find((tool) => tool.toolName === "read");
	assert(read, "the catalog has no read tool");
	const granted = await agentApi(world, agentId, "/tool-permissions/grant", { method: "POST", headers: { ...owner, "content-type": "application/json" },
		body: JSON.stringify({ operationId: crypto.randomUUID(), toolName: "read", operations: read.operations }) });
	assert.equal(granted.status, 200, await granted.clone().text());
}

/** The web owner's tool-permission client: its own cookie and page nonce, kept apart from the attachment client's cookie. */
async function ownerClient(world: RuntimeWorld): Promise<Record<string, string>> {
	const web = world.server.webUrl;
	const issued = await fetch(`${web}/api/agent-tool-client`, { method: "POST", headers: { origin: web, "x-zigmini-agent-tool-client": "1" } });
	assert.equal(issued.status, 200, await issued.clone().text());
	return { origin: web, cookie: (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "", "x-zigmini-agent-tool-client": "1",
		"x-zigmini-page-nonce": String(((await issued.json()) as { pageNonce?: unknown }).pageNonce ?? ""), "x-zigmini-features": AGENT_TOOL_FEATURE };
}

// A read outside knowledge is refused at once (work 72f919fe: no owner card that could only say Deny). The proof is the
// refusal reason in the tool result, no owner card for the turn, and no attachment bytes in any tool result.
async function refusedRead(world: RuntimeWorld, agentId: string, conv: string, source: string, path: string): Promise<{ results: string[]; cards: number }> {
	await grantRead(world, agentId);
	const socket = world.web.socket!;
	const mark = socket.events.length;
	// The newest request carries the whole conversation; the results before this turn (the owning agent's attachment read) are skipped.
	const earlier = toolResults(world).length;
	const done = socket.wait(event => event.type === "turn.completed" && event.conv === conv, mark, 90_000);
	world.send(conv, script({ calls: [{ name: "read", args: { path: source } }, { name: "read", args: { path } }] }), []);
	await done;
	return { results: toolResults(world).slice(earlier), cards: socket.events.slice(mark).filter(event => event.type === "action.request" && event.conv === conv).length };
}

export const J01_SCENARIOS: Record<string, (trace: Trace) => Promise<Outcome>> = {
	"J01-ux": () => withAgentWorld(async world => {
		await connected(world);
		const a = await seededAgent(world, "J01 UX");
		const before = uxArea(await tree(world, a.id));
		assert(before.some(row => row.path === a.source) && before.some(row => row.path === a.output), "the seeded files are not listed");
		await attachToAgent(world, a.convId);
		assert.deepEqual(uxArea(await tree(world, a.id)), before, "an attachment changed the source and outputs list");
		assert.equal(await download(world, a.id, a.source), "J01_SOURCE_BYTES\n");
		assert.equal(await download(world, a.id, a.output), "J01_OUTPUT_BYTES\n");
		const removed = await agentApi(world, a.id, "/files/delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: a.source }) });
		assert.equal(removed.status, 200, await removed.clone().text());
		const { entry } = await removed.json() as { entry: string };
		assert(!(await tree(world, a.id)).some(row => row.path === a.source), "source not moved to its Trash: still listed");
		const trashed = await (await agentApi(world, a.id, "/files/trash")).json() as { entry: string; path: string }[];
		assert(trashed.some(row => row.entry === entry && row.path === a.source), "source not moved to its Trash: no entry");
		const restored = await agentApi(world, a.id, `/files/trash/${encodeURIComponent(entry)}/restore`, { method: "POST" });
		assert.equal(restored.status, 200, await restored.clone().text());
		assert.deepEqual(uxArea(await tree(world, a.id)), before, "restore did not bring the list back");
		assert.equal(await download(world, a.id, a.source), "J01_SOURCE_BYTES\n");
		return { status: "passed", proof: { listed: before.map(row => row.path), trashEntry: entry } };
	}),
	"J01-isolation": () => withAgentWorld(async world => {
		await connected(world);
		const a = await seededAgent(world, "J01 Isolation");
		const id = await attachToAgent(world, a.convId);
		const carries = (rows: TreeRow[]) => rows.some(row => row.path.includes(J01_NAME) || row.path.includes(id));
		assert(!carries(await tree(world, a.id)), "the attachment appeared in the agent files list");
		const cloned = await agentApi(world, a.id, "/clone", { method: "POST" });
		assert.equal(cloned.status, 200, await cloned.clone().text());
		const clone = await cloned.json() as { id: string };
		assert(!carries(await tree(world, clone.id)), "the attachment appeared in a clone's files list");
		const absolute = join(world.server.harness.home, "attachments", id, "original");
		const refused = await refusedRead(world, a.id, a.convId, a.source, absolute);
		assert(refused.results.some(text => text.includes("J01_SOURCE_BYTES")), "the read tool does not work on knowledge");
		assert(refused.results.some(text => text.includes("agent_path_outside_knowledge")), "the outside read was not refused as outside knowledge");
		assert(!refused.results.some(text => text.includes("J01_ATTACHMENT_SENTINEL")), "a read reached the attachment");
		assert.equal(refused.cards, 0, "the refused outside read opened an owner card");
		const byName = await agentApi(world, a.id, `/files/download?path=${encodeURIComponent(`source/${J01_NAME}`)}`);
		assert.notEqual(byName.status, 200, "the attachment was downloadable through the agent files API");
		return { status: "passed", proof: { refused: true, cards: refused.cards, toolResults: refused.results.length, byNameStatus: byName.status } };
	}),
	"J01-traversal": () => withAgentWorld(async world => {
		await connected(world);
		const a = await seededAgent(world, "J01 Traversal");
		const id = await attachToAgent(world, a.convId);
		const refused = await refusedRead(world, a.id, a.convId, a.source, `../../../attachments/${id}/original`);
		assert(refused.results.some(text => text.includes("agent_path_outside_knowledge")), "the traversal read was not refused as outside knowledge");
		assert(!refused.results.some(text => text.includes("J01_ATTACHMENT_SENTINEL")), "a traversal read reached the attachment");
		assert.equal(refused.cards, 0, "the refused traversal read opened an owner card");
		return { status: "passed", proof: { refused: true, cards: refused.cards, toolResults: refused.results.length } };
	}),
	"J01-revoke": () => withAgentWorld(async world => {
		await connected(world);
		const a = await seededAgent(world, "J01 Revoke");
		const id = await attachToAgent(world, a.convId);
		const before = uxArea(await tree(world, a.id));
		const revoked = await world.web.post(`/api/attachments/${id}/revoke`, { grantId: grantOf(world, a.convId, id), expectedRevision: 1 });
		assert.equal(revoked.status, 200, await revoked.clone().text());
		assert.deepEqual(uxArea(await tree(world, a.id)), before, "the revoke changed the source and outputs list");
		assert.equal(await download(world, a.id, a.source), "J01_SOURCE_BYTES\n", "the revoke changed a source");
		const cleaned = await world.web.post(`/api/attachments/${id}/cleanup`, { reason: "j01" });
		assert.equal(cleaned.status, 200, await cleaned.clone().text());
		const after = await agentApi(world, a.id, "/files");
		assert.equal(after.status, 200, "the cleanup removed a UX source");
		assert.deepEqual(uxArea(await tree(world, a.id)), before, "the cleanup removed a UX source");
		assert.equal(await download(world, a.id, a.source), "J01_SOURCE_BYTES\n", "the cleanup removed a UX source");
		assert.equal(await download(world, a.id, a.output), "J01_OUTPUT_BYTES\n", "the cleanup removed a UX source");
		assert.notEqual((await world.web.get(`/api/attachments/${id}/download`)).status, 200, "a cleaned attachment is still downloadable");
		return { status: "passed", proof: { listed: before.map(row => row.path), revokeStatus: revoked.status, cleanupStatus: cleaned.status } };
	}),
};
Object.assign(SCENARIOS, J01_SCENARIOS);

/** A Send's outcome on the real Hub: refused with its error, or admitted and its turn completed. */
async function sendOutcome(world: RuntimeWorld, conv: string, text: string, attachments: string[]): Promise<string> {
	const socket = world.web.socket!;
	const after = socket.events.length;
	const submissionId = crypto.randomUUID();
	world.send(conv, text, attachments, submissionId, world.web);
	const event = await socket.wait(e => (e.type === "error" && e.conv === conv) || (e.type === "turn.completed" && e.conv === conv), after, 90_000);
	const stored = socket.events.slice(after).filter(e => e.type === "message.user" && e.conv === conv).length;
	return event.type === "error" ? `refused stored=${stored} ${String((event.data as { message?: unknown }).message)}` : `admitted stored=${stored}`;
}

// Todo 21 on the real Hub, on the agent isolation candidate (withAgentWorld).
export const T21_SCENARIOS: Record<string, (trace: Trace) => Promise<Outcome>> = {
	"T21-authority": () => withAgentWorld(async world => {
		await connected(world);
		const a = await agent(world, "T21 Authority");
		const owner = await ownerClient(world);
		const permissions = async () => await (await agentApi(world, a.id, "/tool-permissions", { headers: owner })).json() as
			{ items: unknown[]; pending: unknown[]; policy: { policyRevision: number; authorityEpoch: number; accessState: string } };
		const socket = world.web.socket!;
		// H: pick, prepare and Send; the agent reads its attachment by the Send-bound grant alone, with no card and no persistent grant.
		const mark = socket.events.length;
		const id = await ready(world, a.convId, world.draft(), "t21-own.txt", "T21_OWN_SENTINEL\n");
		await turn(world, a.convId, script(), [id]);
		const ownRead = toolResults(world).join("").includes("T21_OWN_SENTINEL");
		const cards = socket.events.slice(mark).filter(event => event.type === "action.request" && event.conv === a.convId).length;
		const opened = await permissions();
		// F: the owner revokes everything; a new Send while blocked must not open access.
		const revoked = await agentApi(world, a.id, "/tool-permissions/revoke-all", { method: "POST", headers: { ...owner, "content-type": "application/json" },
			body: JSON.stringify({ operationId: crypto.randomUUID(), expectedPolicyRevision: opened.policy.policyRevision }) });
		assert.equal(revoked.status, 200, await revoked.clone().text());
		const blockedId = await ready(world, a.convId, world.draft(), "t21-blocked.txt", "T21_BLOCKED_SENTINEL\n");
		const blockedSend = await sendOutcome(world, a.convId, script(), [blockedId]);
		// F: the owner reopens access (a new tool grant); the old Send-bound grant belongs to the earlier authority epoch.
		await grantRead(world, a.id);
		const reopened = await permissions();
		await turn(world, a.convId, script({ reads: [{ id, view: "text" }] }));
		const staleRead = lastToolResult(world);
		// F: a session rotation does not reopen it either.
		const after = socket.events.length;
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: a.convId }));
		await socket.wait(event => event.type === "session.rotated" && event.conv === a.convId, after, 60_000);
		await turn(world, a.convId, script({ reads: [{ id, view: "text" }] }));
		const rotatedRead = lastToolResult(world);
		// H: a new Send at the new epoch is read.
		const freshId = await ready(world, a.convId, world.draft(), "t21-new.txt", "T21_NEW_SENTINEL\n");
		await turn(world, a.convId, script(), [freshId]);
		const freshRead = toolResults(world).join("").includes("T21_NEW_SENTINEL");
		const proof = { ownRead, cards, persistentGrants: opened.items.length, pendingRequests: opened.pending.length, epochBefore: opened.policy.authorityEpoch,
			epochAfter: reopened.policy.authorityEpoch, accessAfter: reopened.policy.accessState, blockedSend,
			staleRead: staleRead.slice(0, 300), staleLeaked: staleRead.includes("T21_OWN_SENTINEL"), rotatedLeaked: rotatedRead.includes("T21_OWN_SENTINEL"), freshRead };
		console.log(`T21_HUB_OBSERVED ${JSON.stringify(proof)}`);
		assert(ownRead, "the agent could not read its own Send-bound attachment");
		assert.deepEqual([cards, opened.items.length, opened.pending.length], [0, 0, 0], "a Send-bound read asked for or created a persistent grant");
		assert(blockedSend.startsWith("refused stored=0") && blockedSend.includes("agent_access_blocked"), `a Send to a blocked agent was not refused: ${blockedSend}`);
		assert(!proof.staleLeaked, "the grant of an earlier authority epoch was read after the reopen");
		assert(!proof.rotatedLeaked, "a rotation reopened the grant of an earlier authority epoch");
		assert(freshRead, "a Send at the new authority epoch could not be read");
		return { status: "passed", proof };
	}),
};
Object.assign(SCENARIOS, T21_SCENARIOS);

async function turnWithImages(world: RuntimeWorld, documents: string[], images: string[]): Promise<number> {
	const socket = world.web.socket!;
	const mark = socket.events.length;
	world.send("main", script({ reads: [] }), documents, undefined, world.web, { images });
	await socket.wait(event => event.type === "turn.completed" && event.conv === "main", mark, 90_000);
	const stored = socket.events.slice(mark).find(event => event.type === "message.user");
	const data = stored?.data as { attachments?: unknown[]; images?: unknown[] };
	return (data?.attachments?.length ?? 0) + (data?.images?.length ?? 0);
}

async function refusedOrIgnored(world: RuntimeWorld, conv: string, seq: number): Promise<string> {
	const socket = world.web.socket!;
	const after = socket.events.length;
	const submissionId = crypto.randomUUID();
	world.send(conv, script(), [], submissionId, world.web, { references: [seq] });
	const event = await socket.wait(e => (e.type === "error" && (e.conv === conv || e.conv === "*")) || (e.type === "turn.completed" && e.conv === conv), after, 45_000).catch(error => { throw new Error(`cross_reference_no_answer conv=${conv}: ${String(error)}; ${JSON.stringify(socket.events.slice(after).map(e => [e.type, e.conv, e.type === "error" ? e.data : undefined]))}`); });
	if (event.type === "error") return String((event.data as { message: string }).message);
	assert(!toolResults(world).join("").includes("Q12_REF"), "a cross-conversation reference read the document");
	return "accepted-without-document";
}
