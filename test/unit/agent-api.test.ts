import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASE, DRAFT, fixture, GUARDS, load, removeFile, request, secondArchive, upload } from "./agent-api.guards.ts";

for (const guard of GUARDS) test(`agent API guard: ${guard.name}`, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src")));
});

const modules = () => load(join(import.meta.dir, "../../src"));

test("agent detail names the newest dated daily note as lastDaily", async () => {
	await fixture(await modules(), async ({ api, files }) => {
		// Given: a new agent without daily notes.
		const { id } = await (await api.handle(request("", "POST", { source: BASE }), true)).json();
		const lastDaily = async () => (await (await api.handle(request(`/${id}`), true)).json()).lastDaily;
		expect(await lastDaily()).toBeNull();
		// When: dated notes sit beside names that are not a YYYY-MM-DD.md note and a folder with a date name.
		const daily = join(files.root, id, "knowledge/notes/daily");
		mkdirSync(daily, { recursive: true });
		for (const name of ["2026-11-03.md", "2026-11-04.md", "today.md", "2026-11-09.txt", "2026-11-08.md.bak"]) writeFileSync(join(daily, name), "x");
		mkdirSync(join(daily, "2026-12-01.md"));
		// Then: lastDaily is the newest dated note file.
		expect(await lastDaily()).toBe("2026-11-04");
	});
});

test("a draft round-trips unvalidated, and the list shows the newest change first", async () => {
	await fixture(await modules(), async ({ api }) => {
		// Given two drafts; the first is saved again last, with a half-typed definition.
		const put = async (id: string, body: unknown) => api.handle(request(`/drafts/${id}`, "PUT", body), true);
		expect((await put("aaaaaaaaaaa1", DRAFT)).status).toBe(200);
		expect((await put("bbbbbbbbbbb2", { ...DRAFT, source: "---\nname: Draft B\n---\n" })).status).toBe(200);
		const saved = await put("aaaaaaaaaaa1", { ...DRAFT, source: "---\nname: Draft A2\ndescription: [unclosed\n" });
		expect(saved.status).toBe(200);
		// When the list and the draft are read, then the text and file names come back as saved, newest first.
		const listed: { id: string; name: string | null; updatedAt: string }[] = await (await api.handle(request("/drafts"), true)).json();
		expect(listed.map((row) => [row.id, row.name])).toEqual([["aaaaaaaaaaa1", null], ["bbbbbbbbbbb2", "Draft B"]]);
		expect(listed[0]!.updatedAt > listed[1]!.updatedAt).toBe(true);
		const draft = await (await api.handle(request("/drafts/aaaaaaaaaaa1"), true)).json();
		expect(draft).toEqual({ id: "aaaaaaaaaaa1", name: null, source: "---\nname: Draft A2\ndescription: [unclosed\n", kind: "new", files: [{ name: "a.txt", size: 5 }], updatedAt: listed[0]!.updatedAt });
		expect(await saved.json()).toEqual(draft);
		expect((await api.handle(request("/drafts/cccccccccccc"), true)).status).toBe(404);
	});
});

test("a draft source over 64 KB is refused with 413, and a malformed draft body with 400", async () => {
	await fixture(await modules(), async ({ api, files }) => {
		const put = async (body: unknown) => (await api.handle(request("/drafts/aaaaaaaaaaa1", "PUT", body), true)).status;
		// Given a source of exactly 64 KB, then one byte more.
		expect(await put({ ...DRAFT, source: "x".repeat(65536) })).toBe(200);
		expect(await put({ ...DRAFT, source: "x".repeat(65537) })).toBe(413);
		expect(await put({ ...DRAFT, source: "가".repeat(21846) })).toBe(413);
		// And bodies that are not a new-agent draft with file names and sizes.
		for (const body of [null, [], { ...DRAFT, source: 1 }, { ...DRAFT, kind: "agent" }, { ...DRAFT, files: {} }, { ...DRAFT, files: [{ name: 1, size: 1 }] }, { ...DRAFT, files: [{ name: "a", size: -1 }] }]) {
			expect(await put(body), JSON.stringify(body)).toBe(400);
		}
		// Then the stored draft is still the 64 KB one.
		expect(JSON.parse(readFileSync(join(files.root, ".drafts/aaaaaaaaaaa1.json"), "utf8")).source).toHaveLength(65536);
	});
});

