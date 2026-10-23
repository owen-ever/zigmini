import { basename, resolve, join } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxSocket } from "../test/fixtures/inbox-server.ts";
import { nativeTurnStats } from "../src/turn-stats.ts";
import { assistantMetadata } from "../test/fixtures/compaction-live-boundaries.ts";
import { candidateExecutable, manifestOf, verifyHashes } from "../src/engine/install.ts";
import { sha256 } from "../test/fixtures/engine-compaction-package-provenance.ts";

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== "--live" || !/^[1234]$/.test(args[3] ?? "")) {
	throw new Error("usage: bun scripts/check-turn-stats.ts --live <candidate-root> <shared-auth-file> <attempt:1..4>");
}
const candidate = resolve(args[1] ?? "");
const sharedAuth = resolve(args[2] ?? "");
const patchDir = resolve("host/omo-check/patches");
const manifest = manifestOf("5.1.35", patchDir);
if (basename(candidate) !== "5.1.35-zgw.8" || manifest?.revision !== 8 ||
	!manifest.patches.includes("omo-5.1.35-turn-stats.patch")) throw new Error("tps_candidate_binding_invalid");
verifyHashes(candidate, manifest, "patchedSha256");
const executable = candidateExecutable(candidate);
const output = resolve(".omo/evidence/turn-stats-183/live-provider");
mkdirSync(output, { recursive: true });
const attempt = Number(args[3]);
const receipt = join(output, `attempt-${attempt}.json`);
if (attempt > 1 && !existsSync(join(output, `attempt-${attempt - 1}.json`))) throw new Error("live_attempt_sequence_invalid");
const report: Record<string, unknown> = {
	attempt, maximumAttempts: 4, maxSeconds: 120, maxOutputTokens: 512,
	status: "reserved", stage: "startup", provider: "anthropic-subscription", promptSurface: "app",
	candidate: "5.1.35-zgw.8", manifestFiles: manifest.files.length,
	manifestSha256: sha256(readFileSync(join(patchDir, "omo-5.1.35-gateway-port.manifest.json"))),
};
writeFileSync(receipt, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
let server: Awaited<ReturnType<typeof startInboxServer>> | undefined;
const sockets: InboxSocket[] = [];
try {
server = await startInboxServer({
	omoBin: executable,
	modelFixture: new URL("../test/fixtures/turn-stats-model.ts", import.meta.url).pathname,
	extensions: [new URL("../test/fixtures/turn-stats-live-provider.ts", import.meta.url).pathname],
	prepare: (harness) => {
		mkdirSync(join(harness.workDir, ".omo"), { recursive: true });
		writeFileSync(join(harness.workDir, ".omo", "omo.json"), JSON.stringify({ memory: { enabled: false } }));
		const settingsPath = join(harness.agentDir, "settings.json");
		const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
		writeFileSync(settingsPath, JSON.stringify({
			...settings, disabledBuiltinExtensions: [...settings.disabledBuiltinExtensions, "claude-sdk-oauth"],
		}));
		report.disabledBuiltinExtensions = ["claude-sdk-oauth"];
	},
	inheritedEnv: {
		PATH: process.env.PATH, HOME: process.env.HOME, USER: process.env.USER, LOGNAME: process.env.LOGNAME,
		TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8",
		ZGW_TPS_LIVE: "1", ZGW_TPS_CANDIDATE: candidate, ZGW_TPS_SHARED_AUTH: sharedAuth,
		SENPI_CLAUDE_SDK_OAUTH_ENABLED: "true", SENPI_CLAUDE_SDK_OAUTH_TOKEN_INJECTION: "oauth-slots",
		SENPI_CLAUDE_SDK_OAUTH_SYSTEM_PROMPT_MODE: "full", SENPI_CLAUDE_SDK_OAUTH_SETTING_SOURCES: "",
		SENPI_CLAUDE_SDK_OAUTH_RESUME: "off", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
	},
});
	const sessionId = server.mainSessionId;
	if (!sessionId) throw new Error("probe_main_session_missing");
	report.stage = "model-selection";
	const attached = await server.harness.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: server.mainPath, cwd: server.harness.workDir, retain_on_disconnect: true, auto_title: false,
		promptSurface: "app", retryFallback: { modelFallback: false, fallbackChains: {} },
	});
	const available = await server.harness.omo.command<{ models: { provider: string; id: string }[] }>("get_available_models", { sessionId: attached.sessionId });
	const model = available.models.filter((entry) => entry.provider === "anthropic-subscription" && entry.id.startsWith("claude-haiku"))
		.sort((left, right) => right.id.localeCompare(left.id, "en", { numeric: true }))[0];
	if (!model) throw new Error("authenticated_subscription_model_unavailable");
	report.model = model.id;
	await server.harness.omo.command("set_model", { sessionId: attached.sessionId, provider: model.provider, modelId: model.id });
	await server.harness.omo.command("set_auto_compaction", { sessionId: attached.sessionId, enabled: false });
	await server.harness.omo.command("set_auto_retry", { sessionId: attached.sessionId, enabled: false });
	await server.harness.omo.command("set_thinking_level", { sessionId: attached.sessionId, level: "off" });
	const web = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`);
	sockets.push(web);
	const mark = server.rpcEvents.length;
	const finalMessage = server.waitRpc("live final assistant", (event) => event.type === "message_end" &&
		event.sessionId === sessionId && typeof event.message === "object" && event.message !== null &&
		"role" in event.message && event.message.role === "assistant", mark, 120_000).then((event) => {
			if (typeof event.message === "object" && event.message !== null) {
				report.assistant = assistantMetadata(event.message);
				if ("errorMessage" in event.message && typeof event.message.errorMessage === "string") {
					report.authenticationDetail = {
						http401: /\b401\b/.test(event.message.errorMessage),
						noManagedAccounts: /No Anthropic Subscription accounts configured/i.test(event.message.errorMessage),
						allAccountsBlocked: /All Anthropic Subscription accounts are blocked/i.test(event.message.errorMessage),
						expired: /token.*expired/i.test(event.message.errorMessage),
					};
				}
				if (!("provider" in event.message) || event.message.provider !== model.provider) throw new Error("live_provider_changed");
				if ("usage" in event.message && typeof event.message.usage === "object" && event.message.usage !== null &&
					"output" in event.message.usage && typeof event.message.usage.output === "number") {
					report.outputTokens = event.message.usage.output;
					if (event.message.usage.output > 512) throw new Error("live_output_budget_exceeded");
				}
				if ("stopReason" in event.message && !["stop", "length"].includes(String(event.message.stopReason))) {
					throw new Error("live_assistant_not_normal_stop");
				}
			}
		});
	const measured = server.waitRpc("live engine statistics", (event) => event.type === "extension_event" &&
		event.name === "zgw.turn_stats" && event.sessionId === sessionId, mark, 120_000);
	const budget = server.waitRpc("live request boundary budget", (event) => event.type === "extension_event" &&
		event.name === "zgw.tps_probe_budget" && event.sessionId === sessionId, mark, 120_000).then((event) => {
			report.boundary = event.data;
			return event;
		});
	const displayed = web.wait((event) => event.type === "message.stats", web.events.length, 120_000);
	const ownedStream = server.waitRpc("probe stream ownership", (event) => event.type === "extension_event" &&
		event.name === "zgw.tps_probe_stream" && event.sessionId === sessionId, mark, 120_000).then((event) => {
			report.streamOwnership = event.data;
			return event;
		});
	const authStore = server.waitRpc("probe native auth store", (event) => event.type === "extension_event" &&
		event.name === "zgw.tps_probe_auth_store" && event.sessionId === sessionId, mark, 120_000).then((event) => {
			report.authStore = event.data;
			return event;
		});
		report.stage = "generation";
		web.socket.send(JSON.stringify({
			type: "input.text", conv: "main",
			data: { text: "This is an isolated display test. Do not use tools. Write seven short numbered sentences about keeping a desk tidy. Use English and at most 100 words." },
		}));
		const [raw, boundary, event] = await Promise.all([measured, budget, displayed, finalMessage, ownedStream, authStore]);
		const stats = nativeTurnStats(raw.data);
		if (!stats || typeof event.data !== "object" || event.data === null || !("stats" in event.data) ||
			JSON.stringify(event.data.stats) !== JSON.stringify(stats.stats)) throw new Error("live_stats_transport_mismatch");
		const genericTpsNotify = server.rpcEvents.slice(mark).some((item) => item.type === "extension_ui_request" &&
			item.method === "notify" && JSON.stringify(item).includes("TPS"));
		if (genericTpsNotify) throw new Error("live_tps_notify_leak");
		Object.assign(report, {
			status: "passed", stage: "verified",
			provider: model.provider, model: model.id, calls: 1, boundary: boundary.data,
			stats: stats.stats, structuredRpc: true, storedGatewayEvent: event.type,
			messageSeq: typeof event.data === "object" && "messageSeq" in event.data ? event.data.messageSeq : null,
			genericTpsNotify,
		});
		console.log("TPS_LIVE_PASS calls=1 maxOutputTokens=512");
} catch (error) {
	report.status = "failed";
	report.failure = assistantMetadata({ errorMessage: error instanceof Error ? error.message : "" });
	process.exitCode = 1;
	console.error("TPS_LIVE_FAIL see finite diagnostic receipt");
} finally {
	try {
		if (server) await cleanupInbox(server, sockets);
		report.cleaned = true;
	} catch (error) {
		report.cleaned = false;
		report.cleanupFailure = assistantMetadata({ errorMessage: error instanceof Error ? error.message : "" });
		process.exitCode = 1;
		console.error("TPS_LIVE_CLEANUP_FAIL");
	} finally {
		writeFileSync(receipt, `${JSON.stringify(report, null, 2)}\n`);
	}
}
