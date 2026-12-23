import { expect, test } from "bun:test";
import * as answers from "../../src/http-answers.ts";
import { within } from "../contract/harness.ts";
import { GUARDS, rawConnection, UPGRADE } from "./http-answers.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 456 guard: ${guard.name}`, () => guard.run({ answers }), 40_000);

test("a web socket keeps its own idle limit", async () => {
	const server = Bun.serve<undefined>({
		hostname: "127.0.0.1", port: 0,
		...answers.httpAnswers<undefined>((req, srv) => srv.upgrade(req, { data: undefined }) ? undefined : new Response("no upgrade", { status: 400 }), 1),
		websocket: { message() {}, idleTimeout: 8, sendPings: false },
	});
	try {
		const socket = await rawConnection(server.port as number, `GET /ws HTTP/1.1\r\nHost: 127.0.0.1\r\n${UPGRADE}\r\n`);
		await within(socket.closed, "silent web socket close", 20_000);
		expect(socket.text()).toStartWith("HTTP/1.1 101 ");
	} finally {
		await server.stop(true);
	}
}, 30_000);