test("creating the agent archives its draft, and DELETE archives a draft too", async () => {
	await fixture(await modules(), async ({ api, files }) => {
		// Given two drafts.
		for (const id of ["aaaaaaaaaaa1", "bbbbbbbbbbb2"]) expect((await api.handle(request(`/drafts/${id}`, "PUT", DRAFT), true)).status).toBe(200);
		// When the first becomes an agent and the second is removed.
		expect((await api.handle(request("", "POST", { source: BASE, draftId: "aaaaaaaaaaa1" }), true)).status).toBe(201);
		expect((await api.handle(request("/drafts/bbbbbbbbbbb2", "DELETE"), true)).status).toBe(200);
		// Then neither is listed or readable, both sit in .drafts-trash, and a second DELETE finds nothing.
		expect(await (await api.handle(request("/drafts"), true)).json()).toEqual([]);
		expect((await api.handle(request("/drafts/aaaaaaaaaaa1"), true)).status).toBe(404);
		expect(readdirSync(join(files.root, ".drafts-trash")).map((name) => name.replace(/^.*Z-/, "")).sort()).toEqual(["aaaaaaaaaaa1.json", "bbbbbbbbbbb2.json"]);
		expect((await api.handle(request("/drafts/bbbbbbbbbbb2", "DELETE"), true)).status).toBe(404);
		// And creating with an id that has no draft still creates the agent.
		expect((await api.handle(request("", "POST", { source: BASE, draftId: "cccccccccccc" }), true)).status).toBe(201);
		expect(files.list()).toHaveLength(2);
	});
});

test("an archived draft id is closed: a late PUT is refused with 409 draft_closed and recreates nothing", async () => {
	await fixture(await modules(), async ({ api, files }) => {
		// Given a draft that became an agent (its create request carried the id) and one the user discarded.
		for (const id of ["aaaaaaaaaaa1", "bbbbbbbbbbb2"]) expect((await api.handle(request(`/drafts/${id}`, "PUT", DRAFT), true)).status).toBe(200);
		expect((await api.handle(request("", "POST", { source: BASE, draftId: "aaaaaaaaaaa1" }), true)).status).toBe(201);
		expect((await api.handle(request("/drafts/bbbbbbbbbbb2", "DELETE"), true)).status).toBe(200);
		// When a late autosave of either id arrives (the first editor's request on the wire, or a second tab), then it is refused.
		for (const id of ["aaaaaaaaaaa1", "bbbbbbbbbbb2"]) {
			const late = await api.handle(request(`/drafts/${id}`, "PUT", { ...DRAFT, source: "---\nname: Late\n" }), true);
			expect([late.status, await late.json()]).toEqual([409, { error: "draft_closed" }]);
		}
		// Then nothing came back: the list stays empty, .drafts holds no file, the archive keeps both entries, and a read stays 404.
		expect(await (await api.handle(request("/drafts"), true)).json()).toEqual([]);
		expect(readdirSync(join(files.root, ".drafts"))).toEqual([]);
		expect(readdirSync(join(files.root, ".drafts-trash")).map((name) => name.replace(/^.*Z-/, "")).sort()).toEqual(["aaaaaaaaaaa1.json", "bbbbbbbbbbb2.json"]);
		expect((await api.handle(request("/drafts/aaaaaaaaaaa1"), true)).status).toBe(404);
		// And an id that was never archived is still created by its first PUT.
		expect((await api.handle(request("/drafts/cccccccccccc", "PUT", DRAFT), true)).status).toBe(200);
		expect(readdirSync(join(files.root, ".drafts"))).toEqual(["cccccccccccc.json"]);
	});
});

