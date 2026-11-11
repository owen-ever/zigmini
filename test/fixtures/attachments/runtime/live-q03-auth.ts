import { Q03BoundaryError } from "./live-q03-policy.ts";

interface Q03Account {
	readonly name: string;
	readonly access: string;
	readonly refresh: string;
	readonly expires: number;
}

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function unblocked(value: unknown, now: number): boolean {
	if (value === undefined) return true;
	if (!record(value)) return false;
	if (value.blockReason === "auth_error") return false;
	if (value.blockedUntil !== undefined && (typeof value.blockedUntil !== "number" || value.blockedUntil > now)) return false;
	if (value.modelBlocks !== undefined && (!record(value.modelBlocks) || Object.keys(value.modelBlocks).length > 0)) return false;
	return true;
}

function eligible(value: unknown, now: number): value is Q03Account {
	return record(value) && typeof value.name === "string" && value.name.length > 0 &&
		typeof value.access === "string" && value.access.length > 0 &&
		typeof value.refresh === "string" && value.refresh.length > 0 &&
		typeof value.expires === "number" && Number.isFinite(value.expires) && value.expires > now + 900_000 &&
		unblocked(value, now);
}

export function isolateQ03Credential(value: unknown, now: number) {
	if (!record(value) || value.type !== "oauth" || value.access !== "claude-sdk-oauth-managed" ||
		value.refresh !== "claude-sdk-oauth-managed" || typeof value.expires !== "number" ||
		!Array.isArray(value.accounts) || !Number.isFinite(now)) {
		throw new Q03BoundaryError("invalid_request");
	}
	const states = value.slotState;
	if (states !== undefined && !record(states)) throw new Q03BoundaryError("invalid_request");
	const accounts = value.accounts.filter((account: unknown) =>
		eligible(account, now) && unblocked(record(states) ? states[account.name] : undefined, now));
	const pinned = value.pinned;
	if (pinned !== undefined && typeof pinned !== "string") throw new Q03BoundaryError("invalid_request");
	const selected = pinned === undefined ? (accounts.length === 1 ? accounts[0] : undefined) :
		accounts.find((account: Q03Account) => account.name === pinned);
	if (!selected) throw new Q03BoundaryError("credential_unavailable");
	return {
		type: "oauth" as const,
		access: value.access,
		refresh: value.refresh,
		expires: value.expires,
		accounts: [selected],
		pinned: selected.name,
	};
}
