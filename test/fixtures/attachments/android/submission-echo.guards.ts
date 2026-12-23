import { strict as assert } from "node:assert";
import { load, trash, world, type Modules } from "../api/world.ts";

export { load };

type Frame = { type: string; seq?: number; conv?: string; data: Record<string, unknown> };

async function send(m: Modules, fresh: boolean) {
	const w = world(m);
	try {
		const { Hub, DialogGate } = m;
		const published: Frame[] = [], replies: Frame[] = [];
		let prompts = 0;
		const omo = { protocolInfo: { capabilities: [] }, command: async (type: string) => {
			if (type === "prompt") prompts += 1;
			return type === "open_session" ? { sessionId: "rpc", sessionPath: "/s" } : {};
		} };
		const bindings = { bind: () => ({ secret: "", identity: { sessionIncarnation: "i" } }), retire() {}, setInput() {} };
		const existing = w.store.appendEvent("main", "message.user", { text: "hello", origin: "owner-attachment", attachments: [] });
		const documents = {
			bindings, lifecycleEpoch: () => 1, plan: async () => ({ findings: null, body: "hello" }),
			commit: () => ({ fresh, messageSeq: existing.seq, attachments: [] }),
			dispatchDocuments: () => ({ documents: [], attachments: [] }),
		};
		const hub = new Hub(w.store, new DialogGate(60_000), {}, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko", documents },
			(event: Frame) => published.push(event));
		hub.attachOmo(omo);
		hub.onOmoStatus("ready");
		const submissionId = crypto.randomUUID();
		await hub.sendDocuments({ convId: "main", text: "hello", src: { channel: "web" }, trust: "owner", images: [], referenceIds: undefined, attachments: ["a"], submissionId,
			principal: "web:p", reply: (frame: unknown) => replies.push(frame as Frame) });
		const stored = w.store.eventsAfter("main", 0, -1).filter((event: Frame) => event.type === "message.user") as Frame[];
		return { submissionId, seq: existing.seq, messages: published.filter(event => event.type === "message.user"), replies, stored, prompts };
	} finally {
		w.store.close();
		trash(w.root);
	}
}

export const GUARDS = [
	{ name: "fresh-acceptance-echoes-submission", run: async (m: Modules) => {
		const { submissionId, messages, replies, prompts } = await send(m, true);
		assert.equal(messages.length, 1);
		assert.equal(messages[0]?.data.submissionId, submissionId);
		assert.equal(messages[0]?.data.origin, "owner-attachment");
		assert.equal(replies.length, 0);
		assert.equal(prompts, 1);
	} },
	{ name: "echo-stays-out-of-the-stored-message", run: async (m: Modules) => {
		const { stored } = await send(m, true);
		assert.equal(stored.length, 1);
		assert.equal(stored[0]?.data.submissionId, undefined);
	} },
	{ name: "exact-duplicate-replies-the-original-receipt-only-to-the-requester", run: async (m: Modules) => {
		const { submissionId, seq, messages, replies, stored, prompts } = await send(m, false);
		assert.equal(messages.length, 0, "no broadcast");
		assert.equal(replies.length, 1, "one receipt");
		const [receipt] = replies;
		assert.equal(receipt?.type, "message.user");
		assert.equal(receipt?.conv, "main");
		assert.equal(receipt?.seq, seq);
		assert.equal(receipt?.data.submissionId, submissionId);
		assert.equal(receipt?.data.origin, "owner-attachment");
		assert.equal(stored.length, 1, "no new message");
		assert.equal(prompts, 0, "no new input");
	} },
];