test("the defaults answer carries the shared layer as the gateway parsed it, and every agent detail carries it as defaultsFields (todo 12 fix 2)", async () => {
	await fixture(await modules(), async ({ api }) => {
		// Given no defaults.md yet: the layer is empty in the defaults answer and in a detail.
		expect(await (await api.handle(request("/defaults"), true)).json()).toMatchObject({ fields: {} });
		const { id } = await (await api.handle(request("", "POST", { source: BASE }), true)).json();
		expect((await (await api.handle(request(`/${id}`), true)).json()).defaultsFields).toEqual({});
		// When defaults.md is written in flow style, then with anchors (both accepted by the gateway's parser, neither read by the browser's).
		const expected = { tools: { web: true }, notify: true, skills: ["research"] };
		for (const source of ["---\n{tools: {web: true}, notify: true, skills: [research]}\n---\n", "---\nskills: &s [research]\ntools: &t {web: true}\nnotify: &n true\n---\nShared\n"]) {
			const saved = await (await api.handle(request("/defaults", "PUT", { source }), true)).json();
			// Then the PUT and GET answers carry the parsed layer beside the text, and a detail carries the same layer its merge applied.
			expect([saved.source, saved.fields]).toEqual([source, expected]);
			expect(await (await api.handle(request("/defaults"), true)).json()).toMatchObject({ source, fields: expected });
			const detail = await (await api.handle(request(`/${id}`), true)).json();
			expect(detail.defaultsFields).toEqual(expected);
			expect(detail.fields).toMatchObject(expected);
			expect(detail.origins).toMatchObject({ "tools.web": "defaults", notify: "defaults", skills: "defaults" });
		}
		// And the create and save answers carry it too.
		expect((await (await api.handle(request("", "POST", { source: BASE.replace("Interviewer", "Second") }), true)).json()).defaultsFields).toEqual(expected);
		expect((await (await api.handle(request(`/${id}`, "PUT", { source: BASE.replace("Interviewer", "Coach") }), true)).json()).defaultsFields).toEqual(expected);
	});
});

test("POST /api/agents/preview evaluates the editor's text exactly as a save reads it back, with the current defaults.md, and writes nothing (todo 12 fix 3)", async () => {
	await fixture(await modules(), async ({ api, files, hub }) => {
		const preview = async (body: unknown) => { const res = await api.handle(request("/preview", "POST", body), true); return { status: res.status, body: await res.json() }; };
		const flow = "---\n{name: Flow, description: d, tools: {web: true}, notify: true, skills: [research]}\n---\nRole\n";
		const anchored = "---\nname: Anchored\ndescription: d\nskills: &s [research]\ntools: &t {web: true}\nnotify: &n true\n---\nRole\n";
		const mergeKey = "---\nname: Keyed\ndescription: d\ntools:\n  <<:\n    web: true\n---\nRole\n";
		// Given texts only the gateway's parser reads fully (a flow-style frontmatter, anchors, a YAML merge key).
		for (const source of [flow, anchored, mergeKey]) {
			// When the text is previewed, then nothing is written, and the answer is what creating the same text answers (the save's own parse and merge, schema 1 included).
			const before = files.list().length;
			const shown = await preview({ source });
			expect(files.list()).toHaveLength(before);
			expect([shown.status, shown.body.valid]).toEqual([200, true]);
			const created = await (await api.handle(request("", "POST", { source }), true)).json();
			expect(shown.body).toEqual({ valid: true, fields: created.fields, origins: created.origins });
			expect(shown.body.fields).toMatchObject({ schema: 1, tools: { web: true } });
		}
		// And defaults.md sits under the text as it does for a save: a text without tools takes the shared value, an own value wins, a text that dropped its override falls back.
		expect((await api.handle(request("/defaults", "PUT", { source: "---\n{tools: {web: true}, notify: true, skills: [shared]}\n---\n" }), true)).status).toBe(200);
		const plain = "---\nname: Plain\ndescription: d\n---\nRole\n";
		expect((await preview({ source: plain })).body).toMatchObject({ valid: true, fields: { tools: { web: true }, notify: true, skills: ["shared"] }, origins: { "tools.web": "defaults", notify: "defaults", skills: "defaults" } });
		expect((await preview({ source: plain.replace("---\nRole", "tools:\n  web: false\n---\nRole") })).body).toMatchObject({ valid: true, fields: { tools: { web: false }, notify: true }, origins: { "tools.web": "agent" } });
		const id = files.create(plain.replace("---\nRole", "tools:\n  web: false\n---\nRole"));
		hub.createConversation("Plain", id);
		const saved = await (await api.handle(request(`/${id}`, "PUT", { source: plain }), true)).json();
		expect((await preview({ source: plain })).body.fields).toEqual(saved.fields);
		// Text a save would refuse answers valid: false with the save's field-level code (unreadable YAML, a wrong value, an oversized text), and still writes nothing.
		const agentsBefore = files.list().map((row) => row.id).sort();
		expect((await preview({ source: "---\ntools: [\n---\n" })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "frontmatter" });
		expect((await preview({ source: "---\nname: X\ndescription: d\ntools:\n  web: 1\n---\n" })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "tools.web" });
		expect((await preview({ source: `---\nname: X\ndescription: d\n---\n${"x".repeat(40000)}` })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "file" });
		expect(files.list().map((row) => row.id).sort()).toEqual(agentsBefore);
		expect(existsSync(join(files.root, ".drafts"))).toBe(false);
		// A request that is not a text is refused like the other agent APIs: no source 400, a text over 64 KB 413, another method 405.
		for (const body of [{}, { source: 7 }, null]) expect((await preview(body)).status).toBe(400);
		expect([(await preview({ source: "x".repeat(65536) })).status, (await preview({ source: "x".repeat(65537) })).status]).toEqual([200, 413]);
		const announced = (length: number) => new Request("http://fixture.invalid/api/agents/preview", { method: "POST", headers: { "content-type": "application/json", "content-length": String(length) }, body: JSON.stringify({ source: plain }) });
		expect([(await api.handle(announced(327681), true)).status, (await api.handle(announced(327680), true)).status]).toEqual([413, 200]);
		expect((await api.handle(request("/preview"), true)).status).toBe(405);
	});
});

