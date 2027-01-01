/**
 * Bug 1038: what the page and the terminal say at the end of an update whose line died, with the real code of both. The two messages are those that stalled-update.ts got
 * from the update helper on the code before and after the fix, and the third is the refusal when the line is dead before the update begins.
 *   bun messages.ts <repository before> <repository after>
 */
import { join } from "node:path";

const [before, after] = process.argv.slice(2) as [string, string];
const NOT_RESTARTED = "실행 중인 게이트웨이와 브리지는 다시 시작하지 않았고, 설치를 4.2.1-beta 버전으로 되돌렸습니다.";
const ENDS = {
	before: `업데이트에 실패했습니다: 새 버전 설치 실패: Resolving dependencies | Resolved, downloaded and extracted [6] | error: Timeout downloading package manifest zigmini. ${NOT_RESTARTED}`,
	after: `업데이트에 실패했습니다: 새 버전 설치 중에 인터넷 연결이 끊기거나 멈췄습니다. 인터넷 연결을 확인한 뒤 다시 업데이트하세요. ${NOT_RESTARTED}`,
};
for (const [name, root] of [["before", before], ["after", after]] as const) {
	const cli = await import(join(root, "src/update/cli.ts")) as typeof import("../../../../src/update/cli.ts");
	const { setLanguage } = await import(join(root, "web/i18n.js")) as typeof import("../../../../web/i18n.js");
	const web = await import(join(root, "web/update.js")) as Record<string, (...args: unknown[]) => unknown>;
	setLanguage("ko");
	const result = { ok: false, rolledBack: true, from: "4.2.1-beta", to: "4.3.0-beta", omo: "ready", logPath: "~/.zigmini/update/update-u1.log", finishedAt: "t", message: ENDS[name] };
	console.log(`== ${name}: the page\n${web.resultLine!(result)}`);
	const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => req.method === "POST" ? Response.json({ ok: true, id: "u1", from: result.from, to: result.to }, { status: 202 })
		: Response.json({ id: "u1", from: result.from, to: result.to, phase: "done", at: "t", result }) });
	console.log(`== ${name}: the terminal`);
	const code = await cli.updateCommand([], { webPort: server.port!, fetch: (url, init) => fetch(url, init), prompt: async () => null, out: (text) => void process.stdout.write(text), err: (text) => void process.stdout.write(text), sleep: async () => {}, now: () => 0 });
	console.log(`exit ${code}`);
	await server.stop(true);
	const target = await import(join(root, "src/update/target.ts")) as typeof import("../../../../src/update/target.ts");
	const text = await import(join(root, "src/server-text.ts")) as typeof import("../../../../src/server-text.ts");
	text.setServerLanguage(() => "ko");
	const { timeout } = AbortSignal;
	AbortSignal.timeout = () => AbortSignal.abort(new DOMException("The operation timed out.", "TimeoutError"));
	const refusal = await target.resolveTarget("latest", { env: { ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9" }, fetch: (async (_url: string, init: RequestInit) => { throw init.signal!.reason; }) as unknown as typeof fetch, readEntry: () => null, dir: "/nowhere" })
		.then(() => "resolved", (error: Error) => error.message);
	AbortSignal.timeout = timeout;
	console.log(`== ${name}: the line is dead before the update begins\n${refusal}\n`);
}
