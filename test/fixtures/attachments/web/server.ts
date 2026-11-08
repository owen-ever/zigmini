// Client-only synthetic APIs. Serves the real repository web page and modules.
// This does not exercise host reads, authentication, document parsing, or a model.
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../../../..");
const sockets = new Set<Bun.ServerWebSocket<undefined>>();
const trace: unknown[] = [];
const attachments = new Map<string, Record<string, unknown>>();
const scopes = new Map<string, { convId: string; draftId: string }>();
const pickers = new Map<string, { convId: string; draftId: string }>();
const operations = new Map<string, { attachmentId: string; state: string; revision: number }>();
const submissions = new Map<string, unknown>();
const history = new Map<string, unknown[]>();
let uploadedImage: Uint8Array<ArrayBuffer> | null = null;
let capability: unknown = 1;
let language = "ko";
let holdSelection = false;
let holdAck = false;
let failSelectionReceipt = false;
let refuseSelection: string | false = false;
const acknowledgements: unknown[] = [];
const held: (() => void)[] = [];
const id = () => crypto.randomUUID();
const entry = (entryToken: string, name: string, kind = "file", selectable = true) =>
	({ entryToken, name, kind, selectable, relativeDisplay: name, ...(selectable ? {} : { reason: "symlink_not_allowed" }) });