test("POST /api/agents/preview with kind new evaluates a new agent's capabilities before it has a name or description, leaves those out of the answer and writes nothing (agent-ux int)", async () => {
	await fixture(await modules(), async ({ api, files }) => {
		const preview = async (body: unknown) => { const res = await api.handle(request("/preview", "POST", body), true); return { status: res.status, body: await res.json() }; };
		expect((await api.handle(request("/defaults", "PUT", { source: "---\n{tools: {web: true}, skills: [shared]}\n---\n" }), true)).status).toBe(200);
		// Given a fresh create screen's text (no name, no description) and one with blank texts: the answer is the merge a save would apply.
		for (const source of ["---\n---\n", "---\nname: \"\"\ndescription: \"  \"\n---\nRole\n"]) {
			const shown = await preview({ source, kind: "new" });
			expect(shown.status).toBe(200);
			expect(shown.body).toMatchObject({ valid: true, fields: { schema: 1, tools: { web: true }, skills: ["shared"], notify: false }, origins: { "tools.web": "defaults", skills: "defaults", notify: "package" } });
			// The placeholder never leaves the gateway: the answer has no name or description.
			expect([shown.body.fields.name, shown.body.fields.description, shown.body.origins.name, shown.body.origins.description]).toEqual([undefined, undefined, undefined, undefined]);
		}
		// An own permission value counts before the name is written; the same text with a name answers as an ordinary preview, name included.
		expect((await preview({ source: "---\ntools:\n  web: false\n---\n", kind: "new" })).body).toMatchObject({ valid: true, fields: { tools: { web: false } }, origins: { "tools.web": "agent" } });
		const named = "---\nname: Named\ndescription: d\ntools:\n  web: false\n---\n";
		expect((await preview({ source: named, kind: "new" })).body).toEqual((await preview({ source: named })).body);
		expect((await preview({ source: named, kind: "new" })).body.fields.name).toBe("Named");
		// Without kind new (an existing agent's text) a missing name is still the save's refusal; unreadable YAML and a wrong value stay unavailable for a new text too.
		expect((await preview({ source: "---\n---\n" })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "name" });
		expect((await preview({ source: "---\n---\n", kind: "agent" })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "name" });
		expect((await preview({ source: "---\ntools: [\n---\n", kind: "new" })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "frontmatter" });
		expect((await preview({ source: "---\nname: 7\n---\n", kind: "new" })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "name" });
		expect((await preview({ source: "---\ntools:\n  web: 1\n---\n", kind: "new" })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "tools.web" });
		expect((await preview({ source: "no frontmatter", kind: "new" })).body).toEqual({ valid: false, error: "invalid_agent_definition", field: "frontmatter" });
		// Another kind is refused as a request; nothing was written.
		expect(await preview({ source: "---\n---\n", kind: "defaults" })).toEqual({ status: 400, body: { error: "invalid_kind" } });
		expect(files.list()).toEqual([]);
		expect(existsSync(join(files.root, ".drafts"))).toBe(false);
	});
});

