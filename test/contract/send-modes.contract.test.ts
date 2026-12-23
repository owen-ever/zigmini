import { expect, test } from "bun:test";
import { withMode } from "../../web/sendmode.js";
import { startSendModes } from "../fixtures/send-modes.ts";

// Work 013ff0d3 end to end: a message sent with Ultra or Swarm reaches the model as the skill's instructions plus the user's words,
// with every attachment, and after a session change with the handoff memo (bugs 697 and 698). A plain message stays plain.

test.if(process.platform === "darwin")("Ultra and Swarm send reach the model with the skill, the text and everything attached", async () => {
	const s = await startSendModes();
	try {
		const listed = await s.commands();
		for (const name of ["skill:ultrawork", "skill:mass-ulw"]) expect(listed).toContain(name);
		const none = { command: false, text: true, reference: false, document: false, handoff: false, images: 0 };

		const plain = await s.turn("SM_PLAIN", "SM_PLAIN 그냥 전송");
		expect(plain).toMatchObject({ ...none, skills: [], skillChars: 0 });

		const ultra = await s.turn("SM_ULTRA", withMode("ultra", "SM_ULTRA 로그인 화면을 고쳐 줘"));
		expect(ultra).toMatchObject({ ...none, skills: ["ultrawork"], stored: "/skill:ultrawork SM_ULTRA 로그인 화면을 고쳐 줘" });
		expect(ultra.skillChars).toBeGreaterThan(1000);
		const swarm = await s.turn("SM_SWARM", withMode("swarm", "SM_SWARM 나눠서 해 줘"));
		expect(swarm).toMatchObject({ ...none, skills: ["mass-ulw"] });
		expect(swarm.skillChars).toBeGreaterThan(1000);

		// Bug 697: a quote or a document list stands behind the skill, never in front of it.
		expect(await s.turn("SM_REF", withMode("ultra", "SM_REF 이어서"), { references: [ultra.seq] })).toMatchObject({ ...none, skills: ["ultrawork"], reference: true });
		const document = await s.document("send-modes.txt", "SM document body\n");
		expect(await s.turn("SM_DOC", withMode("swarm", "SM_DOC 읽고 정리"), { attachments: [document] })).toMatchObject({ ...none, skills: ["mass-ulw"], document: true });
		const image = await s.image();
		expect(await s.turn("SM_IMAGE", withMode("ultra", "SM_IMAGE 그림대로"), { images: [image] })).toMatchObject({ ...none, skills: ["ultrawork"], images: 1 });
		const again = await s.document("send-modes-2.txt", "SM second document\n");
		expect(await s.turn("SM_ALL", withMode("swarm", "SM_ALL 모두 함께"), { attachments: [again], references: [plain.seq], images: [image] }))
			.toMatchObject({ ...none, skills: ["mass-ulw"], reference: true, document: true, images: 1 });

		// Bug 698: the first message of a new session carries the old session's memo, a mode send too.
		await s.rotate();
		expect(await s.turn("SM_AFTER", withMode("ultra", "SM_AFTER 하던 일을 이어서"))).toMatchObject({ ...none, skills: ["ultrawork"], handoff: true });
		expect(await s.turn("SM_NEXT", "SM_NEXT 다음 글")).toMatchObject({ ...none, skills: [] });
	} finally { await s.world.stop(); }
}, 400_000);
