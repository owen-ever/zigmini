import { LIFECYCLE_ENTRY } from "../../src/engine/session-record.ts";
import { parseProviderRetry, PROVIDER_RETRY_RPC, providerRetry, sameProviderRetry } from "../../src/engine/provider-retry.ts";

type LifecycleEntry = { readonly type: string; readonly customType?: string; readonly data?: unknown };
type Context = {
	readonly sessionManager: { getEntries(): readonly LifecycleEntry[] };
	isIdle(): boolean;
	hasPendingMessages(): boolean;
	isCompacting?(): boolean;
	engineTurnsHeld?(): boolean;
};

interface Api {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	readonly session: {
		admissionGate(): { readonly can_admit: boolean; readonly turn_epoch: number };
		listAdmittedDeliveries(): { readonly pending: readonly string[] };
		admitExternalMessage(input: {
			readonly delivery_id: string; readonly text: string; readonly expected_turn_id: number;
			readonly deliverAs: "followUp";
		}): { readonly kind: string };
	};
	readonly rpc: { handle(name: string, handler: (data: unknown) => unknown): void };
	on(event: "session_start", handler: (event: unknown, ctx: Context) => void): void;
}

function providerFailure(value: unknown, retryAtMs: number): boolean {
	if (typeof value !== "object" || value === null || !("lastTurnEnd" in value)) return false;
	const end = value.lastTurnEnd;
	return typeof end === "object" && end !== null &&
		"endedBy" in end && end.endedBy === "provider-error" &&
		"providerRetryAtMs" in end && end.providerRetryAtMs === retryAtMs &&
		"budgetSpent" in end && end.budgetSpent === false && "deadlineStop" in end && end.deadlineStop === false;
}

/** Recheck the exact durable failure and use native automatic admission, not a new user prompt or Resume. */
export default function providerRetryControl(pi: Api): void {
	const { zgw_role, zgw_conv, zgw_work } = pi.sessionContext;
	if (!((pi.sessionKind === "interactive" && zgw_role === "main" && zgw_conv === "main") ||
		(pi.sessionKind === "worker" && zgw_role === "work" && zgw_work))) return;
	let context: Context | undefined;
	pi.on("session_start", (_event, ctx) => { context = ctx; });
	pi.rpc.handle(PROVIDER_RETRY_RPC, (data) => {
		const requested = parseProviderRetry(data);
		if (!requested || Date.now() < requested.retryAtMs || !context?.isIdle() || context.hasPendingMessages() ||
			context.isCompacting?.() !== false || context.engineTurnsHeld?.() !== false) return { kind: "not_eligible" };
		const entries = context.sessionManager.getEntries();
		let lifecycle: unknown;
		for (let i = entries.length - 1; i >= 0; i--) {
			const entry = entries[i];
			if (entry?.type !== "custom" || entry.customType !== LIFECYCLE_ENTRY) continue;
			lifecycle = entry.data;
			break;
		}
		const current = providerRetry(lifecycle);
		if (!current || !sameProviderRetry(current, requested) || !providerFailure(lifecycle, current.retryAtMs)) return { kind: "stale_failure" };
		// No await between the final checks and native admission. A new input, turn or pending delivery owns the session.
		const gate = pi.session.admissionGate();
		if (!gate.can_admit || pi.session.listAdmittedDeliveries().pending.length !== 0) return { kind: "busy" };
		return pi.session.admitExternalMessage({
			delivery_id: `zgw-provider-retry:${current.runId}`,
			text: "The provider's retry time has passed. Continue the previous turn from the existing conversation.",
			expected_turn_id: gate.turn_epoch,
			deliverAs: "followUp",
		});
	});
}
