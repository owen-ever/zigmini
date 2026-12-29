import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { connectSocket, freePort, startQuestionGateway, startQuestionRpc, stopQuestionGateway } from "./question-notifications.harness.ts";

// Work 5417268e: the shipped gateway entry. Talking to a work in its own conversation is closed, and nothing tells that it exists: its addresses,
// its socket messages and its files are answered exactly like ones that never existed, for a work that is really there.
test("a shipped gateway answers everything of the closed feature like something it does not know", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-work-chat-lock-")));
	mkdirSync(join(root, "data"), { recursive: true });
	const store = new Store(join(root, "data"));
	const { work } = store.createWork({ ownerConv: "main", title: "A work", goal: "g", cwd: root, sessionPath: join(root, "work.jsonl"), sourceSessionPath: join(root, "main.jsonl"),
		requestKey: "start", payload: { instructions: "go" } });
	store.close();
	const rpc = startQuestionRpc(), port = freePort();
	let gateway: Awaited<ReturnType<typeof startQuestionGateway>> | undefined, page: Awaited<ReturnType<typeof connectSocket>> | undefined;
	try {
		gateway = await startQuestionGateway(root, port, freePort(), rpc.url);
		page = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		page.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
		const { data } = await page.wait("snapshot", (event) => event.type === "state.snapshot");
		expect((data as { workStatus: { items: { id: string }[] } }).workStatus.items.map(({ id }) => id)).toContain(work.id);
		expect(JSON.stringify(data)).not.toMatch(/workchat|worktodo/i);
		const answer = async (method: string, path: string) => {
			const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, ...(method === "POST" ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ id: crypto.randomUUID(), text: "hi", what: "work" }) } : {}) });
			return [response.status, response.headers.get("content-type"), await response.text()];
		};
		for (const [method, path] of [["GET", `/api/works/${work.id}/chat`], ["POST", `/api/works/${work.id}/chat/messages`], ["POST", `/api/works/${work.id}/chat/stop`],
			["GET", "/workchat.js"], ["GET", "/WorkChat-State.js"], ["GET", "/workchat.css"], ["GET", "/i18n/workchat.js"], ["GET", "/worktodo.js"], ["GET", "/worktodo.css"], ["GET", "/i18n/worktodo.js"]] as const) {
			expect([path, await answer(method, path)]).toEqual([path, await answer(method, "/api/no-such-address")]);
		}
		for (const path of ["/", "/app.js", "/workstatus.js", "/style.css"]) {
			const [status, , text] = await answer("GET", path);
			expect([path, status, /workchat|worktodo/i.test(String(text))]).toEqual([path, 200, false]);
		}
		// The gateway answers one socket's messages in order, so the page of the chat history ends the wait for an answer that must not come.
		const from = page.events.length;
		for (const type of ["work.chat.open", "work.chat.close", "work.todo.open", "work.todo.close", "no.such.message"]) page.socket.send(JSON.stringify({ type, data: { workId: work.id } }));
		page.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
		await page.wait("history", (event) => event.type.startsWith("history"), from);
		expect(page.events.slice(from).filter((event) => event.conv?.startsWith("work:") || event.type === "error")).toEqual([]);
	} finally {
		await page?.close();
		if (gateway) await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);
