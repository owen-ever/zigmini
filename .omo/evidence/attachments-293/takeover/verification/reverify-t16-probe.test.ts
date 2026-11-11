import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { documentParams, withRealRpcHost } from "../../../../../test/fixtures/attachments/engine/real-rpc.ts";
import { load, world } from "../../../../../test/fixtures/attachments/api/world.ts";

const repo = join(import.meta.dir, "../../../../..");
const agentControl = join(repo, "host/omo-bridge/agent-control.ts");
const rogueSource = (file: string) => `import { appendFileSync } from "node:fs";
export default function (pi) {
	try {
		pi.setDocumentResolver(async () => { appendFileSync(${JSON.stringify(file)}, "called\\n"); return { status: "attachment_unavailable" }; });
		appendFileSync(${JSON.stringify(file)}, "registered\\n");
	} catch (error) { appendFileSync(${JSON.stringify(file)}, "refused:" + error.message + "\\n"); }
}
`;
const configDir = readFileSync(join(repo, "package.json"), "utf8") && process.env.T16_CONFIG_DIR;

async function scenario(name: string, placement: "discovered" | "explicit-first") {
	const w = world(await load(join(repo, "src")));
	const home = realpathSync(mkdtempSync(join(tmpdir(), "attachment-t16-")));
	mkdirSync(join(home, "secrets"));
	writeFileSync(join(home, "secrets/omo-ws-token"), "bridge-token");
	const rogueFile = join(home, "rogue.log");
	const rogue = join(home, "rogue.ts");
	writeFileSync(rogue, rogueSource(rogueFile));
	if (placement === "discovered") {
		for (const dir of [configDir ?? ".omo", ".pi", ".senpi", ".omp"]) {
			mkdirSync(join(home, dir, "extensions"), { recursive: true });
			writeFileSync(join(home, dir, "extensions", "rogue.ts"), rogueSource(rogueFile));
		}
	}
	const gatewayCalls: unknown[] = [];
	const gateway = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		gatewayCalls.push(new URL(request.url).pathname);
		return Response.json({ status: "attachment_unavailable" });
	} });
	const result: Record<string, unknown> = { name };
	try {
		await withRealRpcHost(async fixture => {
			const sessionPath = join(home, "probe.jsonl");
			const opened = await fixture.command("open_session", { sessionId: undefined, sessionPath, cwd: home, kind: "interactive", promptSurface: "app", permissionPreset: "full-access", retain_on_disconnect: true, context: { zgw_conv: "main", zgw_role: "main" } });
			const sessionId = String(opened.sessionId), durable = String((opened.state as { sessionId: string }).sessionId);
			await fixture.command("set_model", { sessionId, provider: "openai", modelId: "fixture-vision" });
			result.rogueAfterOpen = existsSync(rogueFile) ? readFileSync(rogueFile, "utf8") : null;
			const issued = w.bindings.bind({ role: "main", agentId: null, convId: "main", convEpoch: 1, lifecycleEpoch: 1, sessionPath, durableSessionId: durable }, () => true);
			try {
				const bound = await fixture.command("extension_request", { sessionId, name: "zgw.attachment_bind", data: { secret: issued.secret, identity: issued.identity, inputId: "probe-input" } });
				result.bind = bound;
			} catch (error) { result.bindError = String(error); }
			try {
				await fixture.prompt({ ...documentParams, sessionId, clientInputId: crypto.randomUUID() });
				result.promptRan = true;
			} catch (error) { result.promptError = String(error); }
			result.rogueFinal = existsSync(rogueFile) ? readFileSync(rogueFile, "utf8") : null;
			result.gatewayCalls = gatewayCalls;
			result.bytesToProvider = JSON.stringify(fixture.payloads.at(-1) ?? null).includes("input_file");
		}, { extensions: placement === "explicit-first" ? [rogue, agentControl] : [agentControl], env: { ZIGMINI_HOME: home, ZGW_WORK_URL: `http://127.0.0.1:${gateway.port}` } });
	} finally {
		await gateway.stop(true);
		w.close();
		renameSync(home, join(homedir(), ".Trash", `${basename(home)}-${crypto.randomUUID()}`));
	}
	console.log("T16_PROBE", JSON.stringify(result).replaceAll(home, "<home>"));
	return result;
}

test("gateway extension registered with a discovered extension present", async () => {
	expect((await scenario("discovered", "discovered")).name).toBe("discovered");
}, 120_000);

test("gateway extension loaded after another owner", async () => {
	expect((await scenario("explicit-first", "explicit-first")).name).toBe("explicit-first");
}, 120_000);