test("restoring under a new id reuses the agent's hidden conversation when no other agent owns it", async () => {
	await fixture(await modules(), async ({ api, files, hub, store }) => {
		// Given a deleted agent whose id folder is taken again on disk, while its conversation stays hidden.
		const id = files.create(BASE);
		const conv = hub.createConversation("Interviewer", id);
		store.appendEvent(conv.id, "message.user", { text: "kept history" });
		const { entry }: { entry: string } = await (await api.handle(request(`/${id}/delete`, "POST", { name: "Interviewer" }), true)).json();
		mkdirSync(join(files.root, id));
		const conflict = await api.handle(request(`/trash/${encodeURIComponent(entry)}/restore`, "POST"), true);
		expect([conflict.status, await conflict.json()]).toEqual([409, { error: "exists", id }]);
		// When it is restored under a new id.
		const moved = await api.handle(request(`/trash/${encodeURIComponent(entry)}/restore`, "POST", { newId: true }), true);
		expect(moved.status).toBe(200);
		const detail: { id: string; convId: string } = await moved.json();
		// Then the same conversation, with its history, is visible again and bound to the new id; the taken folder stays.
		expect(detail.convId).toBe(conv.id);
		expect(store.listConversations(false).find((row) => row.id === conv.id)?.agentId).toBe(detail.id);
		expect(store.eventsAfter(conv.id, 0, -1).some((event) => event.type === "message.user")).toBe(true);
		expect(readdirSync(join(files.root, id))).toEqual([]);
		expect(files.read(detail.id).fields.name).toBe("Interviewer");
		expect((await api.handle(request(`/${detail.id}`), true)).status).toBe(200);
	});
});

test("two archive entries of one id: the second restores beside the first only with newId", async () => {
	await fixture(await modules(), async ({ api, files, hub }) => {
		// Given an archived agent and a second entry of the same id written on disk.
		const id = files.create(BASE);
		hub.createConversation("Interviewer", id);
		const { entry }: { entry: string } = await (await api.handle(request(`/${id}/delete`, "POST", { name: "Interviewer" }), true)).json();
		const second = secondArchive(files.root, id, "Second");
		// When both are restored, the first normally and the second after a 409.
		expect((await api.handle(request(`/trash/${encodeURIComponent(entry)}/restore`, "POST"), true)).status).toBe(200);
		expect((await api.handle(request(`/trash/${encodeURIComponent(second)}/restore`, "POST"), true)).status).toBe(409);
		expect((await api.handle(request(`/trash/${encodeURIComponent(second)}/restore`, "POST", { newId: true }), true)).status).toBe(200);
		// Then both agents are listed with their own names and the archive is empty.
		const rows: { id: string; name: string }[] = await (await api.handle(request(), true)).json();
		expect(rows.map((row) => row.name).sort()).toEqual(["Interviewer", "Second"]);
		expect(rows.some((row) => row.id === id)).toBe(true);
		expect(await (await api.handle(request("/trash"), true)).json()).toEqual([]);
	});
});

