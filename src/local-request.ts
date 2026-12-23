/**
 * Bug 716: a request to a local server of ours (the gateway, the bridge) that is not a GET. Bun keeps a used connection and
 * sends the next request on it. When the server closes that connection as idle at the same moment, the request never
 * arrives; Bun sends a GET again by itself, but not a POST. Such a request therefore opens its own connection.
 *
 * A failed request is not sent again here: the caller cannot know whether it arrived, and a work instruction must not run
 * twice. `send` is the caller's injected fetch, if it has one. test/unit/local-request-callers.test.ts fails for a non-GET
 * request made without this function.
 */
export function localRequest(url: string | URL, init: RequestInit): Promise<Response>;
export function localRequest<U extends string | URL, R>(url: U, init: RequestInit, send: (url: U, init: RequestInit) => Promise<R>): Promise<R>;
export function localRequest(url: string | URL, init: RequestInit, send: (url: string | URL, init: RequestInit) => Promise<unknown> = fetch): Promise<unknown> {
	return send(url, { ...init, keepalive: false });
}
