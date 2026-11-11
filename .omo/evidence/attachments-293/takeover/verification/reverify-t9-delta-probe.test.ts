import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { DRAFT, world } from "../../../../../test/fixtures/attachments/api/world.ts";
import { lifecycleModules } from "../../../../../test/unit/attachment-lifecycle.guards.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const ROOT = resolve(import.meta.dir, "../../../../..");
const m: any = await lifecycleModules(join(ROOT, "src"));
const uuid = (n: number) => `dddddddd-0000-4000-8000-${String(n).padStart(12, "0")}`;
const scope = { ownerPrincipal: "web:p", draftId: DRAFT, convId: "main", convEpoch: 1, recipient: { kind: "main", id: "main", epoch: 1 } };
const job = (store: any, gate: any, s: any, n: number, bytes: number) => store.attachments.select({ scope: s, operationId: uuid(n), entryIdentity: { n }, sourceIdentity: { n }, name: `${n}.txt`, format: "txt", bytes, jobGeneration: crypto.randomUUID() }, gate);

test("D1 sixteen cleaned error records free count and bytes; an unfinished Trash move does not", async () => {
	const w: any = world(m);
	try {
		const moved: string[] = [];
		let refuse = false;
		w.service.o.trash = async (path: string) => { moved.push(path); return refuse ? { ok: false, method: "trash", error: "refused" } : { ok: true, method: "trash" }; };
		const stage = (n: number, bytes: number) => job(w.store, w.service.gate, scope, n, bytes);
		const fail = (j: any) => w.store.attachments.failJob(j.attachmentId, { expectedRevision: j.revision, jobGeneration: j.jobGeneration }, "preparation_failed");
		const jobs = Array.from({ length: 16 }, (_, i) => stage(i + 1, 4 * 1024 * 1024));
		jobs.forEach(fail);
		let error: any;
		try { stage(17, 1); } catch (e) { error = e; }
		expect([error?.code, error?.status]).toEqual(["staging_quota_exceeded", 429]);
		for (const j of jobs) mkdirSync(join(w.root, "attachments", j.attachmentId), { recursive: true });
		refuse = true;
		await expect(w.service.cleanup("web:p", jobs[0].attachmentId, {})).rejects.toMatchObject({ code: "attachment_trash_failed" });
		expect(() => stage(18, 1)).toThrow();
		refuse = false;
		for (const j of jobs) expect((await w.service.cleanup("web:p", j.attachmentId, {})).tombstone.trashed).toBe(true);
		expect(w.store.db.query("SELECT count(*) n FROM attachments WHERE state='error'").get().n).toBe(16);
		for (let i = 0; i < 16; i++) stage(100 + i, 4 * 1024 * 1024);
		expect(() => stage(200, 1)).toThrow();
		expect(w.store.db.query("SELECT count(*) n FROM attachment_tombstones WHERE trashed_at IS NOT NULL").get().n).toBe(16);
	} finally { w.close(); }
});

test("D2 the real src/main.ts registers attachment-cleanup and cleans a deleted agent attachment", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "reverify-t9-gateway-")));
	const home = join(root, "zhome"), data = join(root, "data"), trashed = join(root, "trashed");
	for (const path of [home, data, trashed, join(home, "secrets")]) mkdirSync(path, { recursive: true });
	const seeded = new m.Store(data);
	seeded.createConversation("main", "fixture");
	seeded.createConversation("ac", "agent", "a1");
	const gate = { current: (_tx: unknown, s: any) => ({ convEpoch: 1, recipient: s.recipient, ownerActive: true }), original: () => null, inspect: () => undefined };
	const agentScope = { ownerPrincipal: "web:p", draftId: DRAFT, convId: "ac", convEpoch: 1, recipient: { kind: "agent", id: "a1", epoch: 1 } };
	const retired = job(seeded, gate, agentScope, 1, 5).attachmentId as string;
	seeded.attachments.retireRecipient("ac", "a1", () => seeded.setConversationHidden("ac", true));
	const folder = join(home, "attachments", retired);
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, "original"), "hello");
	seeded.close();
	const fakeTrash = join(root, "fake-trash.sh");
	writeFileSync(fakeTrash, `#!/bin/sh\nexec /bin/mv "$1" "${trashed}/"\n`);
	chmodSync(fakeTrash, 0o755);
	writeFileSync(join(home, "secrets", "omo-ws-token"), "token");
	const free = () => { const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const p = s.port; s.stop(true); return p; };
	const webPort = free(), appPort = free();
	const env = { PATH: process.env.PATH ?? "", TMPDIR: process.env.TMPDIR ?? "/tmp", LANG: "en_US.UTF-8", USER: process.env.USER ?? "", LOGNAME: process.env.LOGNAME ?? "", SHELL: process.env.SHELL ?? "",
		HOME: root, ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort), ZGW_DATA_DIR: data,
		ZGW_OMO_URL: "ws://127.0.0.1:9/none", ZGW_OMO_TOKEN_FILE: join(home, "secrets", "omo-ws-token"), ZGW_OMO_CWD: root, ZGW_OMO_SESSION_DIR: join(root, "sessions"), ZGW_OMO_PERMISSION_PRESET: "read-only",
		ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "", ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "", ZGW_NOTION_TOKEN_FILE: join(root, "no-notion"),
		ZGW_SCHEDULE_FILE: join(root, "schedule.json"), ZGW_TRASH_BIN: fakeTrash };
	const gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const stderr = new Response(gateway.stderr).text();
	try {
		const reader = gateway.stdout.getReader(), decoder = new TextDecoder();
		let seen = "";
		const listening = (async () => { while (!/zigmini-gateway listening/.test(seen)) { const { done, value } = await reader.read(); if (done) throw new Error(`gateway_exited ${(await stderr).slice(-800)}`); seen += decoder.decode(value); } })();
		let timer: ReturnType<typeof setTimeout> | undefined;
		await Promise.race([listening, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("gateway_start_deadline")), 40_000); })]).finally(() => clearTimeout(timer));
		const origin = `http://127.0.0.1:${webPort}`;
		const scan = await (await fetch(`${origin}/api/housekeeping`, { signal: AbortSignal.timeout(30_000) })).json() as any;
		const names = scan.collectors.map((c: any) => c.name);
		console.log("OBSERVED D2 attachment-cleanup registered", names.includes("attachment-cleanup"), "error", scan.collectors.find((c: any) => c.name === "attachment-cleanup")?.error ?? null);
		expect(names).toContain("attachment-cleanup");
		expect(JSON.stringify(scan)).toContain(retired);
		expect(existsSync(folder)).toBe(true);
		const clean = await fetch(`${origin}/api/housekeeping/clean`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ ids: [`attachment-cleanup:${retired}`] }), signal: AbortSignal.timeout(30_000) });
		const result = await clean.text();
		console.log("OBSERVED D2 clean", clean.status, result.replaceAll(root, "<root>").slice(0, 400));
		expect(clean.status).toBe(200);
		expect(existsSync(folder)).toBe(false);
		expect(existsSync(join(trashed, retired, "original"))).toBe(true);
		const again = await (await fetch(`${origin}/api/housekeeping`, { signal: AbortSignal.timeout(30_000) })).json() as any;
		expect(JSON.stringify(again)).not.toContain(retired);
	} finally {
		gateway.kill();
		await gateway.exited;
		renameSync(root, join(homedir(), ".Trash", `${basename(root)}-${Date.now()}`));
	}
}, 90_000);