test("the file list names the area of every entry", async () => {
	await fixture(await modules(), async ({ api, files, hub }) => {
		// Given an agent with an upload, an output, a daily note, memory and a stray file.
		const id = files.create(BASE);
		hub.createConversation("Interviewer", id);
		expect((await api.handle(upload(id, "a.txt"), true)).status).toBe(201);
		const knowledge = join(files.root, id, "knowledge");
		writeFileSync(join(knowledge, "outputs/r.md"), "result");
		writeFileSync(join(knowledge, "other.txt"), "x");
		// When the editor lists the files, then each row says which area it belongs to.
		const rows: { path: string; type: string; area: string }[] = await (await api.handle(request(`/${id}/files`), true)).json();
		expect(rows.map((row) => [row.path, row.type, row.area]).sort()).toEqual([
			["MEMORY.md", "file", "memory"], ["notes", "directory", "notes"], ["notes/daily", "directory", "notes"],
			["other.txt", "file", "other"], ["outputs", "directory", "outputs"], ["outputs/r.md", "file", "outputs"],
			["source", "directory", "source"], ["source/a.txt", "file", "source"],
		]);
		// agent-ux todo 17: a file row carries its modified time (ISO) for the editor's outputs list; a folder has none.
		const timed: { type: string; modifiedAt: string | null }[] = await (await api.handle(request(`/${id}/files`), true)).json();
		expect(timed.every((row) => (row.type === "file" ? typeof row.modifiedAt === "string" && !Number.isNaN(Date.parse(row.modifiedAt)) : row.modifiedAt === null))).toBe(true);
	});
});

test("deleted files are listed newest first with size and time, and restore brings one back to its place", async () => {
	await fixture(await modules(), async ({ api, files, hub }) => {
		// Given two deleted files, one of them in a nested outputs folder.
		const id = files.create(BASE);
		hub.createConversation("Interviewer", id);
		const knowledge = join(files.root, id, "knowledge");
		mkdirSync(join(knowledge, "outputs/week 1"));
		writeFileSync(join(knowledge, "outputs/week 1/r%2F.md"), "result!");
		expect((await api.handle(upload(id, "a.txt"), true)).status).toBe(201);
		const first: { entry: string } = await (await api.handle(removeFile(id, "source/a.txt"), true)).json();
		const second: { entry: string } = await (await api.handle(removeFile(id, "outputs/week 1/r%2F.md"), true)).json();
		// When the archive is listed, then the newest deletion comes first with the original path, size and time.
		const listed: { entry: string; path: string; size: number; deletedAt: string }[] = await (await api.handle(request(`/${id}/files/trash`), true)).json();
		expect(listed.map((row) => [row.entry, row.path, row.size])).toEqual([[second.entry, "outputs/week 1/r%2F.md", 7], [first.entry, "source/a.txt", 5]]);
		for (const row of listed) expect(Number.isFinite(Date.parse(row.deletedAt))).toBe(true);
		// Then restore moves the file back, also into a folder that is gone, and the archive no longer lists it.
		rmdirSync(join(knowledge, "outputs/week 1"));
		const restored = await api.handle(request(`/${id}/files/trash/${encodeURIComponent(second.entry)}/restore`, "POST"), true);
		expect(restored.status).toBe(200);
		expect(await restored.json()).toEqual({ path: "outputs/week 1/r%2F.md" });
		expect(readFileSync(join(knowledge, "outputs/week 1/r%2F.md"), "utf8")).toBe("result!");
		expect((await (await api.handle(request(`/${id}/files/trash`), true)).json()).map((row: { entry: string }) => row.entry)).toEqual([first.entry]);
		// And an unknown or malformed entry is refused without touching the files.
		expect((await api.handle(request(`/${id}/files/trash/${encodeURIComponent(second.entry)}/restore`, "POST"), true)).status).toBe(404);
		expect((await api.handle(request(`/${id}/files/trash/${encodeURIComponent("not-an-entry")}/restore`, "POST"), true)).status).toBe(400);
		expect((await api.handle(request(`/${id}/files/trash/${encodeURIComponent("2026-11-05T00:00:00.000Z-..%2Fagent.md")}/restore`, "POST"), true)).status).toBe(400);
		expect(existsSync(join(files.root, ".file-trash", id, first.entry))).toBe(true);
	});
});

