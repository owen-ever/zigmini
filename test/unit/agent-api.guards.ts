import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { Envelope } from "../../src/protocol.ts";

interface Modules {
	readonly api: typeof import("../../src/agent/api.ts");
	readonly fields: typeof import("../../src/agent/fields.ts");
	readonly files: typeof import("../../src/agent/files.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
}

export async function load(src: string): Promise<Modules> {
	return {
		api: await import(join(src, "agent/api.ts")), fields: await import(join(src, "agent/fields.ts")), files: await import(join(src, "agent/files.ts")),
		store: await import(join(src, "store.ts")), hub: await import(join(src, "hub.ts")),
		approvals: await import(join(src, "approvals.ts")),
	};
}

export const BASE = "---\nname: Interviewer\ndescription: Practice\n---\nRole\n";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/api.ts", anchor: "private summary(" },
	{ file: "src/agent/api.ts", anchor: 'if (!trusted) return Response.json', lines: 1 },
	{ file: "src/agent/api.ts", anchor: 'if (!object(value) || typeof value.source', lines: 1 },
	{ file: "src/agent/api.ts", anchor: 'if (!object(body) || body.name', lines: 1 },
	{ file: "src/agent/api.ts", anchor: 'if (file.size > MEDIA_MAX_BYTES)', lines: 1 },
	{ file: "src/agent/file-core.ts", anchor: 'if (!value || value.startsWith', lines: 1 },
	{ file: "src/agent/api.ts", anchor: 'if (lstatSync(path).isSymbolicLink())', lines: 1 },
	{ file: "src/agent/api.ts", anchor: "function draftId(" },
	{ file: "src/agent/api.ts", anchor: "private draftClosed(" },
	{ file: "src/agent/api.ts", anchor: "if (!existsSync(file) && this.draftClosed(id))", lines: 1 },
	{ file: "src/agent/api.ts", anchor: "private restoreAs(" },
	{ file: "src/agent/files.ts", anchor: "restoreAs(entry: string)" },
	{ file: "src/agent/api.ts", anchor: "function knowledgeArea(" },
	{ file: "src/agent/file-core.ts", anchor: "function numberedName(" },
	{ file: "src/agent/api.ts", anchor: 'if ((target.area !== "source" && target.area !== "outputs")', lines: 2 },
	{ file: "src/agent/api.ts", anchor: 'if (target.area === "other")', lines: 2 },
	{ file: "src/agent/api.ts", anchor: "private defaults(" },
	{ file: "src/agent/api.ts", anchor: "private detail(" },
	{ file: "src/agent/api.ts", anchor: "function previewSource(" },
	{ file: "src/agent/api.ts", anchor: "private async preview(" },
	// agent-ux int: a new agent's text before its name and description are written.
	{ file: "src/agent/files.ts", anchor: "parseNew(source: string)" },
	{ file: "src/agent/api.ts", anchor: 'if (path === "/api/agents/preview")', lines: 5 },
];

export async function fixture(m: Modules, run: (t: {
	readonly home: string; readonly files: InstanceType<Modules["files"]["AgentFileStore"]>;
	readonly store: InstanceType<Modules["store"]["Store"]>; readonly hub: InstanceType<Modules["hub"]["Hub"]>;
	readonly api: InstanceType<Modules["api"]["AgentApi"]>; readonly events: Envelope[];
}) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-agent-api-"));
	const store = new m.store.Store(join(home, "data"));
	const events: Envelope[] = [];
	try {
		const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
			{ cwd: home, sessionDir: join(home, "sessions"), permissionPreset: "read-only", sttLanguage: "ko" }, (event) => events.push(event));
		const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
		await run({ home, store, hub, files, api: new m.api.AgentApi(files, store, hub), events });
	} finally {
		store.close();
		rmSync(home, { recursive: true, force: true });
	}
}

export function request(path = "", method = "GET", body?: unknown): Request {
	return new Request(`http://fixture.invalid/api/agents${path}`, {
		method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
	});
}

export function removeFile(id: string, path: unknown): Request {
	return request(`/${id}/files/delete`, "POST", { path });
}

export function download(id: string, path: string): Request {
	return request(`/${id}/files/download?path=${encodeURIComponent(path)}`);
}

export function upload(id: string, name: string, bytes: number | string = "input"): Request {
	const form = new FormData();
	form.append("file", new File([typeof bytes === "number" ? new Uint8Array(bytes) : bytes], name));
	return new Request(`http://fixture.invalid/api/agents/${id}/source`, { method: "POST", body: form });
}

export const DRAFT = { source: "---\nname: Draft A\n", kind: "new", files: [{ name: "a.txt", size: 5 }] };

