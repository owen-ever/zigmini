// GET /api/works/<id>: what the work board (/api/work-status) does not show of one work: when it started, when it last did
// something, the whole reason of its status and its newest reports.
import type { Store, WorkUpdateKind } from "./store.ts";

/** Only the work itself; anything deeper (/api/works/<id>/...) belongs to other routes. */
const WORK_PATH = /^\/api\/works\/([^/]+)$/;
const REPORTS_SHOWN = 10;
const SUMMARY_MAX = 300;

export interface WorkDetail {
	readonly id: string;
	readonly createdAt: string;
	readonly lastActivityAt: string | null;
	/** Why the work has its status, in the words of its own report; null when the status came from the gateway, whose card note says it. */
	readonly reason: string | null;
	readonly activity: readonly { readonly at: string; readonly kind: WorkUpdateKind; readonly summary: string }[];
}

export interface WorkDetailDeps {
	readonly store: Pick<Store, "getWork" | "newestWorkReports">;
	/** When the work's session last had activity, in ms (src/engine/session-activity.ts). */
	readonly lastActivityAt: (sessionPath: string) => number | null;
}

/** One line; counted in whole characters, so a cut never splits an emoji. */
function oneLine(text: string): string {
	const line = [...text.replace(/\s+/g, " ").trim()];
	return line.length > SUMMARY_MAX ? `${line.slice(0, SUMMARY_MAX - 1).join("")}…` : line.join("");
}

function reply(body: unknown, status = 200): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** The response for /api/works/<id>, or null for any other path. */
export function handleWorkDetail(req: Request, url: URL, { store, lastActivityAt }: WorkDetailDeps): Response | null {
	const id = WORK_PATH.exec(url.pathname)?.[1];
	if (id === undefined) return null;
	if (req.method !== "GET") return reply({ error: "method_not_allowed" }, 405);
	const work = store.getWork(id);
	if (work === null) return reply({ error: "work_not_found" }, 404);
	const active = lastActivityAt(work.sessionPath);
	const reports = store.newestWorkReports(work.id, REPORTS_SHOWN);
	// The gateway keeps marks of its own in the same column (Store.observeWork: "streaming_state", "session_waiting"), and they are no words
	// for a person. Only what the work reported is shown, so a new mark needs no entry here.
	const reported = reports.some(({ summary }) => summary === work.statusReason);
	const detail: WorkDetail = {
		id: work.id, createdAt: work.createdAt, lastActivityAt: active === null ? null : new Date(active).toISOString(), reason: reported ? work.statusReason : null,
		activity: reports.map(({ receivedAt, kind, summary }) => ({ at: receivedAt, kind, summary: oneLine(summary) })),
	};
	return reply(detail);
}
