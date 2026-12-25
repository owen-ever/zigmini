export interface AccessBody {
	readonly access: { readonly choice: string; readonly url: string } | null;
	readonly appPort: number;
	readonly firewall?: { readonly state: "needed" | "asking" | "public"; readonly port: number; readonly text: string };
}

export interface FirewallView {
	readonly text: string;
	readonly problem: boolean;
	readonly canAsk: boolean;
	readonly waiting: boolean;
}

export function firewallView(body: AccessBody | null | undefined): FirewallView | null;

export function untilAnswered(deps: {
	readonly read: () => Promise<AccessBody>;
	readonly sleep: () => Promise<unknown>;
	readonly gone: () => boolean;
}): Promise<AccessBody | null>;
