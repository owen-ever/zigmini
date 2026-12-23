import { expect, test } from "bun:test";
import type { Envelope, ReplyNotification } from "../../src/protocol.ts";
import { ReplyNotifications } from "../../src/reply-notifications.ts";
import { setServerLanguage } from "../../src/server-text.ts";
import type { StoredEvent } from "../../src/store.ts";
import { gapsRig, record } from "../fixtures/agent-collaboration-gaps-rig.ts";

const noticeOf = (data: unknown) => record(data) && data.kind === "collaboration" ? data : null;
const collaborationNotices = (events: readonly StoredEvent[]) => events.filter(e => e.type === "notice" && noticeOf(e.data));

test("C-4 every collaboration message gets one fallback notice in its own conversation, live and stored, after the message", async () => {
	const frames: Envelope[] = [];
	const rig = await gapsRig("c4n", undefined, { broadcast: frame => { frames.push(frame); } });
	setServerLanguage(() => "en");
	try {
		// Given: agent A without targets; main asks A, A submits DONE, main handles the reply.
		const a = rig.define("A", []);
		const convA = rig.hub().createConversation("A", a);
		await rig.script({
			"main:Q41_START": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Check the brief." } }],
			"A:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "DONE" } }],
		});
		await rig.connect();
		// When: the owner starts main once and the whole exchange settles.
		await rig.owner("main", "Q41_START");
		await rig.waitUntil("main consumed A's reply", () => {
			const [request] = rig.store.listAgentRequests("main").requests;
			return request?.state === "completed" && rig.store.agentActivations(request.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);
		});
		await rig.settle();
		expect(rig.errors).toEqual([]);
		const [request] = rig.store.listAgentRequests("main").requests;
		// Then: each side has exactly one notice per collaboration message, with exactly the plan's fields, stored after it.
		const expected: Record<string, readonly { direction: string; message: string }[]> = {
			main: [{ direction: "request", message: "Sent a collaboration request: Check the brief." }, { direction: "reply", message: "Received the collaboration result: DONE" }],
			[convA.id]: [{ direction: "request", message: "Received a collaboration request: Check the brief." }, { direction: "reply", message: "Sent the collaboration result." }],
		};
		for (const [conv, rows] of Object.entries(expected)) {
			const events = rig.store.eventsAfter(conv, 0, -1);
			const notices = collaborationNotices(events);
			expect(notices.map(e => e.data)).toEqual(rows.map(row => ({ kind: "collaboration", requestId: request!.id, ...row })));
			for (const notice of notices) {
				const data = noticeOf(notice.data)!;
				const source = events.filter(e => e.type === "message.collaboration" && record(e.data) && e.data.requestId === data.requestId && e.data.direction === data.direction);
				expect(source).toHaveLength(1);
				expect(notice.seq).toBeGreaterThan(source[0]!.seq);
				// And: the same stored notice reached the clients live, once, on its own conversation only.
				expect(frames.filter(f => f.type === "notice" && f.seq === notice.seq).map(f => f.conv)).toEqual([conv]);
			}
		}
		expect(frames.filter(f => f.type === "notice" && noticeOf(f.data)).map(f => f.conv).sort()).toEqual(["main", "main", convA.id, convA.id].sort());
	} finally { await rig.stop(); }
}, 300000);

