import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASE, fixture, GUARDS, load, removeFile, request, upload } from "./agent-api.guards.ts";

for (const guard of GUARDS) test(`agent API guard: ${guard.name}`, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src")));
});

const modules = () => load(join(import.meta.dir, "../../src"));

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