/** A second archive entry of `id`, made on disk: the API alone never archives the same id twice. */
export function secondArchive(root: string, id: string, name: string): string {
	const entry = `${id}-2026-01-02T03:04:05.006Z`;
	mkdirSync(join(root, ".trash", entry, "knowledge/source"), { recursive: true });
	writeFileSync(join(root, ".trash", entry, "agent.md"), `---\nname: ${name}\ndescription: Practice\n---\nRole\n`);
	writeFileSync(join(root, ".trash", entry, "knowledge/MEMORY.md"), name);
	return entry;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "stale-four-branches-respect-the-last-rotation-and-return-applied-sha", async run(m) {
		await fixture(m, async ({ api, files, hub, store }) => {
			// Given a fresh conversation, or an applied matching, changed or unknown definition.
			for (const state of ["fresh", "same", "changed", "unknown"] as const) {
				const id = files.create(BASE);
				const conv = hub.createConversation("Interviewer", id);
				const get = async (): Promise<{ definitionSha: string; appliedSha: string | null; stale: boolean; staleReason?: string }> =>
					(await api.handle(request(`/${id}`), true)).json();
				const sha = (await get()).definitionSha;
				if (state !== "fresh") store.appendEvent(conv.id, "agent.applied", { sha: state === "unknown" ? null : sha });
				if (state === "changed") files.save(id, BASE + "\nCHANGED");
				// When the API projects the applied state, then each branch is distinct.
				const actual = await get();
				deepStrictEqual([actual.stale, actual.appliedSha], [state === "changed" || state === "unknown", state === "same" || state === "changed" ? sha : null]);
				strictEqual(actual.staleReason, state === "unknown" ? "unknown" : undefined);
				store.appendEvent(conv.id, "session.rotated", {});
				deepStrictEqual([(await get()).stale, (await get()).appliedSha], [false, null]);
			}
		});
	} },
	{ name: "restore-conflict-never-overwrites-the-live-agent", async run(m) {
		await fixture(m, async ({ api, files, hub, store }) => {
			// Given a restored agent and a second archive entry with the same id.
			const id = files.create(BASE);
			const conv = hub.createConversation("Interviewer", id);
			writeFileSync(join(files.root, id, "knowledge/MEMORY.md"), "live");
			const { entry } = (await (await api.handle(request(`/${id}/delete`, "POST", { name: "Interviewer" }), true)).json()) as { entry: string };
			const second = secondArchive(files.root, id, "Second");
			strictEqual((await api.handle(request(`/trash/${encodeURIComponent(entry)}/restore`, "POST"), true)).status, 200);
			const restore = (body?: unknown) => api.handle(request(`/trash/${encodeURIComponent(second)}/restore`, "POST", body), true);
			// When the second entry is restored without, or with a non-boolean, newId.
			const conflict = await restore();
			deepStrictEqual([conflict.status, await conflict.json()], [409, { error: "exists", id }]);
			for (const body of [{ newId: "x" }, { newId: 1 }, { newId: null }, []]) strictEqual((await restore(body)).status, 400, JSON.stringify(body));
			strictEqual((await restore({ newId: false })).status, 409);
			// Then the live agent and its folder are untouched and the entry is still archived.
			strictEqual(files.read(id).fields.name, "Interviewer");
			strictEqual(readFileSync(join(files.root, id, "knowledge/MEMORY.md"), "utf8"), "live");
			strictEqual(existsSync(join(files.root, ".trash", second, "agent.md")), true);
			// And newId: true restores it beside the live agent under a fresh id with its own visible conversation.
			const moved = await restore({ newId: true });
			strictEqual(moved.status, 200);
			const detail = (await moved.json()) as { id: string; convId: string; name: string };
			notStrictEqual(detail.id, id);
			strictEqual(/^[a-f0-9]{8}$/.test(detail.id), true);
			notStrictEqual(detail.convId, conv.id);
			deepStrictEqual([detail.name, readFileSync(join(files.root, detail.id, "knowledge/MEMORY.md"), "utf8")], ["Second", "Second"]);
			strictEqual(readFileSync(join(files.root, id, "knowledge/MEMORY.md"), "utf8"), "live");
			deepStrictEqual(store.listConversations(false).filter((row) => row.agentId !== null).map((row) => [row.id, row.agentId]), [[conv.id, id], [detail.convId, detail.id]]);
			strictEqual(existsSync(join(files.root, ".trash", second)), false);
			strictEqual(store.toolPermissions.mode(detail.id), "managed", "a restore under a new id starts managed with zero grants (C9)");
			// And an archive entry that is a plain file, not a folder, is refused without creating an agent: the folder move opens it
			// with O_DIRECTORY | O_NOFOLLOW, so a file (or a link) fails there as unsafe_path, the same refusal a same-id restore gives.
			const plain = `${id}-2026-01-03T00:00:00.000Z`;
			writeFileSync(join(files.root, ".trash", plain), "not a folder");
			const refused = await api.handle(request(`/trash/${encodeURIComponent(plain)}/restore`, "POST", { newId: true }), true);
			deepStrictEqual([refused.status, await refused.json()], [400, { error: "unsafe_path" }]);
			deepStrictEqual(files.list().map((row) => row.id).sort(), [id, detail.id].sort());
			strictEqual(existsSync(join(files.root, ".trash", plain)), true);
			// And an entry that is a dangling link is refused by the agent root check (path) before the folder move, the refusal a
			// same-id restore gives; without that check the move would answer unsafe_path instead.
			const dangling = `${id}-2026-01-04T00:00:00.000Z`;
			symlinkSync(join(files.root, ".trash", "missing-target"), join(files.root, ".trash", dangling));
			const linkRefused = await api.handle(request(`/trash/${encodeURIComponent(dangling)}/restore`, "POST", { newId: true }), true);
			deepStrictEqual([linkRefused.status, await linkRefused.json()], [400, { error: "path" }]);
			deepStrictEqual(files.list().map((row) => row.id).sort(), [id, detail.id].sort());
			// And a folder whose name has no archive time is not an archive entry.
			const untimed = `${id}-not-a-time`;
			mkdirSync(join(files.root, ".trash", untimed));
			writeFileSync(join(files.root, ".trash", untimed, "agent.md"), BASE);
			strictEqual((await api.handle(request(`/trash/${encodeURIComponent(untimed)}/restore`, "POST", { newId: true }), true)).status, 400);
			strictEqual(existsSync(join(files.root, ".trash", untimed, "agent.md")), true);
			deepStrictEqual(files.list().map((row) => row.id).sort(), [id, detail.id].sort());
			// And an agent whose own id is taken comes back with its hidden conversation bound to the new id.
			const gone = files.create(BASE);
			const hidden = hub.createConversation("Interviewer", gone);
			const archived = (await (await api.handle(request(`/${gone}/delete`, "POST", { name: "Interviewer" }), true)).json()) as { entry: string };
			mkdirSync(join(files.root, gone));
			const rebound = (await (await api.handle(request(`/trash/${encodeURIComponent(archived.entry)}/restore`, "POST", { newId: true }), true)).json()) as { id: string; convId: string };
			strictEqual(rebound.convId, hidden.id);
			strictEqual(store.listConversations(false).find((row) => row.id === hidden.id)?.agentId, rebound.id);
			strictEqual(store.toolPermissions.mode(rebound.id), "managed");
		});
	} },
	{ name: "draft-id-must-be-twelve-lowercase-letters-or-digits", async run(m) {
		await fixture(m, async ({ api, files }) => {
			// Given ids that are not exactly twelve lowercase letters or digits.
			for (const id of ["ABCDEFGHIJKL", "abcdefghijk", "abcdefghijklm", "..%2Fx", "abcdef-12345", "abcdef.12345", "abcdef%2012345"]) {
				// When a draft is read, saved or removed under such an id, then the gateway refuses before any file IO.
				for (const [method, body] of [["GET", undefined], ["PUT", DRAFT], ["DELETE", undefined]] as const) {
					const response = await api.handle(request(`/drafts/${id}`, method, body), true);
					deepStrictEqual([response.status, await response.json()], [400, { error: "invalid_draft_id" }], `${method} ${id}`);
				}
			}
			for (const draftId of ["../x", 12, "ABCDEFGHIJKL"]) strictEqual((await api.handle(request("", "POST", { source: BASE, draftId }), true)).status, 400, String(draftId));
			deepStrictEqual(files.list(), []);
			strictEqual(existsSync(join(files.root, ".drafts")), false);
			// And a valid id with a body that is not a new-agent draft is refused too.
			for (const body of [null, { ...DRAFT, source: 1 }, { ...DRAFT, kind: "agent" }, { ...DRAFT, files: {} }]) {
				const response = await api.handle(request("/drafts/abc123def456", "PUT", body), true);
				deepStrictEqual([response.status, await response.json()], [400, { error: "invalid_draft" }], JSON.stringify(body));
			}
			strictEqual(existsSync(join(files.root, ".drafts")), false);
			// Then a valid id is stored as exactly one file named after it.
			strictEqual((await api.handle(request("/drafts/abc123def456", "PUT", DRAFT), true)).status, 200);
			deepStrictEqual(readdirSync(join(files.root, ".drafts")), ["abc123def456.json"]);
		});
	} },
	{ name: "an-archived-draft-id-refuses-later-saves-while-a-fresh-id-is-created", async run(m) {
		await fixture(m, async ({ api, files }) => {
			// Given a fresh id while no archive folder exists yet: its first PUT creates the draft.
			strictEqual((await api.handle(request("/drafts/abc123def456", "PUT", DRAFT), true)).status, 200);
			strictEqual(existsSync(join(files.root, ".drafts-trash")), false);
			// When a create request archives that draft and a discard archives a second one.
			strictEqual((await api.handle(request("", "POST", { source: BASE, draftId: "abc123def456" }), true)).status, 201);
			strictEqual((await api.handle(request("/drafts/bbbbbbbbbbb2", "PUT", DRAFT), true)).status, 200);
			strictEqual((await api.handle(request("/drafts/bbbbbbbbbbb2", "DELETE"), true)).status, 200);
			// Then a later PUT of either id is refused with 409 draft_closed and writes nothing.
			for (const id of ["abc123def456", "bbbbbbbbbbb2"]) {
				const late = await api.handle(request(`/drafts/${id}`, "PUT", { ...DRAFT, source: "---\nname: Late\n" }), true);
				deepStrictEqual([late.status, await late.json()], [409, { error: "draft_closed" }], id);
			}
			deepStrictEqual(readdirSync(join(files.root, ".drafts")), []);
			deepStrictEqual(await (await api.handle(request("/drafts"), true)).json(), []);
			// And a new id beside the archive is created and keeps accepting saves while it is live.
			strictEqual((await api.handle(request("/drafts/cccccccccccc", "PUT", DRAFT), true)).status, 200);
			strictEqual((await api.handle(request("/drafts/cccccccccccc", "PUT", { ...DRAFT, source: "---\nname: Again\n" }), true)).status, 200);
			deepStrictEqual(readdirSync(join(files.root, ".drafts")), ["cccccccccccc.json"]);
		});
	} },
	{ name: "file-delete-allows-only-regular-files-in-source-and-outputs", async run(m) {
		await fixture(m, async ({ api, files, hub }) => {
			// Given an agent with files in every knowledge area, a folder and a lock file.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			const knowledge = join(files.root, id, "knowledge");
			mkdirSync(join(knowledge, "source/sub"), { recursive: true });
			for (const path of ["source/a.txt", "source/x.lock", "outputs/r.md", "notes/x.md", "notes/daily/2026-11-05.md", "other.txt"]) writeFileSync(join(knowledge, path), path);
			const code = async (path: unknown) => {
				const response = await api.handle(removeFile(id, path), true);
				return [response.status, ((await response.json()) as { error?: string }).error ?? "ok"];
			};
			// When deleting outside source/ and outputs/, a folder, a lock or a bad path, then refuse and keep the file.
			for (const path of ["MEMORY.md", "notes/x.md", "notes/daily", "notes/daily/2026-11-05.md", "other.txt", "source/sub", "source/x.lock", "source", "outputs"]) {
				deepStrictEqual(await code(path), [400, "file_not_deletable"], path);
			}
			for (const path of ["../x", "source/../MEMORY.md", "source//a.txt", "", 7, null]) deepStrictEqual((await code(path))[0], 400, String(path));
			deepStrictEqual(await code("source/missing.txt"), [404, "file_not_found"]);
			strictEqual(existsSync(join(knowledge, "MEMORY.md")) && existsSync(join(knowledge, "source/x.lock")) && existsSync(join(knowledge, "notes/x.md")), true);
			// Then a regular file in source/ or outputs/ moves to the agent's file archive.
			deepStrictEqual(await code("source/a.txt"), [200, "ok"]);
			deepStrictEqual(await code("outputs/r.md"), [200, "ok"]);
			strictEqual(existsSync(join(knowledge, "source/a.txt")) || existsSync(join(knowledge, "outputs/r.md")), false);
			strictEqual(readdirSync(join(files.root, ".file-trash", id)).length, 2);
		});
	} },
	{ name: "file-archive-round-trips-control-character-names", async run(m) {
		await fixture(m, async ({ api, files, hub }) => {
			// Given outputs with a newline, a C0 control, DEL and a literal escape-looking "%0A" in their names.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			const knowledge = join(files.root, id, "knowledge");
			const names = ["a\nb.md", "c\u001fd.md", "e\u007f.md", "f%0A.md", "g%25.md"];
			for (const name of names) writeFileSync(join(knowledge, "outputs", name), name);
			// When each is deleted, then the entry name holds no control character and the list gives the exact path back.
			for (const name of names) {
				const response = await api.handle(removeFile(id, `outputs/${name}`), true);
				strictEqual(response.status, 200, name);
				const { entry } = (await response.json()) as { entry: string };
				strictEqual(/[\u0000-\u001f\u007f]/.test(entry), false, entry);
			}
			const listed = (await (await api.handle(request(`/${id}/files/trash`), true)).json()) as { entry: string; path: string }[];
			deepStrictEqual(listed.map((row) => row.path).sort(), names.map((name) => `outputs/${name}`).sort());
			// And restore returns every file to its exact name.
			for (const row of listed) {
				const restored = await api.handle(request(`/${id}/files/trash/${encodeURIComponent(row.entry)}/restore`, "POST"), true);
				deepStrictEqual([restored.status, await restored.json()], [200, { path: row.path }]);
			}
			deepStrictEqual(readdirSync(join(knowledge, "outputs")).sort(), [...names].sort());
		});
	} },
	{ name: "same-name-upload-and-restore-take-the-next-free-number", async run(m) {
		await fixture(m, async ({ api, files, hub }) => {
			// Given an agent; when the same name is uploaded again, then the next free "(n)" name is used.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			const name = async (file: string) => ((await (await api.handle(upload(id, file), true)).json()) as { name: string }).name;
			deepStrictEqual([await name("a.txt"), await name("a.txt"), await name("a.txt")], ["a.txt", "a (2).txt", "a (3).txt"]);
			deepStrictEqual([await name("notes"), await name("notes")], ["notes", "notes (2)"]);
			deepStrictEqual([await name("t.tar.gz"), await name("t.tar.gz")], ["t.tar.gz", "t.tar (2).gz"]);
			// When a deleted file comes back while its name is taken again, then it takes the first free number.
			const { entry } = (await (await api.handle(removeFile(id, "source/a.txt"), true)).json()) as { entry: string };
			strictEqual(await name("a.txt"), "a.txt");
			const restored = await api.handle(request(`/${id}/files/trash/${encodeURIComponent(entry)}/restore`, "POST"), true);
			strictEqual(restored.status, 200);
			deepStrictEqual(await restored.json(), { path: "source/a (4).txt" });
			deepStrictEqual(readdirSync(join(files.root, id, "knowledge/source")).sort(), ["a (2).txt", "a (3).txt", "a (4).txt", "a.txt", "notes", "notes (2)", "t.tar (2).gz", "t.tar.gz"]);
			// And a name that starts with a dot has no extension: the number goes at the end.
			writeFileSync(join(files.root, id, "knowledge/outputs/.env"), "first");
			const dotted = (await (await api.handle(removeFile(id, "outputs/.env"), true)).json()) as { entry: string };
			writeFileSync(join(files.root, id, "knowledge/outputs/.env"), "second");
			const back = await api.handle(request(`/${id}/files/trash/${encodeURIComponent(dotted.entry)}/restore`, "POST"), true);
			deepStrictEqual(await back.json(), { path: "outputs/.env (2)" });
		});
	} },
	{ name: "file-download-reads-only-regular-files-in-knowledge-areas", async run(m) {
		await fixture(m, async ({ api, files, hub, home }) => {
			// Given files in each area, an outside secret, a folder and a source symlink.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			const knowledge = join(files.root, id, "knowledge");
			for (const path of ["outputs/보고 서.md", "source/s.txt", "notes/daily/2026-11-05.md", "other.txt"]) writeFileSync(join(knowledge, path), `body of ${path}`);
			writeFileSync(join(knowledge, "MEMORY.md"), "memory");
			mkdirSync(join(home, "secrets"), { recursive: true });
			writeFileSync(join(home, "secrets/x"), "secret");
			symlinkSync(join(home, "secrets/x"), join(knowledge, "source/link"));
			// When downloading a regular file in outputs/, source/, notes/ or MEMORY.md, then the exact bytes come back as an attachment.
			const ok = await api.handle(download(id, "outputs/보고 서.md"), true);
			strictEqual(ok.status, 200);
			strictEqual(ok.headers.get("content-disposition"), `attachment; filename*=UTF-8''${encodeURIComponent("보고 서.md")}`);
			strictEqual(await ok.text(), "body of outputs/보고 서.md");
			for (const path of ["source/s.txt", "notes/daily/2026-11-05.md", "MEMORY.md"]) strictEqual((await api.handle(download(id, path), true)).status, 200, path);
			// And traversal, links, folders, other files and missing files are refused without reading outside bytes.
			const code = async (path: string) => {
				const response = await api.handle(download(id, path), true);
				return [response.status, ((await response.json()) as { error: string }).error];
			};
			deepStrictEqual(await code("../../secrets/x"), [400, "invalid_path"]);
			deepStrictEqual(await code("source/link"), [400, "symlink_not_allowed"]);
			deepStrictEqual(await code("notes/daily"), [400, "not_a_file"]);
			deepStrictEqual(await code("other.txt"), [400, "file_not_readable"]);
			deepStrictEqual(await code("outputs/missing.md"), [404, "file_not_found"]);
		});
	} },
	{ name: "list-skips-missing-and-invalid-definitions", async run(m) {
		await fixture(m, async ({ api, files, hub }) => {
			// Given a visible healthy agent and broken definitions with conversations.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			mkdirSync(join(files.root, "abcdef12"));
			hub.createConversation("Incomplete", "abcdef12");
			const invalid = files.create(BASE);
			hub.createConversation("Invalid", invalid);
			writeFileSync(join(files.root, invalid, "agent.md"), "invalid");
			// When listing through the real API, then the healthy entry remains available.
			const response = await api.handle(request(), true);
			strictEqual(response.status, 200);
			const rows: { id: string }[] = await response.json();
			deepStrictEqual(rows.map((row) => row.id), [id]);
		});
	} },
	{ name: "defaults-save-skips-broken-orphan-and-hidden-agents", async run(m) {
		await fixture(m, async ({ api, files, hub, store, events }) => {
			// Given healthy, broken, orphan and hidden agents.
			const id = files.create(BASE);
			const conv = hub.createConversation("Interviewer", id);
			mkdirSync(join(files.root, "abcdef12"));
			files.create(BASE);
			const hidden = files.create(BASE);
			store.setConversationHidden(hub.createConversation("Hidden", hidden).id, true);
			// When saving common defaults, then success and updates do not depend on those entries.
			const source = "---\nnotify: true\n---\n";
			const response = await api.handle(request("/defaults", "PUT", { source }), true);
			strictEqual(response.status, 200);
			const body = await response.json() as { source: string; registry: unknown };
			strictEqual(body.source, source);
			strictEqual(Array.isArray(body.registry), true);
			strictEqual(files.readDefaults()?.source, source);
			deepStrictEqual(events.filter((event) => event.type === "agent.updated").map((event) =>
				typeof event.data === "object" && event.data !== null && "convId" in event.data ? event.data.convId : null), [conv.id]);
		});
	} },
	{ name: "trash-list-skips-unreadable-and-invalid-entries", async run(m) {
		await fixture(m, async ({ api, files }) => {
			// Given a real trashed agent and entries without a readable definition.
			const entry = files.trash(files.create(BASE));
			mkdirSync(join(files.root, ".trash", "incomplete"));
			mkdirSync(join(files.root, ".trash", "invalid"));
			writeFileSync(join(files.root, ".trash", "invalid", "agent.md"), "invalid");
			mkdirSync(join(files.root, ".trash", "directory", "agent.md"), { recursive: true });
			symlinkSync(join(files.root, ".trash", "absent"), join(files.root, ".trash", "dangling"));
			// When listing trash through the API, then the healthy entry is still returned.
			const response = await api.handle(request("/trash"), true);
			strictEqual(response.status, 200);
			deepStrictEqual(await response.json(), [{ entry, name: "Interviewer", description: "Practice", icon: null }]);
		});
	} },
	{ name: "trusted-only-without-files-or-conversations", async run(m) {
		await fixture(m, async ({ api, store, files }) => {
			// Given an untrusted caller; when listing or creating, then deny before IO.
			strictEqual((await api.handle(request(), false)).status, 403);
			strictEqual((await api.handle(request("", "POST", { source: BASE }), false)).status, 403);
			strictEqual(store.listConversations().length, 1);
			deepStrictEqual(files.list(), []);
		});
	} },
	{ name: "source-boundary-rejects-null-missing-and-nonstring", async run(m) {
		await fixture(m, async ({ api, files }) => {
			// Given invalid JSON shapes; when creating, then all fail without creating folders.
			for (const body of [null, {}, { source: 42 }]) {
				const response = await api.handle(request("", "POST", body), true);
				strictEqual(response.status, 400);
				deepStrictEqual(await response.json(), { error: "source_required" });
			}
			deepStrictEqual(files.list(), []);
		});
	} },
	{ name: "delete-requires-exact-current-name", async run(m) {
		await fixture(m, async ({ api, files, hub, store }) => {
			// Given an agent; when deletion has a missing or inexact name, then retain it.
			const id = files.create(BASE);
			const conv = hub.createConversation("Interviewer", id);
			for (const body of [null, {}, { name: "interviewer" }, { name: "Interviewer " }]) {
				strictEqual((await api.handle(request(`/${id}/delete`, "POST", body), true)).status, 400);
			}
			strictEqual(files.list().length, 1);
			strictEqual(store.listConversations(false).some((row) => row.id === conv.id), true);
			strictEqual((await api.handle(request(`/${id}/delete`, "POST", { name: "Interviewer" }), true)).status, 200);
			deepStrictEqual(files.list(), []);
		});
	} },
	{ name: "unfinished-input-and-persisted-question-block-delete", async run(m) {
		await fixture(m, async ({ api, files, hub, store }) => {
			// Given unfinished input or an unresolved question; when deleting, then preserve both agents.
			for (const state of ["input", "question"]) {
				const id = files.create(BASE);
				const conv = hub.createConversation("Interviewer", id);
				if (state === "input") store.acceptMainUser(conv.id, { text: "pending" });
				else store.appendEvent(conv.id, "action.request", { actionId: "q1", method: "question", scope: `conv:${conv.id}` });
				strictEqual((await api.handle(request(`/${id}/delete`, "POST", { name: "Interviewer" }), true)).status, 409);
				strictEqual(existsSync(join(files.root, id)), true);
				strictEqual(store.listConversations(false).some((row) => row.id === conv.id), true);
			}
		});
	} },
	{ name: "upload-rejects-traversal-empty-hidden-and-oversized-files", async run(m) {
		await fixture(m, async ({ api, files, hub }) => {
			// Given a valid source folder; when unsafe uploads arrive, then no file is written.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			for (const name of ["../x", "a\\x", ".hidden", ""]) strictEqual((await api.handle(upload(id, name), true)).status, 400);
			strictEqual((await api.handle(upload(id, "empty", ""), true)).status, 400);
			strictEqual((await api.handle(upload(id, "large", 10 * 1024 * 1024 + 1), true)).status, 413);
			// The size check comes before the name check: an oversized upload with an unsafe name is refused as too large.
			strictEqual((await api.handle(upload(id, "../large", 10 * 1024 * 1024 + 1), true)).status, 413);
			deepStrictEqual(readdirSync(join(files.root, id, "knowledge/source")), []);
			// The exact cap is accepted, and a normal filename is sanitized.
			strictEqual((await api.handle(upload(id, "max", 10 * 1024 * 1024), true)).status, 201);
			const response = await api.handle(upload(id, "a b?.txt"), true);
			strictEqual(response.status, 201);
			deepStrictEqual(await response.json(), { name: "a_b_.txt", size: 5 });
			const unicode = await api.handle(upload(id, "\uac00".repeat(180)), true);
			strictEqual(unicode.status, 201);
			deepStrictEqual(await unicode.json(), { name: "\uac00".repeat(60), size: 5 });
		});
	} },
	{ name: "source-and-tree-refuse-symlink-targets", async run(m) {
		await fixture(m, async ({ api, files, hub, home }) => {
			// Given a source symlink; when upload or tree listing follows it, then reject and retain outside bytes.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			const outside = join(home, "outside");
			writeFileSync(outside, "unchanged");
			symlinkSync(outside, join(files.root, id, "knowledge/source/link"));
			strictEqual((await api.handle(upload(id, "link"), true)).status, 400);
			strictEqual((await api.handle(request(`/${id}/files`), true)).status, 400);
		});
	} },
	{ name: "list-metadata-and-stale-sha-track-effective-defaults", async run(m) {
		await fixture(m, async ({ api, files, hub, store }) => {
			// Given an applied definition; when common defaults change, then list marks it stale without content.
			const id = files.create(BASE);
			const conv = hub.createConversation("Interviewer", id);
			const before: { definitionSha: string } = await (await api.handle(request(`/${id}`), true)).json();
			store.appendEvent(conv.id, "agent.applied", { sha: before.definitionSha });
			const current: { stale: boolean }[] = await (await api.handle(request(), true)).json();
			strictEqual(current[0]?.stale, false);
			await api.handle(request("/defaults", "PUT", { source: "---\nnotify: true\n---\n" }), true);
			const rows: { stale: boolean; definitionSha: string }[] = await (await api.handle(request(), true)).json();
			strictEqual(rows[0]?.stale, true);
			deepStrictEqual(Object.keys(rows[0] ?? {}).sort(), ["appliedSha", "convId", "definitionSha", "description", "icon", "id", "name", "stale"]);
		});
	} },
	{ name: "preview-evaluates-the-text-as-a-save-reads-it-back-and-writes-nothing", async run(m) {
		await fixture(m, async ({ api, files }) => {
			const preview = async (body: unknown) => { const res = await api.handle(request("/preview", "POST", body), true); return { status: res.status, body: (await res.json()) as Record<string, unknown> }; };
			// Given a flow-style defaults.md and an anchored text: the preview is the create answer of the same text (the gateway's parse and merge), and writes no file.
			strictEqual((await api.handle(request("/defaults", "PUT", { source: "---\n{notify: true, skills: [research]}\n---\n" }), true)).status, 200);
			const source = "---\nname: Anchored\ndescription: d\ntools: &t {web: true}\n---\nRole\n";
			const shown = await preview({ source });
			deepStrictEqual(files.list(), []);
			const created = (await (await api.handle(request("", "POST", { source }), true)).json()) as { id: string; fields: Record<string, unknown>; origins: unknown };
			deepStrictEqual(shown, { status: 200, body: { valid: true, fields: created.fields, origins: created.origins } });
			deepStrictEqual([created.fields.notify, created.fields.skills, (created.fields.tools as { web: boolean }).web], [true, ["research"], true]);
			// Text a save refuses answers valid: false with the save's field code; a body without a text and an oversized text are refused as requests; nothing else was written.
			deepStrictEqual(await preview({ source: "---\ntools: [\n---\n" }), { status: 200, body: { valid: false, error: "invalid_agent_definition", field: "frontmatter" } });
			// Todo 30: a model on a lane agents cannot use is a preview answer for the model field, not a refused request.
			const lane = await preview({ source: "---\nname: Lane\ndescription: d\nmodel:\n  provider: cursor-cli-oauth\n  modelId: auto\n---\nRole\n" });
			deepStrictEqual([lane.status, lane.body.valid, lane.body.error, lane.body.field, typeof lane.body.message], [200, false, "agent_model_lane_unsupported", "model", "string"]);
			deepStrictEqual((await preview({ source: "---\nname: X\ndescription: d\ntools:\n  web: 1\n---\n" })).body, { valid: false, error: "invalid_agent_definition", field: "tools.web" });
			deepStrictEqual([(await preview({})).status, (await preview({ source: 7 })).status, (await preview({ source: "x".repeat(65536) })).status, (await preview({ source: "x".repeat(65537) })).status, (await api.handle(request("/preview"), true)).status], [400, 400, 200, 413, 405]);
			// A body that is no object or has no text is refused for its missing text, not as a broken request (exhaustive mutation run, seed 540021290).
			for (const body of [null, {}, { source: 7 }]) deepStrictEqual(await preview(body), { status: 400, body: { error: "source_required" } }, JSON.stringify(body));
			// agent-ux int: a new agent's text is evaluated before its name and description exist (a missing or blank one each on its own),
			// without them in the answer and without the placeholder; an existing agent's text without a name stays refused; another kind is a bad request.
			const cases: readonly (readonly [string, Record<string, string>])[] = [["", {}], ["name: N\n", { name: "N" }], ["description: D\n", { description: "D" }], ["name: \" \"\ndescription: D\n", { description: "D" }], ["name: N\ndescription: \"\"\n", { name: "N" }]];
			const texts = (entries: unknown) => Object.fromEntries(Object.entries(entries as Record<string, unknown>).filter(([key]) => key === "name" || key === "description"));
			for (const [own, kept] of cases) {
				const shown = await preview({ source: `---\n${own}tools:\n  web: true\n---\n`, kind: "new" });
				deepStrictEqual([shown.status, shown.body.valid, (shown.body.fields as { tools: { web: boolean } }).tools.web, (shown.body.fields as Record<string, unknown>).skills], [200, true, true, ["research"]], own);
				deepStrictEqual([texts(shown.body.fields), Object.keys(texts(shown.body.origins))], [kept, Object.keys(kept)], own);
			}
			deepStrictEqual((await preview({ source: "---\nschema: 1\n---\n", kind: "new" })).body.valid, true);
			deepStrictEqual((await preview({ source: "---\nname: 7\n---\n", kind: "new" })).body, { valid: false, error: "invalid_agent_definition", field: "name" });
			deepStrictEqual((await preview({ source: "---\nschema: 2\n---\n", kind: "new" })).body, { valid: false, error: "invalid_agent_definition", field: "schema" });
			deepStrictEqual((await preview({ source: "---\n---\n", kind: "agent" })).body, { valid: false, error: "invalid_agent_definition", field: "name" });
			deepStrictEqual(await preview({ source: "---\n---\n", kind: "new" }), await preview({ source: "---\nschema: 1\n---\n", kind: "new" }));
			for (const kind of ["defaults", 1, null]) deepStrictEqual(await preview({ source: "---\n---\n", kind }), { status: 400, body: { error: "invalid_kind" } }, String(kind));
			// Only the required texts read as the placeholder: an optional text the agent leaves out still comes from defaults.md (mutation seed 1692271013).
			strictEqual((await api.handle(request("/defaults", "PUT", { source: "---\n{skills: [research], thinking: high}\n---\n" }), true)).status, 200);
			const inherited = (await preview({ source: "---\n---\n", kind: "new" })).body;
			deepStrictEqual([(inherited.fields as Record<string, unknown>).thinking, (inherited.origins as Record<string, unknown>).thinking], ["high", "defaults"]);
			// A new text that already has its name is read exactly as a save reads it, the schema line it gets included: at the size limit both refuse it (mutation seed 1692271013).
			const head = "---\nname: N\ndescription: D\n---\n";
			const full = head + "x".repeat(32768 - head.length);
			deepStrictEqual([(await preview({ source: full, kind: "new" })).body, (await preview({ source: full })).body], [{ valid: false, error: "invalid_agent_definition", field: "file" }, { valid: false, error: "invalid_agent_definition", field: "file" }]);
			// A body announced over the JSON allowance (4 x 64 KB + 64 KB) is refused before it is read, like a draft's.
			const announced = (length: number) => new Request("http://fixture.invalid/api/agents/preview", { method: "POST", headers: { "content-type": "application/json", "content-length": String(length) }, body: JSON.stringify({ source }) });
			deepStrictEqual([(await api.handle(announced(327681), true)).status, (await api.handle(announced(327680), true)).status], [413, 200]);
			deepStrictEqual(files.list().map((row) => row.id), [created.id]);
			strictEqual(existsSync(join(files.root, ".drafts")), false);
		});
	} },
	{ name: "defaults-and-detail-answers-carry-the-parsed-shared-layer-the-merge-applies", async run(m) {
		await fixture(m, async ({ api, files, hub }) => {
			// Given an agent and no defaults.md: the layer is {} in the defaults answer and in the detail.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			const defaults = async () => (await (await api.handle(request("/defaults"), true)).json()) as { source: string; fields: unknown };
			const detail = async () => (await (await api.handle(request(`/${id}`), true)).json()) as { fields: Record<string, unknown>; defaultsFields: unknown };
			deepStrictEqual((await defaults()).fields, {});
			deepStrictEqual((await detail()).defaultsFields, {});
			// When defaults.md is flow-style YAML (one top-level flow map the browser's entry reader cannot split), then the answers carry what the gateway parsed: the layer its merge applied.
			const source = "---\n{tools: {web: true}, notify: true, skills: [research]}\n---\n";
			const expected = { tools: { web: true }, notify: true, skills: ["research"] };
			const saved = (await (await api.handle(request("/defaults", "PUT", { source }), true)).json()) as { source: string; fields: unknown };
			deepStrictEqual([saved.source, saved.fields], [source, expected]);
			deepStrictEqual((await defaults()).fields, expected);
			const after = await detail();
			deepStrictEqual(after.defaultsFields, expected);
			deepStrictEqual([after.fields.notify, after.fields.skills, (after.fields.tools as { web: boolean }).web], [true, ["research"], true]);
		});
	} },
	{ name: "detail-and-defaults-carry-the-field-registry-the-editor-draws-from", async run(m) {
		await fixture(m, async ({ api, files, hub }) => {
			// Given the registry; when the editor loads an agent or the defaults, then each answer carries the same marked rows.
			const id = files.create(BASE);
			hub.createConversation("Interviewer", id);
			const expected: unknown = JSON.parse(JSON.stringify(m.fields.registryMetadata()));
			const detail: { registry: unknown; fields: unknown } = await (await api.handle(request(`/${id}`), true)).json();
			deepStrictEqual(detail.registry, expected);
			strictEqual(Array.isArray(detail.registry) && detail.registry.length, m.fields.AGENT_FIELDS.length);
			deepStrictEqual((detail.registry as { name: string; forbidden: boolean }[]).filter((row) => row.forbidden).map((row) => row.name), ["tools.bash", "tools.eval"]);
			deepStrictEqual(Object.keys((detail.registry as object[])[0] ?? {}).sort(), ["applies", "default", "forbidden", "hidden", "merge", "name", "required", "type", "widget"]);
			const defaults: { source: string; registry: unknown } = await (await api.handle(request("/defaults"), true)).json();
			deepStrictEqual(defaults.registry, expected);
			const saved: { source: string; registry: unknown } = await (await api.handle(request("/defaults", "PUT", { source: "---\nnotify: true\n---\n" }), true)).json();
			deepStrictEqual(saved.registry, expected);
			strictEqual(saved.source, "---\nnotify: true\n---\n");
			const updated: { registry: unknown } = await (await api.handle(request(`/${id}`, "PUT", { source: BASE }), true)).json();
			deepStrictEqual(updated.registry, expected);
			// The list stays metadata only.
			const rows: object[] = await (await api.handle(request(), true)).json();
			strictEqual("registry" in (rows[0] ?? {}), false);
		});
	} },
];
