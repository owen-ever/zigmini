import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { runConfiguredQ03 } from "../fixtures/attachments/runtime/live-q03.ts";
import { ledger } from "../fixtures/attachments/runtime/world.ts";

function strings(value: unknown): string[] {
	const pending = [value], found: string[] = [];
	while (pending.length) {
		const item = pending.pop();
		if (typeof item === "string") found.push(item);
		else if (Array.isArray(item)) for (const entry of item) pending.push(entry);
		else if (item !== null && typeof item === "object") for (const entry of Object.values(item)) pending.push(entry);
	}
	return found;
}

function frames(blocks: readonly { name: string; input: Record<string, string> }[] | string): Response {
	const events: { type: string; [key: string]: unknown }[] = [
		{ type: "message_start", message: { id: "synthetic", type: "message", role: "assistant",
			model: "claude-opus-5-5", content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } },
	];
	if (typeof blocks === "string") {
		events.push({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
		events.push({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: blocks } });
		events.push({ type: "content_block_stop", index: 0 });
	} else {
		for (const [index, block] of blocks.entries()) {
			events.push({ type: "content_block_start", index,
				content_block: { type: "tool_use", id: `toolu_synthetic_${index}`, name: block.name, input: {} } });
			events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
			events.push({ type: "content_block_stop", index });
		}
	}
	events.push({ type: "message_delta", delta: { stop_reason: typeof blocks === "string" ? "end_turn" : "tool_use", stop_sequence: null }, usage: { output_tokens: 1 } });
	events.push({ type: "message_stop" });
	return new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), {
		headers: { "content-type": "text/event-stream" },
	});
}