test("a deleted file whose name holds a newline or another control character is listed and restored exactly", async () => {
	await fixture(await modules(), async ({ api, files, hub }) => {
		// Given outputs the agent wrote with line breaks, a tab, a bell, a line separator and a literal "%0A" in the name.
		const id = files.create(BASE);
		hub.createConversation("Interviewer", id);
		const knowledge = join(files.root, id, "knowledge");
		const names = ["line\nbreak.md", "cr\r.md", "tab\tx.md", "bell\u0007.md", "del\u007f.md", "sep\u2028.md", "50%0A.md"];
		for (const name of names) writeFileSync(join(knowledge, "outputs", name), name);
		// When each is deleted, then the archive lists every original path.
		for (const name of names) expect((await api.handle(removeFile(id, `outputs/${name}`), true)).status).toBe(200);
		const listed: { entry: string; path: string }[] = await (await api.handle(request(`/${id}/files/trash`), true)).json();
		expect(listed.map((row) => row.path).sort()).toEqual(names.map((name) => `outputs/${name}`).sort());
		// And restore puts every file back under its exact name with its content.
		for (const row of listed) {
			const restored = await api.handle(request(`/${id}/files/trash/${encodeURIComponent(row.entry)}/restore`, "POST"), true);
			expect(restored.status).toBe(200);
			expect(await restored.json()).toEqual({ path: row.path });
		}
		for (const name of names) expect(readFileSync(join(knowledge, "outputs", name), "utf8")).toBe(name);
		expect(readdirSync(join(files.root, ".file-trash", id))).toEqual([]);
	});
});

test("an archive entry with an impossible UTC time is neither listed nor restored", async () => {
	await fixture(await modules(), async ({ api, files, hub }) => {
		// Given archive entries named February 30, hour 25 and minute 60.
		const id = files.create(BASE);
		hub.createConversation("Interviewer", id);
		const folder = join(files.root, ".file-trash", id);
		mkdirSync(folder, { recursive: true });
		const bad = ["2026-02-30T00:00:00.000Z-source%2Fa.txt", "2026-01-01T25:00:00.000Z-source%2Fb.txt", "2026-01-01T00:60:00.000Z-source%2Fc.txt"];
		for (const entry of bad) writeFileSync(join(folder, entry), "x");
		// Then the list skips them, restore refuses them and the files stay in the archive.
		expect(await (await api.handle(request(`/${id}/files/trash`), true)).json()).toEqual([]);
		for (const entry of bad) expect((await api.handle(request(`/${id}/files/trash/${encodeURIComponent(entry)}/restore`, "POST"), true)).status).toBe(400);
		expect(readdirSync(folder).sort()).toEqual([...bad].sort());
	});
});

test("an uploaded name with control characters is stored with each one replaced by an underscore", async () => {
	await fixture(await modules(), async ({ api, files, hub }) => {
		// Regression lock: upload already normalises every character outside letters, digits and ._- (api.ts source action).
		const id = files.create(BASE);
		hub.createConversation("Interviewer", id);
		const response = await api.handle(upload(id, "a\tb\u0007c.txt"), true);
		expect(response.status).toBe(201);
		expect(await response.json()).toEqual({ name: "a_b_c.txt", size: 5 });
		expect(readdirSync(join(files.root, id, "knowledge/source"))).toEqual(["a_b_c.txt"]);
	});
});

test("an agent's file archive lives outside .trash, so the archived-agent cleanup never sees it", async () => {
	await fixture(await modules(), async ({ api, files, hub }) => {
		// Given a deleted knowledge file.
		const id = files.create(BASE);
		hub.createConversation("Interviewer", id);
		expect((await api.handle(upload(id, "a.txt"), true)).status).toBe(201);
		const { entry }: { entry: string } = await (await api.handle(removeFile(id, "source/a.txt"), true)).json();
		// Then it sits in agents/.file-trash/<id>/ and agents/.trash/ stays absent.
		expect(readdirSync(join(files.root, ".file-trash", id))).toEqual([entry]);
		expect(existsSync(join(files.root, ".trash"))).toBe(false);
		expect(entry).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z-source%2Fa\.txt$/);
	});
});
