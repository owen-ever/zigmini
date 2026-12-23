import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for bug 716: a non-GET request to a local server opens its own connection, and a failed one is not sent
// again. They take the module as a parameter so the mutation run can execute them against a mutated copy of src/.

export interface Modules { readonly local: typeof import("../../src/local-request.ts") }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/local-request.ts", anchor: "return send(url, {", lines: 1 },
];

/**
 * A server that answers the first request of its first connection and closes that connection when a second request comes
 * on it: what a caller sees when the server closes an idle connection at the moment the caller uses it again.
 * `closeAll` closes every connection that brings a POST, so no POST ever gets an answer.
 */
export function closingServer(answer: string, closeAll = false) {
	const posts: number[] = [];
	let connections = 0;
	const server = Bun.listen<{ id: number; requests: number }>({ hostname: "127.0.0.1", port: 0, socket: {
		open(socket) { socket.data = { id: ++connections, requests: 0 }; },
		data(socket, bytes) {
			const text = bytes.toString();
			// A body that comes in its own packet is not another request.
			if (!/^[A-Z]+ \/\S* HTTP\/1\.1\r\n/.test(text)) return;
			socket.data.requests += 1;
			const post = text.startsWith("POST ");
			if (post) posts.push(socket.data.id);
			if ((post && closeAll) || (socket.data.id === 1 && socket.data.requests > 1)) { socket.end(); return; }
			socket.write(`HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(answer)}\r\n\r\n${answer}`);
		},
	} });
	return { base: `http://127.0.0.1:${server.port}`, posts, stop: () => server.stop(true) };
}

const POST = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-post-does-not-use-the-connection-an-earlier-request-left-open", run: async (m) => {
		const server = closingServer("{}");
		try {
			await (await fetch(server.base)).text();
			const response = await m.local.localRequest(server.base, POST);
			strictEqual(response.status, 200);
			await response.text();
			deepStrictEqual(server.posts, [2], "one POST, on its own connection");
		} finally {
			server.stop();
		}
	} },
	{ name: "a-failed-post-is-not-sent-again", run: async (m) => {
		const server = closingServer("{}", true);
		try {
			await rejects(m.local.localRequest(server.base, POST));
			strictEqual(server.posts.length, 1);
		} finally {
			server.stop();
		}
	} },
	{ name: "an-injected-fetch-gets-the-callers-request-unchanged-but-for-the-connection", run: async (m) => {
		const calls: { url: string; init: RequestInit }[] = [];
		const answer = { status: 204 };
		const init = { ...POST, redirect: "error" as const, keepalive: true };
		const result = await m.local.localRequest("http://127.0.0.1:1/x", init, async (url: string, sent) => { calls.push({ url, init: sent }); return answer; });
		ok(result === answer);
		deepStrictEqual(calls, [{ url: "http://127.0.0.1:1/x", init: { ...POST, redirect: "error", keepalive: false } }]);
	} },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ local: await import(join(src, "local-request.ts")) }) as Modules;
