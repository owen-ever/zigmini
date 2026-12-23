import { expect, test } from "bun:test";
import { startSendModes, type Call } from "../fixtures/send-modes.ts";

// Work 013ff0d3 end to end. A button message makes main start a new work, and that work's session runs with the skill; main itself
// gets neither the skill nor a goal. A skill command typed into the chat still runs in main (bugs 697 and 698 with it).

const NONE = { command: false, text: true, reference: false, document: false, handoff: false, images: 0, directive: null, skills: [] as string[], ultrawork: false };

test.if(process.platform === "darwin")("Ultra and Swarm send start one work each, with the skill in the work and not in main", async () => {
	const s = await startSendModes();
	try {
		const start = (mark: string, mode?: string): Call => ({ name: "zgw_work_start", args: { title: mark, goal: mark, cwd: s.world.server.harness.workDir,
			instructions: `${mark} "ultrawork" 버튼과 'ulw'와 \\"를 고쳐 줘`, ...(mode ? { mode } : {}) } });

		const ultra = await s.turn("SM_ULTRA", "SM_ULTRA 로그인 화면을 고쳐 줄 수 있어?", { mode: "ultra", calls: [start("SM_ULTRA", "ultra")] });
		expect(ultra).toMatchObject({ ...NONE, directive: "ultra", stored: { mode: "ultra" } });
		expect(String(ultra.stored.text).startsWith("SM_ULTRA 로그인 화면을 고쳐 줄 수 있어?\n")).toBe(true);
		const ultraWork = await s.work("SM_ULTRA");
		expect(ultraWork).toMatchObject({ input: { skills: ["ultrawork"], command: false, ultrawork: true }, payload: { mode: "ultra" }, readable: true });
		expect(ultraWork.input.skillChars).toBeGreaterThan(1000);
		expect(ultraWork.ids).toHaveLength(1);

		// The quoted word in the instructions arms nothing: the ultra directive is in the skill once, and in a swarm work never.
		// A swarm work gets its own skill and never the ultrawork directive. Main forgot the mode first: refused, then right.
		const swarm = await s.turn("SM_SWARM", "SM_SWARM 나눠서 해 줘", { mode: "swarm", calls: [start("SM_SWARM"), start("SM_SWARM", "swarm")] });
		expect(swarm).toMatchObject({ ...NONE, directive: "swarm" });
		expect(swarm.answers[0]).toContain("work_mode_required");
		expect(swarm.answers[0]).toContain("swarm");
		const swarmWork = await s.work("SM_SWARM");
		expect(swarmWork).toMatchObject({ input: { skills: ["mass-ulw"], command: false, ultrawork: false }, payload: { mode: "swarm" }, readable: true });
		expect(swarmWork.ids).toHaveLength(1);

		// A work without a mode is as before.
		await s.turn("SM_PLAINWORK", "SM_PLAINWORK 그냥 작업", { calls: [start("SM_PLAINWORK")] });
		const plainWork = await s.work("SM_PLAINWORK");
		expect(plainWork).toMatchObject({ input: { skills: [], command: false }, readable: true });
		expect("mode" in plainWork.payload).toBe(false);
		expect(s.mainGoal()).toBe(false);
	} finally { await s.world.stop(); }
}, 400_000);

// Without works: the news of a finished work wakes main, and a new session asked for during that turn is refused.
test.if(process.platform === "darwin")("a send mode reaches main with everything attached and after a new session, and arms no skill there", async () => {
	const s = await startSendModes();
	try {
		const first = await s.turn("SM_FIRST", "SM_FIRST 이 화면을 고쳐 줄 수 있어?", { mode: "ultra" });
		// Everything attached reaches main beside the directive; the user's own words never arm the skill in main.
		const document = await s.document("send-modes.txt", "SM document body\n");
		expect(await s.turn("SM_ALL", "SM_ALL ultrawork 라는 낱말과 ```코드``` 가 있는 글", { mode: "ultra", attachments: [document], references: [first.seq], images: [await s.image()] }))
			.toMatchObject({ ...NONE, directive: "ultra", reference: true, document: true, images: 1 });
		await s.rotate();
		expect(await s.turn("SM_AFTER", "SM_AFTER 하던 일을 이어서", { mode: "swarm" })).toMatchObject({ ...NONE, directive: "swarm", handoff: true });
		expect(s.mainGoal()).toBe(false);
	} finally { await s.world.stop(); }
}, 400_000);

test.if(process.platform === "darwin")("a typed skill command still runs in main, with its reference, document, image and handoff", async () => {
	const s = await startSendModes();
	try {
		const listed = await s.commands();
		for (const name of ["skill:ultrawork", "skill:mass-ulw"]) expect(listed).toContain(name);
		const plain = await s.turn("SM_PLAIN", "SM_PLAIN 그냥 전송");
		expect(plain).toMatchObject(NONE);
		expect("mode" in plain.stored).toBe(false);
		const typed = await s.turn("SM_TYPED", "/skill:ultrawork SM_TYPED 로그인 화면을 고쳐 줘");
		expect(typed).toMatchObject({ ...NONE, skills: ["ultrawork"], ultrawork: true, stored: { text: "/skill:ultrawork SM_TYPED 로그인 화면을 고쳐 줘" } });
		expect("mode" in typed.stored).toBe(false);

		// Bug 697: a quote or a document list stands behind the skill, never in front of it.
		const swarm = { ...NONE, skills: ["mass-ulw"] };
		expect(await s.turn("SM_REF", "/skill:mass-ulw SM_REF 이어서", { references: [plain.seq] })).toMatchObject({ ...swarm, reference: true });
		const document = await s.document("typed.txt", "SM document body\n");
		expect(await s.turn("SM_DOC", "/skill:mass-ulw SM_DOC 읽고 정리", { attachments: [document], images: [await s.image()] })).toMatchObject({ ...swarm, document: true, images: 1 });
		// Bug 698: the first message of a new session carries the old session's memo, a skill command too.
		await s.rotate();
		expect(await s.turn("SM_AFTER", "/skill:mass-ulw SM_AFTER 하던 일을 이어서")).toMatchObject({ ...swarm, handoff: true });
	} finally { await s.world.stop(); }
}, 400_000);
