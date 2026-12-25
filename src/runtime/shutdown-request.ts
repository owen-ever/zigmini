import { localRequest } from "../local-request.ts";
import { isWindows } from "./platform.ts";

/**
 * Improvement 700 (supervisor condition S8): how the Windows supervisor asks the gateway or a bridge to end normally. A signal
 * ends a Windows process at once, without its cleanup, so the request goes to the service's own internal address with the omo
 * token. A Mac service ends on SIGTERM and does not know this action.
 */
const ACTION = "shutdown";
const REQUEST_MS = 3_000;
/** The end waits this long so the answer leaves first; ending closes the connection it goes out on. */
const ANSWER_MS = 100;

/**
 * The answer to a shutdown request, or null when `body` is no such request (always on a Mac). `end` runs only when the request
 * names this process: after a restart the port can belong to another one.
 */
export function shutdownAnswer(body: unknown, end: () => void, pid: number = process.pid, platform: string = process.platform): Response | null {
	const request = (body ?? {}) as { readonly action?: unknown; readonly pid?: unknown };
	if (!isWindows(platform) || request.action !== ACTION) return null;
	if (request.pid !== pid) return Response.json({ error: "other_process" }, { status: 409 });
	setTimeout(end, ANSWER_MS);
	return new Response(null, { status: 202 });
}

const ANSWERS_LIMIT_MS = 3_000;

/**
 * Resolves once no request is being answered, at most ANSWERS_LIMIT_MS later. A choice in the web restarts the gateway that is still
 * answering it, and a page takes a lost answer for a failure.
 */
export async function answersLeft(pending: () => number, sleep: (ms: number) => Promise<unknown> = Bun.sleep): Promise<void> {
	for (let waited = 0; pending() > 0 && waited < ANSWERS_LIMIT_MS; waited += ANSWER_MS) await sleep(ANSWER_MS);
}

/** Where a saved service takes the request, or null for one that takes none (the one-shot jobs). */
export function shutdownUrl(service: { readonly name: string; readonly env: Readonly<Record<string, string | undefined>> }): string | null {
	if (service.name === "gateway") return `http://127.0.0.1:${service.env.ZGW_PORT}/internal/runtime`;
	if (service.name === "bridge" || service.name === "bridge-b") return `http://127.0.0.1:${service.env.ZGW_OMO_PORT}/internal/generation`;
	return null;
}

/** True once process `pid` accepted the request; false when nothing answers there or another process does. */
export async function requestShutdown(url: string, token: string, pid: number): Promise<boolean> {
	try {
		const answer = await localRequest(url, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ action: ACTION, pid }),
			signal: AbortSignal.timeout(REQUEST_MS) });
		return answer.ok;
	} catch {
		return false;
	}
}
