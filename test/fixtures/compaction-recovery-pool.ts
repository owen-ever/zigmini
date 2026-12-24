import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { engineExports } from "./engine-exports.ts";

type Slot = { name: string; access: string; refresh: string; expires: number; source: string;
	blockedUntil: number; blockReason: string };
type Credential = { type: string; access: string; refresh: string; expires: number; accounts: Slot[];
	slotState: { env: { blockedUntil: number; blockReason: string } } };
type Api = { readonly rpc: { handle(name: string, handler: () => unknown): void } };

/** The real local pool refuses selection. No SDK call or provider request can occur. */
export default async function recoveryPool(pi: Api): Promise<void> {
	const binary = process.env.ZGW_OMO_BIN;
	if (!binary) throw new Error("recovery_candidate_required");
	const dist = join(dirname(dirname(realpathSync(binary))), "../@code-yeongyu/senpi/dist");
	const { activeBoundary, getSdkBoundary } = await engineExports(dist, "activeBoundary", "getSdkBoundary");
	let reads = 0, sdkCalls = 0;
	const retryAt = Date.now() + 3600000;
	let credential: Credential = { type: "oauth", access: "claude-sdk-oauth-managed",
		refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		slotState: { env: { blockedUntil: retryAt, blockReason: "rate_limit" } },
		accounts: [{ name: "public-blocked-slot", access: "public-synthetic", refresh: "",
			expires: 4102444800000, source: "oauth", blockedUntil: retryAt, blockReason: "rate_limit" }] };
	Object.assign(activeBoundary, {
		env: () => ({}),
		createStore: () => ({
			async read() { reads++; return credential; },
			async modify(_provider: string, update: (current: Credential) => Promise<Credential | undefined>) {
				credential = await update(credential) ?? credential;
				return credential;
			},
		}),
	});
	Object.assign(getSdkBoundary(), { query() { sdkCalls++; throw new Error("unexpected_paid_dispatch"); } });
	pi.rpc.handle("zgw.recovery.pool", () => ({ reads, sdkCalls, retryAt }));
}
