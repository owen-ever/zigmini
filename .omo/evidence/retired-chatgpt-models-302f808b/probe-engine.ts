// Bug 843: what a real engine lists for the ChatGPT subscription, and what it does with a saved choice of a model that is not in the list.
// Usage (from the repository root): bun .omo/evidence/retired-chatgpt-models-302f808b/probe-engine.ts <omo binary> <out.json>
// The engine runs in the isolated home of the contract harness with a made-up sign-in. Nothing reaches the network: PI_OFFLINE=1 and a
// sandbox that refuses port 443. The stored server list is the public catalog the server sent this Mac (ids only matter here).
import { appendFileSync, chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_MODEL, FAKE_PROVIDER, type Harness, type HarnessOptions, startHarness } from "../../../test/contract/harness.ts";

const [binary, out] = Bun.argv.slice(2);
if (binary === undefined || out === undefined) throw new Error("usage: probe-engine.ts <omo binary> <out.json>");
const CHATGPT = "chatgpt-subscription";
const RETIRED = ["gpt-5.5", "gpt-5.3-codex-spark"] as const;

const work = mkdtempSync(join(tmpdir(), "zgw-retired-models-"));
const omoBin = join(work, "omo");
writeFileSync(omoBin, `#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound (remote tcp "*:443"))' '${binary}' "$@"\n`);
chmodSync(omoBin, 0o755);

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const access = `${part({ alg: "none" })}.${part({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-probe" } })}.sig`;
const auth = JSON.stringify({
	fake: { type: "api_key", key: "canonical-key" },
	openai: { type: "api_key", key: "probe-key" },
	[CHATGPT]: { type: "oauth", access, refresh: "probe-refresh", expires: Date.now() + 86_400_000, accountId: "acct-probe" },
});
const stored = JSON.parse(readFileSync(join(homedir(), ".omo/agent/models-store.json"), "utf8")) as Record<string, { models: { id: string }[] }>;
const serverList = { [CHATGPT]: { ...stored[CHATGPT], checkedAt: Date.now() }, openai: { ...stored.openai, checkedAt: Date.now() } };

interface Model { readonly provider: string; readonly id: string }
interface Opened { readonly sessionId: string; readonly state?: { readonly model?: Model } }
const named = (model: Model | undefined | null) => model ? `${model.provider}/${model.id}` : null;
const options = (files: Record<string, string>): HarnessOptions => ({
	omoBin, inheritedEnv: { ...process.env, PI_OFFLINE: "1" }, evidenceDir: `${out}.sessions`,
	agentFiles: { "auth.json": auth, "models-store.json": JSON.stringify(serverList), ...files },
});
const failure = async (run: Promise<unknown>) => run.then(() => null, (error: Error) => error.message);
const notes = (h: Harness, from: number, sessionId: string) => h.events.slice(from).filter((event) => event.sessionId === sessionId)
	.filter((event) => /notice|warning|error|diagnostic|fallback/i.test(event.type)).map(({ type, message, code, kind }) => ({ type, kind, code, message }));

async function answers(h: Harness, sessionId: string): Promise<string | null> {
	const from = h.events.length;
	const refused = await failure(h.omo.command("prompt", { sessionId, message: "hello" }));
	if (refused !== null) return refused;
	await h.waitForEvent("idle", (event) => event.type === "agent_idle" && event.sessionId === sessionId && h.events.indexOf(event) >= from, 60_000);
	return JSON.stringify(h.events.slice(from).find((event) => event.type === "agent_end" && event.sessionId === sessionId) ?? {}).match(/"errorMessage":"([^"]{0,200})/)?.[1] ?? "answered";
}

async function lists() {
	const h = await startHarness(options({}));
	try {
		const { sessionId } = await h.omo.command<Opened>("open_session", { sessionPath: join(h.sessionDir, "list.jsonl"), cwd: h.workDir, kind: "interactive" });
		const { models } = await h.omo.command<{ models: Model[] }>("get_available_models", { sessionId });
		const of = (provider: string) => models.filter((model) => model.provider === provider).map((model) => model.id);
		const saved: Record<string, unknown> = {};
		for (const id of RETIRED) {
			// A session that answered once and then was switched to the model.
			const path = join(h.sessionDir, `saved-${id}.jsonl`);
			const first = await h.omo.command<Opened>("open_session", { sessionPath: path, cwd: h.workDir, kind: "interactive", provider: FAKE_PROVIDER, modelId: FAKE_MODEL });
			const before = await answers(h, first.sessionId);
			await h.omo.command("close_session", { sessionId: first.sessionId });
			const last = JSON.parse(readFileSync(path, "utf8").trim().split("\n").at(-1)!) as { id: string };
			appendFileSync(path, `${JSON.stringify({ type: "model_change", id: "probe843", parentId: last.id, timestamp: new Date().toISOString(), provider: CHATGPT, modelId: id })}\n`);
			const from = h.events.length;
			// The gateway sends its saved model with every open.
			const again = await h.omo.command<Opened>("open_session", { sessionPath: path, cwd: h.workDir, kind: "interactive", provider: CHATGPT, modelId: id });
			const model = named((await h.omo.command<{ model?: Model }>("get_state", { sessionId: again.sessionId })).model);
			saved[id] = {
				before, reopened: model, notes: notes(h, from, again.sessionId), switchAway: await failure(h.omo.command("set_model", { sessionId: again.sessionId, provider: FAKE_PROVIDER, modelId: FAKE_MODEL })), turnAfterSwitch: await answers(h, again.sessionId),
				newSessionWithIt: await failure(h.omo.command("open_session", { sessionPath: join(h.sessionDir, `new-${id}.jsonl`), cwd: h.workDir, kind: "interactive", provider: CHATGPT, modelId: id })),
				switchToIt: await failure(h.omo.command("set_model", { sessionId, provider: CHATGPT, modelId: id })),
			};
		}
		return { chatgpt: of(CHATGPT), openai: of("openai"), saved };
	} finally {
		await h.stop();
	}
}

/** The engine's own settings name the model as the default of new sessions. */
async function asDefault() {
	const h = await startHarness(options({ "settings.json": JSON.stringify({ defaultProvider: CHATGPT, defaultModel: "gpt-5.5", permissionPreset: "read-only", disabledBuiltinExtensions: ["mcp"] }) }));
	try {
		const { sessionId } = await h.omo.command<Opened>("open_session", { sessionPath: join(h.sessionDir, "default.jsonl"), cwd: h.workDir, kind: "interactive" });
		return named((await h.omo.command<{ model?: Model }>("get_state", { sessionId })).model);
	} finally {
		await h.stop();
	}
}

try {
	const result = { server: serverList[CHATGPT]!.models!.map((model) => model.id), ...await lists(), newSessionWithDefault: await asDefault() };
	writeFileSync(out, `${JSON.stringify(result, null, "\t")}\n`);
	console.log(`PROBE ${JSON.stringify(result)}`);
} finally {
	rmSync(work, { recursive: true, force: true });
}
