/**
 * Which page a browser says a request comes from. The web port has no sign-in, so a page of another site that is open in the owner's browser
 * could use it like the gateway's own page. Every request is asked this once, before anything else sees it (src/gateway-hosts.ts refusal).
 * Paths with a narrower rule, such as only the page on this computer itself, use the same two readers below.
 */

/** Whether the browser says that a page of another origin, or no page (a typed address), sent the request. Old browsers and other programs say nothing. */
export function fromOtherSite(headers: Headers): boolean {
	const site = headers.get("sec-fetch-site");
	return site !== null && site !== "same-origin";
}

/** The origin of the page that sent the request (Origin, else the one of the Referer): null when none is named, "" when it can't be read (`null` too). */
export function pageOrigin(headers: Headers): string | null {
	const page = headers.get("origin") ?? headers.get("referer");
	if (page === null) return null;
	return URL.canParse(page) ? new URL(page).origin : "";
}

/**
 * Whether `page` (an origin) is the address the request came to: the Host, or X-Forwarded-Host behind a proxy that sends its own Host. A page can
 * set neither header. The scheme may differ, because a proxy takes https and passes http on, but a proxy that says https has no http page.
 */
function sameAddress(page: string, headers: Headers): boolean {
	if (!URL.canParse(page)) return false;
	const { protocol, host } = new URL(page);
	if (protocol !== "https:" && headers.get("x-forwarded-proto") === "https") return false;
	return ["host", "x-forwarded-host"].some((name) => {
		const address = `${protocol}//${headers.get(name) ?? ""}`;
		return URL.canParse(address) && new URL(address).host === host;
	});
}

/** Where a page of another site can show the gateway inside itself. */
const FRAMES = new Set(["iframe", "frame", "object", "embed"]);

/**
 * Whether a page that isn't the gateway's own sent the request. A browser names the page (Origin) on every web socket and on every request that can
 * change something. The app, the CLI, the bridge and the agent's tools are no browsers and name none, so they pass. A GET without Origin changes
 * nothing: from another site it passes only when it opens a page (a link to the gateway, the app download link), not when that site loads it or
 * shows it inside its own page.
 */
export function foreignPage(req: Request): boolean {
	const { headers } = req;
	const otherSite = fromOtherSite(headers) && headers.get("sec-fetch-site") !== "none";
	if ((req.method === "GET" || req.method === "HEAD") && !headers.has("origin")) {
		return otherSite && (headers.get("sec-fetch-mode") !== "navigate" || FRAMES.has(headers.get("sec-fetch-dest") ?? ""));
	}
	const page = pageOrigin(headers);
	return otherSite || (page !== null && !sameAddress(page, headers));
}

/** Tells the browser to show this answer only on its own or inside the gateway's own pages. */
export function ownFramesOnly(answer: Response): Response {
	// A second policy narrows an earlier one (stored images and files have their own) and never replaces it.
	answer.headers.append("Content-Security-Policy", "frame-ancestors 'self'");
	answer.headers.set("X-Frame-Options", "SAMEORIGIN");
	return answer;
}
