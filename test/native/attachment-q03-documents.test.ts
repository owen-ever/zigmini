import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { pdf, releaseCorpus } from "../fixtures/attachments/runtime/scenarios.ts";
import { createQ03Relay } from "../fixtures/attachments/runtime/live-q03-relay.ts";
import { RuntimeWorld, sha } from "../fixtures/attachments/runtime/world.ts";

test("Q03 isolated subscription gateway prepares all three synthetic PDFs without a model call", async () => {
	const candidate = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!candidate) throw new Error("candidate_engine_required");
	const actualHome = homedir();
	const oldHome = process.env.HOME;
	const oldTemp = process.env.TMPDIR;
	const root = realpathSync(mkdtempSync("/tmp/q3-doc-"));
	const home = join(root, "h");
	const temp = join(home, "t");
	const engine = join(root, "engine");
	const authPath = join(root, "synthetic-auth.json");
	let relay: ReturnType<typeof createQ03Relay> | undefined;
	let world: RuntimeWorld | undefined;
	let attempted = false;
	let stopped = false;
	try {
		mkdirSync(join(home, ".Trash"), { recursive: true });
		mkdirSync(temp);
		const now = Date.now();
		writeFileSync(authPath, JSON.stringify({ "anthropic-subscription": {
			type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
			expires: 4_102_444_800_000,
			accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 3_600_000 }],
		} }));
		relay = createQ03Relay(async () => { throw new Error("unexpected_model_call"); }, "synthetic-access");
		cpSync(candidate, engine, { recursive: true, verbatimSymlinks: true });
		process.env.HOME = home;
		process.env.TMPDIR = temp;
		attempted = true;
		world = await RuntimeWorld.start("pages", { q03: { candidateRoot: engine, authPath, relayOrigin: relay.origin, protectedHome: actualHome } });
		const modelResponse = await fetch(`${world.server.webUrl}/api/model`, { signal: AbortSignal.timeout(20_000) });
		expect(modelResponse.status).toBe(200);
		const model = await modelResponse.json();
		expect(model.current?.provider).toBe("anthropic-subscription");
		expect(model.current?.id).toBe("claude-opus-5-5");
		await world.open("main", world.draft());
		await world.web.connect();
		const draft = world.draft();
		for (const [label, source] of [["fourPage", "all"], ["mixed", "mixed"], ["rotated", "rotated"]] as const) {
			const bytes = await pdf(source);
			world.files.file(`${label}.pdf`, bytes);
			const picked = await world.pick("main", draft, `${label}.pdf`);
			const state = await world.settled(picked.attachmentId);
			expect(state.state).toBe("ready");
			expect(state.readMode).toBe("pages");
			expect(state.sha256).toBe(sha(bytes));
		}
		expect(relay.used).toBe(0);
	} finally {
		try {
			if (world) { await world.stop(); stopped = true; }
			else if (!attempted) stopped = true;
		} finally {
			try { releaseCorpus(); }
			finally {
				relay?.close();
				if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
				if (oldTemp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = oldTemp;
				if (stopped) renameSync(root, join(actualHome, ".Trash", `${basename(root)}-${Date.now()}`));
			}
		}
	}
}, 180_000);
