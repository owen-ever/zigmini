import { Q03BoundaryError } from "./live-q03-policy.ts";

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
const MAX_LINE = 1024 * 1024;
const MODEL = /^claude-opus-5-5(?:-[a-zA-Z0-9.]+)?$/;

async function observe(
	stream: ReadableStream<Uint8Array>, models: string[], readers: Set<ReadableStreamDefaultReader<Uint8Array>>,
): Promise<void> {
	const reader = stream.getReader();
	readers.add(reader);
	const decoder = new TextDecoder();
	let pending = "";
	const line = (value: string) => {
		if (!value.startsWith("data:")) return;
		const text = value.slice(5).trim();
		if (!text || text === "[DONE]") return;
		const event: unknown = JSON.parse(text);
		if (event === null || typeof event !== "object" || Array.isArray(event)) throw new Q03BoundaryError("invalid_request");
		if (Reflect.get(event, "type") !== "message_start") return;
		const message: unknown = Reflect.get(event, "message");
		if (message === null || typeof message !== "object" || Array.isArray(message)) throw new Q03BoundaryError("invalid_request");
		const model: unknown = Reflect.get(message, "model");
		if (typeof model !== "string" || !MODEL.test(model)) throw new Q03BoundaryError("invalid_request");
		models.push(model);
	};
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			pending += decoder.decode(value, { stream: true });
			let index = pending.indexOf("\n");
			while (index >= 0) {
				if (index > MAX_LINE) throw new Q03BoundaryError("invalid_request");
				line(pending.slice(0, index).replace(/\r$/, ""));
				pending = pending.slice(index + 1);
				index = pending.indexOf("\n");
			}
			if (pending.length > MAX_LINE) throw new Q03BoundaryError("invalid_request");
		}
		pending += decoder.decode();
		if (pending) line(pending.replace(/\r$/, ""));
	} finally {
		readers.delete(reader);
		reader.releaseLock();
	}
}

export function createQ03Transport(fetcher: Fetcher) {
	const models: string[] = [];
	const observations: Promise<void>[] = [];
	const readers = new Set<ReadableStreamDefaultReader<Uint8Array>>();
	const pending = new Set<Promise<Response>>();
	const controller = new AbortController();
	let closed = false;
	let closing: Promise<void> | undefined;
	return {
		async send(request: Request): Promise<Response> {
			if (closed) throw new Q03BoundaryError("invalid_request");
			const search = new URL(request.url).search;
			if (search !== "" && search !== "?beta=true") throw new Q03BoundaryError("invalid_request");
			const headers = new Headers(request.headers);
			headers.delete("host");
			headers.delete("content-length");
			const body = await request.arrayBuffer();
			if (closed) throw new Q03BoundaryError("invalid_request");
			const task = fetcher(`https://api.anthropic.com/v1/messages${search}`, {
				method: "POST", headers, body,
				redirect: "error", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
			});
			pending.add(task);
			let response: Response;
			try { response = await task; }
			finally { pending.delete(task); }
			if (closed) {
				await response.body?.cancel();
				throw new Q03BoundaryError("invalid_request");
			}
			const returned = new Headers(response.headers);
			returned.delete("content-encoding");
			returned.delete("content-length");
			if (!response.ok || !response.body) {
				return new Response(response.body, { status: response.status, statusText: response.statusText, headers: returned });
			}
			const [observed, forwarded] = response.body.tee();
			const observation = observe(observed, models, readers);
			void observation.catch(() => {});
			observations.push(observation);
			return new Response(forwarded, { status: response.status, statusText: response.statusText, headers: returned });
		},
		async finish(): Promise<readonly string[]> {
			await Promise.all(observations);
			if (models.length === 0) throw new Q03BoundaryError("invalid_request");
			return [...models];
		},
		close(): Promise<void> {
			if (closing) return closing;
			closed = true;
			controller.abort();
			closing = (async () => {
				const cancellations = [...readers].map((reader) => reader.cancel());
				let timer: ReturnType<typeof setTimeout> | undefined;
				const timeout = new Promise<never>((_resolve, reject) => {
					timer = setTimeout(() => reject(new Q03BoundaryError("cleanup_failed")), 10_000);
				});
				try {
					const results = await Promise.race([
						Promise.allSettled([...cancellations, ...observations, ...pending]), timeout,
					]);
					if (results.slice(0, cancellations.length).some((result) => result.status === "rejected")) {
						throw new Q03BoundaryError("cleanup_failed");
					}
				} finally {
					if (timer !== undefined) clearTimeout(timer);
				}
			})();
			return closing;
		},
	};
}
