// GET /api/usage: the subscription usage of the signed-in Claude and ChatGPT accounts, for the web page and the app. It gives what
// src/usage.ts read for `/usage` as data. An account is named by its slot name only: no provider message, token, mail address or
// account id is in the answer.
import { USAGE_PROVIDERS, type UsageLook, type UsageReader, type UsageRow } from "./usage.ts";

export const USAGE_PATH = "/api/usage";

/** stale: the provider refused this look (HTTP 429), so the windows are the last ones seen, read at `readAt`. */
export type UsageState = "ok" | "stale" | "failed" | "sign_in" | "not_shared";

export interface UsageAccountView {
	readonly provider: "claude" | "chatgpt";
	/** The account's place among the accounts of its provider, from 1, as in the settings. Only src/usage.ts puts them in order; the web and the app show this number. */
	readonly number: number;
	readonly name: string;
	readonly pinned: boolean;
	readonly state: UsageState;
	/** not_shared only: a new sign-in to this account brings its limits (improvement 1061). */
	readonly signInAgain?: true;
	readonly windows: readonly { readonly label: string; readonly model: string | null; readonly seconds: number | null; readonly usedPercent: number; readonly resetsAt: string | null }[];
	readonly readAt: string | null;
	/** When a session last used the account, as the engine's account pool notes it; null when it never did. */
	readonly lastUsedAt: string | null;
}

export interface UsageView {
	readonly accounts: readonly UsageAccountView[];
	readonly readAt: string;
}

function iso(ms: number | null): string | null {
	return ms === null ? null : new Date(ms).toISOString();
}

function stateOf(row: UsageRow): UsageState {
	if (row.status === "ok") return "ok";
	if (row.status === "limited") return "stale";
	if (row.status === "notShared") return "not_shared";
	return row.cause === "sign_in" ? "sign_in" : "failed";
}

export function usageView({ rows, at }: Pick<UsageLook, "rows" | "at">): UsageView {
	const counts = { claude: 0, chatgpt: 0 };
	const accounts = rows.flatMap((row): UsageAccountView[] => {
		const kind = USAGE_PROVIDERS[row.provider];
		if (kind !== "claude" && kind !== "codex") return [];
		const provider = kind === "codex" ? "chatgpt" : "claude";
		const state = stateOf(row);
		return [{
			provider, number: ++counts[provider], name: row.slot, pinned: row.pinned, state, ...(row.signInAgain === true ? { signInAgain: row.signInAgain } : {}),
			windows: row.windows.map(({ label, model, seconds, remaining, resetsAt }) => ({ label, model, seconds, usedPercent: 100 - remaining, resetsAt: iso(resetsAt) })),
			readAt: iso(state === "ok" ? at : row.readAt ?? null), lastUsedAt: iso(row.lastUsedAt ?? null),
		}];
	});
	return { accounts, readAt: new Date(at).toISOString() };
}

function reply(body: unknown, status = 200): Response {
	return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function handleUsage(req: Request, reader: Pick<UsageReader, "recent">): Promise<Response> {
	if (req.method !== "GET") return reply({ error: "method_not_allowed" }, 405);
	const look = await reader.recent();
	if (look.problem === "container") return reply({ error: "usage_unavailable" }, 503);
	if (look.problem === "broken") return reply({ error: "auth_unreadable" }, 503);
	return reply(usageView(look));
}
