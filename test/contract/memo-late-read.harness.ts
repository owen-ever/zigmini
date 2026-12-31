import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GatewayMemo, type MemoModules, memoPage, settled } from "../fixtures/memo-page.ts";
import {
	connectSocket, freePort, type GatewayProcess, type SocketClient,
	startQuestionGateway, startQuestionRpc, stopQuestionGateway, within,
} from "./question-notifications.harness.ts";

const OLD = "지난주에 쓴 글", NEW = `${OLD}\n방금 쓴 글`, MORE = "\n이어 쓴 글", PHONE = "폰에서 고친 글";

export interface LateRead {
	/** What the page shows after the late answer of the read. */
	readonly shown: string;
	/** What the gateway keeps after the writer went on from there. */
	readonly kept: string;
	/** What the page shows after another device changed the memo. */
	readonly followed: string;
}

/** Bug 979 with a real gateway in a home of its own: only the answer to the read of an opened memo is held back. */
export async function lateRead(m: MemoModules): Promise<LateRead> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-memo-late-")));
	const port = freePort();
	const base = `http://127.0.0.1:${port}`;
	const request = fetch;
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	let socket: SocketClient | null = null;
	const save = async (text: string) => {
		const response = await request(`${base}/api/memo`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, clientId: "phone" }) });
		if (!response.ok) throw new Error(`memo_${response.status}`);
	};
	try {
		gateway = await startQuestionGateway(root, port, freePort(), rpc.url);
		socket = await connectSocket(`ws://127.0.0.1:${port}/ws`);
		socket.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev" } }));
		await socket.wait("web snapshot", (event) => event.type === "state.snapshot");
		await save(OLD);
		/** The page's requests: `read` ends when the gateway has answered, `free` lets the page have the answer, `done` ends when it took it. */
		const sent: { read: Promise<unknown>; done: Promise<void>; free: () => void }[] = [];
		let hold = false;
		const seen: LateRead[] = [];
		await memoPage(m, {
			realClock: true, stored: { open: false },
			fetch: async (path, init) => {
				const method = init?.method ?? "GET";
				const free = Promise.withResolvers<void>(), done = Promise.withResolvers<void>();
				const read = request(base + path, init).then(async (response) => ({ ok: response.ok, status: response.status, memo: await response.json() as GatewayMemo }));
				sent.push({ read, done: done.promise, free: () => free.resolve() });
				if (!(hold && method === "GET")) free.resolve();
				const { ok, status, memo } = await read;
				await free.promise;
				return { ok, status, json: async () => { void settled().then(done.resolve); return memo; } } as Response;
			},
		}, async (page) => {
			await within(sent[0]!.done, "the first read");
			hold = true;
			page.toggle.click();
			const late = sent.at(-1)!;
			await within(late.read, "the read of the opened memo at the gateway");
			page.type(NEW);
			page.leave();
			await within(sent.at(-1)!.done, "the save of the new words");
			late.free();
			await within(late.done, "the late answer");
			const shown = page.field.value;
			page.type(shown + MORE);
			page.leave();
			await within(sent.at(-1)!.done, "the save of the words after them");
			const { text: kept } = await (await request(`${base}/api/memo`)).json() as GatewayMemo;
			const notice = socket!.wait("the phone's memo", (event) => event.type === "memo.updated" && (event.data as { text?: string }).text === PHONE);
			await save(PHONE);
			page.memo.receive((await notice).data as Parameters<typeof page.memo.receive>[0]);
			seen.push({ shown, kept, followed: page.field.value });
		});
		return seen[0]!;
	} finally {
		await socket?.close();
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}

export const EXPECTED: LateRead = { shown: NEW, kept: NEW + MORE, followed: PHONE };
