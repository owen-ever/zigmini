import type { AgentToolClients } from "./agent/tool-permissions.ts";
import { hostName } from "./gateway-hosts.ts";
import { say } from "./server-text.ts";

/**
 * Plan web-onboarding-login todo 3 (GAP-5): consent and access writes are taken only on the Mac itself. The trusted listener also
 * answers Tailscale Serve, which proxies to 127.0.0.1 and passes the client's Host on, so the rule asks, besides the trusted
 * listener: a loopback Host, no proxy header, and, when a browser sent the request (Origin, Referer or Sec-Fetch-Site), the existing
 * owner guard (exact web origin, custom header, Strict cookie and page nonce). Header-less local callers (the zigmini CLI, curl on
 * the Mac) pass, so `zigmini update` keeps working.
 */
export const MAC_ONLY = "mac_only";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);
const BROWSER_HEADERS = ["origin", "referer", "sec-fetch-site"];
const PROXY_HEADERS = new Set(["x-forwarded-for", "x-forwarded-host", "forwarded"]);
const MESSAGE = { en: "This is only accepted in the gateway web page on the Mac itself (http://127.0.0.1)", ko: "이 요청은 맥 자체의 게이트웨이 웹 화면(http://127.0.0.1)에서만 받습니다",
	windows: { en: "This is only accepted in the gateway web page on the PC itself (http://127.0.0.1)", ko: "이 요청은 PC 자체의 게이트웨이 웹 화면(http://127.0.0.1)에서만 받습니다" } };

// One expression (plan follow-up 19): the earlier loop ended in `return false;`, whose deletion no input could observe because
// the only caller reads the result as a condition (undefined and false refuse nothing alike).
function proxied(headers: Headers): boolean {
	return [...headers.keys()].some((name) => PROXY_HEADERS.has(name) || name.startsWith("tailscale-user-"));
}

function refusal(error: string): Response {
	return Response.json({ ok: false, code: MAC_ONLY, error, message: say(MESSAGE) }, { status: 403, headers: { "Cache-Control": "no-store" } });
}

/** The 403 mac_only refusal of a request that is not from the Mac itself, or null. `error` names the failed owner check, if any. */
export async function macOnly(req: Request, trusted: boolean, clients: Pick<AgentToolClients, "ownerRefusal">): Promise<Response | null> {
	if (!trusted) return refusal(MAC_ONLY);
	const host = req.headers.get("host");
	const name = host === null ? null : hostName(host);
	if (name === null || !LOOPBACK.has(name) || proxied(req.headers)) return refusal(MAC_ONLY);
	if (!BROWSER_HEADERS.some((header) => req.headers.has(header))) return null;
	const owner = clients.ownerRefusal(req, { trusted, device: null });
	if (owner === null) return null;
	const { error } = await owner.json() as { error?: unknown };
	return refusal(typeof error === "string" ? error : MAC_ONLY);
}