test("Q-18 collaboration turns add no phone notification beyond the setting and no agent message to the main chat", async () => {
	const frames: Envelope[] = [], sent: ReplyNotification[] = [];
	let replies: ReplyNotifications<object> | undefined;
	const rig = await gapsRig("q18n", undefined, {
		broadcast: frame => { frames.push(frame); },
		replies: store => {
			replies = new ReplyNotifications(store, (_connection, notification) => sent.push(notification));
			replies.connectDevice({}, "phone");
			return replies;
		},
	});
	try {
		// Given: agent A (no notify in its definition) and every-reply notifications on for the owner's phone.
		const a = rig.define("A", []);
		const convA = rig.hub().createConversation("A", a);
		await rig.script({
			"main:Q42_FIRST": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "First task." } }, { text: "MAIN_ASKED_ONE" }],
			"main:Q42_SECOND": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Second task." } }, { text: "MAIN_ASKED_TWO" }],
			"A:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "PEER DONE" } }, { text: "A_PEER_NOTE" }],
			"main:reply": [{ text: "MAIN_SAW_REPLY" }],
		});
		await rig.connect();
		await rig.hub().notificationBaseline();
		replies!.setMode("all-replies");
		const exchange = async (token: string, count: number) => {
			await rig.owner("main", token);
			await rig.waitUntil(`${token} reply consumed by main`, () => {
				const requests = rig.store.listAgentRequests("main").requests;
				return requests.length === count && requests.every(r => rig.store.agentActivations(r.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced));
			});
			await rig.settle();
		};
		// When: main asks A once; A submits its result and ends its turn with a note of its own.
		await exchange("Q42_FIRST", 1);
		// Then: only main's own completed messages alert; A's peer turn and the collaboration notices alert nothing.
		const mainTexts = () => rig.store.eventsAfter("main", 0, -1).filter(e => e.type === "message.final" && record(e.data) && typeof e.data.text === "string" && e.data.text.trim()).map(e => (e.data as { text: string }).text);
		expect(sent.map(n => n.conv)).toEqual(sent.map(() => "main"));
		expect(sent.map(n => n.text)).toEqual(mainTexts());
		expect(sent.map(n => n.text)).toContain("MAIN_SAW_REPLY");
		expect(rig.store.eventsAfter(convA.id, 0, -1).some(e => e.type === "message.final" && JSON.stringify(e.data).includes("A_PEER_NOTE"))).toBe(true);
		expect(sent.some(n => n.text.includes("A_PEER_NOTE"))).toBe(false);
		const firstCount = sent.length;
		// When: the owner turns every-reply notifications off and main asks A again.
		replies!.setMode("inbox-only");
		await exchange("Q42_SECOND", 2);
		// Then: the second exchange adds no notification at all.
		expect(sent).toHaveLength(firstCount);
		expect(rig.store.pendingReplyNotifications("phone")).toEqual([]);
		// And: no frame on the main chat carries A's own turn; main sees only its collaboration messages and their notices.
		const mainFrames = frames.filter(f => f.conv === "main");
		expect(mainFrames.some(f => JSON.stringify(f.data ?? null).includes("A_PEER_NOTE"))).toBe(false);
		expect(frames.filter(f => JSON.stringify(f.data ?? null).includes("A_PEER_NOTE")).every(f => f.conv === convA.id)).toBe(true);
		expect(mainFrames.filter(f => f.type === "notice").every(f => noticeOf(f.data) !== null)).toBe(true);
		expect(collaborationNotices(rig.store.eventsAfter("main", 0, -1))).toHaveLength(2 * 2);
		expect(rig.errors).toEqual([]);
	} finally { await rig.stop(); }
}, 300000);

test("F4-2 a request that ends without a result gets one fallback notice in the requester's conversation, live and stored, after its final reply", async () => {
	const frames: Envelope[] = [];
	const rig = await gapsRig("f42n", undefined, { broadcast: frame => { frames.push(frame); } });
	setServerLanguage(() => "en");
	try {
		// Given: agent A; main asks A, and A ends its turn without submitting a result.
		const a = rig.define("A", []);
		const convA = rig.hub().createConversation("A", a);
		await rig.script({
			"main:Q43_START": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Check the brief." } }, { text: "MAIN_ASKED" }],
			"A:request": [{ text: "NO RESULT" }],
			"main:reply": [{ text: "MAIN_SAW_END" }],
		});
		await rig.connect();
		// When: the owner starts main once and the whole exchange settles.
		await rig.owner("main", "Q43_START");
		await rig.waitUntil("main consumed A's result-less final reply", () => {
			const [request] = rig.store.listAgentRequests("main").requests;
			return request?.state === "interrupted" && rig.store.agentActivations(request.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);
		});
		await rig.settle();
		expect(rig.errors).toEqual([]);
		const [request] = rig.store.listAgentRequests("main").requests;
		// Then: main has the request notice and exactly one reply notice naming the final state and reason, stored after the final reply.
		const events = rig.store.eventsAfter("main", 0, -1);
		const notices = collaborationNotices(events);
		expect(notices.map(e => e.data)).toEqual([
			{ kind: "collaboration", requestId: request!.id, direction: "request", message: "Sent a collaboration request: Check the brief." },
			{ kind: "collaboration", requestId: request!.id, direction: "reply", message: "The collaboration request ended without a result: interrupted (result_missing)" },
		]);
		const finals = events.filter(e => e.type === "agent.collaboration.final_reply");
		expect(finals).toHaveLength(1);
		expect(notices[1]!.seq).toBeGreaterThan(finals[0]!.seq);
		// And: that notice reached the clients live once, on main only; A got only its request notice.
		expect(frames.filter(f => f.type === "notice" && f.seq === notices[1]!.seq).map(f => f.conv)).toEqual(["main"]);
		expect(collaborationNotices(rig.store.eventsAfter(convA.id, 0, -1)).map(e => (e.data as { direction: string }).direction)).toEqual(["request"]);
	} finally { await rig.stop(); }
}, 300000);
