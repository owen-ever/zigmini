import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { DRAFT } from "../../../../../test/fixtures/attachments/api/world.ts";
import { lifecycleModules } from "../../../../../test/unit/attachment-lifecycle.guards.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const ROOT = resolve(import.meta.dir, "../../../../..");
const m: any = await lifecycleModules(join(ROOT, "src"));

test("D2 the real src/main.ts registers attachment-cleanup and cleans a deleted agent attachment", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "reverify-t9-gateway-")));
	const home = join(root, "zhome"), data = join(root, "data"), trashed = join(root, "trashed");
	for (const path of [home, data, trashed, join(home, "secrets")]) mkdirSync(path, { recursive: true });
	const seeded = new m.Store(data);
	seeded.createConversation("main", "fixture");
	seeded.createConversation("ac", "agent", "a1");
	const gate = { current: (_tx: unknown, s: any) => ({ convEpoch: 1, recipient: s.recipient, ownerActive: true }), original: () => null, inspect: () => undefined };
	const scope = { ownerPrincipal: "web:p", draftId: DRAFT, convId: "ac", convEpoch: 1, recipient: { kind: "agent", id: "a1", epoch: 1 } };
	const retired = seeded.attachments.select({ scope, operationId: "dddddddd-0000-4000-8000-000000000001", entryIdentity: { n: 1 }, sourceIdentity: { n: 1 }, name: "1.txt", format: "txt", bytes: 5, jobGeneration: crypto.randomUUID() }, gate).attachmentId as string;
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
		const report = async () => await (await fetch(`${origin}/api/housekeeping`, { signal: AbortSignal.timeout(30_000) })).json() as any;
		const scan = await report();
		const collector = scan.roles.gc.collectors.find((c: any) => c.name === "attachment-cleanup");
		console.log("OBSERVED D2 attachment-cleanup collector", JSON.stringify({ registered: !!collector, confirmation: collector?.confirmation, reversibility: collector?.reversibility, error: collector?.error ?? null, count: scan.roles.gc.counts["attachment-cleanup"] }));
		expect(collector?.confirmation).toBe("operator");
		expect(collector?.error ?? null).toBe(null);
		expect(scan.roles.gc.candidates.map((c: any) => c.id)).toContain(`attachment-cleanup:${retired}`);
		expect(existsSync(folder)).toBe(true);
		const clean = await fetch(`${origin}/api/housekeeping/clean`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ ids: [`attachment-cleanup:${retired}`] }), signal: AbortSignal.timeout(30_000) });
		const result = await clean.text();
		console.log("OBSERVED D2 clean", clean.status, result.replaceAll(root, "<root>").slice(0, 400));
		expect(clean.status).toBe(200);
		expect(existsSync(folder)).toBe(false);
		expect(existsSync(join(trashed, retired, "original"))).toBe(true);
		expect((await report()).roles.gc.candidates.map((c: any) => c.id)).not.toContain(`attachment-cleanup:${retired}`);
	} finally {
		gateway.kill();
		await gateway.exited;
		renameSync(root, join(homedir(), ".Trash", `${basename(root)}-${Date.now()}`));
	}
}, 90_000);
