import { expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import * as profile from "../../web/profile.js";
import { DEFAULT_NICKNAME, NICKNAME_KEY, NICKNAME_MAX, nicknameInitial, normalizeNickname, readNickname, writeNickname } from "../../web/profile.js";
import { DEFAULT_AGENT_ICON } from "../../web/agent-icon.js";
import { ROLE_LABELS, sentReferenceBlock } from "../../web/reference.js";

setLanguage("ko");
import { agentRow, FakeEl, GUARDS, systemRow } from "./profile-web.guards.ts";

test("the profile nickname survives a reload in the browser's storage and falls back to the default when blank", () => {
	const saved = new Map<string, string>();
	const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) };
	expect(readNickname(storage)).toBe(DEFAULT_NICKNAME);
	expect(writeNickname(storage, "  지그   마스터 ")).toBe("지그 마스터");
	expect(saved.get(NICKNAME_KEY)).toBe("지그 마스터");
	expect(readNickname(storage)).toBe("지그 마스터");
	expect(writeNickname(storage, "   ")).toBe(DEFAULT_NICKNAME);
	expect([...normalizeNickname("가".repeat(NICKNAME_MAX + 5))]).toHaveLength(NICKNAME_MAX);
	expect(nicknameInitial("Jamie")).toBe("J");
	expect(nicknameInitial("자몽")).toBe("자");
});

for (const guard of GUARDS) test(`improvement 87 guard: ${guard.name}`, () => guard.run(profile));

test("a profile.updated with a new agent name and icon changes the agent bubbles already drawn and leaves the rest of the list alone", () => {
	const rows = [agentRow("지그"), systemRow("zigmini가 작업을 시작했습니다."), agentRow("지그")];
	const userName = new FakeEl("span");
	userName.textContent = "redacted";
	const userAvatar = new FakeEl("div");
	userAvatar.textContent = "자";
	const userRow = new FakeEl("div", { ".msg-name": userName, ".me-avatar": userAvatar });
	const agentRows = () => rows.filter((row) => row !== userRow);
	profile.nameAgentRows(agentRows(), "바리");
	profile.iconAgentRows(agentRows(), "/api/profile/icon?v=7f3a");
	for (const row of [rows[0]!, rows[2]!]) {
		expect(row.querySelector(".msg-name.bot")!.textContent).toBe("바리");
		expect(row.querySelector(".bot-avatar")!.querySelector("img")!.getAttribute("src")).toBe("/api/profile/icon?v=7f3a");
	}
	expect(rows[1]!.textContent).toBe("zigmini가 작업을 시작했습니다.");
	expect(userName.textContent).toBe("redacted");
	expect(userAvatar.textContent).toBe("자");
	profile.iconAgentRows(agentRows(), null);
	for (const row of [rows[0]!, rows[2]!]) {
		expect(row.querySelector(".bot-avatar")!.querySelector("img")!.getAttribute("src")).toBe(profile.DEFAULT_AGENT_AVATAR);
	}
});

test("the agent bubble's default picture is the same default Zig icon the sidebar, header and status button show", () => {
	expect(profile.DEFAULT_AGENT_AVATAR).toBe(DEFAULT_AGENT_ICON);
});

test("app.js draws every bot bubble with the open conversation's speaker (main: agentName and the agent avatar) and re-applies a profile change to main's rows only", async () => {
	const app = await Bun.file(new URL("../../web/app.js", import.meta.url)).text();
	expect(app).not.toContain('who: "zigmini"');
	// bug 284: the four bot-row callers go through botRow, which names and pictures the row after speaker().
	expect(app.match(/messageRow\(\{ who: agentName, bot: true/g)).toBeNull();
	expect(app.match(/\bbotRow\(\{/g)).toHaveLength(4);
	expect(app).toContain("if (bot) renderAgentAvatar(avatar, bubbleIconUrl(), icon);");
	expect(app).toMatch(/function bubbleIconUrl\(\) \{\n\treturn agentIconUrl\(agentIcon\);\n\}/);
	expect(app).toContain('if (!speaker().agent) {\n\t\tnameAgentRows(document.querySelectorAll(".msg:not(.mine)"), agentName);');
	expect(app).toContain('if (!speaker().agent) iconAgentRows(document.querySelectorAll(".msg:not(.mine)"), bubbleIconUrl());');
	expect(app).toContain("sentReferenceBlock(quoted, roleLabels())");
	expect(app).toContain("}, roleLabels());");
	expect(app).toContain("avatar.textContent = nicknameInitial(nickname);");
});

test("reference quotes name the agent's messages with the agent's current name and mark each label with its role", () => {
	const doc = globalThis as { document?: unknown };
	const before = doc.document;
	doc.document = { createElement: (tag: string) => new FakeNode(tag) };
	try {
		const refs = [{ seq: 3, role: "assistant" as const, text: "답", images: [] }, { seq: 4, role: "user" as const, text: "질문", images: [] }];
		const named = sentReferenceBlock(refs, { ...ROLE_LABELS, assistant: "바리" }) as unknown as FakeNode;
		expect(named.children.map((quote) => quote.children.map((span) => [span.className, span.dataset.role, span.textContent]))).toEqual([
			[["msg-ref-role", "assistant", "바리"], ["msg-ref-text", undefined, "답"]],
			[["msg-ref-role", "user", "나"], ["msg-ref-text", undefined, "질문"]],
		]);
		const plain = sentReferenceBlock(refs) as unknown as FakeNode;
		expect(plain.children[0]!.children[0]!.textContent).toBe(ROLE_LABELS.assistant);
	} finally {
		doc.document = before;
	}
});

class FakeNode {
	className = "";
	title = "";
	textContent = "";
	dataset: Record<string, string | undefined> = {};
	children: FakeNode[] = [];
	constructor(readonly tag: string) {}
	append(...nodes: FakeNode[]): void {
		this.children.push(...nodes);
	}
}
