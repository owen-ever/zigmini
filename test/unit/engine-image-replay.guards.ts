import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

/**
 * Engine patch omo-5.1.35-image-replay.patch: a cold-seed replay (every model call of a gateway session) re-sent the
 * user's earlier uploads, so Claude Code saved each one as a new images/N.png and the model read it as a new attachment.
 */
export const PATCH = "host/omo-check/patches/omo-5.1.35-image-replay.patch";
export const FILE = "@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/cold-seed-images.js";

type Block = { type: string; text?: string; data?: string; mimeType?: string };
type Message = { role: string; content: string | Block[]; toolName?: string; toolCallId?: string };
export interface Modules {
	readonly replay: (history: Message[], sdkToolName: (name: string) => string, options?: { inProgressTurn?: boolean }) => Map<number, Block[]>;
}

const PNG = Buffer.from("fixture-png-bytes").toString("base64");
const OTHER = Buffer.from("other-png-bytes").toString("base64");
const image = (data = PNG): Block => ({ type: "image", data, mimeType: "image/png" });
const user = (...content: Block[]): Message => ({ role: "user", content });
const assistant = (text = "answer"): Message => ({ role: "assistant", content: [{ type: "text", text }] });
const tool = (...content: Block[]): Message => ({ role: "toolResult", toolName: "read", toolCallId: "call-1", content });
const images = (blocks: Block[] | undefined) => (blocks ?? []).filter((block) => block.type === "image").length;
const texts = (blocks: Block[] | undefined) => (blocks ?? []).filter((block) => block.type === "text").map((block) => block.text ?? "");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an answered user upload is not re-sent to the model", run: ({ replay }) => {
		const out = replay([user({ type: "text", text: "see" }, image()), assistant(), user({ type: "text", text: "next" })], (n) => n);
		strictEqual(images(out.get(0)), 0);
		strictEqual(texts(out.get(0)).some((text) => text.includes("not attached again")), true);
	} },
	{ name: "the upload of the turn in progress stays attached during that turn's tool calls", run: ({ replay }) => {
		const out = replay([user(image()), assistant("tool call"), tool({ type: "text", text: "ok" })], (n) => n, { inProgressTurn: true });
		strictEqual(images(out.get(0)), 1);
	} },
	{ name: "an upload not yet answered stays attached", run: ({ replay }) => {
		const out = replay([user(image())], (n) => n);
		strictEqual(images(out.get(0)), 1);
	} },
	{ name: "an answered tool image keeps the tool note", run: ({ replay }) => {
		const out = replay([user({ type: "text", text: "read" }), tool(image(OTHER)), assistant(), user({ type: "text", text: "q" })], (n) => n);
		strictEqual(images(out.get(1)), 0);
		strictEqual(texts(out.get(1)).some((text) => text.includes("returned earlier by the read tool")), true);
	} },
	{ name: "a later turn re-sends no earlier image at all", run: ({ replay }) => {
		const out = replay([user(image()), assistant(), user(image(OTHER)), assistant(), user({ type: "text", text: "q" })], (n) => n);
		deepStrictEqual([images(out.get(0)), images(out.get(2))], [0, 0]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+    return occurrence.answered;", lines: 0 },
	{ file: PATCH, anchor: "+        else if (occurrence.answered", lines: 2 },
];

/** Applies the repo's patch to the pristine fixture with the gateway's own patcher and imports the result. */
export const load = async (src: string, root: string): Promise<Modules> => {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const fixtures = join(root, "test/fixtures/engine");
	const changes: Map<string, string> = applyPatch(readFileSync(join(root, PATCH), "utf8"), (path: string) => {
		if (path !== FILE) throw new Error(`unexpected_patch_path:${path}`);
		return readFileSync(join(fixtures, "cold-seed-images.pristine.js"), "utf8");
	});
	const dir = mkdtempSync(join(tmpdir(), "zgw-image-replay-"));
	try {
		writeFileSync(join(dir, "cold-seed-images.js"), changes.get(FILE) ?? "");
		copyFileSync(join(fixtures, "content-blocks.js"), join(dir, "content-blocks.js"));
		const module = await import(join(dir, "cold-seed-images.js"));
		return { replay: module.replayHistoryImages };
	} finally {
		rmSync(dir, { recursive: true });
	}
};