test("Q03 configured gateway never labels synthetic provider answers as live proof", async () => {
	const candidateRoot = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!candidateRoot) throw new Error("candidate_engine_required");
	const home = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-offline-success-")));
	const authPath = join(temp, "synthetic-auth.json");
	const now = Date.now();
	const syntheticAccess = `q03-synthetic-${crypto.randomUUID()}`;
	const syntheticRefresh = `q03-synthetic-refresh-${crypto.randomUUID()}`;
	let requests = 0;
	let fourPage = "";
	let attachmentIds: string[] = [];
	let toolSteps = 0;
	const resourceMark = ledger.resources.length;
	try {
		writeFileSync(authPath, JSON.stringify({ "anthropic-subscription": {
			type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
			expires: 4_102_444_800_000,
			accounts: [{ name: "one", access: syntheticAccess, refresh: syntheticRefresh, expires: now + 3_600_000 }],
		} }));
		const result = await runConfiguredQ03({
			candidateRoot, authPath,
			hostNetworkSandbox: process.env.ATTACHMENT_Q03_HOST_SANDBOX === "1",
			offlineTransport: async (_url, init) => {
				requests += 1;
				const body: unknown = await new Request("http://127.0.0.1/local", init).json();
				const all = strings(body);
				const metadata = all.map((value) => /\[첨부 문서:[^\n]*\n(\[.*\])\n/.exec(value)?.[1]).find(Boolean);
				if (metadata && attachmentIds.length === 0) {
					const rows: unknown = JSON.parse(metadata);
					if (!Array.isArray(rows)) throw new Error("synthetic_metadata_invalid");
					const id = (name: string) => {
						const row = rows.find((item: unknown) => item !== null && typeof item === "object" &&
							Reflect.get(item, "name") === name);
						const value = row && Reflect.get(row, "attachmentId");
						if (typeof value !== "string") throw new Error("synthetic_attachment_missing");
						return value;
					};
					fourPage = id("fourPage.pdf");
					attachmentIds = [fourPage, id("mixed.pdf"), id("rotated.pdf")];
				}
				const tools = body !== null && typeof body === "object" ? Reflect.get(body, "tools") : undefined;
				const schemaNames: string[] = Array.isArray(tools) ? tools.flatMap((entry) => {
					const name = entry !== null && typeof entry === "object" ? Reflect.get(entry, "name") : undefined;
					return typeof name === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(name) ? [name] : [];
				}) : [];
				const messages = body !== null && typeof body === "object" ? Reflect.get(body, "messages") : undefined;
				const roles = Array.isArray(messages) ? messages.map((message) => {
					const role = message !== null && typeof message === "object" ? Reflect.get(message, "role") : undefined;
					return typeof role === "string" && ["user", "assistant", "system", "tool", "developer"].includes(role) ? role : "other";
				}) : [];
				const tool = schemaNames.find((name) => name.endsWith("__zgw_attachment_read"));
				const builtinCount = schemaNames.filter((name) => !name.startsWith("mcp__")).length;
				const disallowedCount = schemaNames.filter((name) => name !== "mcp__custom-tools__zgw_attachment_read").length;
				const maxTokens = body !== null && typeof body === "object" ? Reflect.get(body, "max_tokens") : undefined;
				console.error("Q03_OFFLINE_REQUEST_SHAPE", JSON.stringify({
					request: requests, observedAt: Date.now(), toolCount: Array.isArray(tools) ? tools.length : null, roles,
					attachmentTool: tool !== undefined, toolSearch: schemaNames.includes("ToolSearch"),
					toolSearchMentioned: all.some((value) => /toolsearch|tool_search/i.test(value)),
					maxTokens: typeof maxTokens === "number" ? maxTokens : null, builtinCount, disallowedCount,
					containsAttachmentMetadata: metadata !== undefined,
				}));
				if (Array.isArray(tools) && (schemaNames.length !== tools.length || disallowedCount !== 0)) {
					throw new Error("synthetic_unapproved_tool_offered");
				}
				if (!tool) return frames("OFFLINE_NO_TOOLS");
				if (toolSteps === 0) {
					if (attachmentIds.length !== 3) throw new Error("synthetic_metadata_missing");
					toolSteps += 1;
					return frames(attachmentIds.map((attachmentId) => ({
						name: tool, input: { attachmentId, view: "pages" },
					})));
				}
				if (toolSteps === 1) {
					let cursor = "";
					for (const value of all) {
						const first = value.split("\n")[0];
						if (!first) continue;
						try {
							const data: unknown = JSON.parse(first);
							if (data !== null && typeof data === "object" && Reflect.get(data, "attachmentId") === fourPage &&
								typeof Reflect.get(data, "nextCursor") === "string") cursor = String(Reflect.get(data, "nextCursor"));
						} catch (error) { if (!(error instanceof SyntaxError)) throw error; continue; }
					}
					if (!cursor) throw new Error("synthetic_cursor_missing");
					toolSteps += 1;
					return frames([{ name: tool, input: { attachmentId: fourPage, view: "pages", cursor } }]);
				}
				return frames(JSON.stringify({
					fourPage: ["NATIVE ORCHID 742", "BLUE ORCHID SEVEN", "NATIVE HEADER 829"],
					mixed: ["NATIVE HEADER 829", "BLUE ORCHID SEVEN"], rotated: ["BLUE ORCHID SEVEN"],
				}));
			},
		});
		expect(result.status).toBe("unexercised");
		expect(result.proof.coverage).toEqual({ documents: 3, pages: 6 });
		expect(requests).toBe(3);
		expect(ledger.resources.slice(resourceMark).find((resource) => resource.kind === "q03-root")?.state).toBe("trashed");
	} catch (error) {
		console.error("Q03_OFFLINE_REQUESTS", requests);
		console.error("Q03_OFFLINE_ROOT", JSON.stringify(
			ledger.resources.slice(resourceMark).filter((resource) => resource.kind === "q03-root"),
		));
		console.error("Q03_OFFLINE_COUNTS", JSON.stringify(
			ledger.resources.slice(resourceMark).filter((resource) =>
				resource.kind === "q03-native-counts" || resource.kind === "q03-relay-counts"),
		));
		console.error("Q03_OFFLINE_SDK_SHAPES", JSON.stringify(
			ledger.resources.slice(resourceMark).filter((resource) => resource.kind === "q03-sdk-shape").map((resource) => resource.state),
		));
		throw error;
	} finally {
		const owned = ledger.resources.slice(resourceMark).find((resource) => resource.kind === "q03-root" &&
			["retained-credential-written", "retained-credential-scan-failed"].includes(resource.state));
		if (owned?.path) {
			const path = realpathSync(owned.path);
			if (!path.startsWith(`${realpathSync("/tmp")}/q3-live-`)) throw new Error("invalid_owned_root");
			renameSync(path, join(home, ".Trash", `${basename(path)}-${Date.now()}`));
		}
		renameSync(temp, join(home, ".Trash", `${basename(temp)}-${Date.now()}`));
	}
}, 180_000);
