import { createHash, timingSafeEqual } from "node:crypto";
import { Q03BoundaryError, Q03Budget } from "./live-q03-policy.ts";

const MAX_BODY = 20 * 1024 * 1024;
type Transport = (request: Request) => Promise<Response>;

function imageDigests(value: unknown): string[] {
	const pending = [value];
	const found: string[] = [];
	let visited = 0;
	while (pending.length > 0) {
		if (++visited > 100_000) throw new Q03BoundaryError("invalid_request");
		const item = pending.pop();
		if (Array.isArray(item)) { for (const entry of item) pending.push(entry); continue; }
		if (item === null || typeof item !== "object") continue;
		const type: unknown = Reflect.get(item, "type");
		const source: unknown = Reflect.get(item, "source");
		if (type === "image" && source !== null && typeof source === "object" && !Array.isArray(source) &&
			Reflect.get(source, "type") === "base64") {
			const mime: unknown = Reflect.get(source, "media_type");
			const data: unknown = Reflect.get(source, "data");
			if (typeof mime !== "string" || !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(mime) ||
				typeof data !== "string") throw new Q03BoundaryError("invalid_request");
			const bytes = Buffer.from(data, "base64");
			if (bytes.length === 0 || bytes.toString("base64") !== data) throw new Q03BoundaryError("invalid_request");
			found.push(createHash("sha256").update(bytes).digest("hex"));
			continue;
		}
		for (const entry of Object.values(item)) pending.push(entry);
	}
	return found;
}

async function boundedBody(request: Request): Promise<Uint8Array | null> {
	if (!request.body) return null;
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_BODY) {
				await reader.cancel();
				return null;
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	return Buffer.concat(chunks);
}

export function createQ03Relay(transport: Transport, access: string) {
	if (!access) throw new Q03BoundaryError("invalid_request");
	const budget = new Q03Budget();
	const budgetExceeded = Promise.withResolvers<void>();
	const images = new Set<string>();
	const denied = { route: 0, apiKey: 0, authorization: 0, body: 0, model: 0, budget: 0 };
	const routeDetails = { expectedPath: 0, rootMessages: 0, otherPath: 0, query: 0, betaOnly: 0, post: 0 };
	const secret = crypto.randomUUID();
	const expectedAuthorization = Buffer.from(`Bearer ${access}`);
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const url = new URL(request.url);
			if (url.pathname !== `/${secret}/v1/messages` || (url.search !== "" && url.search !== "?beta=true") || request.method !== "POST") {
				denied.route += 1;
				if (url.pathname === `/${secret}/v1/messages`) routeDetails.expectedPath += 1;
				else if (url.pathname === "/v1/messages") routeDetails.rootMessages += 1;
				else routeDetails.otherPath += 1;
				if (url.search) routeDetails.query += 1;
				if (url.searchParams.size === 1 && url.searchParams.get("beta") === "true") routeDetails.betaOnly += 1;
				if (request.method === "POST") routeDetails.post += 1;
				return new Response("refused", { status: 403 });
			}
			const authorization = Buffer.from(request.headers.get("authorization") ?? "");
			if (request.headers.has("x-api-key")) {
				denied.apiKey += 1;
				return new Response("refused", { status: 403 });
			}
			if (authorization.length !== expectedAuthorization.length ||
				!timingSafeEqual(authorization, expectedAuthorization)) {
				denied.authorization += 1;
				return new Response("refused", { status: 403 });
			}
			const body = await boundedBody(request);
			if (body === null) { denied.body += 1; return new Response("refused", { status: 413 }); }
			let payload: unknown;
			try { payload = JSON.parse(new TextDecoder().decode(body)); }
			catch (error) {
				if (!(error instanceof SyntaxError)) throw error;
				denied.body += 1;
				return new Response("refused", { status: 403 });
			}
			try {
				const digests = imageDigests(payload);
				budget.admit({
					provider: "anthropic-subscription",
					model: payload === null || typeof payload !== "object" ? undefined : Reflect.get(payload, "model"),
					method: request.method,
					path: "/v1/messages",
				});
				for (const digest of digests) images.add(digest);
			} catch (error) {
				if (!(error instanceof Q03BoundaryError)) throw error;
				if (error.code === "request_budget") {
					denied.budget += 1;
					budgetExceeded.resolve();
				} else denied.model += 1;
				return new Response("refused", { status: error.code === "request_budget" ? 429 : 403 });
			}
			const forwardedBody = new ArrayBuffer(body.byteLength);
			new Uint8Array(forwardedBody).set(body);
			const forwarded = new Request(request.url, { method: "POST", headers: request.headers, body: forwardedBody });
			try { return await transport(forwarded); }
			catch (error) {
				const names = ["Error", "TypeError", "AbortError", "TimeoutError"];
				const name = error instanceof Error && names.includes(error.name) ? error.name : "other";
				console.error(`Q03_TRANSPORT_ERROR ${name}`);
				return new Response("upstream_failed", { status: 502 });
			}
		},
	});
	return {
		origin: `http://127.0.0.1:${server.port}/${secret}`,
		budgetExceeded: budgetExceeded.promise,
		get used() { return budget.used; },
		get images() { return [...images]; },
		get denied() { return { ...denied }; },
		get routeDetails() { return { ...routeDetails }; },
		close() { server.stop(true); },
	};
}
