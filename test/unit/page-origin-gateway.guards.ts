import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { within } from "../contract/harness.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { call, type Gateway, load } from "./setup-page-route.guards.ts";

// Guards for the entry of both listeners in src/main.ts, on a real gateway process without an engine (setup-page-route.guards.ts startGateway): the
// page check runs before every path, so a path nobody has written yet is covered as well. The mutation run starts the same gateway from a mutated src.

export { load };
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/main.ts", anchor: "const entry = (trusted: boolean, encrypted = false)" },
	{ file: "src/main.ts", anchor: "...entry(true), websocket", lines: 1 },
	{ file: "src/main.ts", anchor: "...entry(false, identity !== null), websocket", lines: 1 },
];
export const ENTRY_OPERATORS: readonly MutationOperator[] = [
	{ name: "entry-without-check", pattern: /hostGuard\.refusal\(req\) \?\? /g, replace: () => "" },
	{ name: "answer-for-any-frame", pattern: /ownFramesOnly\(answer\)/g, replace: () => "answer" },
];

const FRONT = "front.example.net";
const OTHER = "https://www.example.com";
const MARK = `mark-${crypto.randomUUID()}`;
const REQUESTS: readonly (readonly [string, string])[] = [
	["POST", "/api/notify"], ["POST", "/api/work-status/dismiss"], ["POST", "/api/upload"], ["PUT", "/api/memo"], ["PUT", "/api/settings/voice"], ["POST", "/api/decisions/x/answer"],
	["DELETE", "/api/devices/0000000000000000"], ["POST", "/api/housekeeping/clean"], ["POST", "/api/access"], ["POST", "/internal/work"], ["GET", "/api/health"], ["GET", "/ws"],
	["POST", "/api/a-path-of-a-later-version"],
];

const phone = (g: Gateway) => ({ authorization: `Bearer ${g.phone}`, "user-agent": "zigmini-android/setup-route-test" });

/** Whether the gateway lets a web socket open for these headers. */
async function opens(port: number, path: string, headers: Record<string, string>): Promise<boolean> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers } as unknown as string[]);
	const answer = Promise.withResolvers<boolean>();
	socket.addEventListener("open", () => answer.resolve(true));
	socket.addEventListener("error", () => answer.resolve(false));
	try {
		return await within(answer.promise, `web socket ${path}`, 10_000);
	} finally {
		socket.close();
	}
}

export const GUARDS: readonly Guard<Gateway>[] = [
	{ name: "both ports refuse every path to a page of another site, and the log names the path only", run: async (g) => {
		for (const [port, headers] of [[g.webPort, {}], [g.appPort, phone(g)]] as const) {
			for (const origin of [OTHER, `http://127.0.0.1:${g.webPort - 1}`, "null"]) {
				for (const [method, path] of REQUESTS) {
					const reply = await call(g, method, `${path}?q=${MARK}`, { port, headers: { ...headers, origin }, ...(method === "GET" ? {} : { body: JSON.stringify({ title: MARK }) }) });
					deepStrictEqual([reply.status, reply.json], [403, { error: "forbidden_origin" }], `${port === g.webPort ? "web" : "app"} ${method} ${path} from ${origin}`);
				}
				for (const path of ["/ws", "/ws?role=notify"]) strictEqual(await opens(port, path, { ...headers, origin }), false, `${path} from ${origin}`);
			}
		}
		ok(g.log().includes("gateway host guard: refused, sent by a page of another site: POST /api/notify\n"), "the refusal is not in the log");
		ok(!g.log().includes(MARK), "the log shows what the page sent");
	} },
	{ name: "every answer of both ports may be shown only inside the gateway's own pages, and another site's frame gets no page", run: async (g) => {
		const frame = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" };
		for (const [port, headers, paths] of [[g.webPort, {}, ["/", "/setup", "/style.css", "/api/health", "/not-a-page"]], [g.appPort, phone(g), ["/", "/api/device/status"]], [g.appPort, {}, ["/"]]] as const) {
			for (const path of paths) for (const site of ["none", "same-origin", "cross-site"]) {
				const reply = await call(g, "GET", path, { port, headers: { ...headers, ...frame, "sec-fetch-site": site } });
				deepStrictEqual([reply.headers["content-security-policy"], reply.headers["x-frame-options"]], ["frame-ancestors 'self'", "SAMEORIGIN"], `${path} ${site}`);
				strictEqual(reply.status === 403 && (reply.json as { error?: string } | null)?.error === "forbidden_origin", site === "cross-site", `${path} ${site} answered ${reply.status}`);
			}
		}
		const page = await call(g, "GET", "/", { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } });
		deepStrictEqual([page.status, page.headers["content-type"]], [200, "text/html;charset=utf-8"]);
	} },
	{ name: "the own page works at each address of the gateway: requests that change something and both web sockets", run: async (g) => {
		for (const [host, origin] of [[`127.0.0.1:${g.webPort}`, `http://127.0.0.1:${g.webPort}`], [`localhost:${g.webPort}`, `http://localhost:${g.webPort}`], [FRONT, `https://${FRONT}`]] as const) {
			const notice = await call(g, "POST", "/api/notify", { host, headers: { origin, "sec-fetch-site": "same-origin" }, body: JSON.stringify({ title: "own page" }) });
			strictEqual(notice.status, 200, `POST from ${origin}`);
			for (const path of ["/ws", "/ws?role=notify"]) strictEqual(await opens(g.webPort, path, { host, origin }), true, `${path} from ${origin}`);
		}
	} },
	{ name: "a request on the web port isn't taken for one of the encrypted app port, whose first use ends the phone's earlier registration", run: async (g) => {
		const kept = async () => ((await call(g, "GET", "/api/devices")).json as { id: string }[]).some(({ id }) => id === g.renewed.earlier);
		strictEqual(await kept(), true, "before the request");
		strictEqual((await call(g, "GET", "/api/device/status", { headers: { authorization: `Bearer ${g.renewed.credential}` } })).status, 200);
		strictEqual(await kept(), true, "after the request");
	} },
	{ name: "programs that name no page work: the command line on the web port, an approved phone on the app port", run: async (g) => {
		strictEqual((await call(g, "POST", "/api/notify", { body: JSON.stringify({ title: "command line" }) })).status, 200);
		strictEqual(await opens(g.webPort, "/ws", {}), true);
		strictEqual((await call(g, "GET", "/api/device/status", { port: g.appPort, headers: phone(g) })).status, 200);
		strictEqual((await call(g, "PUT", "/api/settings/language", { port: g.appPort, headers: phone(g), body: "{}" })).status, 400);
		for (const path of ["/ws", "/ws?role=notify"]) strictEqual(await opens(g.appPort, path, phone(g)), true, path);
	} },
];