const entries = [
	entry("opaque-folder", "Documents", "directory"),
	entry("opaque-pdf", "분석 보고서.pdf"),
	entry("opaque-encoding", "한글.txt"),
	entry("opaque-markup", '<img src=x onerror="window.injected=1">.html'),
	entry("opaque-link", "linked.txt", "disabled", false),
	...Array.from({ length: 45 }, (_, i) => entry(`opaque-extra-${i}`, `report-${i}.md`)),
];
function emit(event: unknown) {
	for (const ws of sockets) ws.send(JSON.stringify(event));
}
const snapshot = () => ({
	type: "state.snapshot", data: {
		capabilities: { hostFileAttachments: capability },
		conversations: [{ id: "main", kind: "main", title: "Client fixture A" }, { id: "fixture-b", kind: "agent", agentId: "fixture-agent", title: "Client fixture B" }],
		approvals: [], omo: "connected", activity: [], works: [], sessionTransitions: [],
	},
});
export const server = Bun.serve<undefined>({
	hostname: "127.0.0.1", port: Number(process.env.ATTACHMENT_FIXTURE_PORT ?? 0),
	async fetch(req, srv) {
		const url = new URL(req.url);
		const path = url.pathname;
		if (path === "/ws") return srv.upgrade(req) ? undefined : new Response("upgrade", { status: 400 });
		if (path === "/__fixture/trace") return Response.json(trace);
		if (path === "/__fixture/strings") return Response.json((await import(resolve(root, "web/i18n/attachments.js"))).default);
		if (path === "/__fixture/control") {
			const body = req.method === "GET" ? JSON.parse(url.searchParams.get("body") ?? "{}") : await req.json();
			if (body.resetMessages) { history.clear(); submissions.clear(); }
			if ("capability" in body) { capability = body.capability; emit(snapshot()); }
			if (body.event) emit(body.event);
			if ("holdSelection" in body) holdSelection = body.holdSelection;
			if ("holdAck" in body) holdAck = body.holdAck;
			if ("failSelectionReceipt" in body) failSelectionReceipt = body.failSelectionReceipt;
			if ("refuseSelection" in body) refuseSelection = body.refuseSelection;
			if (body.language) { language = body.language; emit({ type: "ui-language.updated", data: { language } }); }
			if (body.release) for (const release of held.splice(0)) release();
			if (body.releaseAck) for (const event of acknowledgements.splice(0)) emit(event);
			if (body.disconnect) for (const ws of sockets) ws.close();
			if (body.update) {
				const { attachmentId, status } = body.update;
				const current = attachments.get(attachmentId);
				if (current) {
					Object.assign(current, status);
					const scope = scopes.get(attachmentId);
					emit({ v: 1, id: id(), ts: new Date().toISOString(), type: "attachment.updated", conv: scope?.convId,
						data: { draftId: scope?.draftId, attachmentId, revision: current.revision, state: current.state,
							preparation: current.preparation, readMode: current.readMode, ...(current.error ? { error: current.error } : {}) } });
				}
			}
			return Response.json({ clientOnly: true });
		}
		if (path.startsWith("/api/host-file-pickers") || path.startsWith("/api/attachments")) {
			const body = req.method === "GET" ? null : await req.json();
			trace.push({ path, method: req.method, body, header: req.headers.get("X-Zigmini-Host-Files") });
			if (path === "/api/host-file-pickers") {
				const pickerId = id(); pickers.set(pickerId, body);
				return Response.json({ pickerId, revision: 1, currentDirectoryToken: "opaque-downloads",
					rootEntries: [entry("opaque-home", "Home", "directory"), entry("opaque-computer", "Computer", "directory")] });
			}
			if (path.endsWith("/list")) return Response.json({
				entries: [...(body.cursor ? [entry("opaque-page-two", "page-two.md")] : entries),
					...(body.showHidden ? [entry("opaque-hidden", ".hidden.txt")] : [])]
					.filter(e => e.name.toLowerCase().includes((body.query ?? "").toLowerCase())).slice(0, 50),
				parentToken: "opaque-parent", ...(body.cursor ? {} : { nextCursor: "opaque-next" }),
			});
			if (path.endsWith("/select")) {
				if (holdSelection) await new Promise<void>(release => held.push(release));
				if (refuseSelection) return Response.json({ error: refuseSelection }, { status: 503 });
				const old = operations.get(body.operationId);
				if (old) return Response.json(old, { status: 202 });
				const selected = entries.find(e => e.entryToken === body.entryToken);
				const attachmentId = id();
				attachments.set(attachmentId, {
					id: attachmentId, name: selected?.name, format: body.entryToken === "opaque-pdf" ? "pdf" : body.entryToken === "opaque-markup" ? "html" : "txt",
					bytes: 193, sha256: "a".repeat(64), revision: 2,
					state: body.entryToken === "opaque-encoding" ? "error" : "ready",
					readMode: body.entryToken === "opaque-encoding" ? null : body.entryToken === "opaque-pdf" ? "pages" : "text",
					preparation: { revision: 1, state: body.entryToken === "opaque-encoding" ? "encoding_required" : "ready" },
					...(body.entryToken === "opaque-encoding" ? { error: "encoding_required" } : {}),
				});
				const scope = pickers.get(path.split("/")[3] ?? "");
				if (scope) scopes.set(attachmentId, scope);
				const receipt = { attachmentId, state: "snapshotting", revision: 1 };
				operations.set(body.operationId, receipt);
				trace.push({ selectionReceipt: receipt });
				if (failSelectionReceipt) { failSelectionReceipt = false; return Response.json({ error: "fixture_lost_receipt" }, { status: 503 }); }
				return Response.json(receipt, { status: 202 });
			}
			const attachment = attachments.get(path.split("/")[3] ?? "");
			if (!attachment) return Response.json({ error: "attachment_not_found" }, { status: 404 });
			if (path.endsWith("/prepare")) Object.assign(attachment, {
				state: "ready", readMode: "text", revision: Number(attachment.revision) + 1,
				preparation: { revision: 2, state: "ready" }, error: undefined,
			});
			if (path.endsWith("/discard")) { attachment.state = "discarded"; attachment.error = "discarded"; }
			return Response.json(attachment);
		}
		if (path === "/api/device/status") return Response.json({ state: "trusted" });
		if (path === "/api/settings/language") return Response.json({ language });
		if (path === "/api/profile") return Response.json({ nickname: "Fixture", agentName: "Zig" });
		if (path === "/api/agents" || path === "/api/commands" || path === "/api/devices") return Response.json([]);
		if (path === "/api/decisions") return Response.json({ items: [], hasMore: false });
		if (path === "/api/health") return Response.json({ providers: 1, omo: "connected" });
		if (path === "/api/settings/voice") return Response.json({ enabled: false });
		if (path === "/api/upload") {
			const file = (await req.formData()).get("image");
			if (!(file instanceof File)) return Response.json({ error: "image_required" }, { status: 400 });
			uploadedImage = new Uint8Array(await file.arrayBuffer());
			trace.push({ path, method: req.method, bytes: uploadedImage.byteLength });
			return Response.json({ name: "synthetic-image.png" });
		}
		if (path === "/api/media/synthetic-image.png") return uploadedImage
			? new Response(uploadedImage, { headers: { "content-type": "image/png" } }) : new Response("not found", { status: 404 });
		if (path.startsWith("/api/")) return Response.json({});
		const file = resolve(root, "web", path === "/" ? "index.html" : `.${path}`);
		if (!file.startsWith(`${root}/web/`)) return new Response("not found", { status: 404 });
		const source = Bun.file(file);
		return await source.exists() ? new Response(source) : new Response("not found", { status: 404 });
	},
	websocket: {
		open(ws) { sockets.add(ws); },
		message(ws, raw) {
			const frame = JSON.parse(String(raw));
			trace.push(frame);
			if (frame.type === "hello") ws.send(JSON.stringify(snapshot()));
			if (frame.type === "history.get") ws.send(JSON.stringify({ type: "history", data: { conv: frame.conv, events: history.get(frame.conv) ?? [], hasMore: false } }));
			if (frame.type === "input.text") {
				const prior = submissions.get(frame.data.submissionId);
				if (prior) { emit(prior); return; }
				const docs = (frame.data.attachments ?? []).map((key: string) => {
					const d = attachments.get(key);
					return { id: d?.id, name: d?.name, format: d?.format, bytes: d?.bytes, sha256: d?.sha256, readMode: d?.readMode, grantId: id() };
				});
				const event = { type: "message.user", conv: frame.conv, seq: trace.length, ts: new Date().toISOString(), data: {
					...frame.data, attachments: docs, ...(frame.data.text || !docs.length ? {} : {
						text: `[Attached: ${docs.map((d: Record<string, unknown>) => d.name).join(", ")}]`, attachmentFallback: true,
					}),
				} };
				if (frame.data.submissionId) submissions.set(frame.data.submissionId, event);
				const list = history.get(frame.conv) ?? []; list.push(event); history.set(frame.conv, list);
				if (holdAck) acknowledgements.push(event); else emit(event);
			}
		},
		close(ws) { sockets.delete(ws); },
	},
});
console.log(`ATTACHMENT_CLIENT_FIXTURE_READY ${server.url}`);
process.on("SIGTERM", () => { server.stop(true); process.exit(0); });
