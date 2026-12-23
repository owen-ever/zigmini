import type { Server } from "bun";

/** Seconds an idle connection stays open: Bun's own default, named here because it is set again after each answer. */
export const HTTP_IDLE_SECONDS = 10;

type Handler<Data> = (req: Request, srv: Server<Data>) => Response | undefined | Promise<Response | undefined>;

/**
 * Whether the request brings a body. Bun already leaves such a request open once the body has arrived, however long the
 * answer takes, and closes it when the body stops arriving. Lifting the limit would keep that stalled upload open forever.
 */
function hasBody(req: Request): boolean {
	return req.headers.has("transfer-encoding") || Number(req.headers.get("content-length") ?? 0) > 0;
}

/**
 * Bug 456: the `idleTimeout` and `fetch` options of a listener that does not cut a request it is still answering. Bun counts
 * the wait for an answer as idle time, so a slow GET (/api/commands, /api/gc) lost its connection after about 12 s. The
 * limit is lifted while the handler works and set again before the answer goes out: a connection left without it never
 * closes. An upgraded request answers undefined; its connection is then a web socket with its own idle limit.
 */
export function httpAnswers<Data>(handler: Handler<Data>, idleSeconds = HTTP_IDLE_SECONDS) {
	return {
		idleTimeout: idleSeconds,
		async fetch(req: Request, srv: Server<Data>): Promise<Response | undefined> {
			if (hasBody(req)) return handler(req, srv);
			srv.timeout(req, 0);
			let upgraded = false;
			try {
				const answer = await handler(req, srv);
				upgraded = answer === undefined;
				return answer;
			} finally {
				if (!upgraded) srv.timeout(req, idleSeconds);
			}
		},
	};
}
